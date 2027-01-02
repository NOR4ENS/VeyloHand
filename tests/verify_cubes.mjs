import assert from 'node:assert/strict';
import { CubeScene, MAX_CUBES } from '../src/renderer/cubeScene.mjs';
import { createCamera, canvasPixel, views } from '../src/renderer/poseCamera.mjs';
import { initPlayground } from '../src/renderer/playground.mjs';
import { createTrackers, markMissing } from '../src/shared/trackingFrame.mjs';
import { evaluateHandGestures } from '../src/shared/handMath.mjs';

const left = (center, closed = false) => ({ label: 'Left', center, closed });
const right = (center, closed = false) => ({ label: 'Right', center, closed });
const closeTo = (actual, expected) => {
  assert.ok(actual.every((v, i) => Math.abs(v - expected[i]) < 1e-9), `${actual} vs ${expected}`);
};

const scene = new CubeScene();
const a = scene.spawn(), b = scene.spawn(), c = scene.spawn();
const start = [-0.13, 0.02, -0.40];
scene.update([left(start), right(b.center)]);
assert.deepEqual(scene.cubes.map(o => o.near), [true, true, false]);
scene.update([left(start, true), right(b.center, true)]);
assert.deepEqual(scene.cubes.map(o => o.heldBy), ['Left', 'Right', null]);
assert.equal(scene.beginDrag(a), false);
assert.ok(scene.cubes.every(o => !o.near));
closeTo(a.center, [-0.16, 0, -0.42]);
scene.update([right([0.2, -0.1, -0.7], true), left([0.05, 0.15, -0.6], true)]);
closeTo(a.center, [0.02, 0.13, -0.62]);
closeTo(b.center, [0.2, -0.1, -0.7]);
scene.update([left(a.center), right([1, -2, -3], true)]);
assert.equal(a.heldBy, null);
assert.ok(a.near);
closeTo(b.center, [0.55, -0.17, -0.90]);
scene.update([]);
assert.equal(b.heldBy, null);
assert.equal(a.near, false);
scene.update([right(b.center, true)]);
assert.equal(b.heldBy, null, 'Reacquiring a fist must not resume a lost grip');
scene.update([right(c.center)]);
scene.update([right(c.center, true)]);
assert.equal(c.heldBy, 'Right');
scene.releaseAll();
scene.update([right(c.center, true)]);
assert.equal(c.heldBy, null);
scene.update([right(c.center), left(c.center)]);
scene.update([left([c.center[0] + 0.07, ...c.center.slice(1)], true), right(c.center, true)]);
assert.equal(c.heldBy, 'Right', 'Closer hand wins regardless of input order');
scene.update([left(c.center, true)]);
assert.equal(c.heldBy, null, 'A closed hand must not steal the other hand’s cube');
scene.update([left([0, 0, -0.85])]);
assert.equal(c.near, false, 'A projected match alone is not sufficient');
scene.update([left([0, 0, -0.85], true)]);
scene.update([left(c.center, true)]);
assert.equal(c.heldBy, null, 'A grip must start near the cube');

assert.ok(scene.beginDrag(c));
assert.equal(scene.beginDrag(a), false);
assert.equal(c.heldBy, 'pointer');
scene.update([left(c.center)]);
scene.update([left(c.center, true)]);
assert.ok(scene.moveDrag([-9, 2, 1]));
closeTo(c.center, [-0.55, 0.29, -0.09]);
assert.equal(scene.moveDrag([NaN, 1, 0]), false);
closeTo(c.center, [-0.55, 0.29, -0.09]);
scene.endDrag();
scene.update([left(c.center, true)]);
assert.equal(c.heldBy, null);
assert.ok(scene.beginDrag(a));
scene.clear();
assert.equal(a.heldBy, null);
assert.ok(!scene.beginDrag(a) && !scene.moveDrag([0, 0, -0.4]));
assert.equal(scene.cubes.length, 0);

const first = scene.spawn();
assert.ok(scene.beginDrag(first));
scene.moveDrag([0.16, 0, -0.42]);
scene.endDrag();
for (let i = 1; i < MAX_CUBES; i++) assert.ok(scene.spawn());
assert.equal(scene.spawn(), null);
assert.equal(new Set(scene.cubes.map(o => o.id)).size, MAX_CUBES);
for (const cube of scene.cubes) {
  assert.match(cube.color, /^#[a-f0-9]{6}$/i);
  for (const other of scene.cubes) {
    if (other === cube) continue;
    assert.ok(cube.center.some((v, i) => Math.abs(other.center[i] - v) > cube.size));
  }
}
console.log('TEST_PREVIEW_CUBE_HANDS_AND_POINTER_OK');

// Check the same 3D scene from the player's perspective and from across the table.
const layout = new CubeScene();
for (let i = 0; i < MAX_CUBES; i++) layout.spawn();
const horizontal = (view, point) => createCamera(view).project(point)[0];
const [leftSlot, rightSlot] = layout.cubes;
assert.ok(horizontal('back', leftSlot.center) < horizontal('back', rightSlot.center));
assert.ok(horizontal('front', leftSlot.center) > horizontal('front', rightSlot.center));
assert.ok(horizontal('left', [0, 0, -0.7]) < horizontal('left', [0, 0, -0.2]));
assert.ok(horizontal('right', [0, 0, -0.7]) > horizontal('right', [0, 0, -0.2]));
assert.ok(createCamera('top').project([0, 0, -0.7])[1] < createCamera('top').project([0, 0, -0.2])[1]);
for (const view of Object.keys(views)) {
  const camera = createCamera(view);
  for (const cube of layout.cubes) {
    assert.equal(camera.pick(camera.project(cube.center), layout.cubes), cube, view + ' cube ' + cube.id);
  }
}
for (let step = 0; step <= 24; step++) {
  const camera = createCamera({ yaw: step * Math.PI / 12, pitch: step * Math.PI / 48 });
  for (const x of [-0.605, 0.605]) for (const y of [-0.225, 0.345]) for (const z of [-0.955, -0.035]) {
    const point = [x, y, z], pixel = camera.project(point);
    assert.ok(pixel[0] > 0 && pixel[0] < 1280 && pixel[1] > 0 && pixel[1] < 720);
    closeTo(camera.unproject(pixel, camera.depth(point)), point);
  }
}
const top = createCamera('top');
const low = { center: [0, 0, -0.49], size: 0.11 }, high = { center: [0, 0.2, -0.49], size: 0.11 };
assert.equal(top.pick([640, 360], [low, high]), high, 'Nearest box wins along an axis-aligned ray');
assert.equal(top.pick([640, 360], [high, low]), high);
assert.equal(top.pick([10, 20], [low, high]), null);
console.log('TEST_PREVIEW_CAMERA_AND_PICKING_OK');

// Pointer coordinates in a letterboxed and scaled canvas, with the camera off.
const control = () => ({ addEventListener(name, fn) { this[name] = fn; } });
const controls = Object.fromEntries(['sceneTools', 'sceneView', 'addCube', 'clearCubes', 'sceneHint']
  .map(key => [key, control()]));
const canvas = {
  ...control(), width: 1280, height: 720, style: {}, classList: { toggle() {} },
  getBoundingClientRect: () => ({ left: 10, top: 20, width: 640, height: 500 }),
  setPointerCapture(id) { this.capture = id; },
  hasPointerCapture(id) { return this.capture === id; },
  releasePointerCapture(id) { assert.equal(id, this.capture); this.capture = null; },
};
const pointer = ([x, y], pointerId = 1) => ({
  clientX: 10 + x / 2, clientY: 90 + y / 2, button: 0, pointerId, preventDefault() {},
});
closeTo(canvasPixel(canvas, pointer([0, 0])), [0, 0]);
const playground = initPlayground({
  document: { getElementById: key => controls[key] }, canvas, write() {}, redraw() {},
});
playground.sync(true, false);
controls.addCube.click();
const cube = playground.cubes[0], camera = createCamera('back');
const initial = [...cube.center], origin = camera.project(initial);
canvas.pointerdown(pointer([640, -30]));
assert.equal(canvas.capture, undefined, 'Letterbox is outside the scene');
canvas.pointerdown(pointer(origin));
assert.equal(cube.heldBy, 'pointer');
canvas.pointermove(pointer([670, 0], 2));
closeTo(cube.center, initial);
canvas.pointermove(pointer([670, 0]));
const boundary = [...cube.center];
canvas.pointermove(pointer([670, 0]));
closeTo(cube.center, boundary);
canvas.pointermove(pointer(origin));
closeTo(cube.center, initial);
canvas.wheel({ ...pointer(origin), deltaY: 100, deltaMode: 0 });
assert.ok(camera.depth(cube.center) < camera.depth(initial));
const scrolled = [...cube.center];
canvas.pointermove(pointer(origin));
closeTo(cube.center, scrolled);
canvas.pointercancel(pointer(origin));
assert.equal(canvas.capture, null);
assert.equal(cube.heldBy, null);
canvas.pointermove(pointer(origin));
assert.equal(canvas.style.cursor, 'move');
playground.sync(false, false);
assert.equal(canvas.style.cursor, '');
playground.sync(true, true);
canvas.pointerdown(pointer([50, 50]));
canvas.pointermove(pointer([180, 280]));
canvas.pointerup(pointer([180, 280]));
assert.equal(controls.sceneView.value, 'orbit');
closeTo(cube.center, scrolled);
controls.sceneView.value = 'back';
controls.sceneView.change();
for (const attached of [false, true]) {
  const [x, y, z] = cube.center;
  const { Left: hand } = createTrackers();
  const grip = curl => {
    evaluateHandGestures(hand, Array(5).fill(curl), 0, 0, 0, 0, 1, 'hands', 1);
    playground.update([{ hand, smoothPos: [x, y + (attached ? -0.18 : 1.15), z] }], attached);
  };
  grip(0);
  assert.ok(cube.near);
  grip(1);
  assert.equal(cube.heldBy, null);
  grip(1);
  assert.equal(cube.heldBy, 'Left');
  markMissing(hand);
  playground.update([], attached);
  assert.equal(cube.heldBy, null);
  grip(1);
  grip(1);
  assert.ok(hand.gripClicked);
  assert.equal(cube.heldBy, null, 'A returning fist must not pick the cube up again');
}
canvas.pointermove(pointer(origin));
controls.clearCubes.click();
assert.equal(canvas.style.cursor, '');
assert.equal(playground.cubes.length, 0);
assert.ok(controls.clearCubes.disabled);
console.log('TEST_PREVIEW_PLAYGROUND_INPUT_OK');
