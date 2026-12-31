import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as math from '../src/shared/handMath.mjs';
import * as projection from '../src/shared/cameraPose.mjs';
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
const mounted = projection.cameraToVr(pose, { ...center, cameraOnHmd: true }, lens, false);
assert.deepEqual(mounted, [0, 1.15, -0.55]);
const samples = [1, 1, 9, 1, 3].map((distM, i) => ({ ...pose, time: 1 + i / 60, distM }));
assert.equal(projection.calibratedCenter({ samples }, 1.1)[2], 1);
assert.equal(projection.calibratedCenter({ samples }, 2), null);

// Exercise the actual frame loop and event handlers without webcam, SteamVR or a real desktop.
const noop = () => {};
const events = [];
const dom = new Map();
let now = 1000, stick = 0, stopped = 0, result = { landmarks: [] };
const ctx = new Proxy({}, { get: () => noop });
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
  ...math, ...projection, ...i18n, ...palettes, document, window: { vrApi, addEventListener: noop, matchMedia: () => media },
  performance: { now: () => now }, setTimeout, clearTimeout, console: { error: noop },
  OffscreenCanvas: class { getContext() { return ctx; } },
  navigator: { language: 'en-US', mediaDevices, getGamepads: () => [{ axes: [stick, 0, 0], buttons: [], connected: true }] },
  fakeDetector: { detect: () => result, close: noop },
};
vrApi.isSmokeTest = false;
const source = readFileSync(new URL('../src/renderer/renderer.js', import.meta.url), 'utf8');
const api = vm.runInNewContext(source.slice(source.indexOf('const STORAGE_KEY'), source.indexOf('bootstrap().catch')) +
  'detector = fakeDetector; bindEvents(); settings.previewEnabled = false; ' +
  '({ startTracking, switchCameraTo, trackers, settings, refreshVmtStatus, loadPersistedSettings, applyAppearance, running: () => isRunning, ' +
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
const frame = async ms => { now += ms; await api.frame(); };
const world = Array.from({ length: 21 }, (_, i) => ({ x: 0.018 * (Math.floor((i - 1) / 4) - 2), y: -0.07 - (i % 4) * 0.01, z: 0 }));
world[0] = { x: 0, y: 0, z: 0 };
result = { landmarks: [world.map(p => ({ x: p.x + 0.5, y: p.y + 0.5, z: 0 }))], worldLandmarks: [world],
  handedness: [[{ categoryName: 'Right', score: 0.99 }]] };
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
await api.startTracking('one');
sandbox.fakeDetector.detect = () => { throw new Error('Inference failed'); };
await frame(16);
assert.equal(api.running(), false);
assert.equal(events.filter(e => e[0] === 'setTrackingActive').at(-1)[1].active, false);
assert.match(dom.get('stageMessage').textContent, /Ошибка распознавания.*Inference failed/);
vrApi.loadSettings = async () => ({ settings: { locale: 'en', theme: 'unknown' }, installerLocale: 'ru' });
await api.loadPersistedSettings();
assert.equal(api.settings.locale, 'en');
assert.equal(api.settings.theme, 'system');
console.log('TEST_RENDERER_OK');
