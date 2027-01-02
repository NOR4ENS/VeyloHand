import { cameraToVr, controllerPosition, playerX, stabilizePalm, validPalmSpan } from './cameraPose.mjs';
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
  // Release buttons and their debounce state together, retaining the last visible fingers briefly.
  const curls = hand.lastCurls;
  hand.resetInputs();
  hand.lastCurls = curls;
  hand.pinchFilter.reset();
  hand.curlFilter.reset();
  hand.samples.length = 0;
  hand.missing = true;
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
    rawDetections.push({ index: i, rawLabel, uv, score: handednessList[i]?.[0]?.score });
  }

  const assigned = assignHandDetections(rawDetections, trackers, nowSec, settings.swapHands);
  const seenLabels = new Set();

  for (const { index: i, label, uv: curUv } of assigned) {
    if (seenLabels.has(label) || !trackers[label]) continue;

    const imgPts = landmarksList[i].map(p => [playerX(p.x, settings.cameraOnHmd), p.y, p.z || 0]);
    const worldPts = worldList[i].map(p => [settings.cameraOnHmd ? p.x : -p.x, p.y, p.z || 0]);

    const hand = trackers[label];
    if (hand.missing && nowSec - hand.lastSeenTime >= 0.35) hand.resetPose();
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
    hand.missing = false;
    hand.nextReset = 0;
    hand.lastSeenTime = nowSec;
    hand.lastUv = curUv;
    hand.samples.push({ time: nowSec, camX: pose.camX, camY: pose.camY, distM: pose.distM, palmSpan: pose.palmSpan });
    if (hand.samples.length > 15) hand.samples.shift();
    const measured = stabilizePalm(pose, reference);
    const smoothPos = hand.filterPosition(cameraToVr(measured, settings, lensCfg, attachToHmd), nowSec);
    const smoothQuat = hand.quatFilter.filter(pose.quat, nowSec);

    const posePos = controllerPosition(smoothPos, smoothQuat, label, settings.controlMode);
    hand.reachCm = Math.round(-100 * smoothPos[2]);

    const rawCurls = compute3dFingerCurls(worldPts);
    if (recovered) {
      // Keep tentative corrections from masking an intentional curl.
      // The four extended fingers say nothing about the thumb or pinches.
      const weight = recovered.weight ** 2;
      for (let j = 1; j <= 4; j++) rawCurls[j] += weight * (recovered.curls[j] - rawCurls[j]);
    }
    const curls = hand.curlFilter.filter(rawCurls, nowSec).map((v) => clamp(v, 0.0, 1.0));

    const rawPinches = [
      computePinchStrength(imgPts, worldPts, 8, aspectHOverW),
      computePinchStrength(imgPts, worldPts, 12, aspectHOverW),
      computePinchStrength(imgPts, worldPts, 16, aspectHOverW),
      computePinchStrength(imgPts, worldPts, 20, aspectHOverW),
    ];
    const [pIdx, pMid, pRing, pPinky] = hand.pinchFilter.filter(rawPinches, nowSec);

    const loco = evaluateLocomotion(
      hand,
      smoothPos,
      curUv,
      curls,
      pIdx,
      pMid,
      pRing,
      {
        enabled: settings.locoSource === 'gesture',
        axis: settings.locoAxis,
        sensitivity: settings.locoSensitivity,
        autoSprint: settings.locoAutoSprint,
      }
    );

    const gestures = evaluateHandGestures(
      hand,
      curls,
      pIdx,
      pMid,
      pRing,
      pPinky,
      pose.palmFacing,
      settings.controlMode,
      nowSec,
      {
        enabled: Boolean(settings.gesturesEnabled),
        locoUsingMiddle: settings.locoSource === 'gesture',
        locoActive: loco.active,
      }
    );

    hand.lastPos = posePos;
    hand.lastQuat = smoothQuat;
    hand.lastCurls = curls;
    hands.push({ hand, imgPts, smoothPos, gestures, loco });
  }
  return hands;
}
