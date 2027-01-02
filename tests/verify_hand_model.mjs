import assert from 'node:assert/strict';
import { drawHandModel } from '../src/renderer/handModel.mjs';
import { drawPoseView, previewBones } from '../src/renderer/poseView.mjs';
import { createCamera, views } from '../src/renderer/poseCamera.mjs';
import {
  HAND_B_LOCAL_LEFT_T, HAND_B_LOCAL_RIGHT_T, HAND_PALM_OFFSET_LEFT, HAND_PALM_OFFSET_RIGHT,
  mat3Mul, mat3ToQuat, quatApply,
} from '../src/shared/handMath.mjs';

// Pose the palm in world space using the actual left/right controller bases.
const base = 1.15;
const straight = { yaw: 0, pitch: 0 };
function hand(label, curl, pitch = 0, y = base) {
  const left = label === 'Left';
  const s = Math.sin(pitch), c = Math.cos(pitch);
  const basis = left ? HAND_B_LOCAL_LEFT_T : HAND_B_LOCAL_RIGHT_T;
  const lastQuat = mat3ToQuat(mat3Mul([[1,0,0], [0,c,-s], [0,s,c]], basis));
  const offset = quatApply(lastQuat, left ? HAND_PALM_OFFSET_LEFT : HAND_PALM_OFFSET_RIGHT);
  const lastPos = [0, y, -0.49].map((v,i) => v - offset[i]);
  return { label, lastQuat, lastPos, lastCurls: Array.isArray(curl) ? curl : Array(5).fill(curl) };
}

// Only stub the two canvas transfers. All depth tests and shading run in Node.
const colors = { leftHand: '#0219fd', rightHand: '#16fe09' };
let frame, allocations = 0, strokes = 0;
const noop = () => {};
const ctx = {
  save: noop, restore: noop, beginPath: noop, closePath: noop, fill: noop, fillRect: noop,
  lineTo: noop, moveTo: noop, setLineDash: noop, arc: noop, stroke() { strokes++; },
  createRadialGradient: () => ({ addColorStop: noop }),
  drawImage(canvas, sx, sy, w, h, x, y, width, height) {
    const { image, dirty } = canvas;
    // When a large hand is followed by a small one, bilinear sampling can
    // reach past the crop. Every texel around it must also be transparent.
    const right = Math.min(w + 1, image.width), bottom = Math.min(h + 1, image.height);
    assert.deepEqual(dirty, [0, 0, sx, sy, right, bottom]);
    for (let j = 0; j < bottom; j++) {
      if (w < right) assert.equal(image.data[(j*image.width + w)*4 + 3], 0, 'Stale right edge');
    }
    for (let i = 0; i < right; i++) {
      if (h < bottom) assert.equal(image.data[(h*image.width + i)*4 + 3], 0, 'Stale bottom edge');
    }
    assert.ok(w <= image.width && h <= image.height);
    assert.ok([x, y, width, height].every(Number.isFinite));
    const pixel = ([u,v]) => {
      const i = Math.round((u-x)*w/width), j = Math.round((v-y)*h/height);
      if (i < 0 || i >= w || j < 0 || j >= h) return [0,0,0,0];
      const k = 4 * (i + j*image.width);
      return Array.from(image.data.subarray(k,k+4));
    };
    frame = { width, height, pixel };
  },
};
globalThis.ImageData = class {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(4*width*height);
    allocations++;
  }
};
globalThis.OffscreenCanvas = class { getContext() { return null; } };
const open = hand('Right',0);
const render = (pose, view = straight, style = 'realistic', mode = 'hands', attached = false) => {
  frame = null;
  strokes = 0;
  drawPoseView(ctx, [pose], mode, attached, colors, noop, view, [], style);
  return frame;
};
assert.equal(render(open), null);
const fallbackStrokes = strokes;
globalThis.OffscreenCanvas = class {
  getContext() { return this; }
  putImageData(image, ...dirty) { Object.assign(this, { image, dirty }); }
};
assert.equal(render(open, straight, 'skeleton'), null);
assert.equal(strokes, fallbackStrokes, 'Unavailable buffer must fall back to the skeleton');
assert.equal(render(open, straight, 'realistic', 'wand'), null);
assert.equal(allocations, 0);

for (const label of ['Left', 'Right']) {
  const pose = hand(label,0);
  const poseBefore = structuredClone(pose);
  const { chains } = previewBones(pose,'hands');
  const camera = createCamera(straight);
  const project = ([x,y,z]) => camera.project([x,y-base,z]);
  const flat = render(pose);
  assert.ok(flat);
  assert.ok(strokes < fallbackStrokes);
  assert.deepEqual(pose,poseBefore, 'Rendering must not modify outgoing controller data');
  const [r,g,b,a] = flat.pixel(project([0,base,-0.49]));
  assert.ok(a === 255 && r > g && g > b, 'The palm must be solid and distinct from the tracking color');
  const cuff = flat.pixel(project([0,base-0.063,-0.49]));
  const marker = label === 'Left' ? colors.leftHand : colors.rightHand;
  assert.deepEqual(cuff, [...marker.slice(1).match(/../g).map(x => parseInt(x,16)),255]);
  const tips = chains.map(chain => project(chain[3]));
  for (const tip of tips) assert.equal(flat.pixel(tip)[3],255, 'Visible fingertip missing');
  for (let i = 1; i < tips.length-1; i++) {
    const gap = tips[i].map((v,j) => (v + tips[i+1][j])/2);
    assert.equal(flat.pixel(gap)[3],0, 'Adjacent extended fingers must be separate');
  }
  assert.equal(tips[0][0] > tips[4][0],label === 'Left');
  const pointing = render(hand(label,[1,0,1,1,1]));
  assert.equal(pointing.pixel(tips[1])[3],255);
  assert.equal(pointing.pixel(tips[2])[3],0);
  const fist = render(hand(label,1));
  assert.ok(fist.height < flat.height*0.72);
  assert.ok(fist.width < flat.width*0.85);
  const horizontal = render(hand(label,0,-Math.PI/2));
  assert.ok(horizontal.height < flat.height*0.3);
  assert.equal(horizontal.pixel(project([0,base,-0.49]))[3],255, 'Wrist end cannot cut a hole in the hand');
  for (const view of [...Object.keys(views), { yaw: 0.88, pitch: 0.44, mirror: true }]) {
    const angled = render(hand(label,0.4,-0.65,-0.18), view, 'realistic', 'hands', true);
    const center = createCamera(view).project([0,0,-0.49]);
    assert.equal(angled.pixel(center)[3],255);
  }
}
assert.equal(allocations,1, 'Reuse the same scratch buffer for both hands and all views');
const bad = previewBones(open,'hands');
bad.center[0] = NaN;
assert.equal(drawHandModel(ctx,bad,colors.rightHand,createCamera(straight),base),false);
console.log('TEST_HAND_MODEL_POSES_SHADING_AND_FALLBACK_OK');
