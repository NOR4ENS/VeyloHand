import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as math from '../src/shared/handMath.mjs';
import * as projection from '../src/shared/cameraPose.mjs';
import * as tracking from '../src/shared/trackingFrame.mjs';
import { CenterCapture } from '../src/shared/calibration.mjs';
import { drawPoseView } from '../src/renderer/poseView.mjs';
import { createCamera } from '../src/renderer/poseCamera.mjs';
import { initPlayground } from '../src/renderer/playground.mjs';
import * as i18n from '../src/renderer/i18n.mjs';
import * as palettes from '../src/renderer/palette.mjs';

const center = { centerCamX: 0.1, centerCamY: -0.05, cameraTiltDeg: 30, refDistM: 0.55 };
const lens = { xyGain: 1, zGain: 1 };
const pose = { camX: 0.1, camY: -0.05, distM: 0.55 };
assert.deepEqual(projection.cameraToVr(pose, center, lens, true), [0, -0.18, -0.42]);
// Tilting the desk camera corrects the palm orientation, never the reach vector.
for (const profile of Object.values(math.LENS_PRESETS)) {
  for (const attach of [false, true]) {
    for (let cameraTiltDeg = -60; cameraTiltDeg <= 60; cameraTiltDeg += 5) {
      const settings = { ...center, cameraTiltDeg };
      const pivot = projection.cameraToVr(pose, settings, profile, attach);
      for (const delta of [-0.20, -0.10, 0.10, 0.20]) {
        const reach = projection.cameraToVr({ ...pose, distM: pose.distM + delta }, settings, profile, attach);
        assert.equal(reach[0], pivot[0]);
        assert.equal(reach[1], pivot[1], 'Tilt must not move the hand vertically during reach');
        assert.ok(Math.abs(reach[2] - pivot[2] - delta * profile.zGain) < 1e-9);
        const lift = projection.cameraToVr({ ...pose, camY: pose.camY + delta }, settings, profile, attach);
        assert.equal(lift[2], pivot[2]);
        assert.ok(Math.abs(lift[1] - pivot[1] - delta * profile.xyGain) < 1e-9);
      }
    }
  }
}
console.log('TEST_REACH_INDEPENDENT_OF_TILT_OK');

// A desk reach goes forward in VR. Mirror keeps the user's X direction,
// while depth, perspective and picking behave like a camera facing them.
const mirrorView = createCamera('mirror');
const nearHand = projection.cameraToVr({ ...pose, distM: 0.35 }, center, lens, false);
const farHand = projection.cameraToVr(pose, center, lens, false);
const width = ([, , z]) => mirrorView.project([0.05, 0, z])[0] - mirrorView.project([-0.05, 0, z])[0];
assert.ok(mirrorView.depth(nearHand) > mirrorView.depth(farHand));
assert.ok(width(nearHand) > width(farHand) && width(farHand) > 0);
const target = [-0.22, -0.185, -0.66];
const pixel = mirrorView.project(target);
assert.ok(pixel[0] < 640);
assert.ok(mirrorView.unproject(pixel, mirrorView.depth(target)).every((v, i) => Math.abs(v - target[i]) < 1e-8));
assert.ok(createCamera('back').depth(nearHand) < createCamera('back').depth(farHand));
const mounted = projection.cameraToVr(pose, { ...center, cameraOnHmd: true }, lens, false);
assert.deepEqual(mounted, [0, 1.15, -0.55]);
const samples = [1, 1, 9, 1, 3].map((distM, i) => ({ ...pose, time: 1 + i / 60, distM }));
assert.equal(projection.calibratedCenter({ samples }, 1.1)[2], 1);
assert.equal(projection.calibratedCenter({ samples }, 2), null);

// Exercise the actual frame loop and event handlers without webcam, SteamVR or a real desktop.
const noop = () => {};
const events = [];
const windowEvents = {};
const key = code => windowEvents.keydown({ code, key: code.slice(-1).toLowerCase() });
const dom = new Map();
let now = 1000, stick = 0, stopped = 0, result = { landmarks: [] };
let cameraDraws = 0, poseDraws = 0;
const detectorRequests = [];
const previewText = [];
const ctx = new Proxy({
  measureText: () => ({ width: 100 }),
  fillText(text) { previewText.push(text); },
  drawImage() { cameraDraws++; },
  createRadialGradient() { poseDraws++; return { addColorStop: noop }; },
}, { get: (o, k) => o[k] ?? noop });
const element = () => ({
  dataset: {}, style: { setProperty: noop, removeProperty: noop }, setAttribute(name, value) { this[name] = value; },
  classList: { toggle(name, state) { this[name] = state; }, remove: noop, add: noop },
  selectedOptions: [{ dataset: { label: 'test camera' } }],
  addEventListener(event, fn) { this[event] = fn; }, getContext: () => ctx,
  currentTime: 0, readyState: 4, play: async () => {}, requestVideoFrameCallback: () => 1,
  cancelVideoFrameCallback: noop, appendChild: noop,
});
const document = {
  documentElement: element(),
  getElementById(id) { if (!dom.has(id)) dom.set(id, element()); return dom.get(id); },
  createElement: element, querySelector: () => null, addEventListener: noop,
  querySelectorAll: selector => selector === '[data-i18n]' ? [...dom.values()].filter(el => el.dataset.i18n) : [],
};
const track = { stop() { stopped++; }, getSettings: () => ({ deviceId: 'one' }), label: 'test camera' };
const mediaDevices = { getUserMedia: async () => ({ getTracks: () => [track], getVideoTracks: () => [track] }) };
const vrApi = new Proxy({
  getVmtStatus: async () => ({ alive: true, ready: false, unavailableReason: 'driver error' }),
  loadSettings: async () => ({ settings: {}, path: 'test.json', installerLocale: 'ru-RU' }),
  saveSettings: async snapshot => { events.push(['saveSettings', snapshot]); return true; },
},
  { get: (o, k) => o[k] ?? ((...args) => { events.push([k, ...args]); }) });
const media = { matches: false, addEventListener(event, fn) { this[event] = fn; } };
const sandbox = {
  CenterCapture, drawPoseView, initPlayground,
  ...math, ...projection, ...tracking, ...i18n, ...palettes, document, window: { vrApi, addEventListener(type, fn) { windowEvents[type] = fn; }, matchMedia: () => media },
  performance: { now: () => now }, setTimeout, clearTimeout, console: { error: noop },
  OffscreenCanvas: class { getContext() { return ctx; } },
  navigator: { language: 'en-US', mediaDevices, getGamepads: () => [{ axes: [stick, 0, 0], buttons: [], connected: true }] },
  fakeDetector: {
    detect(canvas, time, discontinuity) {
      detectorRequests.push({ time, discontinuity });
      return result;
    },
    close: noop,
  },
};
vrApi.isSmokeTest = false;
const source = readFileSync(new URL('../src/renderer/renderer.js', import.meta.url), 'utf8');
const api = vm.runInNewContext(source.slice(source.indexOf('const STORAGE_KEY'), source.indexOf('bootstrap().catch')) +
  'detector = fakeDetector; bindEvents(); settings.previewEnabled = false; ' +
  '({ startTracking, switchCameraTo, trackers, settings, playground, refreshVmtStatus, loadPersistedSettings, applyAppearance, running: () => isRunning, ' +
  'frame: () => { videoEl.currentTime += 0.016; return processVideoFrame(); } })', sandbox);
await api.loadPersistedSettings();
api.applyAppearance();
assert.equal(document.documentElement.lang, 'ru');
assert.equal(dom.get('languageSelect').value, 'ru');
assert.equal(dom.get('themeSelect').value, 'system');
assert.equal(dom.get('themeIcon').src, '/renderer/icons/light.png');
media.matches = true;
media.change();
assert.equal(dom.get('themeIcon').src, '/renderer/icons/dark.png');
assert.deepEqual(events.at(-1), ['setThemeIcon', 'dark']);
const select = (id, value) => {
  dom.get(id).value = value;
  dom.get(id).change();
};
await api.startTracking('one');
assert.equal(dom.get('btnToggleRun')['aria-pressed'], 'true');
assert.match(dom.get('stageMessage').textContent, /Предпросмотр отключён/);
select('languageSelect', 'en');
select('themeSelect', 'gray');
assert.equal(dom.get('themeIcon').src, '/renderer/icons/gray.png');
assert.equal(events.at(-1)[1].theme, 'gray');
select('themeSelect', 'forest');
media.matches = false;
media.change();
assert.equal(dom.get('themeIcon').src, '/renderer/icons/forest.png');
assert.deepEqual(events.at(-2), ['setThemeIcon', 'forest']);
assert.equal(document.documentElement.lang, 'en');
assert.equal(document.documentElement.dataset.theme, 'forest');
assert.match(dom.get('stageMessage').textContent, /Preview is off/);
assert.match(dom.get('settingsPathInfo').textContent, /Preferences · test.json/);
assert.match(dom.get('btnToggleRun').textContent, /Stop tracking/);
assert.equal(events.at(-1)[1].locale, 'en');
assert.equal(events.at(-1)[1].theme, 'forest');
assert.equal(stopped, 0);
assert.ok(api.running());
const frame = async ms => { previewText.length = 0; now += ms; await api.frame(); };
const world = Array.from({ length: 21 }, (_, i) => ({ x: 0.018 * (Math.floor((i - 1) / 4) - 2), y: -0.07 - (i % 4) * 0.01, z: 0 }));
world[0] = { x: 0, y: 0, z: 0 };
result = { landmarks: [world.map(p => ({ x: p.x + 0.5, y: p.y + 0.5, z: 0 }))], worldLandmarks: [world],
  handedness: [[{ categoryName: 'Left', score: 0.99 }]] };
await frame(16);
assert.ok(api.running());
const left = api.trackers.Left;
assert.equal(left.activeInVr, true);
assert.ok(events.findIndex(e => e[0] === 'trackingHeartbeat') < events.findIndex(e => e[0] === 'sendHandFrame'));
assert.ok(events.find(e => e[0] === 'sendHandFrame')[1].pos.every(Number.isFinite));
left.triggerClicked = true;
left.sysPinchStart = 1;
result = { landmarks: [] };
await frame(16);
assert.equal(left.triggerClicked, false);
assert.equal(left.sysPinchStart, null);
assert.equal(events.at(-1)[1].triggerClick, false);
stick = 1;
await frame(400);
assert.equal(events.at(-1)[1].joyX, 1);
assert.equal(events.at(-1)[1].triggerClick, false);
stick = 0;
await frame(16);
assert.equal(events.at(-1)[1].x, 0);
for (let i = 0; i < 70; i++) await frame(16);
assert.equal(left.activeInVr, false);
assert.ok(events.filter(e => e[0] === 'resetHand').length <= 5);
await api.refreshVmtStatus();
assert.match(dom.get('pillVmt').textContent, /driver error/);
vrApi.getVmtStatus = async () => ({ listenConflict: true, vmtSetup: { ready: false, vmtInstalled: false } });
await api.refreshVmtStatus();
assert.match(dom.get('bannerDesc').textContent, /driver is missing/);
vrApi.onVmtInstallProgress = callback => { callback({ percent: 42 }); return noop; };
vrApi.installVmtDriver = async () => ({ ok: false, error: 'HTTP 503' });
const installation = dom.get('btnInstallVmt').click();
assert.match(dom.get('bannerDesc').textContent, /Downloading.*42%/);
select('languageSelect', 'ru');
assert.match(dom.get('pillVmt').title, /Порт ответа занят/);
assert.match(dom.get('bannerDesc').textContent, /Скачивание.*42%/);
await installation;
await api.refreshVmtStatus();
assert.match(dom.get('bannerDesc').textContent, /Не удалось скачать.*503/);
select('languageSelect', 'en');
assert.match(dom.get('bannerDesc').textContent, /Could not download.*503/);
vrApi.openLicenses = async () => false;
await dom.get('btnLicenses').click();
assert.equal(dom.get('licenseError').classList.hidden, false);
vrApi.openLicenses = async () => true;
await dom.get('btnLicenses').click();
assert.equal(dom.get('licenseError').classList.hidden, true);
api.settings.oscPort = 1234;
await dom.get('btnResetSettings').click();
assert.equal(api.settings.locale, 'en');
assert.equal(api.settings.theme, 'forest');
assert.deepEqual(events.find(e => e[0] === 'setEndpoint'), ['setEndpoint', '127.0.0.1', 39570]);
// Desk input is camera-native. A raised left hand is on the right of the raw image.
const sample = (cx, dist) => {
  const xyz = Array.from({ length: 21 }, () => [0, 0, 0]);
  xyz[0] = [0, 0.06, 0];
  xyz[5] = [-0.03, -0.02, 0];
  xyz[9] = [0, -0.02, 0];
  xyz[13] = [0.03, -0.02, 0];
  xyz[17] = [0.03, -0.02, 0];
  const f = math.LENS_PRESETS[api.settings.lensMode].focalX;
  return { landmarks: [xyz.map(([x, y]) => ({ x: 0.5 + f * (x + cx) / dist, y: 0.5 + f * y / (0.75 * dist), z: 0 }))],
    worldLandmarks: [xyz.map(([x, y, z]) => ({ x, y, z }))],
    handedness: [[{ categoryName: 'Left', score: 0.99 }]] };
};
const sent = () => events.filter(e => e[0] === 'sendHandFrame').at(-1)[1];
const change = (id, checked) => {
  dom.get(id).checked = checked;
  dom.get(id).change();
};
vrApi.getVmtStatus = async () => ({ ready: true, alive: true, hmdConnected: true });
await api.refreshVmtStatus();
result = sample(0.12, 0.55);
await frame(20);
const desk = sent();
assert.equal(desk.devIdx, 1);
assert.equal(desk.attachToHmd, true);
assert.equal(desk.followHmd, true);
assert.ok(left.samples.at(-1).camX < -0.11);
assert.equal(dom.get('deskHeadingOptions').hidden, false);
assert.equal(dom.get('btnAlignDesk').disabled, false);
assert.equal(dom.get('btnResetHeading').disabled, true);
let deskHeading = null;
vrApi.getVmtStatus = async () => ({ ready: true, alive: true, hmdConnected: true, deskHeading });
vrApi.setDeskHeading = async action => {
  deskHeading = action === 'align' ? 90 : null;
  return true;
};
const alignment = dom.get('btnAlignDesk').click();
assert.equal(dom.get('btnAlignDesk').disabled, true);
await alignment;
assert.match(dom.get('headingHint').textContent, /90°/);
assert.equal(dom.get('btnResetHeading').disabled, false);
assert.equal(left.activeInVr, false);
await dom.get('btnResetHeading').click();
assert.equal(dom.get('btnResetHeading').disabled, true);
vrApi.setDeskHeading = async () => false;
await dom.get('btnAlignDesk').click();
assert.match(dom.get('headingHint').textContent, /unchanged/);
await frame(20);
key('KeyM');
await frame(20);
assert.equal(detectorRequests.at(-1).discontinuity, false, 'Preview mirror leaves detection intact');
assert.equal(sent().devIdx, 1);
for (const k of ['pos', 'quat']) assert.ok(sent()[k].every((v, i) => Math.abs(v - desk[k][i]) < 1e-9));
dom.get('btnCalibrate').click();
assert.ok(Math.abs(api.settings.centerCamX + 0.12) < 1e-7);
change('chkMirror', true);
assert.ok(Math.abs(api.settings.centerCamX + 0.12) < 1e-7);
await frame(20);
const startZ = sent().pos[2];
result = sample(0.12, 0.35);
for (let i = 0; i < 40; i++) await frame(16);
assert.ok(sent().pos[2] < startZ - 0.18);
const refDist = api.settings.refDistM;
assert.equal(dom.get('chkInvertWrist').checked, true);
change('chkInvertWrist', false);
assert.equal(events.at(-1)[1].invertWrist, false);
assert.equal(api.settings.invertDepth, false);
assert.equal(api.settings.refDistM, refDist);
assert.equal(left.activeInVr, true);
assert.equal(left.quatFilter.qPrev, null);
change('chkInvertDepth', true);
assert.equal(api.settings.invertDepth, true);
assert.equal(api.settings.refDistM, refDist);
assert.equal(dom.get('mountHint').dataset.i18n, 'invertedHint');
assert.equal(left.activeInVr, false, 'Depth inversion releases the old filtered pose');
await frame(20);
assert.ok(sent().pos[2] > startZ + 0.18);
key('KeyC');
assert.equal(api.settings.invertDepth, false);
assert.equal(dom.get('chkInvertWrist').checked, false);
assert.equal(api.playground.view, 'back');
assert.equal(api.settings.centerCamX, 0);
assert.equal(api.settings.cameraOnHmd, true);
assert.equal(dom.get('deskHeadingOptions').hidden, true);
assert.equal(left.samples.length, 0);
assert.equal(events.filter(e => e[0] === 'setTrackingActive').at(-1)[1].followHmd, false);
await frame(20);
assert.ok(left.samples.at(-1).camX > 0.11);
assert.equal(sent().followHmd, false);
assert.equal(sent().attachToHmd, true);
const mountedZ = sent().pos[2];
result = sample(0.12, 0.55);
for (let i = 0; i < 40; i++) await frame(16);
assert.ok(sent().pos[2] < mountedZ - 0.18);
change('chkCamOnHmd', false);
assert.equal(dom.get('deskHeadingOptions').hidden, false);
assert.equal(api.settings.mirrorFrame, true);
assert.equal(api.playground.view, 'mirror');
await frame(20);
assert.equal(sent().followHmd, true);
key('KeyH');
await frame(20);
assert.equal(sent().followHmd, false);
assert.equal(sent().attachToHmd, true);
key('KeyH');
await frame(20);
assert.equal(sent().attachToHmd, false);
assert.equal(dom.get('deskHeadingOptions').hidden, true);
dom.get('btnCalibrate').click();
key('KeyW');
assert.equal(api.settings.centerCamX, 0);
assert.equal(api.settings.refDistM, math.LENS_PRESETS.normal.refDist);
// A source that already mirrors its pixels is independent of the display mirror.
api.settings.spanLeft = 0.15;
api.settings.spanRight = 0.18;
change('chkSwapHands', true);
assert.equal(api.settings.spanLeft, 0.18);
assert.equal(api.settings.spanRight, 0.15);
change('chkSwapHands', false);
await frame(20);
const stale = frame(20);
change('chkSourceMirrored', true);
const sentCount = () => events.filter(e => e[0] === 'sendHandFrame').length;
const beforeMirror = sentCount();
await stale;
assert.equal(sentCount(), beforeMirror, 'Discard a result from before a source reflection');
await frame(20);
assert.equal(detectorRequests.at(-1).discontinuity, true);
await frame(20);
assert.equal(detectorRequests.at(-1).discontinuity, false);
assert.equal(api.settings.sourceMirrored, true);
assert.equal(api.settings.spanLeft, null);
assert.equal(api.settings.spanRight, null);
assert.equal(api.settings.mirrorFrame, true);
dom.get('btnDeskSetup').click();
await frame(20);
assert.equal(api.settings.sourceMirrored, false);
assert.equal(detectorRequests.at(-1).discontinuity, true, 'Desk setup removed source reflection');
// This fixture defines only palm geometry, so don't interpret its zeroed
// fingertips as a fist. The grip-preservation case is exercised below.
change('chkGesturesEnabled', false);
result = sample(0.12, 0.55);
for (let i = 0; i < 20; i++) await frame(40);
const lastDeskPose = sent().pos;
result = sample(-0.15, 0.55);
await frame(350);
assert.equal(detectorRequests.at(-1).discontinuity, true, 'Camera resumed after a gap');
assert.deepEqual(sent().pos, lastDeskPose, 'A short gap in the camera stream must ease in, too');
for (let i = 0; i < 12; i++) await frame(40);
const afterGap = sent().pos;
assert.ok(afterGap[0] - lastDeskPose[0] > 0.20);
result = { landmarks: [] };
for (let i = 0; i < 40; i++) await frame(40);
assert.ok(!left.activeInVr, 'An idle controller still powers down');
result = sample(0.12, 0.55);
await frame(40);
assert.deepEqual(sent().pos, afterGap, 'Returning after idle disable should start at the last known pose');
for (let i = 0; i < 12; i++) await frame(40);
assert.ok(sent().pos.every((v, i) => Math.abs(v - lastDeskPose[i]) < 0.003));
change('chkGesturesEnabled', true);
console.log('TEST_STREAM_AND_IDLE_RETURN_OK');
select('rollLeft', '90');
assert.equal(events.at(-1)[1].rollLeft, 90);
assert.equal(api.settings.rollRight, 0);
dom.get('zeroRollLeft').click();
assert.equal(api.settings.rollLeft, 0);
change('chkSwapHands', true);
change('chkFlipPalm', true);
select('rollRight', '-75');
dom.get('btnDeskSetup').click();
for (const [field, expected] of Object.entries({ cameraOnHmd: false, spaceMode: 'auto',
  controlMode: 'hands', swapHands: false, flipPalm: false, invertWrist: true, rollLeft: 0, rollRight: 0,
  cameraTiltDeg: 0, lensMode: 'normal', theme: 'forest', locale: 'en', cameraDeviceId: 'one' })) {
  assert.equal(api.settings[field], expected, field);
}
result = sample(0.15, 0.63);
await frame(20);
dom.get('btnCalibrate').click();
assert.ok(Math.abs(api.settings.centerCamX + 0.15) < 1e-7);
dom.get('btnResetCenter').click();
assert.equal(api.settings.centerCamX, 0);
assert.equal(api.settings.refDistM, math.LENS_PRESETS.normal.refDist);
console.log('TEST_CAMERA_CONTROLS_OK');
// The pose preview must skip the second video copy and keep tracking active.
assert.equal(dom.get('sceneTools').hidden, true);
dom.get('viewPose').click();
assert.equal(dom.get('sceneTools').hidden, false);
assert.equal(api.settings.handStyle, 'realistic');
assert.equal(dom.get('styleRealistic')['aria-pressed'], 'true');
const lastPose = JSON.stringify(sent());
const beforeStyle = events.length;
dom.get('styleSkeleton').click();
assert.equal(dom.get('styleSkeleton')['aria-pressed'], 'true');
assert.equal(events.at(-1)[1].handStyle, 'skeleton');
dom.get('styleRealistic').click();
assert.equal(dom.get('styleSkeleton')['aria-pressed'], 'false');
assert.equal(events.at(-1)[1].handStyle, 'realistic');
assert.ok(events.slice(beforeStyle).every(e => e[0] === 'saveSettings'));
assert.equal(JSON.stringify(sent()), lastPose);
const copies = cameraDraws, draws = poseDraws;
await frame(40);
assert.equal(poseDraws, draws + 1);
assert.equal(cameraDraws - copies, 1);
assert.equal(dom.get('chkMirror').disabled, true);
const cameraMirror = api.settings.mirrorFrame;
key('KeyM');
assert.equal(api.settings.mirrorFrame, cameraMirror, 'VR view cannot silently change the camera mirror');
assert.equal(dom.get('leftReadout').textContent, 'Left hand');
assert.equal(dom.get('rightReadout').textContent, 'Right hand');
assert.equal(dom.get('leftReadout').classList['is-visible'], true);
assert.equal(dom.get('rightReadout').classList['is-visible'], false);
assert.deepEqual(previewText, [], 'No wrist label or forward arrow');
assert.doesNotMatch(previewText.join(' '), /\d+\s*(?:cm|см)/i);
key('KeyV');
await frame(40);
assert.equal(poseDraws, draws + 1);
assert.equal(cameraDraws - copies, 3);
assert.equal(dom.get('chkMirror').disabled, false);
assert.deepEqual(previewText, ['GRIP']);
assert.equal(dom.get('sceneTools').hidden, true);
dom.get('minusRollLeft').click();
dom.get('plusRollRight').click();
assert.equal(api.settings.rollLeft, -90);
assert.equal(api.settings.rollRight, 90);
key('KeyG');
assert.equal(dom.get('plusRollRight').disabled, true);
assert.equal(dom.get('handStyle').hidden, true);
key('KeyG');
assert.equal(dom.get('plusRollRight').disabled, false);
assert.equal(dom.get('handStyle').hidden, false);
const leftHand = sample(0.15, 0.63), rightHand = sample(-0.25, 0.57);
rightHand.handedness[0][0].categoryName = 'Right';
const bothHands = Object.fromEntries(Object.keys(leftHand).map(k => [k, [...leftHand[k], ...rightHand[k]]]));
dom.get('btnAutoCenter').click();
assert.equal(dom.get('btnCalibrate').disabled, true);
result = leftHand;
for (let i = 0; i < 30; i++) await frame(40);
assert.equal(api.settings.centerCamX, 0);
assert.equal(dom.get('centerProgress').value, 0);
result = bothHands;
for (let i = 0; i < 12; i++) await frame(40);
assert.ok(dom.get('centerProgress').value > 0.4);
windowEvents.keydown({ key: 'Escape' });
assert.equal(dom.get('centerProgress').hidden, true);
assert.equal(api.settings.centerCamX, 0);
dom.get('btnAutoCenter').click();
for (let i = 0; i < 25; i++) await frame(40);
assert.ok(Math.abs(api.settings.centerCamX - 0.05) < 1e-7);
assert.ok(Math.abs(api.settings.refDistM - 0.60) < 1e-7);
assert.ok(api.settings.spanLeft > 0.1 && api.settings.spanRight > 0.1);
assert.equal(events.filter(e => e[0] === 'saveSettings').at(-1)[1].spanLeft, api.settings.spanLeft);
assert.equal(dom.get('centerProgress').hidden, true);
assert.equal(dom.get('btnCalibrate').disabled, false);
select('languageSelect', 'ru');
assert.equal(dom.get('leftReadout').textContent, 'Левая рука');
assert.equal(dom.get('rightReadout').textContent, 'Правая рука');
assert.equal(dom.get('rightReadout').classList['is-visible'], true);
assert.match(dom.get('calibrationStatus').textContent, /установлен/);
await frame(40);
assert.deepEqual(previewText, ['GRIP', 'GRIP']);
key('KeyV');
await frame(40);
assert.deepEqual(previewText, [], 'No side labels or distance markers in Russian');
const lastEvent = events.length;
dom.get('addCube').click();
dom.get('addCube').click();
const { cubes } = api.playground;
assert.equal(cubes.length, 2);
assert.match(dom.get('sceneHint').textContent, /кулак/);
const positions = cubes.map(c => [...c.center]);
for (const view of ['mirror', 'front', 'left', 'right', 'top', 'back']) {
  select('sceneView', view);
  assert.equal(api.playground.view, view);
  assert.deepEqual(cubes.map(c => c.center), positions);
}
assert.equal(events.length, lastEvent, 'View and cube controls have no VMT or settings side effects');
await frame(8);
assert.deepEqual(cubes.map(c => c.heldBy), ['Left', 'Right']);
// Camera frames keep arriving, but one fist leaves the picture. Its last
// pose and grip must survive both the old 350 ms and 1.5 s cutoffs.
const lastLeft = () => events.findLast(e => e[0] === 'sendHandFrame' && e[1].devIdx === 1)[1];
const grasp = lastLeft();
assert.ok(grasp.gripVal > 0.74);
const lostAt = events.length;
const frozenCube = [...cubes[0].center];
Object.assign(left, { triggerClicked: true, btnAPressed: true, btnBPressed: true,
  btnSysPressed: true, sysPinchStart: now / 1000, locoActive: true, joyX: 1 });
result = rightHand;
for (let i = 0; i < 90; i++) {
  stick = i >= 5 && i < 15 ? 1 : 0;
  await frame(40);
  const held = lastLeft();
  for (const k of ['pos', 'quat', 'curls', 'gripVal']) assert.deepEqual(held[k], grasp[k]);
  assert.equal(held.triggerVal, 0);
  for (const k of ['triggerClick', 'btnA', 'btnB', 'btnSys', 'joyClick']) assert.equal(held[k], false);
  assert.equal(held.joyX, stick);
  assert.deepEqual(cubes[0].center, frozenCube);
  assert.deepEqual(cubes.map(c => c.heldBy), ['Left', 'Right']);
}
assert.equal(events.slice(lostAt).filter(e => ['disableHand','resetHand'].includes(e[0])).length, 0);
assert.equal(left.samples.length, 0);
assert.equal(left.sysPinchStart, null);
assert.equal(dom.get('leftReadout').classList['is-visible'], false);
assert.equal(dom.get('leftReadout').classList['is-held'], true);
assert.match(dom.get('leftReadout').title, /Esc/);
assert.ok(dom.get('rightReadout').classList['is-visible']);
result = bothHands;
await frame(40);
assert.equal(dom.get('leftReadout').classList['is-held'], false);
assert.equal(cubes[0].heldBy, 'Left');
// Reappear elsewhere with an open hand. The release must happen at the
// old pose after three real observations, without a throw across the gap.
const resumed = lastLeft(), resumedCube = [...cubes[0].center];
result = rightHand;
for (let i = 0; i < 12; i++) await frame(40);
const opened = sample(0.28, 0.51);
const openWorld = opened.worldLandmarks[0];
for (const i of [5, 9, 13, 17]) {
  for (let j = 1; j <= 3; j++) openWorld[i + j] = { ...openWorld[i], y: openWorld[i].y - j * 0.025 };
}
result = Object.fromEntries(Object.keys(opened).map(k => [k, [...opened[k], ...rightHand[k]]]));
for (let i = 0; i < 3; i++) {
  await frame(40);
  assert.deepEqual(lastLeft().pos, resumed.pos);
  assert.deepEqual(lastLeft().quat, resumed.quat);
  assert.deepEqual(cubes[0].center, resumedCube);
  assert.equal(cubes[0].heldBy, i === 2 ? null : 'Left');
  if (i !== 2) {
    assert.equal(lastLeft().gripVal, resumed.gripVal);
    assert.deepEqual(lastLeft().curls, resumed.curls);
  }
}
assert.equal(lastLeft().gripVal, 0);
assert.deepEqual(cubes[0].velocity, [0, 0, 0]);
assert.deepEqual(cubes[0].spin, [0, 0, 0]);
await frame(40);
assert.notDeepEqual(lastLeft().pos, resumed.pos);
result = rightHand;
for (let i = 0; i < 12; i++) await frame(40);
result = bothHands;
await frame(40);
await frame(40);
assert.equal(cubes[0].heldBy, 'Left');
result = { landmarks: [] };
await frame(40);
await frame(400);
assert.ok(api.trackers.Right.gripClicked && left.gripClicked);
assert.deepEqual(cubes.map(c => c.heldBy), ['Left', 'Right']);
dom.get('btnCalibrate').click();
assert.equal(dom.get('calibrationStatus').dataset.i18n, 'noHands');
result = rightHand;
await frame(40);
stick = 1;
windowEvents.keydown({ key: 'Escape' });
assert.equal(events.at(-1)[0], 'sendHandFrame');
assert.equal(lastLeft().gripVal, 0);
assert.equal(lastLeft().joyX, 1, 'Releasing a grip must not interrupt the gamepad');
assert.deepEqual(cubes.map(c => c.heldBy), [null, 'Right']);
stick = 0;
await frame(40);
assert.deepEqual(cubes.map(c => c.heldBy), [null, 'Right']);
assert.equal(lastLeft().gripVal, 0);
assert.equal(dom.get('leftReadout').classList['is-held'], false);
result = { landmarks: [] };
await frame(40);
assert.equal(dom.get('rightReadout').classList['is-held'], true);
change('chkGesturesEnabled', false);
assert.equal(dom.get('rightReadout').classList['is-held'], false);
assert.equal(api.trackers.Right.gripClicked, false);
assert.ok(cubes.every(c => !c.heldBy));
assert.doesNotMatch(dom.get('sceneHint').textContent, /кулак/);
change('chkGesturesEnabled', true);
await frame(40);
assert.equal(sent().gripVal, 0, 'Enabling gestures cannot restore an old grip');
result = bothHands;
await frame(40);
await frame(40);
result = { landmarks: [] };
await frame(40);
assert.ok(left.gripClicked);
await frame(1550);
assert.ok(!left.activeInVr && !left.gripClicked, 'A stalled camera still clears all grips');
console.log('TEST_OFFSCREEN_GRIP_OK');
change('chkPreview', false);
assert.ok(dom.get('sceneTools').hidden);
change('chkPreview', true);
assert.equal(dom.get('sceneTools').hidden, false);
key('KeyV');
assert.ok(dom.get('sceneTools').hidden);
console.log('TEST_PREVIEW_SCENE_INTEGRATION_OK');
select('languageSelect', 'en');
dom.get('btnAutoCenter').click();
key('KeyW');
assert.equal(dom.get('centerProgress').hidden, true, 'A new lens cancels the previous calibration');
assert.equal(api.settings.spanLeft, null);
assert.equal(api.settings.spanRight, null);
const malformed = sample(0.15, 0.63);
malformed.landmarks[0][8] = null;
result = malformed;
await frame(40);
assert.ok(api.running());
assert.equal(dom.get('leftReadout').textContent, 'Left hand');
assert.equal(dom.get('leftReadout').classList['is-visible'], false);
assert.equal(dom.get('rightReadout').classList['is-visible'], false);
console.log('TEST_RENDERER_GUIDED_CENTER_OK');
const goodCamera = mediaDevices.getUserMedia;
mediaDevices.getUserMedia = async () => { throw new Error('Camera unavailable'); };
await api.switchCameraTo('bad');
assert.equal(api.running(), false);
assert.equal(api.settings.cameraDeviceId, 'one');
assert.equal(stopped, 1);
mediaDevices.getUserMedia = goodCamera;
await api.startTracking('one');
track.onended();
assert.equal(api.running(), false);
assert.match(dom.get('stageMessage').textContent, /Camera disconnected/);
select('languageSelect', 'ru');
assert.match(dom.get('stageMessage').textContent, /Камера отключена/);
key('KeyV');
const offEvents = events.length;
dom.get('clearCubes').click();
assert.equal(cubes.length, 0);
assert.equal(dom.get('clearCubes').disabled, true);
const offDraws = poseDraws;
dom.get('addCube').click();
assert.equal(poseDraws, offDraws + 1);
assert.equal(cubes.length, 1);
assert.ok(dom.get('previewCanvas').classList['has-cubes']);
assert.equal(events.length, offEvents, 'Cubes work offline without starting the camera');
key('KeyV');
await api.startTracking('one');
sandbox.fakeDetector.detect = () => { throw new Error('Inference failed'); };
await frame(16);
assert.equal(api.running(), false);
assert.equal(events.filter(e => e[0] === 'setTrackingActive').at(-1)[1].active, false);
assert.match(dom.get('stageMessage').textContent, /Ошибка распознавания.*Inference failed/);
vrApi.loadSettings = async () => ({ settings: { locale: 'en', theme: 'unknown', handStyle: 'bad', invertDepth: 'false', invertWrist: false }, installerLocale: 'ru' });
await api.loadPersistedSettings();
assert.equal(api.settings.locale, 'en');
assert.equal(api.settings.theme, 'system');
assert.equal(api.settings.handStyle, 'realistic');
assert.equal(api.settings.invertDepth, false);
assert.equal(api.settings.invertWrist, false);
vrApi.loadSettings = async () => ({ settings: { centerCamX: 0.15, mirrorFrame: false, cameraOnHmd: false, rollRight: 'bad', rollLeft: -270 } });
await api.loadPersistedSettings();
assert.equal(api.settings.centerCamX, -0.15);
assert.equal(api.settings.rollRight, 0);
assert.equal(api.settings.rollLeft, -180);
assert.equal(api.settings.invertWrist, true, 'Upgrade existing profiles to the new wrist directions');
vrApi.loadSettings = async () => ({ settings: { ...api.settings } });
await api.loadPersistedSettings();
assert.equal(api.settings.centerCamX, -0.15);
console.log('TEST_RENDERER_OK');
