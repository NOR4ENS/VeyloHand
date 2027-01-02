import assert from 'node:assert/strict';
import {
  HandTrackerState,
  OneEuroFilterVec,
  assignHandDetections,
  compute3dFingerCurls,
  compute6DofPose,
  LENS_PRESETS,
  recoverOpenPalm,
} from '../src/shared/handMath.mjs';
import { createTrackers, markMissing, trackHands } from '../src/shared/trackingFrame.mjs';

function stepResponse(hz, level, axis) {
  const hand = new HandTrackerState('Right', 2, 6);
  hand.applySmoothPreset(level, 'hands');
  const start = [0, 1.15, -0.42];
  const target = start.slice();
  target[axis] += 0.20;
  hand.filterPosition(start, 0);
  let t90 = null;
  for (let i = 1; i <= hz; i++) {
    const pos = hand.filterPosition(target, i / hz);
    const fraction = (pos[axis] - start[axis]) / 0.20;
    assert.ok(fraction >= 0 && fraction <= 1.000001);
    if (fraction >= 0.9 && t90 === null) t90 = i / hz;
  }
  assert.ok(t90 !== null);
  return t90;
}

function compareJitter(hz) {
  // Одинаковый сигнал для прежнего каскада MED и нового фильтра координат.
  const oldDepth = new OneEuroFilterVec({ minCutoff: 0.60, beta: 0.018, deadzone: 0.004, maxStep: 0.08 });
  const oldPos = new OneEuroFilterVec({ minCutoff: 0.85, beta: 0.030, deadzone: 0.004, maxStep: 0.18 });
  const hand = new HandTrackerState('Left', 1, 5);
  let seed = 1337;
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const noise = () => 0.015 * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  const sumSquares = [0, 0, 0, 0];
  for (let i = 0; i < 2200; i++) {
    const pos = [noise(), noise(), noise()];
    const t = i / hz;
    const xyz = hand.filterPosition(pos, t);
    const ref = oldPos.filter([pos[0], pos[1], oldDepth.filter([pos[2]], t)[0]], t);
    if (i < 200) continue;
    sumSquares[0] += (xyz[0] ** 2 + xyz[1] ** 2) / 2;
    sumSquares[1] += xyz[2] ** 2;
    sumSquares[2] += (ref[0] ** 2 + ref[1] ** 2) / 2;
    sumSquares[3] += ref[2] ** 2;
  }
  const [xy, z, refXY, refZ] = sumSquares.map(s => 1000 * Math.sqrt(s / 2000));
  assert.ok(xy <= refXY + 0.5 && z <= refZ + 0.5, 'Jitter increased by over 0.5 mm');
  return { xy, z, refXY, refZ };
}

for (const hz of [30, 60]) {
  const t90 = stepResponse(hz, 'med', 2);
  assert.ok(t90 <= 0.20 && stepResponse(hz, 'med', 0) <= 0.20);
  assert.ok(stepResponse(hz, 'low', 2) <= t90 && stepResponse(hz, 'high', 2) >= t90);
  const hand = new HandTrackerState('Right', 2, 6);
  const origin = [0, 0, -0.42];
  const spike = [0.1, 0.2, -0.95];
  hand.filterPosition(origin, 0);
  assert.deepEqual(hand.filterPosition(spike, 1 / hz), origin);
  const next = hand.filterPosition(origin, 2 / hz);
  assert.ok(next.every((v, i) => Math.abs(v - origin[i]) < 1e-9));
  hand.resetPose();
  assert.deepEqual(hand.filterPosition(spike, 3 / hz), spike);
  console.log('TEST_POSITION_OK', { hz, medT90Ms: Math.round(t90 * 1000), rmsMm: compareJitter(hz) });
}

// Unrelated glitches must not turn the palm. Once a real turn is confirmed,
// catch up on every frame, even when a quaternion changes sign.
const yaw = deg => [0, Math.sin(deg * Math.PI / 360), 0, Math.cos(deg * Math.PI / 360)];
for (const hz of [30, 60, 120]) {
  const hand = new HandTrackerState('Right', 2, 6);
  hand.applySmoothPreset('high', 'hands');
  const filter = hand.quatFilter;
  const start = filter.filter(yaw(0), 0);
  assert.deepEqual(filter.filter(yaw(120), 1 / hz), start);
  assert.deepEqual(filter.filter(yaw(-120), 2 / hz), start);
  assert.deepEqual(filter.filter(yaw(0), 3 / hz), start);
  assert.deepEqual(filter.filter(yaw(175), 4 / hz), start);
  let prev = 0;
  for (let i = 5; i <= 11; i++) {
    const q = filter.filter(yaw(175).map(v => i % 2 ? -v : v), i / hz);
    const angle = 360 * Math.acos(Math.abs(q[3])) / Math.PI;
    assert.ok(angle > prev && angle <= 175);
    prev = angle;
  }
  const last = filter.qPrev.slice();
  assert.deepEqual(filter.filter([0, 0, 0, 0], 12 / hz), last);
  assert.deepEqual(filter.filter([NaN, 0, 0, 1], 13 / hz), last);
  filter.reset();
  assert.deepEqual(filter.filter(yaw(0), 1), start);
  assert.notDeepEqual(filter.filter(yaw(175), 1.2), start, 'Low FPS must not freeze turns');
}
console.log('TEST_WRIST_TURN_RECOVERY_OK');

// Обновляем историю так же, как при обработке реальных кадров в renderer.
for (const score of [0.95, 0.65, undefined]) {
  const trackers = { Left: new HandTrackerState('Left', 1, 5), Right: new HandTrackerState('Right', 2, 6) };
  function observe(rawLabel, i) {
    const uv = [0.5, 0.5];
    const t = i / 60;
    const [match] = assignHandDetections([{ rawLabel, uv, score }], trackers, t);
    trackers[match.label].lastUv = uv;
    trackers[match.label].lastSeenTime = t;
    return match.label;
  }
  assert.equal(observe('Left', 0), 'Left');
  for (let i = 1; i < 90; i++) {
    assert.equal(observe(i % 5 === 0 ? 'Right' : 'Left', i), 'Left');
  }
  assert.equal(observe('Right', 90), 'Left');
  for (let i = 91; i <= 180; i++) {
    const label = observe('Right', i);
    if (i >= (score >= 0.85 ? 97 : 106)) assert.equal(label, 'Right');
  }
}

// A missed right fist used to drag the right controller onto the left palm.
for (const swap of [false, true]) {
  const trackers = { Left: new HandTrackerState('Left', 1, 5), Right: new HandTrackerState('Right', 2, 6) };
  const left = swap ? 'Right' : 'Left', right = swap ? 'Left' : 'Right';
  function observe(xs, time) {
    const detections = xs.map(x => ({ uv: [x, 0.3], rawLabel: right, score: 0.92 }));
    const matches = assignHandDetections(detections, trackers, time, swap);
    for (const { label, uv } of matches) Object.assign(trackers[label], { lastUv: uv, lastSeenTime: time });
    return matches.map(m => m.label);
  }
  assert.deepEqual(observe([0.55, 0.17], 1), [right, left]);
  assert.deepEqual(observe([0.17, 0.19], 1.02), [left]);
  const duplicates = assignHandDetections([
    { uv: [0.17, 0.30], rawLabel: left, score: 0.62 },
    { uv: [0.15, 0.28], rawLabel: right, score: 0.57 },
  ], trackers, 1.03, swap);
  assert.deepEqual(duplicates.map(m => m.label), [left]);
  for (let i = 1; i <= 9; i++) assert.deepEqual(observe([0.18], 1 + i / 30), [left]);
  assert.deepEqual(observe([0.17, 0.51], 1.34), [left, right]);
  // Preserve the known hand in a crossed pose even after the other one goes stale.
  Object.assign(trackers[left], { lastUv: [0.75, 0.3], lastSeenTime: 2 });
  assert.deepEqual(observe([0.73, 0.29], 2.03), [left, right]);
}
console.log('TEST_OCCLUSION_RECOVERY_OK');

for (const label of ['Left', 'Right']) {
  const trackers = createTrackers();
  const frozen = trackers[label], active = trackers[label === 'Left' ? 'Right' : 'Left'];
  Object.assign(frozen, { lastSeenTime: 1, lastUv: [0.2, 0.5], gripClicked: true, lastGripVal: 1 });
  markMissing(frozen);
  Object.assign(active, { lastSeenTime: 1, lastUv: [0.7, 0.5] });
  const detection = { rawLabel: label, score: 0.99, uv: [0.7, 0.5] };
  for (let i = 1; i <= 90; i++) {
    const now = 1 + i / 30;
    detection.uv[0] -= 0.003;
    assert.equal(assignHandDetections([detection], trackers, now)[0].label, active.label);
    Object.assign(active, { lastSeenTime: now, lastUv: detection.uv.slice() });
  }
  markMissing(active);
  assert.equal(assignHandDetections([detection], trackers, 4.05)[0].label, frozen.label);
}
console.log('TEST_OFFSCREEN_GRIP_IDENTITY_OK');

// A second, smaller fit over the same palm used to bring the idle controller
// back with its palm normal reversed, even seconds after it had left the frame.
for (const aspect of [9 / 16, 1]) for (const swap of [false, true]) {
  const trackers = createTrackers();
  const detection = (scale, score, sign = 1) => {
    const lm = Array.from({ length: 21 }, () => ({ x: 0.45, y: 0.4 }));
    lm[0].y += 0.075 * scale / aspect;
    for (const i of [5, 9, 13, 17]) {
      lm[i].x += (i - 11) * scale * 0.006 * sign;
      lm[i].y -= 0.025 * scale / aspect;
    }
    return { lm, uv: [0.45, 0.4], rawLabel: 'Left', score };
  };
  const good = detection(1, 0.98), copy = detection(0.67, 0.78);
  const match = (a, b) => assignHandDetections([a, b], trackers, 1, swap, aspect);
  for (const [a, b] of [[copy, good], [good, copy]]) {
    const result = match(a, b);
    assert.equal(result.length, 1);
    assert.equal(result[0].lm, good.lm);
  }
  assert.equal(match(good, detection(1, 0.98, -1)).length, 2, 'Opposite knuckle order');
  assert.equal(match(good, { ...copy, rawLabel: 'Right' }).length, 2, 'Distinct labels');
  trackers.Left.lastSeenTime = trackers.Right.lastSeenTime = 0.99;
  trackers.Left.lastUv = [0.42, 0.4];
  trackers.Right.lastUv = [0.46, 0.4];
  assert.equal(match(good, copy).length, 2, 'Two established hands crossing');
}
console.log('TEST_DUPLICATE_PALM_RECOVERY_OK');

// A visible open hand can have a shrunken or reversed world fit. Project
// the same slightly tilted hand into a widescreen image independently.
for (const label of ['Left', 'Right']) {
  const aspect = 9 / 16;
  const settings = {
    cameraOnHmd: false, controlMode: 'hands', gesturesEnabled: true, lensMode: 'normal',
    centerCamX: 0, centerCamY: 0, refDistM: 0.65, cameraTiltDeg: 0,
  };
  const side = label === 'Left' ? -1 : 1;
  const open = [[0, 0, 0]];
  for (let i = 1; i <= 4; i++) open.push([-side * 0.018 * i, -0.015 * i, 0]);
  for (const x of [-0.035, -0.01, 0.012, 0.035]) {
    for (const y of [-0.095, -0.135, -0.16, -0.18]) open.push([side * x, y, x * 0.3]);
  }
  const scale = LENS_PRESETS.normal.focalX / settings.refDistM;
  const project = points => points.map(([x, y, z]) => [0.5 + scale * x, 0.7 + scale * y / aspect, scale * z]);
  function detection(image, fit = image) {
    const xyz = ([x, y, z]) => ({ x, y, z });
    return {
      landmarks: [project(image).map(xyz)], worldLandmarks: [fit.map(xyz)],
      handedness: [[{ categoryName: label, score: 1 }]],
    };
  }
  function observe(image, fit) {
    const result = detection(image, fit);
    const trackers = createTrackers();
    // Keep each pose long enough to catch debounced clicks.
    for (let i = 0; i < 6; i++) {
      const [{ hand }] = trackHands(result, trackers, settings, i / 30, aspect, true);
      assert.equal(hand.label, label);
    }
    return trackers[label];
  }
  const good = observe(open, open);
  const span = good.samples[0].palmSpan;
  settings['span' + label] = span;
  const image = project(open);
  assert.equal(recoverOpenPalm(image, open, aspect, span), null);
  const small = open.map(p => p.map(v => v * 0.6));
  assert.equal(recoverOpenPalm(project(small), small, aspect, null), null);

  const fist = open.slice();
  for (const i of [5, 9, 13, 17]) {
    const [x, y, z] = open[i];
    fist[i + 1] = [x, y, z + 0.04];
    fist[i + 2] = [x, y + 0.025, z + 0.04];
    fist[i + 3] = [x, y + 0.025, z + 0.02];
  }
  const indexBent = open.slice();
  indexBent.splice(6, 3, ...fist.slice(6, 9));

  // Lose the hand, then find it far away, turned and pulling the trigger.
  // A missing frame and a gap long enough to reset the filters should both
  // start at the last output, and neither should delay nearby observations.
  const far = points => detection(points.map(([x, y, z]) => [0.30 - x, -0.14 - y, z]));
  const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const angle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.reduce((s, v, i) => s + v * b[i], 0))));
  const read = (trackers, result, t) => trackHands(result, trackers, settings, t, aspect, true)[0];
  const target = read(createTrackers(), far(indexBent), 1).hand;
  for (const hz of [15, 30, 60, 120]) for (const gap of [2 / hz, 0.55]) {
    const trackers = createTrackers();
    const { hand } = read(trackers, detection(open), 0);
    const start = hand.lastPalmPos, q = hand.lastQuat;
    const travel = distance(start, target.lastPalmPos);
    assert.ok(travel > 0.30 && angle(q, target.lastQuat) > 3);
    markMissing(hand);
    const first = read(trackers, far(indexBent), gap);
    assert.ok(first.reacquiring);
    assert.deepEqual(first.smoothPos, start);
    assert.deepEqual(hand.lastQuat, q);
    assert.deepEqual(hand.samples[0], { ...target.samples[0], time: gap });
    let remaining = travel, turn = angle(q, target.lastQuat);
    for (let i = 1; i <= Math.ceil(hz * 0.20); i++) {
      const sample = read(trackers, far(indexBent), gap + i / hz);
      const next = distance(sample.smoothPos, target.lastPalmPos);
      const rotation = angle(hand.lastQuat, target.lastQuat);
      assert.ok(next <= remaining + 1e-9 && remaining - next < travel / 2);
      assert.ok(rotation <= turn + 1e-6 && turn - rotation < Math.PI / 2);
      assert.ok(Math.abs(Math.hypot(...hand.lastQuat) - 1) < 1e-9);
      if (sample.reacquiring) {
        assert.equal(sample.gestures.triggerVal, 0);
        assert.ok(!hand.triggerClicked && !hand.gripClicked && !sample.loco.active);
      }
      remaining = next;
      turn = rotation;
    }
    assert.ok(remaining < 1e-6 && turn < 1e-6);
    assert.ok(!hand.reacquire);
    for (let i = 1; i <= 3; i++) read(trackers, far(indexBent), gap + 0.21 + i / hz);
    assert.ok(hand.triggerClicked, 'A deliberate pull works after the transition');
  }
  {
    const trackers = createTrackers();
    const { hand, smoothPos } = read(trackers, detection(open), 0);
    markMissing(hand);
    const nearby = read(trackers, detection(open.map(([x, y, z]) => [x + 0.02, y, z])), 0.06);
    assert.ok(!nearby.reacquiring && nearby.smoothPos[0] < smoothPos[0]);
    markMissing(hand);
    const bad = read(trackers, far(fist), 0.50);
    assert.equal(bad.gestures.gripVal, 0);
    assert.deepEqual(bad.smoothPos, nearby.smoothPos);
    const back = read(trackers, detection(open), 0.54);
    assert.ok(distance(back.smoothPos, smoothPos) <= distance(nearby.smoothPos, smoothPos));
    assert.ok(!hand.gripClicked);
    // Changing calibration mid-transition must discard even the frozen pose.
    hand.resetPose();
    markMissing(hand);
    const fresh = read(trackers, far(indexBent), 0.60);
    assert.ok(!fresh.reacquiring);
    assert.deepEqual(fresh.smoothPos, target.lastPalmPos);
  }
  {
    const trackers = createTrackers();
    read(trackers, detection(fist), 0);
    const { hand, smoothPos } = read(trackers, detection(fist), 0.04);
    assert.ok(hand.gripClicked);
    markMissing(hand);
    // A single spurious fist at the edge must not create throw velocity
    // before the three open observations confirm a release.
    read(trackers, far(fist), 2);
    for (let i = 1; i <= 3; i++) {
      assert.deepEqual(read(trackers, far(open), 2 + i / 30).smoothPos, smoothPos);
      assert.equal(hand.gripClicked, i < 3);
    }
    // Intermittent detection after the release must still make progress.
    for (let i = 1; i <= 5; i++) {
      markMissing(hand);
      read(trackers, far(open), 2.1 + i / 15);
    }
    assert.ok(!hand.reacquire && distance(hand.lastPalmPos, smoothPos) > 0.30);
  }
  for (const hz of [10, 15, 30, 60]) {
    // Three open observations must release even when alternate frames
    // drop out. The release still happens at the original grip position.
    const held = createTrackers();
    read(held, detection(fist), 0);
    const initial = read(held, detection(fist), 0.04);
    for (let i = 1; i <= 3; i++) {
      markMissing(initial.hand);
      const sample = read(held, far(open), 0.04 + 2 * i / hz);
      assert.equal(sample.hand.gripClicked, i < 3, 'Intermittent release at ' + hz + ' fps');
      assert.deepEqual(sample.smoothPos, initial.smoothPos);
    }
    const trackers = createTrackers();
    const { hand } = read(trackers, detection(open), 0);
    let remaining = distance(hand.lastPalmPos, target.lastPalmPos);
    for (let i = 1; i <= hz; i++) {
      markMissing(hand);
      read(trackers, far(open), 2 * i / hz);
      const next = distance(hand.lastPalmPos, target.lastPalmPos);
      assert.ok(next <= remaining + 1e-6 && remaining - next < 0.15);
      remaining = next;
    }
    assert.ok(!hand.reacquire && remaining < 1e-6, 'Alternating misses stalled recovery at ' + hz + ' fps');
  }
  console.log('TEST_HAND_RETURN_OK', label);

  const reversed = indexBent.map(([x, y, z]) => [-x, y, z]);
  const collapsed = fist.map(([x, y, z]) => [x * 0.25, y * 0.5, z]);
  for (const fit of [collapsed, reversed]) {
    const hand = observe(open, fit);
    const dot = hand.lastQuat.reduce((sum, v, i) => sum + v * good.lastQuat[i], 0);
    assert.ok(Math.abs(dot) > 0.9999, label + ' recovered wrist');
    assert.ok(hand.samples.every(p => Math.abs(p.distM - settings.refDistM) < 0.001 &&
      Math.abs(p.palmSpan - span) < 0.001), label + ' calibration drift');
    assert.ok(hand.lastCurls.slice(1).every(v => v < 0.1));
    assert.ok(Math.abs(hand.lastCurls[0] - compute3dFingerCurls(fit)[0]) < 1e-6);
    assert.equal(hand.triggerClicked, false);
    assert.equal(hand.gripClicked, false);
  }
  // A real bend in even one finger, or a nearly edge-on palm, rules out recovery.
  assert.equal(observe(indexBent, reversed).triggerClicked, true);
  assert.equal(observe(fist, collapsed).gripClicked, true);
  // The wrist uses only the five palm landmarks. A bent index, closed fist
  // or off-image fingertip can still provide an unambiguous palm side.
  for (const bent of [indexBent, fist]) for (const sign of [-1, 1]) {
    const actual = bent.map(([x, y, z]) => [sign * x, y, sign * z]);
    const reversedFit = actual.map(([x, y, z]) => [-x, y, z]);
    const expected = observe(actual, actual);
    const observed = observe(actual, reversedFit);
    const sameWrist = h => Math.abs(h.lastQuat.reduce((sum, v, i) => sum + v * expected.lastQuat[i], 0)) > 0.9999;
    assert.ok(sameWrist(observed), 'Reversed wrist fit');
    assert.deepEqual(observed.lastCurls, expected.lastCurls);
    assert.equal(observed.triggerClicked, expected.triggerClicked);
    assert.equal(observed.gripClicked, expected.gripClicked);
    const croppedTips = actual.slice();
    croppedTips[8] = [0, -1, 0];
    assert.ok(sameWrist(observe(croppedTips, reversedFit)));
    const narrowFit = actual.map(([x, y, z]) => [0.1 * x, y, z]);
    assert.ok(sameWrist(observe(actual, narrowFit)), 'Collapsed knuckles');
    // A spurious index/pinky swap in the image must not overrule the fit.
    const unordered = actual.slice();
    [unordered[5], unordered[17]] = [unordered[17], unordered[5]];
    assert.ok(sameWrist(observe(unordered, actual)), 'Unreliable knuckle order');
  }
  const edge = open.map(([x, y]) => [x * 0.1, y, x]);
  assert.equal(recoverOpenPalm(project(edge), reversed, aspect, span), null);
  const cropped = image.map(([x, y, z]) => [x, y - (image[12][1] + 0.01), z]);
  assert.equal(recoverOpenPalm(cropped, reversed, aspect, span), null);

  // A small fluctuation in a suspect fit must not toggle between two
  // entirely different poses. Use the same fingers at two nearby palm sizes.
  const collapsedSpan = compute6DofPose(image, collapsed, label, aspect, false, 'hands').palmSpan;
  const atSize = ratio => {
    const scaled = collapsed.map(p => p.map(v => v * span * ratio / collapsedSpan));
    for (const i of [5, 9, 13, 17]) {
      for (let k = 1; k <= 3; k++) {
        scaled[i + k] = scaled[i].map((v, j) => v + fist[i + k][j] - fist[i][j]);
      }
    }
    return recoverOpenPalm(image, scaled, aspect, span);
  };
  assert.equal(atSize(0.87), null);
  const larger = atSize(0.805), smaller = atSize(0.795);
  assert.ok(larger.weight > 0 && smaller.weight < 1 && larger.weight < smaller.weight);
  assert.ok(Math.abs(larger.points[9][1] - smaller.points[9][1]) < 0.002);
  settings['span' + label] = null;
  const uncalibrated = observe(open, collapsed);
  assert.ok(uncalibrated.samples[0].palmSpan > 0.15);
  assert.equal(uncalibrated.gripClicked, false);
}
console.log('TEST_OPEN_PALM_RECOVERY_OK');

// Точка 13 на изображении нужна лишь при расчёте глубины из пар ладони.
const img = Array.from({ length: 10 }, () => [0.5, 0.5, 0]);
img[17] = [0.5, 0.5, 0];
const world = Array.from({ length: 21 }, () => [0, 0, 0]);
const pose = compute6DofPose(img, world, 'Right', 0.75, false, 'hands', 0, 0.46, false, 0.61);
assert.equal(pose.distM, 0.61);
console.log('ALL_TRACKING_TESTS_PASSED');
