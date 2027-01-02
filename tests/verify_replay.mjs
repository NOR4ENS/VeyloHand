import assert from 'node:assert/strict';
import { initReplay, ReplayTracking, videoTime } from '../src/renderer/replay.mjs';
import { createTrackers, trackHands } from '../src/shared/trackingFrame.mjs';
import { previewBones } from '../src/renderer/poseView.mjs';
import { defaultCenter } from '../src/shared/cameraPose.mjs';

assert.equal(videoTime(1.85), '0:01.85');
assert.equal(videoTime(59.999), '1:00.00');
assert.equal(videoTime(600), '10:00.00');
const aspect = 9 / 16;
const settings = Object.freeze({
  cameraOnHmd: false, lensMode: 'normal', controlMode: 'hands', smoothLevel: 'med',
  centerCamX: 0, centerCamY: 0, refDistM: 0.6, cameraTiltDeg: 0,
  rollLeft: 0, rollRight: 0, flipPalm: false, swapHands: false, gesturesEnabled: true,
});

function sample(distance, scale = 1) {
  const points = Array.from({ length: 21 }, () => [0, 0, 0]);
  points[0] = [0, 0.06, 0];
  points[5] = [0.03, -0.02, 0];
  points[9] = [0, -0.02, 0];
  points[13] = points[17] = [-0.03, -0.02, 0];
  return {
    landmarks: [points.map(([x, y]) => ({
      x: 0.5 + 0.85 * (x - 0.13) / distance, y: 0.5 + 0.85 * y / (aspect * distance), z: 0,
    }))],
    worldLandmarks: [points.map(([x, y, z]) => ({ x: x * scale, y: y * scale, z }))],
    handednesses: [[{ categoryName: 'Right', score: 0.98 }]],
  };
}

for (const attach of [false, true]) {
  const review = new ReplayTracking(settings, attach);
  assert.equal(review.center(), false);
  const live = createTrackers();
  for (let frame = 0; frame <= 60; frame++) {
    const result = sample(0.6 - frame * 0.003);
    const [a] = trackHands(result, live, settings, frame / 30, aspect, attach);
    const [b] = review.process(result, frame / 30, aspect);
    assert.deepEqual(b.hand.lastPos, a.hand.lastPos);
    assert.deepEqual(b.hand.lastQuat, a.hand.lastQuat);
    assert.deepEqual(b.hand.lastCurls, a.hand.lastCurls);
    assert.ok(!b.hand.activeInVr);
  }
  assert.ok(review.hands[0].hand.reachCm > 60);
  assert.equal(review.center(), true);
  assert.equal(settings.refDistM, 0.6, 'Do not overwrite camera calibration');
  assert.ok(Math.abs(review.settings.refDistM - 0.43) < 0.02);
  const [recentered] = review.process(sample(0.43), 2, aspect);
  assert.ok(Math.abs(recentered.hand.reachCm - 42) <= 1);
  assert.ok(Math.abs(previewBones(recentered.hand, 'hands').center[0]) < 1e-6);
  const [rewound] = review.process(sample(0.6), 0, aspect);
  assert.ok(rewound.hand.reachCm < 25, 'No position from the future may bleed into the rewound frame');
  const hand = rewound.hand;
  hand.triggerClicked = true;
  assert.equal(review.process({ landmarks: [] }, 0.04, aspect).length, 0);
  assert.equal(hand.triggerClicked, false);
  assert.equal(review.center(), false);
  assert.equal(hand.samples.length, 0);
  review.reset();
  assert.equal(review.hands.length, 0);
  assert.notEqual(review.trackers.Right, hand);
}

// A continuous recording shows a lost grip in the VR preview only. A seek
// starts with fresh hands even if the last frame before it had a closed fist.
{
  const replay = new ReplayTracking(settings, false);
  assert.deepEqual(replay.poses, []);
  replay.process(sample(0.60), 0, aspect);
  const [{ hand }] = replay.process(sample(0.60), 0.04, aspect);
  assert.ok(hand.gripClicked);
  for (let i = 2; i < 60; i++) {
    assert.deepEqual(replay.process({ landmarks: [] }, i / 25, aspect), []);
    assert.deepEqual(replay.poses, [hand]);
    assert.equal(replay.center(), false);
  }
  replay.process({ landmarks: [] }, 0, aspect);
  assert.deepEqual(replay.poses, []);
}

// Synthetic hand model shrinks by 15% while the projected image stays fixed.
const plain = new ReplayTracking(settings, true);
const [initial] = plain.process(sample(0.6), 0, aspect);
const spanRight = initial.hand.samples[0].palmSpan;
const corrected = new ReplayTracking({ ...settings, spanRight }, true);
const [drift] = plain.process(sample(0.6, 0.85), 1, aspect);
const [still] = corrected.process(sample(0.6, 0.85), 1, aspect);
assert.ok(drift.hand.reachCm >= 52);
assert.ok(Math.abs(still.hand.reachCm - 42) <= 2);
const [move] = corrected.process(sample(0.4), 2, aspect);
assert.equal(move.hand.reachCm, 65);
console.log('TEST_REPLAY_ISOLATION_SEEK_AND_DEPTH_OK');

// Compare the very same hand in alternate camera positions without persisting a profile.
const profile = Object.freeze({ ...settings, mirrorFrame: true, spanRight, spanLeft: 0.17 });
const trial = new ReplayTracking(profile, true);
const read = d => trial.process(sample(d), 2, aspect)[0].hand;
const deskPose = read(0.4);
assert.equal(deskPose.reachCm, 65);
trial.adjust('rollRight', 90);
const rolled = read(0.4);
assert.deepEqual(rolled.reachCm, deskPose.reachCm);
assert.notDeepEqual(rolled.lastQuat, deskPose.lastQuat);
trial.adjust('swapHands', true);
assert.equal(read(0.4).label, 'Left');
assert.equal(trial.settings.spanLeft, spanRight);
trial.adjust('cameraOnHmd', true);
assert.equal(trial.settings.mirrorFrame, false);
assert.ok(read(0.4).reachCm < read(0.6).reachCm);
trial.adjust('lensMode', 'wide');
assert.equal(trial.settings.refDistM, defaultCenter('wide').refDistM);
trial.adjust('controlMode', 'wand');
assert.ok(previewBones(read(0.4), 'wand').ray);
trial.restore();
assert.deepEqual(trial.settings, profile);
assert.deepEqual(read(0.4).lastPos, deskPose.lastPos);
console.log('TEST_REPLAY_VIDEO_ONLY_SETTINGS_OK');

// Drive the real player and worker protocol with a delayed decoder and detector.
// Chromium can deliver the first dialog's close event after the next showModal.
const noop = () => {};
const drawn = [];
const points = [];
const captions = [];
const strokes = new Set();
const ctx = new Proxy({ createRadialGradient: () => ({ addColorStop: noop }),
    arc(x, y) { points.push([x, y]); },
    fillText(value) { captions.push(value); },
    stroke() { strokes.add(this.strokeStyle); },
    drawImage(source) { drawn.push(source); } },
  { get: (obj, key) => obj[key] ?? noop });
const controls = new Map();
const el = id => {
  if (!controls.has(id)) controls.set(id, {
    classList: { remove: noop, add: noop, toggle(name, state) { this[name] = state; } },
    getContext: () => ctx, setAttribute: noop, focus: noop,
    style: { setProperty(name, value) { this[name] = value; } },
    replaceChildren(...options) { this.options = options; },
  });
  return controls.get(id);
};
const dialog = el('replayDialog');
dialog.showModal = () => { dialog.open = true; };
dialog.close = () => {
  dialog.onbeforetoggle?.({ newState: 'closed' });
  dialog.open = false;
};
const play = el('replayPlay'), seek = el('replaySeek'), center = el('replayCenter');
const file = el('videoFile'), status = el('replayStatus'), view = el('clipView');
let worker, video;
const document = {
  getElementById: el,
  createElement(tag) {
    if (tag === 'option') return {};
    assert.equal(tag, 'video');
    video = {
      paused: true, currentTime: 0, duration: 10, videoWidth: 1280, videoHeight: 720, readyState: 4,
      play() { this.paused = false; this.onplay?.(); return Promise.resolve(); },
      pause() { this.paused = true; this.onpause?.(); },
      requestVideoFrameCallback(cb) { this.next = cb; return 1; },
      cancelVideoFrameCallback() { this.next = null; },
      removeAttribute(name) { delete this[name]; }, load: noop,
    };
    return video;
  },
};
const tick = () => new Promise(resolve => setImmediate(resolve));
globalThis.OffscreenCanvas = class {
  getContext() { return ctx; }
  transferToImageBitmap() { return {}; }
};
globalThis.Worker = class {
  constructor() { worker = this; this.requests = []; }
  postMessage(message) {
    if (message.init) queueMicrotask(() => this.onmessage({ data: { value: 'GPU' } }));
    else this.requests.push(message);
  }
  terminate() { this.terminated = true; }
  async finish(value = sample(0.6)) {
    this.onmessage({ data: { value } });
    await tick();
  }
};
initReplay({
  document, begin: () => ({ settings: { ...settings, rollLeft: -71 }, attachToHmd: false,
    colors: { rightHand: '#abcdef', leftHand: '#eabcdf' } }),
  t: key => key, write: (control, key) => { control.key = key; }, drawHandOverlay: noop,
});
function checkReadouts(left, right) {
  for (const [id, expected] of [['clipLeftHand', left], ['clipRightHand', right]]) {
    assert.equal(el(id).classList['is-visible'], expected, id);
    assert.equal(el(id).title, expected ? 'handTracked' : 'handNotTracked', id);
  }
}
async function openClip() {
  file.files = [new Blob(['clip'])];
  file.onchange();
  assert.equal(dialog.open, true);
  assert.equal(play.disabled, true);
  assert.equal(center.disabled, true);
  assert.equal(view.disabled, true);
  assert.equal(el('clipInvertWrist').disabled, true);
  assert.equal(view.value, 'mirror');
  assert.equal(el('clipHandStyle').value, 'realistic');
  assert.equal(el('clipInvertDepth').checked, false);
  assert.equal(el('clipLeftHand').style['--marker'], '#eabcdf');
  assert.equal(el('clipRightHand').style['--marker'], '#abcdef');
  checkReadouts(false, false);
  assert.equal(seek.value, '0');
  video.onloadeddata();
  await tick();
}
try {
  await openClip();
  await worker.finish();
  assert.equal(video.paused, false);
  assert.equal(center.disabled, false);
  video.currentTime = 1.2;
  video.next(0, { mediaTime: 1.2 });
  const tilted = sample(0.5);
  tilted.worldLandmarks[0][0].z = 0.045;
  await worker.finish(tilted);
  video.currentTime = 1.5;
  video.next(0, { mediaTime: 1.5 });
  play.onclick();
  assert.equal(video.currentTime, 1.2);
  video.onseeked();
  await worker.finish({ landmarks: [] });
  assert.equal(seek.value, '1.2', 'An in-flight frame must not move a paused video');
  assert.equal(center.disabled, false);
  assert.equal(view.disabled, false);
  checkReadouts(false, true);
  const redraw = angle => {
    points.length = 0;
    strokes.clear();
    view.value = angle;
    view.onchange();
    assert.ok(points.length, 'Redraw immediately on the paused frame');
    assert.ok(strokes.has(el('clipRightHand').style['--marker']));
    assert.ok(!strokes.has(el('clipLeftHand').style['--marker']));
    checkReadouts(false, true);
    assert.deepEqual(captions, [], 'No hand initials, distances or arrow captions');
    return points.slice();
  };
  const requests = worker.requests.length, images = drawn.length;
  const originalPose = redraw('back');
  el('clipHandStyle').value = 'skeleton';
  el('clipHandStyle').onchange();
  assert.equal(el('clipHandStyle').value, 'skeleton');
  assert.equal(el('clipHandStyle').hidden, false);
  assert.notDeepEqual(redraw('mirror'), originalPose);
  for (const angle of ['front', 'left', 'right', 'top']) {
    assert.notDeepEqual(redraw(angle), originalPose, angle);
  }
  assert.deepEqual(redraw('back'), originalPose);
  redraw('left');
  assert.equal(worker.requests.length, requests);
  assert.equal(drawn.length, images, 'Changing the angle only redraws the 3D preview');
  assert.equal(video.paused, true);
  assert.equal(video.currentTime, 1.2);
  assert.equal(seek.value, '1.2');
  const beforeWrist = redraw('left');
  assert.equal(el('clipInvertWrist').checked, true);
  assert.equal(el('clipInvertWrist').disabled, false);
  el('clipInvertWrist').checked = false;
  el('clipInvertWrist').onchange();
  assert.equal(el('clipInvertWrist').checked, false);
  assert.equal(settings.invertWrist, undefined);
  assert.equal(el('clipInvertDepth').checked, false);
  const beforeDepth = redraw('left');
  assert.notDeepEqual(beforeDepth, beforeWrist, 'Redraw the paused wrist without waiting for another frame');
  el('clipInvertDepth').checked = true;
  el('clipInvertDepth').onchange();
  assert.equal(el('clipInvertDepth').checked, true);
  assert.notDeepEqual(redraw('left'), beforeDepth);
  assert.equal(video.currentTime, 1.2);
  assert.equal(worker.requests.length, requests);
  assert.equal(el('clipHandStyle').value, 'skeleton');
  assert.equal(settings.invertDepth, undefined);
  strokes.clear();
  el('clipSwap').checked = true;
  el('clipSwap').onchange();
  checkReadouts(true, false);
  assert.ok(strokes.has(el('clipLeftHand').style['--marker']));
  assert.ok(!strokes.has(el('clipRightHand').style['--marker']));
  el('clipSwap').checked = false;
  el('clipSwap').onchange();
  checkReadouts(false, true);
  play.onclick();
  video.currentTime = 1.23;
  video.next(0, { mediaTime: 1.23 });
  assert.equal(worker.requests.at(-1).discontinuity, true, 'Forget the dropped future frame');
  await worker.finish();
  video.currentTime = 1.26;
  video.next(0, { mediaTime: 1.26 });
  assert.equal(worker.requests.at(-1).discontinuity, false, 'Keep tracking during continuous playback');
  await worker.finish();
  play.onclick();
  seek.value = '1.2';
  seek.oninput();
  video.onseeked();
  await worker.finish();
  center.onclick();
  assert.equal(status.key, 'replayCentered');
  assert.ok(el('clipRollLeft').options.some(o => o.value === '-71'));
  el('clipRollLeft').value = '90';
  el('clipRollLeft').onchange();
  assert.equal(el('clipRollLeft').value, '90');
  el('clipMode').value = 'wand';
  el('clipMode').onchange();
  assert.equal(el('clipRollLeft').disabled, true);
  assert.equal(el('clipHandStyle').hidden, true);
  el('clipMount').value = 'hmd';
  el('clipMount').onchange();
  assert.equal(el('clipInvertWrist').checked, false);
  assert.equal(status.key, 'clipRecenter');
  const reads = drawn.filter(s => s === video).length;
  el('clipMirrored').checked = true;
  el('clipMirrored').onchange();
  assert.equal(worker.requests.at(-1).discontinuity, true);
  assert.ok(center.disabled && play.disabled);
  await worker.finish();
  assert.equal(seek.value, '1.2');
  assert.equal(play.disabled, false);
  assert.equal(el('clipMirrored').checked, true);
  assert.equal(view.value, 'left');
  el('clipReset').onclick();
  await worker.finish();
  assert.equal(el('clipInvertWrist').checked, true);
  assert.equal(view.value, 'mirror');
  assert.equal(el('clipHandStyle').value, 'realistic');
  assert.equal(el('clipInvertDepth').checked, false);
  checkReadouts(false, true);
  assert.equal(drawn.filter(s => s === video).length, reads, 'Compare the original displayed pixels');
  assert.equal(el('clipRollLeft').value, '-71');
  assert.equal(el('clipRollLeft').disabled, false);
  assert.equal(el('clipMirrored').checked, false);
  assert.equal(el('clipMount').value, 'desk');
  assert.equal(status.key, 'replayHint');
  el('replayForward').onclick();
  video.onseeked();
  assert.equal(worker.requests.at(-1).discontinuity, true, 'Even small manual seeks start fresh');
  assert.equal(center.disabled, true);
  await worker.finish();
  assert.equal(el('replayClock').textContent, '0:01.30 / 0:10.00');
  el('replayBack').onclick();
  video.onseeked();
  seek.value = '0.4';
  seek.oninput();
  video.onseeked();
  await worker.finish();
  assert.equal(center.disabled, true, 'Ignore completion of the superseded seek');
  await worker.finish();
  assert.equal(seek.value, '0.4');
  play.onclick();
  seek.value = '3.2';
  seek.oninput();
  video.onseeked();
  play.onclick();
  assert.equal(video.paused, true);
  await worker.finish();
  assert.equal(seek.value, '3.2');
  assert.equal(center.disabled, false, 'Pause during seeking keeps the pending pose');
  dialog.onkeydown({ key: 'ArrowLeft', target: play, preventDefault: noop });
  video.onseeked();
  await worker.finish();
  assert.equal(el('replayClock').textContent, '0:03.10 / 0:10.00');
  assert.ok(worker.requests.every(({ time }, i, all) => !i || time >= all[i - 1].time + 2));
  redraw('top');
  el('replayForward').onclick();
  video.onseeked();
  await worker.finish({ landmarks: [] });
  checkReadouts(false, false);
  assert.equal(center.disabled, true);
  assert.equal(view.value, 'top');
  el('replayForward').onclick();
  video.onseeked();
  const previous = worker, firstVideo = video;
  el('replayClose').onclick();
  assert.equal(view.onchange, null);
  assert.equal(el('clipHandStyle').onchange, null);
  assert.equal(el('clipInvertDepth').onchange, null);
  assert.equal(previous.terminated, true);
  assert.equal(firstVideo.src, undefined);
  await openClip();
  dialog.onclose?.();
  await previous.finish();
  assert.equal(status.key, 'aiLoading');
  assert.equal(center.disabled, true);
  await worker.finish();
  assert.equal(status.key, 'replayHint');
  assert.equal(video.paused, false);
  checkReadouts(false, true);
  dialog.close();
  checkReadouts(false, false);
  file.onchange();
  video.onerror();
  assert.equal(status.key, 'replayError');
  assert.equal(play.disabled, true);
  assert.equal(center.disabled, true);
} finally {
  dialog.close();
  delete globalThis.OffscreenCanvas;
  delete globalThis.Worker;
}
console.log('TEST_REPLAY_PAUSE_REOPEN_AND_STALE_FRAMES_OK');
