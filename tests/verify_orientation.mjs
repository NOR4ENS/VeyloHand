import assert from 'node:assert/strict';
import { cameraToVr } from '../src/shared/cameraPose.mjs';
import { LENS_PRESETS, compute6DofPose, computeRawDepth } from '../src/shared/handMath.mjs';
import { createTrackers, trackHands } from '../src/shared/trackingFrame.mjs';
import { previewBones } from '../src/renderer/poseView.mjs';
import { createCamera } from '../src/renderer/poseCamera.mjs';

const aspect = 9 / 16;
const settings = {
  lensMode: 'normal', controlMode: 'hands', gesturesEnabled: true, cameraTiltDeg: 0,
  centerCamX: 0, centerCamY: 0, refDistM: 0.6, rollLeft: 0, rollRight: 0,
};

// Project a rigid palm about its center. At 90° its wrist and weighted
// knuckle center coincide in the image; fingers point away from the user
// in the input. Reversing the wrist should point them back at the user.
function frame(label, mounted, degrees, failure, fist = false) {
  const side = label === 'Left' ? -1 : 1;
  const widthScale = label === 'Left' ? 0.975 : 1.025;
  const angle = degrees * Math.PI / 180;
  const points = [[0, -0.063, 0]];
  for (let i = 1; i <= 4; i++) points.push([-0.022 * i, -0.045 + 0.013 * i, 0]);
  for (const x of [-0.03, 0.0075, 0.015, 0.03]) {
    points.push([x, 0.021, 0]);
    if (fist) points.push([x, 0.021, 0.04], [x, -0.005, 0.04], [x, -0.005, 0.02]);
    else for (const y of [0.061, 0.087, 0.107]) points.push([x, y, 0]);
  }
  const rotate = t => points.map(([x, y, z]) => ({
    x: x * side * widthScale * (mounted ? 1 : -1),
    y: -y * Math.cos(t) - z * Math.sin(t),
    z: (y * Math.sin(t) - z * Math.cos(t)) * (mounted ? 1 : -1),
  }));
  const actual = rotate(angle);
  const scale = LENS_PRESETS.normal.focalX / settings.refDistM;
  const img = actual.map(({ x, y, z }) => ({
    x: 0.5 + x * scale, y: 0.5 + y * scale / aspect, z: failure === 'flat' ? 0 : z * scale,
  }));
  let world = actual;
  if (failure === 'stale') world = rotate(0);
  if (failure === 'partial') world = rotate(angle * 0.4);
  if (failure === 'flat' || failure === 'lostZ') world = actual.map(p => ({ ...p, z: 0 }));
  return { landmarks: [img], worldLandmarks: [world], handedness: [[{ categoryName: label, score: 1 }]] };
}

for (const label of ['Left', 'Right']) {
  for (const cameraOnHmd of [false, true]) {
    // Tilt alone must not change range, including at the narrowest projection.
    for (let angle = 0; angle <= 90; angle += 2) {
      const sample = frame(label, cameraOnHmd, angle);
      const xyz = list => list[0].map(({ x, y, z }) => [x, y, z]);
      const img = xyz(sample.landmarks), world = xyz(sample.worldLandmarks);
      const pose = compute6DofPose(img, world, label, aspect, cameraOnHmd, 'hands', 0, 0.85);
      assert.ok(Math.abs(pose.distM - 0.6) < 1e-6, 'Range changed during tilt at ' + angle);
      assert.equal(computeRawDepth(img, world, aspect, 0.85), pose.distM);
    }
    for (const failure of ['none', 'lostZ', 'flat', 'stale', 'partial']) {
      for (const invertWrist of [true, false]) {
        checkTilt(failure, invertWrist);
      }
    }
    function checkTilt(failure, invertWrist) {
      const cfg = { ...settings, cameraOnHmd, invertWrist };
      const sign = invertWrist ? 1 : -1;
      const trackers = createTrackers();
      let count = 0;
      function step(degrees, fist = false) {
        const sample = frame(label, cameraOnHmd, degrees, Math.abs(degrees) >= 70 ? failure : 'none', fist);
        const [result] = trackHands(sample, trackers, cfg, count++ / 30, aspect, true);
        const { hand, smoothPos } = result;
        assert.equal(hand.label, label);
        assert.ok(Math.abs(Math.hypot(...hand.lastQuat) - 1) < 1e-6);
        assert.ok(Math.abs(smoothPos[2] - (cameraOnHmd ? -0.69 : -0.42)) < 0.01, failure);
        return previewBones(hand, 'hands').up;
      }
      const hand = trackers[label];
      let up = step(0);
      cfg['span' + label] = hand.samples[0].palmSpan;
      for (let a = 5; a <= 90; a += 5) {
        const next = step(a);
        assert.ok(sign * (next[2] - up[2]) >= -1e-6, 'Wrist reversed during ' + failure);
        up = next;
      }
      for (let i = 0; i < 15; i++) up = step(90);
      assert.ok(sign * up[2] > 0.995 && Math.abs(up[1]) < 0.05, label + ' ' + failure + ' ' + up);
      assert.equal(hand.gripClicked, false);
      assert.equal(hand.triggerClicked, false);
      for (let a = 85; a >= 0; a -= 5) step(a);
      for (let i = 0; i < 15; i++) up = step(0);
      assert.ok(up[1] > 0.995 && Math.abs(up[2]) < 0.05);
      assert.equal(hand.gripClicked, false);
      for (let i = 0; i < 10; i++) step(0, true);
      assert.equal(hand.gripClicked, true);
      for (let i = 0; i < 10; i++) step(0);
      assert.equal(hand.gripClicked, false);
      if (failure !== 'flat') {
        // If landmarks carry a depth sign, pointing back is also valid.
        for (let i = 0; i < 20; i++) up = step(-90);
        assert.ok(sign * up[2] < -0.995, 'Reverse tilt ' + failure);
      }
    }
  }
}
console.log('TEST_HORIZONTAL_PALM_AND_RECOVERY_OK');

// Rotate an upright hand edge-on, thumb away in the old mapping. In Top
// view the player is at the bottom of the screen, looking toward -Z.
const top = createCamera('top');
for (const label of ['Left', 'Right']) {
  for (const cameraOnHmd of [false, true]) {
    const cfg = { ...settings, cameraOnHmd };
    const sample = frame(label, cameraOnHmd, 0);
    const side = label === 'Left' ? -1 : 1;
    for (const p of sample.worldLandmarks[0]) {
      p.z = -side * p.x;
      p.x = 0;
    }
    for (const p of sample.landmarks[0]) {
      p.z = -side * (p.x - 0.5);
      p.x = 0.5;
    }
    const read = opts => trackHands(sample, createTrackers(), opts, 1, aspect, true)[0];
    const old = read({ ...cfg, invertWrist: false });
    const current = read(cfg);
    const thumb = ({ hand }) => {
      const { center, chains, up } = previewBones(hand, 'hands');
      assert.ok(up[1] > 0.999);
      return top.project(chains[0].at(-1))[1] - top.project(center)[1];
    };
    assert.ok(thumb(old) < -30 && thumb(current) > 30, label + ' sideways thumb');
    assert.deepEqual(current.smoothPos, old.smoothPos);
    assert.deepEqual(current.hand.lastCurls, old.hand.lastCurls);
    assert.deepEqual(current.gestures, old.gestures);

    const flat = frame(label, cameraOnHmd, 90, 'stale');
    for (const invertWrist of [true, false]) {
      const opts = { ...cfg, controlMode: 'wand', invertWrist };
      const [{ hand }] = trackHands(flat, createTrackers(), opts, 1, aspect, true);
      const { ray, center } = previewBones(hand, 'wand');
      assert.ok((ray[2] - center[2]) * (invertWrist ? 1 : -1) > 0.23);
    }
  }
}
console.log('TEST_SIDEWAYS_THUMB_AND_WAND_DIRECTION_OK');

// A flat hand to the side of the lens has separate wrist and knuckle
// projections, even when the two points are exactly aligned in 3D.
for (const label of ['Left', 'Right']) {
  for (const cameraOnHmd of [false, true]) {
    for (const lensMode of Object.keys(LENS_PRESETS)) {
      const { focalX } = LENS_PRESETS[lensMode];
      // At the edge of a wide headset camera the wrist projects over
      // 1.4 palm widths away from the knuckles. Cross the old 1.3 cutoff
      // in small steps, keeping all landmarks inside the frame.
      const offsets = [0.18, lensMode === 'wide' ? 0.4 : 0.25];
      if (cameraOnHmd && lensMode === 'wide') {
        for (let cm = 47; cm <= 57; ++cm) offsets.push(cm / 100);
      }
      for (const offset of offsets) {
        for (const failure of ['none', 'stale', 'lostZ', 'flat', 'partial']) {
          const sample = frame(label, cameraOnHmd, 90, failure);
          const actual = frame(label, cameraOnHmd, 90, 'none').worldLandmarks[0];
          const lateral = label === 'Left' ? -offset : offset;
          sample.landmarks[0] = actual.map(({ x, y, z }) => ({
            x: 0.5 + (x + lateral) * focalX / (settings.refDistM + z),
            y: 0.5 + (y + 0.055) * focalX / (settings.refDistM + z) / aspect,
            z: failure === 'flat' ? 0 : z * focalX / settings.refDistM,
          }));
          assert.ok(sample.landmarks[0].every(p => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1));
          const [result] = trackHands(sample, createTrackers(), { ...settings, cameraOnHmd, lensMode }, 1, aspect, true);
          const { up } = previewBones(result.hand, 'hands');
          const info = [label, cameraOnHmd, lensMode, offset, failure, up].join(' ');
          assert.ok(up[2] > 0.99, info);
          assert.ok(Math.abs(result.hand.samples[0].distM - settings.refDistM) < 0.04, info);
        }
      }
    }
  }
}
console.log('TEST_OFF_CENTER_PALM_PERSPECTIVE_OK');

for (const cameraOnHmd of [false, true]) {
  for (const lens of Object.values(LENS_PRESETS)) {
    const cfg = { ...settings, cameraOnHmd };
    const pos = (distM, invertDepth) => cameraToVr({ distM, camX: 0.07, camY: -0.02 },
      { ...cfg, invertDepth }, lens, true);
    const center = pos(0.6, false);
    assert.deepEqual(pos(0.6, true), center);
    const reach = cameraOnHmd ? 0.75 : 0.45;
    for (const invert of [true, false]) {
      const moved = pos(reach, invert);
      assert.deepEqual(moved.slice(0, 2), center.slice(0, 2));
      assert.ok(Math.abs(moved[2] - center[2] - (invert ? 1 : -1) * 0.15 * lens.zGain) < 1e-8);
      for (const d of [0.15, 1.85]) {
        const z = pos(d, invert)[2];
        assert.ok(z >= -1.05 && z <= -0.10);
      }
    }
  }
}
console.log('TEST_DEPTH_INVERSION_PRESERVES_CENTER_OK');
