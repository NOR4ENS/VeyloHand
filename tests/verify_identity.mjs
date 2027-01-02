import assert from 'node:assert/strict';
import { createTrackers, markMissing, trackHands } from '../src/shared/trackingFrame.mjs';

const other = label => label === 'Left' ? 'Right' : 'Left';

// A palm rotates about its centre. The detector's reported side and order
// are independent of the underlying landmarks, as in a tracking failure.
function palm(side, x, tilt = 0, raw = side, score = 0.98) {
  return { side, x, tilt, raw, score };
}

function stream(cameraOnHmd, swapHands, hz = 30) {
  const trackers = createTrackers();
  const aspect = 9 / 16;
  const cfg = { cameraOnHmd, swapHands, cameraTiltDeg: 0, lensMode: 'normal',
    centerCamX: 0, centerCamY: 0, refDistM: 0.6, controlMode: 'hands', gesturesEnabled: true };
  let time = 0;
  function observe(...detections) {
    time += 1 / hz;
    const result = { landmarks: [], worldLandmarks: [], handedness: [] };
    for (const { side, x, tilt, raw, score, fist } of detections) {
      const sign = (side === 'Left' ? -1 : 1) * (cameraOnHmd ? 1 : -1);
      const t = tilt * Math.PI / 180;
      const coords = [[0, 0.063]];
      for (let i = 1; i <= 4; i++) coords.push([-i * 0.018, 0.04 - i * 0.012]);
      for (const dx of [-0.034, -0.009, 0.012, 0.034]) {
        for (const y of [-0.021, -0.06, -0.079, -0.10]) coords.push([dx, y]);
      }
      const world = coords.map(([u, v]) => ({ x: sign * u, y: v * Math.cos(t), z: v * Math.sin(t) }));
      if (fist) for (const i of [5, 9, 13, 17]) {
        const { x, y, z } = world[i];
        world[i + 1] = { x, y, z: z + 0.04 };
        world[i + 2] = { x, y: y + 0.025, z: z + 0.04 };
        world[i + 3] = { x, y: y + 0.025, z: z + 0.02 };
      }
      result.worldLandmarks.push(world);
      result.landmarks.push(world.map(p => ({
        x: (cameraOnHmd ? x : 1 - x) + p.x * 1.4, y: 0.5 + p.y * 1.4 / aspect, z: p.z * 1.4,
      })));
      result.handedness.push([{ categoryName: raw, score }]);
    }
    const matches = trackHands(result, trackers, cfg, time, aspect, true);
    const labels = matches.map(m => m.hand.label);
    for (const hand of Object.values(trackers)) {
      if (hand.lastUv && !labels.includes(hand.label) && !hand.missing) markMissing(hand);
    }
    return labels.map(label => swapHands ? other(label) : label);
  }
  observe.trackers = trackers;
  return observe;
}

for (const mounted of [false, true]) for (const swap of [false, true]) {
  for (const hz of [15, 30, 60]) {
    // A fast approach can end in a reversal instead of a crossing. Don't
    // extrapolate the palms through one another against both clear labels.
    for (const step of [0.065, 0.09, 0.115]) {
      const reverse = stream(mounted, swap, hz);
      for (const i of [4, 3, 2, 1, 0, 1, 2, 3, 4]) {
        const pair = [palm('Left', 0.5 - step * i), palm('Right', 0.5 + step * i)];
        if (i % 2) pair.reverse();
        assert.deepEqual(reverse(...pair), pair.map(d => d.side), 'Reversal at contact');
      }
    }
    const observe = stream(mounted, swap, hz);
    for (let i = -5; i <= 5; ++i) {
      // Both labels collapse to one as the palms overlap. Reverse detector
      // order every frame, including when both palm centres coincide.
      const pair = [
        palm('Left', 0.5 + 0.055 * i),
        palm('Right', 0.5 - 0.055 * i, 0, Math.abs(i) <= 2 ? 'Left' : 'Right'),
      ];
      if (i % 2) pair.reverse();
      assert.deepEqual(observe(...pair), pair.map(d => d.side), 'Crossing at frame ' + i);
    }
    // Brief loss of both hands, then return with both raw labels wrong.
    observe();
    assert.deepEqual(observe(palm('Left', 0.77, 0, 'Right'), palm('Right', 0.23, 0, 'Left')), ['Left', 'Right']);

    // Both labels can be high-confidence yet inverted when tracking starts.
    // No disappearance or crossing should be needed to fix the mistake.
    for (const x of [0.3, 0.7]) {
      const start = stream(mounted, swap, hz);
      const left = start.trackers[swap ? 'Right' : 'Left'];
      for (let i = 0; i < Math.ceil(0.1 * hz); i++) {
        start(palm('Left', x, 0, 'Right'), palm('Right', 1 - x, 0, 'Left'));
      }
      let fixed = false;
      for (let i = 0; i < hz; i++) {
        const pair = [palm('Left', x), palm('Right', 1 - x)];
        if (i % 2) pair.reverse();
        const before = left.lastPalmPos[0];
        const labels = start(...pair);
        const correct = labels[0] === pair[0].side;
        if (!fixed && correct) {
          assert.ok(i / hz >= 0.24 && i / hz <= 0.24 + 1 / hz, 'Wait for consistent evidence');
          assert.equal(left.lastPalmPos[0], before, 'Begin the correction at the current pose');
          assert.equal(left.identity.vx, 0, 'Reassignment is not a swipe');
          fixed = true;
        }
        if (fixed) assert.deepEqual(labels, pair.map(d => d.side), 'Correction must stick');
      }
      assert.ok(fixed, 'Two wrong initial labels locked the controllers to the wrong hands');
    }

    // Once established, two steady trajectories outrank a burst of bad labels.
    const steady = stream(mounted, swap, hz);
    for (let i = 0; i < hz; i++) steady(palm('Left', 0.3), palm('Right', 0.7));
    for (let i = 0; i < hz / 2; i++) {
      assert.deepEqual(steady(palm('Left', 0.3, 0, 'Right'), palm('Right', 0.7, 0, 'Left')),
        ['Left', 'Right'], 'Keep established tracks through a misclassification');
    }

    // One palm faces the lens and the other faces away. They have the
    // same projected knuckle order. Both fits survive the overlap, but
    // their labels become identical and motion alone misses the crossing.
    const overlap = stream(mounted, swap, hz);
    function pass(x, hidden = false) {
      return overlap(palm('Left', x, 0, 'Left', hidden ? 0.60 : 0.97),
        palm('Left', 1 - x, 0, hidden ? 'Left' : 'Right', hidden ? 0.61 : 0.98));
    }
    for (let i = 0; i < hz; i++) pass(0.3);
    for (const x of [0.33, 0.36, 0.39, 0.43, 0.47, 0.49, 0.5, 0.5, 0.5, 0.5,
      0.51, 0.53, 0.57, 0.61, 0.64, 0.67, 0.70]) pass(x, Math.abs(x - 0.5) < 0.108);
    for (let i = 0; i < hz / 2; i++) pass(0.7);
    assert.deepEqual(pass(0.7), ['Left', 'Right'], 'Recheck sides after an ambiguous overlap');

    for (const side of ['Left', 'Right']) {
      const next = stream(mounted, swap, hz);
      assert.deepEqual(next(palm(side, 0.42)), [side]);
      for (let frame = 0; frame < hz; ++frame) {
        assert.deepEqual(next(palm(side, 0.42, 85, other(side))), [side], 'Tilted palm');
      }
      for (let frame = 0; frame < hz * 0.18; ++frame) {
        assert.deepEqual(next(palm(side, 0.42, 0, other(side))), [side], 'Brief incorrect label');
      }
      // A clear and sustained correction must still be accepted.
      for (let frame = 0; frame < hz; ++frame) next(palm(other(side), 0.42));
      assert.deepEqual(next(palm(other(side), 0.42)), [other(side)]);
    }
  }

  // Do not apply a pending side correction in the middle of a grab.
  const grab = stream(mounted, swap);
  const fist = { ...palm('Left', 0.3), fist: true };
  const owner = grab.trackers[swap ? 'Left' : 'Right'];
  grab({ ...fist, raw: 'Right' }, palm('Right', 0.7, 0, 'Left'));
  for (let i = 0; i < 20; i++) {
    assert.deepEqual(grab(fist, palm('Right', 0.7)), ['Right', 'Left']);
    assert.ok(owner.gripClicked, 'Keep the original grip through a conflict');
  }
  for (let i = 0; i < 30; i++) grab(palm('Left', 0.3), palm('Right', 0.7));
  assert.ok(!owner.gripClicked);
  assert.deepEqual(grab(palm('Left', 0.3), palm('Right', 0.7)), ['Left', 'Right']);

  // Two isolated observations are insufficient even at very low frame rates.
  const slow = stream(mounted, swap, 4);
  slow(palm('Left', 0.3, 0, 'Right'), palm('Right', 0.7, 0, 'Left'));
  for (let i = 0; i < 2; i++) assert.deepEqual(slow(palm('Left', 0.3), palm('Right', 0.7)), ['Right', 'Left']);
  assert.deepEqual(slow(palm('Left', 0.3), palm('Right', 0.7)), ['Left', 'Right']);

  const flicker = stream(mounted, swap);
  flicker(palm('Left', 0.3), palm('Right', 0.7));
  for (let i = 1; i <= 30; i++) {
    const confidence = i % 6 === 0 ? 0.60 : 0.99;
    assert.deepEqual(flicker(palm('Left', 0.3, 0, 'Right', confidence), palm('Right', 0.7, 0, 'Left')),
      ['Left', 'Right'], 'Uncertain frames break the run of conflicting labels');
  }

  const move = stream(mounted, swap);
  for (const x of [0.15, 0.27, 0.39]) assert.deepEqual(move(palm('Left', x)), ['Left']);
  move();
  assert.deepEqual(move(palm('Left', 0.63, 0, 'Right')), ['Left'], 'Fast swipe after a skipped frame');
  for (let i = 0; i < 15; ++i) move();
  assert.deepEqual(move(palm('Right', 0.64)), ['Right'], 'Stale track');

  const close = stream(mounted, swap);
  assert.deepEqual(close(palm('Left', 0.48), palm('Right', 0.52)), ['Left', 'Right']);
  assert.deepEqual(close(palm('Right', 0.52, 0, 'Left'), palm('Left', 0.48, 0, 'Right')), ['Right', 'Left']);
  assert.deepEqual(close(palm('Left', 0.48)), ['Left']);
  assert.deepEqual(close(palm('Right', 0.52)), ['Right'], 'Alternating occlusion');

  // The detector can start with the same label for both crossed hands.
  // The first position-based guess should recover on consistent evidence.
  const crossed = stream(mounted, swap);
  crossed(palm('Left', 0.7), palm('Right', 0.3, 0, 'Left'));
  for (let frame = 0; frame < 15; ++frame) crossed(palm('Right', 0.3), palm('Left', 0.7));
  assert.deepEqual(crossed(palm('Left', 0.7), palm('Right', 0.3)), ['Left', 'Right'], 'Cold start');

  // A single incorrect first label (or a one-hand interruption of an
  // uncertain pair) must not lock both controllers onto the wrong hands.
  for (const interrupted of [false, true]) {
    const retry = stream(mounted, swap);
    if (interrupted) retry(palm('Left', 0.7), palm('Right', 0.3, 0, 'Left'));
    retry(palm('Left', 0.7, 0, 'Right'));
    for (let i = 0; i < 15; i++) retry(palm('Left', 0.7), palm('Right', 0.3));
    assert.deepEqual(retry(palm('Right', 0.3), palm('Left', 0.7)), ['Right', 'Left'], 'Single bad initial label');
  }

  // A short occlusion can hide the entire crossing. The prior positions
  // then disagree with both labels. Correct once without teleporting.
  for (const missed of [1, 4, 8]) {
    const reveal = stream(mounted, swap);
    for (let i = 0; i < 3; i++) reveal(palm('Left', 0.3), palm('Right', 0.7));
    for (let i = 0; i < missed; i++) reveal();
    const left = reveal.trackers[swap ? 'Right' : 'Left'];
    const start = left.lastPalmPos[0];
    let corrected = false;
    for (let i = 0; i < 24; i++) {
      const before = left.lastPalmPos[0];
      const labels = reveal(palm('Left', 0.7), palm('Right', 0.3));
      if (labels[0] === 'Left') corrected = true;
      if (corrected) assert.deepEqual(labels, ['Left', 'Right']);
      assert.ok(Math.abs(left.lastPalmPos[0] - before) < 0.13, 'Correction jumped across the frame');
    }
    assert.ok(corrected && left.lastPalmPos[0] - start > 0.30, 'Hidden crossing never recovered');
  }

  // Two detections on the same wrist, one of them nearly edge-on. The
  // second fit must not be assigned to the offscreen fist across the frame.
  const duplicate = stream(mounted, swap);
  duplicate(palm('Left', 0.70), palm('Right', 0.15));
  const frozen = duplicate.trackers[swap ? 'Right' : 'Left'];
  frozen.gripClicked = true;
  frozen.lastGripVal = 1;
  duplicate(palm('Right', 0.15));
  for (let i = 0; i < 6; i++) {
    assert.deepEqual(duplicate(palm('Right', 0.15), palm('Right', 0.16, 89, 'Right', 0.79)), ['Right']);
    assert.ok(frozen.missing && frozen.gripClicked);
  }
}
console.log('TEST_HAND_IDENTITY_OK');
