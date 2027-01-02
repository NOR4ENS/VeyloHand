import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { CubeScene, FLOOR_Y, MAX_CUBES } from '../src/renderer/cubeScene.mjs';
import { cubeShape, IDENTITY, multiply, relative, rotationVector, turn } from '../src/renderer/cubeRotation.mjs';
import { createCamera, canvasPixel, views } from '../src/renderer/poseCamera.mjs';
import { initPlayground } from '../src/renderer/playground.mjs';
import { createTrackers, markMissing } from '../src/shared/trackingFrame.mjs';
import { evaluateHandGestures, quatApply } from '../src/shared/handMath.mjs';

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
closeTo(b.center, [0.55, FLOOR_Y + b.size / 2, -0.90]);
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

// Exercise the real fixed-step solver with a deterministic clock, without a camera.
const settle = world => {
  for (let i = 0; i < 180 && world.moving; i++) world.step(1 / 60);
  assert.equal(world.moving, false, 'The scene must sleep once all cubes are at rest');
};
const floor = FLOOR_Y + a.size / 2;
const fall = new CubeScene(), falling = fall.spawn();
fall.step(0.1);
assert.ok(falling.center[1] < 0 && falling.center[1] > floor && falling.velocity[1] < 0);
fall.step(0.1);
assert.ok(falling.velocity[1] > 0, 'The first impact bounces');
settle(fall);
closeTo(falling.center, [-0.16, floor, -0.42]);
closeTo(falling.velocity, [0, 0, 0]);
for (let i = 1; i < MAX_CUBES; i++) {
  const next = fall.spawn();
  settle(fall);
  assert.equal(next.center[1], floor, 'Sequential additions land side by side');
}

const throws = new CubeScene(), tossed = throws.spawn();
throws.beginDrag(tossed, 0);
// Choose a speed that reaches zero exactly four physics steps after release.
throws.moveDrag([-0.16, 4 * (9.81 / 120) * 0.05, -0.42], 0.05);
throws.endDrag(true, 0.05);
throws.step(4 / 120);
assert.ok(throws.moving, 'Do not sleep at the top of an arc');
settle(throws);
assert.equal(tossed.center[1], floor);
throws.update([left([-0.16, 0, -0.42])], 1);
assert.ok(tossed.near, 'A grounded cube can be reached from the calibrated palm height');
throws.update([left([-0.16, 0, -0.42], true)], 1.02);
throws.update([left([-0.10, 0.12, -0.42], true)], 1.08);
throws.step(0.1);
closeTo(tossed.center, [-0.10, floor + 0.12, -0.42]);
throws.update([left([-0.10, 0.12, -0.42])], 1.10);
closeTo(tossed.velocity, [0.75, 1.5, 0]);
throws.step(0.05);
assert.ok(tossed.center[0] > -0.10 && tossed.center[1] > floor + 0.12);
settle(throws);
throws.update([left(tossed.center, true)], 2);
throws.update([left([0, 0.2, -0.42], true)], 2.04);
throws.update([], 2.05);
closeTo(tossed.velocity, [0, 0, 0]); // Missing frames must release without flinging.
settle(throws);
assert.equal(tossed.center[1], floor);

const bump = new CubeScene(), push = bump.spawn(), block = bump.spawn();
settle(bump);
bump.beginDrag(push, 0);
bump.moveDrag([0.5, floor, -0.42], 0.05);
assert.ok(Math.abs(block.center[0] - push.center[0] - block.size) < 1e-9, 'No tunneling on a fast drag');
assert.ok(block.velocity[0] > 0, 'Dragging into a free cube transfers momentum');
bump.endDrag(true, 0.3);
closeTo(push.velocity, [0, 0, 0]); // Pausing before release places the cube.
settle(bump);
assert.ok(block.center[0] > 0.16 && block.center[0] <= 0.55);

const slide = new CubeScene(), striker = slide.spawn(), struck = slide.spawn();
settle(slide);
slide.beginDrag(striker, 0);
slide.moveDrag([-0.05, floor, -0.42], 0.05);
slide.endDrag(true, 0.05);
slide.step(0.08);
assert.ok(struck.velocity[0] > striker.velocity[0] && struck.center[0] - striker.center[0] >= struck.size);
settle(slide);
const [bx, by, bz] = struck.center;
slide.update([right([bx + 0.12, by, bz])], 1);
slide.update([right([bx + 0.04, by, bz])], 1.05);
assert.ok(struck.velocity[0] < 0 && !struck.heldBy, 'A fast open hand bats a cube without grabbing it');
settle(slide);

// At 15 fps a swipe can cross the entire contact zone between detector frames.
const swipe = new CubeScene(), target = swipe.spawn();
settle(swipe);
const [tx, ty, tz] = target.center;
const swipeAt = (height, time) => {
  swipe.update([left([tx - 0.1, height, tz])], time);
  swipe.update([left([tx + 0.1, height, tz])], time + 1 / 15);
};
swipeAt(ty + 0.2, 1);
assert.equal(swipe.moving, false, 'A swipe above the cube must miss');
swipeAt(ty + 0.04, 2);
assert.ok(swipe.moving && target.velocity[0] > 0, 'An open palm must not pass through a cube between frames');
settle(swipe);

const stack = new CubeScene();
const tower = [stack.spawn(), stack.spawn(), stack.spawn()];
settle(stack);
// Place the oldest cube on top to catch solvers that depend on insertion order.
const [cap, middle, foot] = tower;
const [sx, , sz] = foot.center;
for (const piece of [middle, cap]) {
  stack.beginDrag(piece);
  stack.moveDrag([sx, 0.24, sz]);
  stack.endDrag();
  settle(stack);
}
for (let i = 0; i < 3; i++) closeTo(tower[i].center, [sx, floor + (2 - i) * foot.size, sz]);
stack.beginDrag(foot);
stack.moveDrag([0.35, floor, sz]);
stack.endDrag();
settle(stack);
closeTo(middle.center, [sx, floor, sz]);
closeTo(cap.center, [sx, floor + foot.size, sz]);
console.log('TEST_CUBE_GRAVITY_THROWS_CONTACTS_AND_STACKS_OK');

// Grip at a non-neutral wrist angle. Rotate the controller about each world
// axis in sequence, including a sign change of the same unit quaternion.
const twists = new CubeScene(), item = twists.spawn();
const fist = (quat, center = item.center) => ({ ...left(center, true), quat });
let wrist = turn([0.6, 0.25, -1]), expected = IDENTITY;
twists.update([{ ...fist(wrist), heldPose: true }], 0);
assert.equal(item.heldBy, null, 'A frozen hand cannot acquire a new cube');
twists.update([fist(wrist)], 0.01);
closeTo(item.quat, IDENTITY);
for (const [i, axis] of [[0.36, 0, 0], [0, -0.81, 0], [0, 0, 0.44]].entries()) {
  wrist = multiply(turn(axis), wrist);
  expected = multiply(turn(axis), expected);
  twists.update([fist(wrist)], 0.04 + i * 0.02);
  closeTo(item.quat, expected);
  closeTo(cubeShape(item).axes[i], quatApply(expected, [0,1,2].map(j => Number(i === j))));
}
twists.update([fist(wrist.map(v => -v), [0, 0.06, -0.42])], 0.10);
closeTo(rotationVector(relative(item.quat, expected)), [0, 0, 0]);
const ghost = { ...fist(IDENTITY, [0.4, -0.18, -0.35]), heldPose: true };
twists.update([ghost], 0.11);
twists.step(0.01);
assert.equal(item.heldBy, 'Left');
closeTo(item.center, [0, 0.06, -0.42]);
closeTo(rotationVector(relative(item.quat, expected)), [0, 0, 0]);
twists.update([fist(wrist, [0.25, 0.1, -0.7])], 0.12);
twists.update([left(item.center)], 0.13);
closeTo(item.velocity, [0, 0, 0]);
closeTo(item.spin, [0, 0, 0]);
twists.update([fist(wrist)], 0.14);
twists.update([fist(IDENTITY, [0.15, 0.14, -0.62])], 0.18);
twists.update([ghost], 0.19);
twists.update([left(item.center)], 0.2);
assert.equal(item.heldBy, null);
closeTo(item.velocity, [0, 0, 0]);
closeTo(item.spin, [0, 0, 0]);
twists.update([fist(IDENTITY)], 1);
twists.update([fist(turn([0.24, -0.5, 0.28]), [0.23, 0.15, -0.6])], 1.06);
twists.update([left(item.center)], 1.08);
const released = item.quat;
twists.step(1/60);
assert.ok(Math.hypot(...rotationVector(relative(item.quat, released))) > 0.02);
settle(twists);
closeTo(item.spin, [0, 0, 0]);
assert.ok(Math.abs(item.center[1] - floor) < 1e-8, 'A tumbling cube settles on its face');

const spinOnly = new CubeScene(), spinner = spinOnly.spawn();
const steady = left(spinner.center, true);
spinOnly.update([{ ...steady, quat: IDENTITY }], 0);
spinOnly.update([{ ...steady, quat: turn([0, 0.4, 0]) }], 0.06);
spinOnly.update([left(spinner.center)], 0.08);
closeTo(spinner.velocity, [0, 0, 0]);
closeTo(spinner.spin, [0, 5, 0]);
spinOnly.step(1 / 60);
closeTo(rotationVector(spinner.quat), [0, 0.4 + 5 / 60, 0]);
settle(spinOnly);
closeTo(spinner.spin, [0, 0, 0]);

// A tilted cube has a larger footprint. The vertex and the floor meet, and
// dragging through another cube stops at its actual surface.
const rotating = new CubeScene(), diamond = rotating.spawn(), stopper = rotating.spawn();
settle(rotating);
rotating.beginDrag(diamond);
rotating.rotateDrag([0, 0, Math.PI / 4]);
const radius = diamond.size / 2;
closeTo(diamond.center, [-0.16, FLOOR_Y + radius * Math.SQRT2, -0.42]);
rotating.moveDrag([0.5, floor, -0.42]);
closeTo(diamond.center, [0.16 - radius * (1 + Math.SQRT2), FLOOR_Y + radius * Math.SQRT2, -0.42]);
rotating.endDrag();
settle(rotating);
assert.ok(stopper.center[0] > 0.16);
console.log('TEST_CUBE_ROTATION_AND_OFFSCREEN_GRIP_OK');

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
const diagonal = { ...low, quat: turn([0, Math.PI/4, 0]) };
const tip = top.project([0.07, 0, -0.49]), emptyCorner = top.project([0.05, 0, -0.44]);
assert.equal(top.pick(tip, [low]), null);
assert.equal(top.pick(tip, [diagonal]), diagonal);
assert.equal(top.pick(emptyCorner, [low]), low);
assert.equal(top.pick(emptyCorner, [diagonal]), null);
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
assert.ok(camera.depth(cube.center) > camera.depth(initial), 'Wheel down brings a cube closer');
const scrolled = [...cube.center];
canvas.pointermove(pointer(origin));
closeTo(cube.center, scrolled);
canvas.pointercancel(pointer(origin));
assert.equal(canvas.capture, null);
assert.equal(cube.heldBy, null);
canvas.pointermove(pointer(origin));
assert.equal(canvas.style.cursor, 'move');
canvas.wheel({ ...pointer(origin), deltaY: -1, deltaMode: 1 });
closeTo(cube.center, initial);
canvas.wheel({ ...pointer(origin), deltaY: 1, deltaMode: 1 });
closeTo(cube.center, scrolled);
canvas.pointerdown({ ...pointer(origin), button: 2 });
let prev = cube.quat;
const rotateMouse = (pixel, axis, amount, shiftKey = false) => {
  canvas.pointermove({ ...pointer(pixel), shiftKey });
  closeTo(rotationVector(relative(cube.quat, prev)), axis.map(n => n * amount));
  prev = cube.quat;
};
const [ox, oy] = origin;
rotateMouse([ox + 40, oy], camera.up, 0.48);
rotateMouse([ox + 40, oy + 30], camera.right, 0.36);
rotateMouse([ox + 60, oy + 30], camera.toward, -0.24, true);
canvas.pointerup(pointer(origin));
closeTo(cube.center, scrolled);
closeTo(cube.velocity, [0, 0, 0]);
assert.equal(playground.view, 'back');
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
  playground.update([{ hand, heldPose: true, smoothPos: [0, 0, 0] }], attached);
  assert.equal(cube.heldBy, 'Left');
  closeTo(cube.center, [x, y, z]);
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

// Drive the renderer clock with the camera off. Only one frame should ever
// be pending and the loop must stop when the scene is hidden, cleared or idle.
let clock = 0, pending = null, paints = 0;
const timer = mock.method(performance, 'now', () => clock);
const doc = {
  ...control(), getElementById: key => controls[key],
  defaultView: {
    requestAnimationFrame(fn) { assert.equal(pending, null); pending = fn; return 1; },
    cancelAnimationFrame(id) { assert.equal(id, 1); pending = null; },
  },
};
const offline = initPlayground({ document: doc, canvas, write() {}, redraw() {
  paints++;
  offline.painted();
} });
const advance = n => {
  for (let i = 0; i < n; i++) {
    clock += 16;
    const fn = pending;
    pending = null;
    fn?.();
  }
};
offline.sync(true, false);
offline.setDefaultView('mirror');
controls.addCube.click();
const mirror = createCamera('mirror'), offlineCube = offline.cubes[0];
advance(4);
const paused = [...offlineCube.center];
doc.hidden = true;
doc.visibilitychange();
assert.equal(pending, null);
advance(30);
closeTo(offlineCube.center, paused);
doc.hidden = false;
doc.visibilitychange();
advance(40);
assert.equal(pending, null);
assert.equal(offlineCube.center[1], floor);
assert.ok(paints > 2 && paints <= 24, 'No unbounded repaints');
const [px, py] = mirror.project(offlineCube.center);
// With a reflected camera, a drag to the right must still move the front
// face to the right, and Shift + right-drag must still roll clockwise.
canvas.pointerdown({ ...pointer([px, py]), button: 2 });
canvas.pointermove(pointer([px + 20, py]));
closeTo(rotationVector(offlineCube.quat), mirror.up.map(n => -0.24 * n));
const mirroredTurn = offlineCube.quat;
canvas.pointermove({ ...pointer([px + 40, py]), shiftKey: true });
closeTo(rotationVector(relative(offlineCube.quat, mirroredTurn)), mirror.toward.map(n => 0.24 * n));
canvas.pointerup(pointer([px + 40, py]));
advance(30);
assert.equal(pending, null);
closeTo(mirror.project(offlineCube.center), [px, py]);
canvas.pointerdown(pointer([px, py]));
advance(2);
canvas.pointermove(pointer([px + 85, py - 120]));
closeTo(mirror.project(offlineCube.center), [px + 85, py - 120]);
canvas.pointerup(pointer([px + 85, py - 120]));
assert.ok(offlineCube.velocity[0] > 0 && offlineCube.velocity[1] > 0);
advance(60);
assert.equal(offlineCube.center[1], floor);
assert.equal(pending, null);
controls.addCube.click();
controls.clearCubes.click();
assert.equal(pending, null);
timer.mock.restore();
console.log('TEST_OFFLINE_PHYSICS_AND_MIRROR_DRAG_OK');
