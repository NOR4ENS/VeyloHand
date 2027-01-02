import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { CubeScene } from '../src/renderer/cubeScene.mjs';
import { REST_Y as restY } from '../src/renderer/cubePhysics.mjs';
import { createCamera, views } from '../src/renderer/poseCamera.mjs';
import { cubeShape, relative, rotationVector, turn } from '../src/renderer/cubeRotation.mjs';
import { initPlayground } from '../src/renderer/playground.mjs';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const cameras = [...Object.keys(views), { yaw: 0.8, pitch: 0.7 }].map(createCamera);
function checkFraming(scene) {
  for (const cube of scene.cubes) {
    const { extent } = cubeShape(cube);
    for (let corner = 0; corner < 8; corner++) {
      const point = cube.center.map((v, i) => v + (corner & (1 << i) ? 1 : -1) * extent[i]);
      for (const camera of cameras) {
        const [x, y] = camera.project(point);
        assert.ok(x >= 0 && x <= 1280 && y >= 0 && y <= 720, 'Entire cube must fit in the preview');
      }
    }
  }
}
const settle = (scene, inspect) => {
  checkFraming(scene);
  for (let i = 0; i < 900 && scene.moving; i++) {
    scene.step(1 / 120);
    inspect?.();
    checkFraming(scene);
  }
  assert.equal(scene.moving, false, 'scenario must settle');
};
const separated = (a, b) => {
  const ea = cubeShape(a).extent, eb = cubeShape(b).extent;
  return a.center.some((v, i) => Math.abs(v - b.center[i]) + 1e-7 >= ea[i] + eb[i]);
};

const free = new CubeScene();
assert.equal(free.loadScenario('free'), 'free');
assert.equal(free.cubes.length, 1);
settle(free);
close(free.cubes[0].center[1], restY);

const collision = new CubeScene();
assert.equal(collision.loadScenario('collision'), 'collision');
assert.equal(collision.cubes.length, 2);
const [left, right] = collision.cubes;
assert.ok(left.velocity[0] > 0 && right.velocity[0] < 0);
let bounced = false;
settle(collision, () => {
  assert.ok(left.center[0] < right.center[0] && separated(left, right), 'No tunnelling at impact');
  if (left.velocity[0] < 0 && right.velocity[0] > 0) bounced = true;
});
assert.ok(bounced, 'The two cubes must actually collide and rebound');
close(left.center[1], restY);
close(right.center[1], restY);

const stack = new CubeScene();
assert.equal(stack.loadScenario('stack'), 'stack');
assert.equal(stack.moving, false, 'a prebuilt stack is already at rest');
assert.equal(stack.cubes.length, 3);
for (let i = 1; i < stack.cubes.length; i++) {
  close(stack.cubes[i].center[0], stack.cubes[0].center[0]);
  close(stack.cubes[i].center[1] - stack.cubes[i - 1].center[1], stack.cubes[i].size);
}
checkFraming(stack);
assert.equal(stack.loadScenario('knockdown'), 'knockdown');
assert.equal(stack.cubes.length, 4);
const [bottom, middle, top] = stack.cubes;
settle(stack);
assert.ok(bottom.center[0] > bottom.size, 'The incoming cube must knock out the base');
close(middle.center[1], restY);
close(top.center[1], restY + top.size);

const thrown = new CubeScene();
assert.equal(thrown.loadScenario('throw'), 'throw');
const tossed = thrown.cubes[0], [startX, startY, startZ] = tossed.center;
let peak = startY;
settle(thrown, () => { peak = Math.max(peak, tossed.center[1]); });
assert.ok(peak > startY + 0.1, 'throw must rise before gravity wins');
assert.ok(tossed.center[0] > startX + 0.4 && tossed.center[2] > startZ + 0.25);
close(tossed.center[1], restY);
assert.ok(Math.hypot(...tossed.velocity) < 1e-8);

const spin = new CubeScene();
assert.equal(spin.loadScenario('spin'), 'spin');
const spinner = spin.cubes[0], initialRotation = [...spinner.quat];
let angle = 0;
settle(spin, () => {
  angle = Math.max(angle, Math.hypot(...rotationVector(relative(spinner.quat, initialRotation))));
});
assert.ok(angle > Math.PI / 2, 'The cube must visibly tumble before landing');
close(spinner.center[1], restY);
assert.ok(Math.hypot(...spinner.spin) < 1e-8);

const cameraScene = new CubeScene();
cameraScene.loadScenario('collision');
for (const view of Object.keys(views)) {
  const camera = createCamera(view);
  for (const cube of cameraScene.cubes) {
    const pixel = camera.project(cube.center);
    assert.equal(camera.pick(pixel, cameraScene.cubes), cube, `${view} must pick projected cube`);
  }
}
console.log('TEST_DETERMINISTIC_3D_SCENARIOS_OK');

// A returning grip follows the visual blend, but neither translation nor
// rotation during that blend can transfer momentum to the preview.
const recovery = new CubeScene();
const held = recovery.spawn(), neighbour = recovery.spawn();
const handAt = (x, closed, reacquiring = false) => ({
  label: 'Left', center: [x, 0, -0.42], closed, reacquiring, quat: turn([0, x * 4, 0]),
});
recovery.update([handAt(-0.16, true)], 0);
recovery.update([handAt(-0.12, true)], 0.03);
recovery.update([handAt(0.02, true, true)], 0.05);
assert.equal(held.heldBy, 'Left');
close(held.center[0], 0.02);
recovery.update([handAt(0.13, true, true)], 0.07);
assert.deepEqual(neighbour.velocity, [0, 0, 0], 'The returning grip cannot bat a neighbour');
recovery.update([handAt(0.13, true)], 0.09);
recovery.update([handAt(0.13, true)], 0.11);
recovery.update([handAt(0.12, true)], 0.13);
assert.deepEqual(neighbour.velocity, [0, 0, 0], 'A blocked grip cannot fire a delayed impulse at rest or while backing off');
recovery.update([handAt(0.124, true)], 0.15);
close(neighbour.velocity[0], 0.2); // 4 mm of genuine movement in 20 ms.
recovery.update([handAt(0.124, false)], 0.17);
assert.equal(held.heldBy, null);
assert.deepEqual(held.velocity, [0, 0, 0]);
assert.deepEqual(held.spin, [0, 0, 0]);

recovery.loadScenario('free');
const target = recovery.cubes[0];
recovery.update([handAt(-0.28, false)], 1);
recovery.update([handAt(-0.17, false, true)], 1.05);
assert.deepEqual(target.velocity, [0, 0, 0], 'No open-palm swipe during catch-up');
recovery.update([handAt(-0.16, true, true)], 1.08);
recovery.update([handAt(-0.16, true)], 1.10);
assert.equal(target.heldBy, null, 'A returning fist cannot pick up another cube in transit');
recovery.update([handAt(-0.16, false)], 1.12);
recovery.update([handAt(-0.16, true)], 1.14);
assert.equal(target.heldBy, 'Left', 'A fresh grasp remains usable');
recovery.update([handAt(-0.12, true)], 1.16);
recovery.update([handAt(-0.12, false, true)], 1.18);
assert.deepEqual(target.velocity, [0, 0, 0], 'A release during catch-up ignores stale throw history');
console.log('TEST_SCENE_REACQUISITION_OK');

// Exercise the playback controls with no live detector or browser clock.
const control = () => ({
  addEventListener(name, fn) { this[name] = fn; },
  setAttribute(name, value) { this[name] = value; },
});
const controls = Object.fromEntries(['sceneTools', 'sceneView', 'sceneScenario', 'sceneRestart',
  'scenePause', 'sceneStep', 'sceneSlow', 'addCube', 'clearCubes', 'sceneHint'].map(id => [id, control()]));
let pending = null, time = 0;
const timer = mock.method(performance, 'now', () => time);
const playground = initPlayground({
  document: {
    getElementById: id => controls[id],
    defaultView: {
      requestAnimationFrame(fn) { assert.equal(pending, null); pending = fn; return 1; },
      cancelAnimationFrame() { pending = null; },
    },
  },
  canvas: { ...control(), classList: { toggle() {} }, style: {} },
  write(el, key) { el.key = key; },
  redraw() { playground.painted(); },
});
playground.sync(true, true);
controls.sceneScenario.value = 'throw';
controls.sceneScenario.change();
assert.ok(pending && controls.sceneStep.disabled);
const start = [...playground.cubes[0].center];
controls.scenePause.click();
assert.equal(pending, null);
assert.equal(controls.scenePause.key, 'sceneResume');
assert.equal(controls.sceneStep.disabled, false);
time += 1000;
playground.setDefaultView('top');
const [x, y, z] = start;
const observation = { hand: { label: 'Left', gripClicked: true }, smoothPos: [x, y + 1.15, z] };
playground.update([observation], false);
assert.equal(playground.cubes[0].heldBy, null);
assert.deepEqual(playground.cubes[0].center, start);
controls.sceneStep.click();
const singleStep = [...playground.cubes[0].center];
close(singleStep[0], x + 1.05 / 30);
assert.equal(pending, null);
controls.sceneRestart.click();
assert.deepEqual(playground.cubes[0].center, start);
assert.equal(playground.view, 'top');
assert.equal(pending, null);
controls.sceneSlow.click();
assert.equal(controls.sceneSlow['aria-pressed'], 'true');
controls.scenePause.click();
assert.ok(pending && controls.sceneStep.disabled);
for (let i = 0; i < 4; i++) {
  time += 34;
  const frame = pending;
  pending = null;
  frame();
}
assert.deepEqual(playground.cubes[0].center, singleStep, 'Quarter speed advances one step in ~133 ms');
controls.sceneRestart.click();
playground.update([observation], false);
assert.equal(playground.cubes[0].heldBy, null, 'Closing a fist during pause cannot pick up a cube on resume');
playground.update([{ ...observation, hand: { label: 'Left', gripClicked: false } }], false);
playground.update([observation], false);
assert.equal(playground.cubes[0].heldBy, 'Left', 'Open and close again to pick up the cube');
controls.sceneRestart.click();
playground.update([{ ...observation, reacquiring: true }], false);
assert.equal(playground.cubes[0].heldBy, null, 'Forward reacquisition state to the physics scene');
controls.scenePause.click();
for (let i = 0; i < 60 && !controls.sceneStep.disabled; i++) controls.sceneStep.click();
assert.ok(controls.sceneStep.disabled, 'No further steps once settled');
controls.clearCubes.click();
assert.equal(pending, null);
assert.equal(playground.cubes.length, 0);
timer.mock.restore();
console.log('TEST_SCENE_PREVIEW_PLAYBACK_OK');
