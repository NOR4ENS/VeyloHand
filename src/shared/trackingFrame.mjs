import { cameraToVr, controllerPosition, playerX, stabilizePalm, validPalmSpan } from './cameraPose.mjs';
import { stabilizeAim } from './aimStability.mjs';
import {
  LEFT_DEVICE_IDX, RIGHT_DEVICE_IDX, VMT_ENABLE_LEFT_KNUCKLES, VMT_ENABLE_RIGHT_KNUCKLES,
  LENS_PRESETS, HandTrackerState, clamp, compute3dFingerCurls, computePinchStrength,
  compute6DofPose, recoverOpenPalm, resolveHandLabel, assignHandDetections, evaluateLocomotion, evaluateHandGestures,
} from './handMath.mjs';

export function createTrackers() {
  const trackers = {
    Left: new HandTrackerState('Left', LEFT_DEVICE_IDX, VMT_ENABLE_LEFT_KNUCKLES),
    Right: new HandTrackerState('Right', RIGHT_DEVICE_IDX, VMT_ENABLE_RIGHT_KNUCKLES),
  };

  for (const hand of Object.values(trackers)) {
    hand.samples = [];
    hand.missing = false;
    hand.nextReset = 0;
  }
  return trackers;
}

export function markMissing(hand) {
  // Preserve only a confirmed grasp. A single closing frame cannot latch a
  // controller, and a disappearing hand must never keep firing or walking.
  const curls = hand.lastCurls;
  const grip = hand.gripClicked ? hand.lastGripVal : 0;
  const openFrames = hand.gripOffFrames;
  hand.resetInputs();
  hand.lastCurls = curls;
  hand.lastGripVal = grip;
  hand.gripClicked = grip > 0;
  // Misses do not count as evidence for or against an open hand.
  if (hand.gripClicked) hand.gripOffFrames = openFrames;
  hand.resumingGrip = hand.gripClicked;
  hand.pinchFilter.reset();
  hand.curlFilter.reset();
  hand.samples.length = 0;
  hand.missing = true;
}

export function holdingOffscreen(hand) {
  return hand.missing && hand.gripClicked;
}

const quatDot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);

// Start at the last pose actually sent to VR, even if the ordinary filters
// were ahead of it. A session reset clears lastUv, and a first detection
// has no anchor. Only an offscreen grip can survive a reset of the filters.
function resumePose(hand, pos, quat, dt) {
  if (dt >= 0.35) hand.gripOffFrames = 0;
  // With alternating hits and misses even 10 fps gives 200 ms between
  // observations. Continue toward a consistent target at low frame rates,
  // but don't carry the old blend across an unrelated detection.
  if (hand.reacquire && dt < 0.35 &&
      Math.hypot(...pos.map((v, i) => v - hand.reacquire.target[i])) < 0.15) return false;
  const anchored = hand.lastPalmPos && (hand.lastUv || hand.gripClicked);
  const distance = anchored ? Math.hypot(...pos.map((v, i) => v - hand.lastPalmPos[i])) : 0;
  const turn = anchored ? 2 * Math.acos(Math.min(1, Math.abs(quatDot(hand.lastQuat, quat)))) : 0;
  const far = distance > 0.065 || turn > Math.PI / 6;
  // The side matcher already recorded this frame. Keep its new observation.
  if (far || hand.reacquire || dt >= 0.35) hand.resetPose({ keepIdentity: true });
  if (!far) return false;
  // Seed both filters on the *next* observation. One false detection at
  // the edge of the image then cannot pull the controller toward it.
  hand.reacquire = { elapsed: 0, target: pos,
    duration: 0.10 + Math.min(0.18, Math.max(distance * 0.16, Math.min(0.08, turn * 0.03))) };
  return true;
}

function blendReturn(hand, pos, quat, dt) {
  const state = hand.reacquire;
  const ease = t => t * t * (3 - 2 * t);
  const before = ease(state.elapsed / state.duration);
  // No part of the time spent off camera counts as progress. Bound the
  // increment too, in case the next detector frame also arrives late.
  state.elapsed += clamp(dt, 0, state.duration / 3);
  if (state.elapsed >= state.duration - 1e-6) {
    hand.reacquire = null;
    return { pos, quat };
  }
  // Consume the corresponding fraction of the remaining displacement.
  // The destination is always the newest pose, never a stale keyframe.
  const alpha = (ease(state.elapsed / state.duration) - before) / (1 - before);
  // Shortest-arc SLERP keeps even a half-turn smooth at low camera rates.
  const dot = quatDot(hand.lastQuat, quat);
  const half = Math.acos(Math.min(1, Math.abs(dot)));
  const a = half < 1e-5 ? 1 - alpha : Math.sin((1 - alpha) * half);
  const b = half < 1e-5 ? alpha : Math.sin(alpha * half);
  const q = hand.lastQuat.map((v, i) => a * v + (dot < 0 ? -b : b) * quat[i]);
  const norm = Math.hypot(...q);
  return {
    pos: hand.lastPalmPos.map((v, i) => v + alpha * (pos[i] - v)),
    quat: q.map(v => v / norm),
  };
}

// Same measurements, hand assignment, filtering, controller pose and gestures
// for live and recorded frames. Only the live caller has an output to VMT.
export function trackHands(result, trackers, settings, nowSec, aspectHOverW, attachToHmd) {
  const hands = [];
  const landmarksList = result?.landmarks || [];
  const worldList = result?.worldLandmarks || [];
  const handednessList = result?.handedness || result?.handednesses || [];

  const lensCfg = LENS_PRESETS[settings.lensMode] || LENS_PRESETS.wide;
  const focalX = lensCfg.focalX;
  const rawDetections = [];
  function valid(points) {
    if (points?.length !== 21) return false;
    for (const p of points) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z ?? 0)) return false;
    }
    // Degenerate landmarks can otherwise create a bogus pose at a depth limit.
    const wrist = points[0];
    return [5, 9, 17].some(i => Math.abs(points[i].x - wrist.x) + Math.abs(points[i].y - wrist.y) > 1e-5);
  }
  for (let i = 0; i < landmarksList.length && i < worldList.length && i < handednessList.length; i++) {
    const rawCat = handednessList[i]?.[0]?.categoryName || 'Right';
    const rawLabel = resolveHandLabel(rawCat, false, settings.swapHands);
    const lm = landmarksList[i];
    if (!valid(lm) || !valid(worldList[i])) continue;
    const uv = [
      playerX(0.25 * (lm[0].x + lm[5].x + lm[9].x + lm[17].x), settings.cameraOnHmd),
      0.25 * (lm[0].y + lm[5].y + lm[9].y + lm[17].y),
    ];
    rawDetections.push({ index: i, rawLabel, uv, lm, score: handednessList[i]?.[0]?.score });
  }

  const assigned = assignHandDetections(rawDetections, trackers, nowSec, settings.swapHands, aspectHOverW);
  const seenLabels = new Set();

  for (const { index: i, label, uv: curUv, corrected } of assigned) {
    if (seenLabels.has(label) || !trackers[label]) continue;

    const imgPts = landmarksList[i].map(p => [playerX(p.x, settings.cameraOnHmd), p.y, p.z || 0]);
    const worldPts = worldList[i].map(p => [settings.cameraOnHmd ? p.x : -p.x, p.y, p.z || 0]);

    const hand = trackers[label];
    const reference = settings['span' + label];
    const recovered = recoverOpenPalm(imgPts, worldPts, aspectHOverW, validPalmSpan(reference) ? reference : null);
    const pose = compute6DofPose(
      imgPts,
      recovered?.points ?? worldPts,
      label,
      aspectHOverW,
      settings.cameraOnHmd,
      settings.controlMode,
      settings.cameraOnHmd ? 0.0 : settings.cameraTiltDeg,
      focalX,
      settings.flipPalm,
      null,
      settings['roll' + label],
      settings.invertWrist
    );
    if (![pose.camX, pose.camY, pose.distM, ...pose.quat].every(Number.isFinite)) continue;
    seenLabels.add(label);
    const measured = stabilizePalm(pose, reference);
    const target = cameraToVr(measured, settings, lensCfg, attachToHmd);
    const dt = nowSec - hand.lastSeenTime;
    if (corrected) markMissing(hand);
    const returning = hand.missing;
    const pending = returning && resumePose(hand, target, pose.quat, dt);
    const reacquiring = Boolean(hand.reacquire);
    if (reacquiring) hand.reacquire.target = target;
    hand.missing = false;
    hand.nextReset = 0;
    hand.lastSeenTime = nowSec;
    hand.lastUv = curUv;
    hand.samples.push({ time: nowSec, camX: pose.camX, camY: pose.camY, distM: pose.distM, palmSpan: pose.palmSpan });
    if (hand.samples.length > 15) hand.samples.shift();
    let smoothPos = pending ? hand.lastPalmPos : hand.filterPosition(target, nowSec);
    let smoothQuat = pending ? hand.lastQuat : hand.quatFilter.filter(pose.quat, nowSec);

    const rawCurls = compute3dFingerCurls(worldPts);
    if (recovered) {
      // Keep tentative corrections from masking an intentional curl.
      // The four extended fingers say nothing about the thumb or pinches.
      const weight = recovered.weight ** 2;
      for (let j = 1; j <= 4; j++) rawCurls[j] += weight * (recovered.curls[j] - rawCurls[j]);
    }
    const curls = (pending ? rawCurls : hand.curlFilter.filter(rawCurls, nowSec)).map((v) => clamp(v, 0.0, 1.0));

    const rawPinches = [
      computePinchStrength(imgPts, worldPts, 8, aspectHOverW),
      computePinchStrength(imgPts, worldPts, 12, aspectHOverW),
      computePinchStrength(imgPts, worldPts, 16, aspectHOverW),
      computePinchStrength(imgPts, worldPts, 20, aspectHOverW),
    ];
    // During the synthetic move only an existing grip may change. A new
    // trigger pull or joystick anchor at an intermediate pose would be wrong.
    const [pIdx, pMid, pRing, pPinky] = reacquiring ? [0, 0, 0, 0] : hand.pinchFilter.filter(rawPinches, nowSec);

    const loco = evaluateLocomotion(
      hand,
      smoothPos,
      curUv,
      curls,
      pIdx,
      pMid,
      pRing,
      {
        enabled: settings.locoSource === 'gesture' && !reacquiring,
        axis: settings.locoAxis,
        sensitivity: settings.locoSensitivity,
        autoSprint: settings.locoAutoSprint,
      }
    );

    const gestures = evaluateHandGestures(
      hand,
      reacquiring ? [0, 0, curls[2], curls[3], curls[4]] : curls,
      pIdx,
      pMid,
      pRing,
      pPinky,
      pose.palmFacing,
      settings.controlMode,
      nowSec,
      {
        enabled: Boolean(settings.gesturesEnabled) && (!reacquiring || hand.gripClicked),
        locoUsingMiddle: settings.locoSource === 'gesture',
        locoActive: loco.active,
      }
    );

    // VMT consumes analog grip directly. Debounce its release along with
    // gripClicked so one uncertain frame at the image edge cannot drop an item.
    if (hand.gripClicked && hand.gripOffFrames > 0) {
      gestures.gripVal = hand.lastGripVal;
      // Skeleton consumers also see the fingers that define the grip.
      for (let i = 2; i <= 4; i++) curls[i] = hand.lastCurls[i];
    }
    hand.lastGripVal = hand.gripClicked ? gestures.gripVal : 0;

    ({ pos: smoothPos, quat: smoothQuat } = stabilizeAim(hand, smoothPos, smoothQuat, nowSec, {
      enabled: settings.gesturesEnabled && !loco.active && !reacquiring, mode: settings.controlMode,
      trigger: gestures.triggerVal, grip: gestures.gripVal, indexCurl: rawCurls[1],
      indexPinch: rawPinches[0], imgPts, aspect: aspectHOverW,
    }));
    // If the hand returns already open, release at the frozen position.
    // Moving through the gap during the three release frames looks like a throw.
    const releasing = (hand.resumingGrip || reacquiring) && hand.gripOffFrames > 0;
    if (releasing || (hand.resumingGrip && !hand.gripClicked)) {
      smoothPos = hand.lastPalmPos;
      smoothQuat = hand.lastQuat;
      hand.aimState = null;
    } else if (reacquiring && !pending) {
      const elapsed = returning ? Math.min(dt, hand.reacquire.duration / 5) : dt;
      ({ pos: smoothPos, quat: smoothQuat } = blendReturn(hand, smoothPos, smoothQuat, elapsed));
    }
    hand.resumingGrip = releasing;
    hand.lastPalmPos = smoothPos;
    hand.reachCm = Math.round(-100 * smoothPos[2]);
    hand.lastPos = controllerPosition(smoothPos, smoothQuat, label, settings.controlMode);
    hand.lastQuat = smoothQuat;
    if (!hand.resumingGrip && !pending) hand.lastCurls = curls;
    hands.push({ hand, imgPts, smoothPos, gestures, loco, reacquiring });
  }
  return hands;
}
