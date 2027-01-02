import { openDetector, openWorkerDetector } from './detector.mjs';
import { createLocalizer, preferredLanguage, setupKey } from './i18n.mjs';
import { palette, paint, iconUrl } from './palette.mjs';
import { initColorEditor } from './colorEditor.mjs';
import { initPanels } from './panels.mjs';
import { drawPoseView } from './poseView.mjs';
import { initPlayground } from './playground.mjs';
import { initReplay } from './replay.mjs';
import { CenterCapture } from '../shared/calibration.mjs';
import { calibratedCenter, defaultCenter, trackingSpace, validPalmSpan } from '../shared/cameraPose.mjs';
import { HAND_CONNECTIONS, LENS_PRESETS, clamp } from '../shared/handMath.mjs';
import { createTrackers, trackHands, markMissing, holdingOffscreen } from '../shared/trackingFrame.mjs';

const STORAGE_KEY = 'vrHandTrackingSettings.v1';

const DEFAULT_SETTINGS = {
  locale: preferredLanguage(null, null, navigator.language),
  theme: 'system',
  colors: null,
  previewEnabled: true,
  previewMode: 'camera',
  handStyle: 'realistic',
  invertDepth: false,
  invertWrist: true,
  cameraDeviceId: '',
  cameraLabel: '',
  controlMode: 'hands',
  gesturesEnabled: true,
  smoothLevel: 'med',
  lensMode: 'wide',
  spaceMode: 'auto',
  cameraTiltDeg: 0,
  rollLeft: 0,
  rollRight: 0,
  playerCoordinates: true,
  mirrorFrame: true,
  sourceMirrored: false,
  flipPalm: false,
  swapHands: false,
  cameraOnHmd: false,
  locoSource: 'gesture',
  locoAxis: 'xy',
  locoSensitivity: 'med',
  locoAutoSprint: false,
  locoKeyPreset: 'wasd',
  locoSprint: true,
  oscIp: '127.0.0.1',
  oscPort: 39570,
  ...defaultCenter('wide'),
};

const VALID_ENUMS = {
  previewMode: new Set(['camera', 'pose']),
  handStyle: new Set(['realistic', 'skeleton']),
  theme: new Set(['system', 'dark', 'light', 'forest', 'gray', 'custom']),
  controlMode: new Set(['hands', 'wand']),
  smoothLevel: new Set(['low', 'med', 'high']),
  lensMode: new Set(['wide', 'normal']),
  spaceMode: new Set(['auto', 'hmd', 'room']),
  locoSource: new Set(['gesture', 'keyboard', 'off']),
  locoAxis: new Set(['xy', 'xz']),
  locoSensitivity: new Set(['low', 'med', 'high']),
  locoKeyPreset: new Set(['wasd', 'arrows']),
};

function sanitizeSettings(raw, installerLocale) {
  const merged = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) };
  merged.locale = preferredLanguage(raw?.locale, installerLocale, navigator.language);
  merged.colors = raw?.colors && typeof raw.colors === 'object' ? palette(raw.colors) : null;
  if (merged.theme === 'custom' && !merged.colors) merged.theme = 'system';
  for (const [k, allowed] of Object.entries(VALID_ENUMS)) {
    if (!allowed.has(merged[k])) merged[k] = DEFAULT_SETTINGS[k];
  }
  merged.cameraDeviceId = typeof merged.cameraDeviceId === 'string' ? merged.cameraDeviceId : '';
  merged.cameraLabel = typeof merged.cameraLabel === 'string' ? merged.cameraLabel : '';
  merged.previewEnabled = merged.previewEnabled !== false;
  merged.mirrorFrame = Boolean(merged.mirrorFrame);
  merged.sourceMirrored = merged.sourceMirrored === true;
  merged.invertDepth = merged.invertDepth === true;
  merged.invertWrist = merged.invertWrist !== false;
  merged.flipPalm = Boolean(merged.flipPalm);
  merged.swapHands = Boolean(merged.swapHands);
  merged.cameraOnHmd = Boolean(merged.cameraOnHmd);
  merged.gesturesEnabled = merged.gesturesEnabled !== false;
  merged.locoAutoSprint = Boolean(merged.locoAutoSprint);
  merged.locoSprint = merged.locoSprint !== false;
  merged.cameraTiltDeg = Number.isFinite(Number(merged.cameraTiltDeg))
    ? clamp(Number(merged.cameraTiltDeg), -60, 60)
    : DEFAULT_SETTINGS.cameraTiltDeg;
  merged.oscIp = typeof merged.oscIp === 'string' && merged.oscIp.trim() ? merged.oscIp.trim() : DEFAULT_SETTINGS.oscIp;
  const p = Number(merged.oscPort);
  merged.oscPort = Number.isInteger(p) && p > 0 && p <= 65535 ? p : DEFAULT_SETTINGS.oscPort;
  for (const key of ['centerCamX', 'centerCamY']) {
    const n = Number(merged[key]);
    merged[key] = merged[key] != null && Number.isFinite(n) && Math.abs(n) <= 2 ? n : DEFAULT_SETTINGS[key];
  }
  const dist = Number(raw?.refDistM);
  merged.refDistM = dist >= 0.15 && dist <= 1.85 ? dist : LENS_PRESETS[merged.lensMode].refDist;
  for (const key of ['spanLeft', 'spanRight']) {
    if (!validPalmSpan(merged[key])) merged[key] = null;
  }
  for (const key of ['rollLeft', 'rollRight']) {
    const angle = Number(merged[key]);
    merged[key] = Number.isFinite(angle) ? clamp(Math.round(angle), -180, 180) : 0;
  }
  // Legacy centers used the preview X axis. Convert once without discarding calibration.
  if (!raw?.playerCoordinates && merged.mirrorFrame === merged.cameraOnHmd) {
    merged.centerCamX = -merged.centerCamX;
  }
  merged.playerCoordinates = true;
  return merged;
}

const settings = { ...DEFAULT_SETTINGS };
const { t, write, apply: applyLanguage } = createLocalizer(document, () => settings.locale);
let saveDebounceTimer = null;

async function loadPersistedSettings() {
  let loadedFromMain = null;
  let installerLocale;
  let settingsFilePath = '';
  try {
    const res = await window.vrApi.loadSettings();
    installerLocale = res?.installerLocale;
    if (res && typeof res.path === 'string') {
      settingsFilePath = res.path;
    }
    if (res && res.settings && typeof res.settings === 'object' && Object.keys(res.settings).length > 0) {
      loadedFromMain = res.settings;
    }
  } catch {}

  if (loadedFromMain) {
    Object.assign(settings, sanitizeSettings(loadedFromMain, installerLocale));
  } else {
    settings.locale = preferredLanguage(null, installerLocale, navigator.language);
    try {
      const legacyRaw = localStorage.getItem(STORAGE_KEY);
      if (legacyRaw) {
        Object.assign(settings, sanitizeSettings(JSON.parse(legacyRaw), installerLocale));
        if (!window.vrApi.isSmokeTest) {
          saveSettings(settings, true);
        }
      }
    } catch {}
  }

  if (settingsFilePath) write(els.settingsPathInfo, 'settingsFile', { path: settingsFilePath });
}

async function writeSettingsToMain(snapshot) {
  if (window.vrApi.isSmokeTest) return;
  try {
    if (await window.vrApi.saveSettings(snapshot)) return;
  } catch (err) {
    console.warn(err);
  }
  write(els.settingsPathInfo, 'saveError');
}

function saveSettings(nextSettings = settings, immediate = true) {
  if (window.vrApi.isSmokeTest) return;
  const snapshot = { ...nextSettings };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {}

  if (saveDebounceTimer) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
  }

  if (immediate) {
    writeSettingsToMain(snapshot);
  } else {
    saveDebounceTimer = setTimeout(() => {
      saveDebounceTimer = null;
      writeSettingsToMain({ ...settings });
    }, 120);
  }
}

// DOM элементы
const els = {
  languageSelect: document.getElementById('languageSelect'),
  themeSelect: document.getElementById('themeSelect'),
  themeIcon: document.getElementById('themeIcon'),
  btnLicenses: document.getElementById('btnLicenses'),
  licenseError: document.getElementById('licenseError'),
  chkPreview: document.getElementById('chkPreview'),
  pillVmt: document.getElementById('pillVmt'),
  pillFps: document.getElementById('pillFps'),
  pillDelegate: document.getElementById('pillDelegate'),
  pillDriver: document.getElementById('pillDriver'),
  vmtBanner: document.getElementById('vmtBanner'),
  bannerTitle: document.getElementById('bannerTitle'),
  bannerDesc: document.getElementById('bannerDesc'),
  btnInstallVmt: document.getElementById('btnInstallVmt'),
  btnEnableVmt: document.getElementById('btnEnableVmt'),
  btnRefreshVmt: document.getElementById('btnRefreshVmt'),
  installProgressWrap: document.getElementById('installProgressWrap'),
  installProgressBar: document.getElementById('installProgressBar'),
  previewCanvas: document.getElementById('previewCanvas'),
  viewCamera: document.getElementById('viewCamera'),
  viewPose: document.getElementById('viewPose'),
  handStyle: document.getElementById('handStyle'),
  styleRealistic: document.getElementById('styleRealistic'),
  styleSkeleton: document.getElementById('styleSkeleton'),
  chkInvertDepth: document.getElementById('chkInvertDepth'),
  chkInvertWrist: document.getElementById('chkInvertWrist'),
  leftReadout: document.getElementById('leftReadout'),
  rightReadout: document.getElementById('rightReadout'),
  stageOverlay: document.getElementById('stageOverlay'),
  stageMessage: document.getElementById('stageMessage'),
  btnToggleRun: document.getElementById('btnToggleRun'),
  btnOpenVideo: document.getElementById('btnOpenVideo'),
  replayDialog: document.getElementById('replayDialog'),
  btnCalibrate: document.getElementById('btnCalibrate'),
  btnAutoCenter: document.getElementById('btnAutoCenter'),
  centerProgress: document.getElementById('centerProgress'),
  btnQuickMode: document.getElementById('btnQuickMode'),
  calibrationStatus: document.getElementById('calibrationStatus'),
  cameraSelect: document.getElementById('cameraSelect'),
  btnRefreshCameras: document.getElementById('btnRefreshCameras'),
  cameraMeta: document.getElementById('cameraMeta'),
  cameraHint: document.getElementById('mountHint'),
  btnDeskSetup: document.getElementById('btnDeskSetup'),
  btnResetCenter: document.getElementById('btnResetCenter'),
  deskHeadingOptions: document.getElementById('deskHeadingOptions'),
  btnAlignDesk: document.getElementById('btnAlignDesk'),
  btnResetHeading: document.getElementById('btnResetHeading'),
  headingHint: document.getElementById('headingHint'),
  tiltSlider: document.getElementById('tiltSlider'),
  tiltValue: document.getElementById('tiltValue'),
  btnZeroTilt: document.getElementById('btnZeroTilt'),
  chkMirror: document.getElementById('chkMirror'),
  chkSourceMirrored: document.getElementById('chkSourceMirrored'),
  chkFlipPalm: document.getElementById('chkFlipPalm'),
  chkSwapHands: document.getElementById('chkSwapHands'),
  chkCamOnHmd: document.getElementById('chkCamOnHmd'),
  chkGesturesEnabled: document.getElementById('chkGesturesEnabled'),
  locoGestureOptions: document.getElementById('locoGestureOptions'),
  locoKeyboardOptions: document.getElementById('locoKeyboardOptions'),
  chkLocoAutoSprint: document.getElementById('chkLocoAutoSprint'),
  chkLocoSprint: document.getElementById('chkLocoSprint'),
  locoLiveStatus: document.getElementById('locoLiveStatus'),
  settingsPathInfo: document.getElementById('settingsPathInfo'),
  oscIp: document.getElementById('oscIp'),
  oscPort: document.getElementById('oscPort'),
  btnApplyOsc: document.getElementById('btnApplyOsc'),
  btnResetSettings: document.getElementById('btnResetSettings'),
};

const rollControls = ['Left', 'Right'].map(side => ({
  side, key: 'roll' + side,
  slider: document.getElementById('roll' + side),
  value: document.getElementById('rollValue' + side),
  reset: document.getElementById('zeroRoll' + side),
  minus: document.getElementById('minusRoll' + side),
  plus: document.getElementById('plusRoll' + side),
}));

const trackers = createTrackers();

function applyPresetToTrackers(resetFilters = false) {
  for (const hand of Object.values(trackers)) {
    hand.applySmoothPreset(settings.smoothLevel, settings.controlMode, resetFilters);
  }
}

let detector = null;
let cameraBusy = false;
let sessionId = 0;
let frameBusy = false;
let lastPreviewMs = -Infinity;
let lastStatsMs = 0;
let detectMs = 0;
let lastResultMs = 0;
let useWorker = true;
let aiDelegate = 'GPU';
let isRunning = false;
let loopTimer = null;
let vfcHandle = null;
let mediaStream = null;
let videoEl = null;
const detectCanvas = new OffscreenCanvas(640, 360);
const detectCtx = detectCanvas.getContext('2d', { alpha: false, willReadFrequently: false });
const previewCtx = els.previewCanvas.getContext('2d', { alpha: false });
const playground = initPlayground({ document, canvas: els.previewCanvas, write, redraw: redrawScene });

let lastVideoTime = -1;
let lastDetectTsMs = 0;
let lastDetectorMirror = null;
let lastFramePerfMs = performance.now();
let fpsEma = 0;
let currentSeenLabels = new Set();
let capture = null;
let centerMessage = '';
let vmtStatus = { alive: false, version: '', hmdConnected: false, vmtSetup: null };
let headingBusy = false, headingFailed = false;
let headingRevision = 0;

let lastSentSpace = null;
let lastActiveLocoSource = 'gesture';
const globalLocoState = {
  globalReady: false,
  left: { active: false, x: 0.0, y: 0.0, touch: false, click: false },
  right: { active: false, x: 0.0, y: 0.0, touch: false, click: false },
};
const prevGamepadActive = { Left: false, Right: false };

function referenceFrame(space = trackingSpace(settings, vmtStatus.hmdConnected)) {
  return { attachToHmd: space !== 'room', followHmd: space === 'follow' };
}

function syncHeadingUi() {
  const available = Boolean(vmtStatus.ready && vmtStatus.hmdConnected);
  const aligned = Number.isFinite(vmtStatus.deskHeading);
  els.deskHeadingOptions.hidden = settings.cameraOnHmd || settings.spaceMode !== 'auto';
  els.btnAlignDesk.disabled = !available || headingBusy;
  els.btnAlignDesk.setAttribute('aria-busy', String(headingBusy));
  els.btnResetHeading.disabled = !aligned || headingBusy;
  const key = !available ? 'headingOffline' : headingBusy ? 'headingMeasuring' :
    headingFailed ? 'headingFailed' : aligned ? 'headingDone' : 'headingHint';
  // The status poll must not repeatedly announce the same message.
  const values = { angle: vmtStatus.deskHeading };
  if (els.headingHint.textContent !== t(key, values)) write(els.headingHint, key, values);
}

async function setDeskHeading(action) {
  if (action === 'align' && (headingBusy || !referenceFrame().followHmd)) return;
  const revision = ++headingRevision;
  headingBusy = true;
  headingFailed = false;
  syncHeadingUi();
  try {
    const ok = await window.vrApi.setDeskHeading(action);
    if (revision !== headingRevision) return;
    headingFailed = !ok;
    if (ok && isRunning && referenceFrame().followHmd) invalidateTracking();
    await refreshVmtStatus();
  } catch {
    if (revision === headingRevision) headingFailed = true;
  } finally {
    if (revision === headingRevision) {
      headingBusy = false;
      syncHeadingUi();
    }
  }
}

function clearDeskHeading() {
  headingFailed = false;
  if (headingBusy || Number.isFinite(vmtStatus.deskHeading)) setDeskHeading('reset');
}

function syncTrackingStatusToMain(force = false) {
  const space = trackingSpace(settings, vmtStatus.hmdConnected);
  if (!force && space === lastSentSpace) return;
  if (lastSentSpace !== null && lastSentSpace !== space) invalidateTracking();
  lastSentSpace = space;
  window.vrApi.setTrackingActive({ active: isRunning, ...referenceFrame(space) });
}

function readGamepadJoystick() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  let pad = null;
  for (const p of pads) {
    if (p && p.connected) {
      pad = p;
      break;
    }
  }
  if (!pad) {
    return {
      connected: false,
      left: { active: false, x: 0.0, y: 0.0, touch: false, click: false },
      right: { active: false, x: 0.0, y: 0.0, touch: false, click: false },
    };
  }

  const dz = 0.12;
  const rawLx = pad.axes[0] || 0.0;
  const rawLy = -(pad.axes[1] || 0.0);
  const lenL = Math.hypot(rawLx, rawLy);
  let lx = 0.0;
  let ly = 0.0;
  if (lenL > dz) {
    const mag = clamp((lenL - dz) / (1.0 - dz), 0.0, 1.0);
    lx = (rawLx / lenL) * mag;
    ly = (rawLy / lenL) * mag;
  }
  const lClick = Boolean(pad.buttons[10] && pad.buttons[10].pressed);
  const leftActive = lenL > dz || lClick;

  const rawRx = pad.axes[2] || 0.0;
  let rx = 0.0;
  if (Math.abs(rawRx) > dz) {
    rx = Math.sign(rawRx) * clamp((Math.abs(rawRx) - dz) / (1.0 - dz), 0.0, 1.0);
  }
  const rightActive = Math.abs(rawRx) > dz;

  return {
    connected: true,
    left: { active: leftActive, x: lx, y: ly, touch: leftActive, click: lClick },
    right: { active: rightActive, x: rx, y: 0.0, touch: rightActive, click: false },
  };
}

function getEffectiveLocoState() {
  const gp = readGamepadJoystick();
  if (settings.locoSource === 'off') {
    const empty = { active: false, x: 0.0, y: 0.0, touch: false, click: false, source: '' };
    return { left: empty, right: { ...empty }, gp };
  }

  const kbOn = settings.locoSource === 'keyboard';
  const left =
    kbOn && globalLocoState.left.active
      ? { ...globalLocoState.left, source: 'KB' }
      : gp.left.active
      ? { ...gp.left, source: 'PAD' }
      : { active: false, x: 0.0, y: 0.0, touch: false, click: false, source: '' };

  const right =
    kbOn && globalLocoState.right.active
      ? { ...globalLocoState.right, source: 'KB' }
      : gp.right.active
      ? { ...gp.right, source: 'PAD' }
      : { active: false, x: 0.0, y: 0.0, touch: false, click: false, source: '' };

  return { left, right, gp };
}

function updateLocoLiveUi(eff = getEffectiveLocoState()) {
  if (!els.locoLiveStatus) return;
  const activeParts = [];
  if (eff.left.active) {
    activeParts.push(
      `${t('left')} (${t(eff.left.source.toLowerCase())}) · ${eff.left.x.toFixed(1)}, ${eff.left.y.toFixed(1)}${eff.left.click ? ' ' + t('run') : ''}`
    );
  }
  if (eff.right.active) {
    activeParts.push(`${t('right')} (${t(eff.right.source.toLowerCase())}) · ${eff.right.x.toFixed(1)}`);
  }

  if (activeParts.length > 0) {
    els.locoLiveStatus.textContent = activeParts.join(' • ');
    els.locoLiveStatus.className = 'loco-live-pill active';
  } else if (settings.locoSource !== 'keyboard') {
    els.locoLiveStatus.textContent = t('kbDisabled');
    els.locoLiveStatus.className = 'loco-live-pill';
  } else if (globalLocoState.globalReady) {
    els.locoLiveStatus.textContent = t(eff.gp.connected ? 'kbPadReady' : 'kbReady');
    els.locoLiveStatus.className = 'loco-live-pill';
  } else {
    els.locoLiveStatus.textContent = t('kbLoading');
    els.locoLiveStatus.className = 'loco-live-pill';
  }
}

async function sendLocoConfigToMain() {
  try {
    const res = await window.vrApi.setLocoConfig({
      source: settings.locoSource,
      preset: settings.locoKeyPreset,
      sprintEnabled: Boolean(settings.locoSprint),
    });
    if (res && typeof res.globalReady === 'boolean') {
      globalLocoState.globalReady = res.globalReady;
      updateLocoLiveUi();
    }
  } catch {}
}

function setOverlay(key, values) {
  if (!key) {
    els.stageOverlay.classList.add('hidden');
  } else {
    write(els.stageMessage, key, values);
    els.stageOverlay.classList.remove('hidden');
  }
}

function updateSegmented(groupName, value) {
  const container = document.querySelector(`.segmented[data-group="${groupName}"]`);
  if (!container) return;
  for (const btn of container.querySelectorAll('button')) {
    btn.classList.toggle('active', btn.dataset.value === value);
    btn.setAttribute('aria-pressed', String(btn.dataset.value === value));
  }
}

function syncUiFromSettings() {
  updateSegmented('controlMode', settings.controlMode);
  updateSegmented('smoothLevel', settings.smoothLevel);
  updateSegmented('lensMode', settings.lensMode);
  updateSegmented('spaceMode', settings.spaceMode);
  updateSegmented('locoSource', settings.locoSource);
  updateSegmented('locoAxis', settings.locoAxis);
  updateSegmented('locoSensitivity', settings.locoSensitivity);
  updateSegmented('locoKeyPreset', settings.locoKeyPreset);

  if (els.locoGestureOptions) {
    els.locoGestureOptions.classList.toggle('hidden', settings.locoSource !== 'gesture');
  }
  if (els.locoKeyboardOptions) {
    els.locoKeyboardOptions.classList.toggle('hidden', settings.locoSource !== 'keyboard');
  }

  write(els.cameraHint, settings.invertDepth ? 'invertedHint' :
    settings.swapHands ? 'swappedHint' : settings.cameraOnHmd ? 'mountedHint' : 'deskHint');
  els.chkInvertDepth.checked = settings.invertDepth;
  els.chkInvertWrist.checked = settings.invertWrist;
  els.handStyle.hidden = settings.controlMode !== 'hands';
  els.styleRealistic.setAttribute('aria-pressed', String(settings.handStyle === 'realistic'));
  els.styleSkeleton.setAttribute('aria-pressed', String(settings.handStyle === 'skeleton'));
  syncHeadingUi();
  for (const { key, slider, value, reset, minus, plus } of rollControls) {
    slider.value = String(settings[key]);
    value.textContent = (settings[key] > 0 ? '+' : '') + settings[key] + '°';
    slider.disabled = settings.controlMode !== 'hands';
    for (const [button, degrees] of [[minus, -90], [reset, 0], [plus, 90]]) {
      button.disabled = slider.disabled;
      button.setAttribute('aria-pressed', String(settings[key] === degrees));
    }
  }
  els.tiltSlider.disabled = els.btnZeroTilt.disabled = settings.cameraOnHmd;
  els.tiltSlider.value = String(settings.cameraTiltDeg);
  els.tiltValue.textContent = `${settings.cameraTiltDeg > 0 ? '+' : ''}${settings.cameraTiltDeg}°`;
  els.chkPreview.checked = settings.previewEnabled;
  els.chkMirror.checked = Boolean(settings.mirrorFrame);
  els.chkSourceMirrored.checked = settings.sourceMirrored;
  els.chkFlipPalm.checked = Boolean(settings.flipPalm);
  if (els.chkSwapHands) els.chkSwapHands.checked = Boolean(settings.swapHands);
  els.chkCamOnHmd.checked = Boolean(settings.cameraOnHmd);
  if (els.chkGesturesEnabled) els.chkGesturesEnabled.checked = Boolean(settings.gesturesEnabled);
  if (els.chkLocoAutoSprint) els.chkLocoAutoSprint.checked = Boolean(settings.locoAutoSprint);
  if (els.chkLocoSprint) els.chkLocoSprint.checked = Boolean(settings.locoSprint);
  els.oscIp.value = settings.oscIp;
  els.oscPort.value = String(settings.oscPort);

  write(els.btnQuickMode, 'quickMode', { mode: settings.controlMode.toUpperCase() });
  write(els.btnToggleRun, isRunning ? 'stop' : 'start');
  els.btnToggleRun.setAttribute('aria-pressed', String(isRunning));
  els.viewCamera.setAttribute('aria-pressed', String(settings.previewEnabled && settings.previewMode === 'camera'));
  els.viewPose.setAttribute('aria-pressed', String(settings.previewEnabled && settings.previewMode === 'pose'));
  els.chkMirror.disabled = settings.previewMode !== 'camera' || !settings.previewEnabled;
  syncCenterUi();
  updateReadouts();
  updateLocoLiveUi();
}

function syncCenterUi() {
  els.btnCalibrate.disabled = !isRunning || Boolean(capture);
  els.btnAutoCenter.disabled = !isRunning;
  els.btnAutoCenter.setAttribute('aria-pressed', String(Boolean(capture)));
  write(els.btnAutoCenter, capture ? 'cancelCenter' : 'autoCenter');
  els.centerProgress.hidden = !capture;
  const signed = n => (n >= 0 ? '+' : '') + n.toFixed(2);
  const values = {
    x: signed(settings.centerCamX), y: signed(settings.centerCamY), d: settings.refDistM.toFixed(2),
  };
  els.calibrationStatus.title = t('centerValues', values);
  write(els.calibrationStatus, centerMessage || 'centerValues', values);
}

function updateReadouts() {
  for (const [side, el] of [['Left', els.leftReadout], ['Right', els.rightReadout]]) {
    const visible = currentSeenLabels.has(side);
    const held = holdingOffscreen(trackers[side]);
    el.classList.toggle('is-visible', visible);
    el.classList.toggle('is-held', held);
    write(el, held ? (side === 'Left' ? 'leftHeld' : 'rightHeld') : (side === 'Left' ? 'leftHand' : 'rightHand'));
    el.title = t(held ? 'handHeld' : visible ? 'handTracked' : 'handNotTracked');
  }
}

function sendIdleHandFrame(hand, stick, curls) {
  const { attachToHmd, followHmd } = referenceFrame();
  window.vrApi.sendHandFrame({
    devIdx: hand.deviceIdx, enableCode: hand.vmtEnableCode,
    pos: hand.lastPos, quat: hand.lastQuat, attachToHmd, followHmd, curls,
    triggerVal: 0, triggerClick: false, gripVal: 0, btnA: false, btnB: false, btnSys: false,
    joySource: stick.source, joyX: stick.x, joyY: stick.y, joyTouch: stick.active, joyClick: stick.click,
  });
}

function releaseOffscreenGrips() {
  const sticks = getEffectiveLocoState();
  for (const hand of Object.values(trackers)) {
    if (!holdingOffscreen(hand)) continue;
    hand.resetInputs();
    // Clear the analog grip and skeleton now, without interrupting a real stick.
    sendIdleHandFrame(hand, hand.label === 'Left' ? sticks.left : sticks.right, hand.lastCurls);
    playground.releaseHand(hand.label);
  }
  updateReadouts();
}

function setCapture(next, message = '') {
  capture = next;
  centerMessage = message;
  els.centerProgress.value = 0;
  syncCenterUi();
}

function advanceCapture(time) {
  const fresh = name => currentSeenLabels.has(name) ? trackers[name].samples.at(-1) : null;
  const state = capture.update(time, fresh('Left'), fresh('Right'));
  if (state.done) {
    if (state.center) {
      settings.spanLeft = state.spanLeft;
      settings.spanRight = state.spanRight;
      commitCenter(state.center);
    }
    setCapture(null, state.key);
    return;
  }
  if (centerMessage !== state.key) {
    centerMessage = state.key;
    write(els.calibrationStatus, state.key);
  }
  els.centerProgress.value = state.progress;
}

function resetAllTrackedPose(interrupted = false) {
  if (!interrupted) playground.release();
  currentSeenLabels.clear();
  if (capture || centerMessage) setCapture(null);
  for (const hand of Object.values(trackers)) {
    hand.resetPose({ keepAnchor: interrupted });
    if (interrupted && (hand.lastUv || hand.gripClicked)) markMissing(hand);
    else {
      hand.samples.length = 0;
      hand.resetInputs();
      hand.curlFilter.reset();
    }
  }
  updateReadouts();
}

// Never replay a held pose (including a keyboard joystick keepalive) in a new frame.
function invalidateTracking() {
  for (const hand of Object.values(trackers)) {
    if (hand.activeInVr) {
      window.vrApi.disableHand({ devIdx: hand.deviceIdx, pos: hand.lastPos, quat: hand.lastQuat, keepKeyboard: true });
    } else if (prevGamepadActive[hand.label]) {
      window.vrApi.sendJoystick({ devIdx: hand.deviceIdx, x: 0, y: 0, touch: false, click: false });
    }
  }
  clearHands();
}

function resetCenter() {
  Object.assign(settings, defaultCenter(settings.lensMode));
  invalidateTracking();
}

function setCamera(deviceId, label) {
  if (settings.cameraDeviceId && settings.cameraDeviceId !== deviceId) {
    clearDeskHeading();
    settings.sourceMirrored = false;
    resetCenter();
  }
  settings.cameraDeviceId = deviceId;
  settings.cameraLabel = label;
}

function setMount(mounted, deskSetup = false) {
  clearDeskHeading();
  settings.cameraOnHmd = mounted;
  settings.invertDepth = false;
  settings.mirrorFrame = !mounted;
  if (deskSetup) {
    Object.assign(settings, { controlMode: 'hands', spaceMode: 'auto', flipPalm: false, sourceMirrored: false,
      swapHands: false, invertWrist: DEFAULT_SETTINGS.invertWrist, cameraTiltDeg: 0, rollLeft: 0, rollRight: 0 });
    applyPresetToTrackers(true);
  }
  resetCenter();
  playground.setDefaultView(mounted ? 'back' : 'mirror');
  syncTrackingStatusToMain();
  saveSettings();
  syncUiFromSettings();
}

async function initHandLandmarker() {
  if (detector?.closed) detector = null;
  if (detector) return;
  write(els.pillDelegate, 'loadingAI');
  async function warmUp(candidate) {
    const canvas = new OffscreenCanvas(640, 360);
    canvas.getContext('2d').fillRect(0, 0, 640, 360);
    lastDetectTsMs = Math.max(lastDetectTsMs + 1, performance.now());
    try {
      const result = await candidate.detect(canvas, lastDetectTsMs);
      if (!Array.isArray(result?.landmarks)) throw new Error('noResult');
      return candidate;
    } catch (error) {
      candidate.close();
      throw error;
    }
  }
  if (useWorker) {
    try {
      detector = await warmUp(await openWorkerDetector());
    } catch (error) {
      console.warn('Worker unavailable: ' + error.message);
      useWorker = false;
    }
  }
  detector ??= await warmUp(await openDetector());
  updateDetectorBadge();
}

function updateDetectorBadge() {
  if (!detector) {
    write(els.pillDelegate, 'aiIdle');
    els.pillDelegate.className = 'pill pill-muted';
    return;
  }
  aiDelegate = detector.delegate + (useWorker ? ' · Worker' : '');
  write(els.pillDelegate, useWorker ? 'aiWorker' : 'aiBackend', { delegate: detector.delegate });
  els.pillDelegate.className = detector.delegate === 'GPU' ? 'pill pill-good' : 'pill pill-warn';
}

// getUserMedia may resolve after the permission dialog or device has timed out.
// Always close that late stream, including the temporary label discovery stream.
async function openCamera(video, id) {
  let timeout, expired = false;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => {
      expired = true;
      reject(new Error('camTimeout'));
    }, 10000);
  });
  try {
    const opening = navigator.mediaDevices.getUserMedia({ video, audio: false }).then(stream => {
      if (!expired && sessionId === id) return stream;
      for (const track of stream.getTracks()) track.stop();
      throw new Error('camDisconnected');
    });
    return await Promise.race([opening, deadline]);
  } finally {
    clearTimeout(timeout);
  }
}

let listRevision = 0;
async function enumerateVideoCameras(requestPermIfHidden = false) {
  const revision = ++listRevision;
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    return [];
  }
  let list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  if (requestPermIfHidden && list.length > 0 && list.every((d) => !d.label)) {
    const tempStream = await openCamera(settings.cameraDeviceId
      ? { deviceId: { exact: settings.cameraDeviceId } } : true, sessionId);
    for (const tr of tempStream.getTracks()) tr.stop();
    list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  }
  if (revision !== listRevision) return list;

  const prevId = settings.cameraDeviceId;
  const prevLabel = settings.cameraLabel;
  els.cameraSelect.innerHTML = '';
  list.forEach((dev, idx) => {
    const opt = document.createElement('option');
    opt.value = dev.deviceId;
    opt.dataset.label = dev.label || '';
    if (dev.label) opt.textContent = `#${idx} · ${dev.label}`;
    else write(opt, 'unnamedCamera', { index: idx });
    els.cameraSelect.appendChild(opt);
  });

  if (list.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    write(opt, 'camNotFound');
    els.cameraSelect.appendChild(opt);
    write(els.cameraMeta, 'camConnect');
    return list;
  }

  const sameName = list.filter(d => d.label && d.label === prevLabel);
  const chosen = list.find(d => prevId && d.deviceId === prevId) ||
    (sameName.length === 1 && sameName[0]);
  if (!chosen && (prevId || prevLabel) && list.some(d => d.label)) {
    // Never silently switch a missing virtual camera to a different physical one.
    const opt = document.createElement('option');
    opt.value = '';
    opt.disabled = true;
    write(opt, 'camSelectOther');
    els.cameraSelect.appendChild(opt);
    els.cameraSelect.value = '';
    write(els.cameraMeta, 'camMissing');
    return list;
  }
  els.cameraSelect.value = (chosen || list[0]).deviceId;
  write(els.cameraMeta, 'camCount', { count: list.length });
  return list;
}

function stopMediaStream() {
  if (mediaStream) {
    for (const track of mediaStream.getTracks()) {
      track.stop();
    }
    mediaStream = null;
  }
  if (videoEl) {
    videoEl.srcObject = null;
    videoEl = null;
  }
}

function setCameraBusy(busy) {
  cameraBusy = busy;
  els.btnOpenVideo.disabled = busy;
  els.btnToggleRun.disabled = busy;
  els.cameraSelect.disabled = busy;
  els.btnRefreshCameras.disabled = busy;
}

function syncScene() {
  playground.sync(settings.previewEnabled && settings.previewMode === 'pose', isRunning && settings.gesturesEnabled);
}

// Mouse interaction remains available when no camera is running. Never send
// tracking frames or change the reference space in response to a view change.
function redrawScene(loco = getEffectiveLocoState()) {
  if (!settings.previewEnabled || settings.previewMode !== 'pose') return;
  const canvas = els.previewCanvas;
  if (canvas.width !== 1280 || canvas.height !== 720) {
    canvas.width = 1280;
    canvas.height = 720;
  }
  drawPoseView(previewCtx, Object.values(trackers).filter(h => currentSeenLabels.has(h.label) || holdingOffscreen(h)),
    settings.controlMode, referenceFrame().attachToHmd, currentColors, t, playground.view, playground.cubes, settings.handStyle);
  playground.painted();
  if (isRunning) drawStickHud(previewCtx, loco, canvas.height);
}

function refreshPreview() {
  previewCtx.clearRect(0, 0, els.previewCanvas.width, els.previewCanvas.height);
  els.previewCanvas.classList.toggle('hidden', !settings.previewEnabled);
  lastPreviewMs = -Infinity;
  if (isRunning) setOverlay(settings.previewEnabled ? '' : 'previewOff');
  syncScene();
  redrawScene();
}

function setPreviewMode(mode) {
  settings.previewMode = mode;
  settings.previewEnabled = true;
  refreshPreview();
  syncUiFromSettings();
  saveSettings();
}

async function startTracking(requestedId = null) {
  if (cameraBusy || isRunning || els.replayDialog.open) return;
  setCameraBusy(true);
  const id = ++sessionId;
  let timeout;
  try {
    setOverlay('camStarting');
    if (requestedId === null) {
      const cameras = await enumerateVideoCameras(Boolean(settings.cameraLabel));
      if (!cameras.length) throw new Error('camConnect');
      if (els.cameraSelect.selectedOptions[0]?.disabled) throw new Error('camMissing');
    }
    const deviceId = requestedId ?? els.cameraSelect.value;
    // No camera is required for local video checks. Do not initialize a live
    // detector just to tear it down when the user opens a recording.
    setOverlay('aiLoading');
    await initHandLandmarker();
    setOverlay('camStarting');
    const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } };
    if (deviceId) video.deviceId = { exact: deviceId };
    mediaStream = await openCamera(video, id);
    videoEl = document.createElement('video');
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.srcObject = mediaStream;
    const track = mediaStream.getVideoTracks()[0];
    track.onended = () => {
      if (id === sessionId) stopTracking('camDisconnected');
    };
    const playbackDeadline = new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error('camTimeout')), 10000);
    });
    await Promise.race([videoEl.play(), playbackDeadline]);
    if (id !== sessionId) return;
    if (track.readyState === 'ended') throw new Error('camDisconnected');
    setCamera(track.getSettings().deviceId || deviceId, track.label || els.cameraSelect.selectedOptions[0]?.dataset.label || '');
    els.cameraSelect.value = settings.cameraDeviceId;
    saveSettings();
    if (!els.cameraSelect.selectedOptions[0]?.dataset.label) enumerateVideoCameras(false).catch(console.warn);
    lastVideoTime = -1;
    lastDetectorMirror = null;
    lastFramePerfMs = lastResultMs = performance.now();
    lastPreviewMs = -Infinity;
    detectMs = fpsEma = 0;
    isRunning = true;
    syncTrackingStatusToMain(true);
    refreshPreview();
    syncUiFromSettings();
    scheduleNextFrame();
  } catch (err) {
    if (id === sessionId) {
      if (err.message !== 'camMissing' && err.message !== 'camConnect') els.cameraSelect.value = settings.cameraDeviceId;
      stopTracking('startupError', { error: err });
    }
  } finally {
    clearTimeout(timeout);
    setCameraBusy(false);
  }
}

function cancelFrame() {
  if (vfcHandle !== null) videoEl?.cancelVideoFrameCallback(vfcHandle);
  vfcHandle = null;
  clearTimeout(loopTimer);
  loopTimer = null;
}

function clearHands() {
  resetAllTrackedPose();
  for (const hand of Object.values(trackers)) {
    hand.activeInVr = hand.missing = false;
    hand.nextReset = hand.lastSeenTime = 0;
  }
  prevGamepadActive.Left = prevGamepadActive.Right = false;
}

function stopTracking(key = 'stopped', values) {
  ++sessionId;
  isRunning = false;
  window.vrApi.setTrackingActive({ active: false, ...referenceFrame() });
  lastSentSpace = null;
  cancelFrame();
  if (frameBusy && detector) {
    detector.close();
    detector = null;
  }
  if (!detector) updateDetectorBadge();
  stopMediaStream();
  clearHands();
  refreshPreview();
  write(els.pillFps, 'idleFps');
  syncUiFromSettings();
  setOverlay(key, values);
}

async function switchCameraTo(deviceId) {
  if (cameraBusy) return;
  if (isRunning) {
    stopTracking('camSwitch');
    await startTracking(deviceId);
  } else {
    els.cameraSelect.value = deviceId;
    setCamera(deviceId, els.cameraSelect.selectedOptions[0]?.dataset.label || '');
    syncUiFromSettings();
    saveSettings();
  }
}

function scheduleNextFrame() {
  if (!isRunning) return;
  if (!document.hidden && videoEl?.requestVideoFrameCallback) {
    vfcHandle = videoEl.requestVideoFrameCallback(processVideoFrame);
  } else {
    loopTimer = setTimeout(processVideoFrame, 16);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) playground.release();
  cancelFrame();
  scheduleNextFrame();
});

function drawStickHud(ctx, effLoco, h) {
  if (!effLoco.left.active && !effLoco.right.active) return;
  const r = 24;
  const y = h - 42;
  const items = [];
  if (effLoco.left.active) items.push({ label: t('left'), st: effLoco.left, cx: 38 });
  if (effLoco.right.active) items.push({ label: t('right'), st: effLoco.right, cx: effLoco.left.active ? 102 : 38 });

  ctx.save();
  for (const { label, st, cx } of items) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.beginPath();
    ctx.arc(cx, y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, y, r, 0, Math.PI * 2);
    ctx.stroke();

    const kx = cx + st.x * (r - 4);
    const ky = y - st.y * (r - 4);
    ctx.fillStyle = st.click ? '#f43f5e' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(kx, ky, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = 'bold 11px Segoe UI, sans-serif';
    ctx.fillStyle = '#e6edf3';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, y - r - 6);
  }
  ctx.restore();
}

function drawHandOverlay(ctx, imgPts, hand, curls, palmConfident, w, h, view = settings) {
  // Landmarks and joystick anchors are in player space. Only the display is mirrored.
  const reflected = view.mirrorFrame === view.cameraOnHmd;
  if (reflected) imgPts = imgPts.map(([x, y]) => [1 - x, y]);
  const color = hand.label === 'Right' ? currentColors.rightHand : currentColors.leftHand;

  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  for (const [a, b] of HAND_CONNECTIONS) {
    ctx.beginPath();
    ctx.moveTo(imgPts[a][0] * w, imgPts[a][1] * h);
    ctx.lineTo(imgPts[b][0] * w, imgPts[b][1] * h);
    ctx.stroke();
  }

  ctx.fillStyle = color;
  for (const pt of imgPts) {
    ctx.beginPath();
    ctx.arc(pt[0] * w, pt[1] * h, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  if (hand.locoActive && hand.locoAnchorUv) {
    const ax = (reflected ? 1 - hand.locoAnchorUv[0] : hand.locoAnchorUv[0]) * w;
    const ay = hand.locoAnchorUv[1] * h;
    const r = 38;
    const kx = ax + (reflected ? -1 : 1) * hand.joyX * r;
    const ky = ay - hand.joyY * r;

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.beginPath();
    ctx.arc(ax, ay, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ax, ay, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ax - r, ay);
    ctx.lineTo(ax + r, ay);
    ctx.moveTo(ax, ay - r);
    ctx.lineTo(ax, ay + r);
    ctx.stroke();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(kx, ky);
    ctx.stroke();

    ctx.fillStyle = hand.joyClick ? '#f43f5e' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(kx, ky, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tags = [];
  if (!palmConfident) tags.push(t('side'));
  if (hand.locoActive) tags.push(t(hand.label === 'Left' ? 'walk' : 'turn'));
  if (hand.joyClick) tags.push(t('run'));
  if (hand.triggerClicked) tags.push('TRIG');
  if (hand.gripClicked) tags.push('GRIP');
  if (hand.btnAPressed) tags.push('A');
  if (hand.btnBPressed) tags.push('B');
  if (hand.btnSysPressed) tags.push('SYS');

  const label = tags.join(' · ');
  ctx.font = '600 16px Segoe UI, sans-serif';
  ctx.fillStyle = 'rgba(4,12,24,0.84)';
  const textWidth = label ? ctx.measureText(label).width : 0;
  const barWidth = 7, barPitch = 10;
  const barsWidth = (curls.length - 1) * barPitch + barWidth;
  const width = Math.max(textWidth, barsWidth);
  const lblX = clamp(Math.round(imgPts[0][0] * w) - width / 2, 10, Math.max(10, w - width - 10));
  const lblY = clamp(Math.round(imgPts[0][1] * h) + 30, 24, Math.max(24, h - 39));
  if (label) {
    ctx.fillRect(lblX - 6, lblY - 17, width + 12, 24);
    ctx.fillStyle = color;
    ctx.fillText(label, lblX + (width - textWidth) / 2, lblY);
  }

  const barY0 = Math.min(h - 28, lblY + (label ? 11 : -17));
  curls.forEach((curlV, fi) => {
    const bx = lblX + (width - barsWidth) / 2 + fi * barPitch;
    ctx.fillStyle = '#374151';
    ctx.fillRect(bx, barY0, barWidth, 24);
    const fillH = Math.round(24 * curlV);
    if (fillH > 0) {
      ctx.fillStyle = color;
      ctx.fillRect(bx, barY0 + 24 - fillH, barWidth, fillH);
    }
  });
}

async function processVideoFrame() {
  if (!isRunning) return;
  loopTimer = vfcHandle = null;
  scheduleNextFrame();
  if (frameBusy || videoEl.readyState < 2 || videoEl.currentTime === lastVideoTime) return;
  lastVideoTime = videoEl.currentTime;
  const id = sessionId;
  frameBusy = true;
  try {
    await detectFrame(id);
  } catch (error) {
    if (id !== sessionId) return;
    stopTracking('detectError', { error });
    console.error(error);
    useWorker = false;
  } finally {
    frameBusy = false;
  }
}

async function detectFrame(id) {
  const nowMs = performance.now();
  const mirror = settings.mirrorFrame;
  const correctSource = settings.sourceMirrored;
  const poseView = settings.previewMode === 'pose';
  const draw = settings.previewEnabled && !document.hidden && nowMs - lastPreviewMs >= 1000 / 30;
  const srcW = videoEl.videoWidth || 640;
  const srcH = videoEl.videoHeight || 480;
  const pScale = srcW > 1280 ? 1280 / srcW : 1.0;
  const pW = poseView ? 1280 : Math.max(1, Math.round(srcW * pScale));
  const pH = poseView ? 720 : Math.max(1, Math.round(srcH * pScale));

  const dScale = srcW > 640 ? 640 / srcW : 1.0;
  const dW = Math.max(1, Math.round(srcW * dScale));
  const dH = Math.max(1, Math.round(srcH * dScale));

  if (detectCanvas.width !== dW || detectCanvas.height !== dH) {
    detectCanvas.width = dW;
    detectCanvas.height = dH;
  }
  if (draw && (els.previewCanvas.width !== pW || els.previewCanvas.height !== pH)) {
    els.previewCanvas.width = pW;
    els.previewCanvas.height = pH;
  }

  // Feed the same pixels to MediaPipe regardless of preview preferences.
  if (correctSource) {
    detectCtx.save();
    detectCtx.translate(dW, 0);
    detectCtx.scale(-1, 1);
  }
  detectCtx.drawImage(videoEl, 0, 0, dW, dH);
  if (correctSource) detectCtx.restore();

  const detectTs = Math.max(lastDetectTsMs + 2, nowMs);
  lastDetectTsMs = detectTs;
  const started = performance.now();
  // Compare actual detector inputs. Desk setup and restoring defaults can
  // also change the source reflection without firing the checkbox handler.
  const discontinuity = lastDetectorMirror !== correctSource || nowMs - lastResultMs >= 350;
  const pending = detector.detect(detectCanvas, detectTs, discontinuity);
  lastDetectorMirror = correctSource;
  if (draw) lastPreviewMs = Math.max(lastPreviewMs + 1000 / 30, nowMs - 2);
  if (draw && !poseView) {
    previewCtx.save();
    if (mirror !== correctSource) {
      previewCtx.translate(pW, 0);
      previewCtx.scale(-1, 1);
    }
    previewCtx.drawImage(videoEl, 0, 0, pW, pH);
    previewCtx.restore();
  }
  const result = await pending;
  const done = performance.now();
  if (!isRunning || sessionId !== id || correctSource !== settings.sourceMirrored) return;
  if (detector.delegate && !aiDelegate.startsWith(detector.delegate)) updateDetectorBadge();
  if (!Array.isArray(result?.landmarks)) throw new Error('noResult');
  if (done - started > 500) return;
  if (done - lastResultMs >= 1500) clearHands();
  else if (done - lastResultMs >= 350) resetAllTrackedPose(true);
  lastResultMs = done;
  window.vrApi.trackingHeartbeat();
  const dtMs = Math.max(1, nowMs - lastFramePerfMs);
  lastFramePerfMs = nowMs;
  fpsEma = fpsEma ? 1000 / (0.9 * 1000 / fpsEma + 0.1 * dtMs) : 1000 / dtMs;
  detectMs = detectMs ? 0.9 * detectMs + 0.1 * (done - started) : done - started;
  const nowSec = nowMs / 1000;
  // A display preference must never discard an otherwise valid tracking frame.
  const showPreview = draw && settings.previewEnabled && poseView === (settings.previewMode === 'pose')
    && (poseView || mirror === settings.mirrorFrame);
  const aspectHOverW = dH / Math.max(dW, 1);

  const { attachToHmd, followHmd } = referenceFrame();
  syncTrackingStatusToMain(false);

  const effLoco = getEffectiveLocoState();
  if (!document.hidden && nowMs - lastStatsMs >= 200) {
    lastStatsMs = nowMs;
    write(els.pillFps, 'fps', { fps: Math.round(fpsEma), ms: detectMs.toFixed(1) });
    updateLocoLiveUi(effLoco);
  }

  const hands = trackHands(result, trackers, settings, nowSec, aspectHOverW, attachToHmd);
  const seenLabels = new Set(hands.map(({ hand }) => hand.label));
  // A frozen grip participates in VR and cube physics, but never in the
  // camera overlay, landmark association or either calibration routine.
  for (const hand of Object.values(trackers)) {
    if (!hand.activeInVr || seenLabels.has(hand.label)) continue;
    if (!hand.missing) markMissing(hand);
    if (holdingOffscreen(hand)) {
      hands.push({ hand, heldPose: true, smoothPos: hand.lastPalmPos,
        gestures: { gripVal: hand.lastGripVal, triggerVal: 0 }, loco: { active: false } });
    }
  }
  for (const { hand, imgPts, gestures, loco, heldPose } of hands) {
    const { label, lastPos: posePos, lastQuat: smoothQuat, lastCurls: curls } = hand;
    hand.activeInVr = true;

    const sideEff = label === 'Left' ? effLoco.left : effLoco.right;
    prevGamepadActive[label] = sideEff.source === 'PAD';

    const outJoyX = loco.active ? loco.joyX : sideEff.active ? sideEff.x : 0.0;
    const outJoyY = loco.active ? loco.joyY : sideEff.active ? sideEff.y : 0.0;
    const outJoyTouch = loco.active ? loco.joyTouch : sideEff.active;
    const outJoyClick = loco.active ? loco.joyClick : sideEff.click;

    window.vrApi.sendHandFrame({
      devIdx: hand.deviceIdx,
      enableCode: hand.vmtEnableCode,
      pos: posePos,
      quat: smoothQuat,
      attachToHmd, followHmd,
      curls,
      triggerVal: gestures.triggerVal,
      triggerClick: hand.triggerClicked,
      gripVal: gestures.gripVal,
      btnA: hand.btnAPressed,
      btnB: hand.btnBPressed,
      btnSys: hand.btnSysPressed,
      joySource: loco.active ? 'gesture' : sideEff.source,
      joyX: outJoyX,
      joyY: outJoyY,
      joyTouch: outJoyTouch,
      joyClick: outJoyClick,
    });

    if (showPreview && !poseView && !heldPose) drawHandOverlay(previewCtx, imgPts, hand, curls, gestures.palmConfident, pW, pH);
  }

  const visibilityChanged = seenLabels.size !== currentSeenLabels.size ||
    [...seenLabels].some(label => !currentSeenLabels.has(label));
  currentSeenLabels = seenLabels;
  if (seenLabels.size && centerMessage === 'noHands') setCapture(null);
  if (visibilityChanged) updateReadouts();

  // Park idle hands as before. A confirmed grip was already sent above.
  for (const [label, hand] of Object.entries(trackers)) {
    if (seenLabels.has(label) || holdingOffscreen(hand)) continue;
    const sideEff = label === 'Left' ? effLoco.left : effLoco.right;
    const pad = sideEff.source === 'PAD';
    const missingSec = nowSec - hand.lastSeenTime;
    // A long gap can skip the short hold entirely. Release hand buttons even if a stick is held.
    if (hand.activeInVr && (missingSec < 0.35 || (sideEff.active && nowSec >= hand.nextReset))) {
      if (missingSec >= 0.35) hand.nextReset = nowSec + 0.20;
      sendIdleHandFrame(hand, sideEff, missingSec < 0.35 ? hand.lastCurls : [0, 0, 0, 0, 0]);
    } else if (hand.activeInVr && missingSec >= 1.5 && !sideEff.active) {
      // Power down the device, but a hand returning within this session
      // still has a last output to blend from. Calibration clears it.
      hand.resetPose({ keepAnchor: true });
      hand.activeInVr = false;
      window.vrApi.disableHand({ devIdx: hand.deviceIdx, pos: hand.lastPos, quat: hand.lastQuat });
    } else {
      if (hand.activeInVr && nowSec >= hand.nextReset && !sideEff.active) {
        window.vrApi.resetHand(hand.deviceIdx);
        hand.nextReset = nowSec + 0.25;
      }
      if (sideEff.source !== 'KB' && (pad || prevGamepadActive[label])) {
        window.vrApi.sendJoystick({ devIdx: hand.deviceIdx, x: sideEff.x, y: sideEff.y,
          touch: pad, click: sideEff.click });
      }
    }
    prevGamepadActive[label] = pad;
  }
  // Process grip edges on every tracked frame, including those between preview paints.
  if (!document.hidden) playground.update(hands, attachToHmd);
  if (showPreview && poseView) redrawScene(effLoco);
  else if (showPreview) drawStickHud(previewCtx, effLoco, pH);
  if (capture && nowSec >= capture.start) advanceCapture(nowSec);
}

function calibrateCenter() {
  if (!isRunning || capture) return;
  const now = performance.now() / 1000;
  const visible = [...currentSeenLabels]
    .map(label => calibratedCenter(trackers[label], now, settings['span' + label])).filter(Boolean);
  if (!visible.length) {
    setCapture(null, 'noHands');
    return;
  }
  const mean = i => visible.reduce((sum, p) => sum + p[i], 0) / visible.length;
  commitCenter([mean(0), mean(1), mean(2)]);
}

function commitCenter(center) {
  [settings.centerCamX, settings.centerCamY, settings.refDistM] = center;
  invalidateTracking();
  saveSettings();
  syncCenterUi();
}

let keepSetupMessage = false;
async function recheckVmt() {
  keepSetupMessage = false;
  try {
    await window.vrApi.inspectVmt();
  } catch (error) {
    keepSetupMessage = true;
    write(els.bannerDesc, 'vmtCheckingError', { error });
  }
  await refreshVmtStatus();
}

async function refreshVmtStatus() {
  try {
    const st = await window.vrApi.getVmtStatus();
    vmtStatus = st;
    if (!st.hmdConnected) headingFailed = false;
    syncHeadingUi();
    if (isRunning) {
      syncTrackingStatusToMain(false);
    }
    if (st.listenConflict || st.unavailableReason) {
      if (st.listenConflict) write(els.pillVmt, 'vmtPortBusy');
      else write(els.pillVmt, 'vmtError', { error: st.unavailableReason });
      els.pillVmt.className = 'pill pill-warn';
    } else if (st.ready) {
      write(els.pillVmt, 'vmtOnline', { version: st.version || 'OK' });
      els.pillVmt.className = 'pill pill-good';
    } else {
      write(els.pillVmt, 'vmtWaiting');
      els.pillVmt.className = 'pill pill-warn';
    }
    els.pillVmt.title = els.pillVmt.textContent;

    const setup = st.vmtSetup;
    if (setup) {
      if (setup.ready) {
        write(els.pillDriver, 'driverReady');
        keepSetupMessage = false;
        els.pillDriver.className = 'pill pill-good';
        els.vmtBanner.classList.add('hidden');
      } else {
        write(els.pillDriver, 'driverSetup');
        els.pillDriver.className = 'pill pill-warn';
        if (!els.btnInstallVmt.disabled && !keepSetupMessage) {
          write(els.bannerDesc, setupKey(setup), { error: setup.statusText });
        }
        els.vmtBanner.classList.remove('hidden');
        els.btnInstallVmt.classList.toggle('hidden', setup.vmtInstalled);
        els.btnEnableVmt.classList.toggle(
          'hidden',
          !(setup.vmtInstalled && (!setup.vmtEnabled || setup.blockedBySafeMode))
        );
      }
    }
  } catch (error) {
    write(els.pillVmt, 'vmtCheckingError', { error });
    els.pillVmt.title = els.pillVmt.textContent;
    els.pillVmt.className = 'pill pill-warn';
  }
}

const darkMode = window.matchMedia('(prefers-color-scheme: dark)');
let activeIcon = '';
let iconSource = '';
let colorEditor;
let currentColors = palette();
const resolvedTheme = (theme = settings.theme) => theme === 'system' ? (darkMode.matches ? 'dark' : 'light') : theme;
function applyTheme(theme = settings.theme, colors = settings.colors) {
  paint(document.documentElement, theme, colors);
  const preset = resolvedTheme(theme);
  const custom = theme === 'custom';
  currentColors = custom ? colors : palette({ base: preset });
  els.leftReadout.style.setProperty('--marker', currentColors.leftHand);
  els.rightReadout.style.setProperty('--marker', currentColors.rightHand);
  const key = custom ? colors.palm + colors.tile : preset;
  if (activeIcon === key) return;
  activeIcon = key;
  els.themeIcon.src = custom ? iconUrl(iconSource, colors) : '/renderer/icons/' + preset + '.png';
  if (!window.vrApi.isSmokeTest) window.vrApi.setThemeIcon(custom ? { palm: colors.palm, tile: colors.tile } : preset);
}

function applyAppearance() {
  applyTheme();
  els.languageSelect.value = settings.locale;
  els.themeSelect.value = settings.theme;
  applyLanguage();
  syncCenterUi();
  updateReadouts();
  els.pillVmt.title = els.pillVmt.textContent;
  updateLocoLiveUi();
}

function bindEvents() {
  // Pointer clicks on a preset should leave Space available for centering.
  // Keyboard activation keeps normal button focus and accessibility behavior.
  document.addEventListener('click', event => {
    const button = event.target.closest?.('button');
    if (event.detail > 0 && button && button === document.activeElement && !button.closest('dialog')) button.blur();
  });
  els.languageSelect.addEventListener('change', () => {
    settings.locale = els.languageSelect.value;
    applyAppearance();
    redrawScene();
    saveSettings();
  });
  els.themeSelect.addEventListener('change', () => {
    if (els.themeSelect.value === 'custom' && !settings.colors) {
      els.themeSelect.value = settings.theme;
      colorEditor.open();
      return;
    }
    settings.theme = els.themeSelect.value;
    applyTheme();
    saveSettings();
  });
  darkMode.addEventListener('change', () => {
    if (settings.theme === 'system' && !colorEditor?.editing) applyTheme();
  });
  els.btnLicenses.addEventListener('click', async () => {
    let opened = false;
    try { opened = await window.vrApi.openLicenses(); } catch {}
    els.licenseError.classList.toggle('hidden', Boolean(opened));
  });

  els.btnToggleRun.addEventListener('click', () => {
    if (isRunning) stopTracking();
    else startTracking();
  });

  els.chkPreview.addEventListener('change', () => {
    settings.previewEnabled = els.chkPreview.checked;
    refreshPreview();
    syncUiFromSettings();
    saveSettings();
  });
  els.viewCamera.addEventListener('click', () => setPreviewMode('camera'));
  els.viewPose.addEventListener('click', () => setPreviewMode('pose'));
  for (const [button, style] of [[els.styleRealistic, 'realistic'], [els.styleSkeleton, 'skeleton']]) {
    button.addEventListener('click', () => {
      if (settings.handStyle === style) return;
      settings.handStyle = style;
      syncUiFromSettings();
      redrawScene();
      saveSettings();
    });
  }
  els.btnAutoCenter.addEventListener('click', () => {
    if (!isRunning) return;
    if (capture) setCapture(null);
    else setCapture(new CenterCapture(performance.now() / 1000), 'holdBoth');
  });
  els.btnCalibrate.addEventListener('click', calibrateCenter);
  els.btnDeskSetup.addEventListener('click', () => setMount(false, true));
  els.btnAlignDesk.addEventListener('click', () => setDeskHeading('align'));
  els.btnResetHeading.addEventListener('click', () => setDeskHeading('reset'));
  els.btnResetCenter.addEventListener('click', () => {
    resetCenter();
    syncUiFromSettings();
    saveSettings();
  });
  for (const { key, slider, reset, side, minus, plus } of rollControls) {
    function setRoll(deg, commit) {
      settings[key] = deg;
      trackers[side].quatFilter.reset();
      trackers[side].aimState = null;
      syncUiFromSettings();
      saveSettings(settings, commit);
    }
    slider.addEventListener('input', () => setRoll(Number(slider.value), false));
    slider.addEventListener('change', () => setRoll(Number(slider.value), true));
    reset.addEventListener('click', () => setRoll(0, true));
    minus.addEventListener('click', () => setRoll(-90, true));
    plus.addEventListener('click', () => setRoll(90, true));
  }

  els.btnQuickMode.addEventListener('click', toggleControllerMode);

  document.querySelectorAll('.segmented').forEach((groupEl) => {
    const groupName = groupEl.dataset.group;
    groupEl.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-value]');
      if (!btn) return;
      const val = btn.dataset.value;
      if (settings[groupName] === val) return;
      settings[groupName] = val;
      if (groupName === 'lensMode') {
        resetCenter();
      } else if (groupName === 'controlMode') {
        invalidateTracking();
        applyPresetToTrackers(true);
      } else if (groupName === 'smoothLevel') {
        applyPresetToTrackers(false);
      } else if (groupName === 'spaceMode') {
        syncTrackingStatusToMain(false);
      } else if (groupName === 'locoSource') {
        if (val === 'gesture' || val === 'keyboard') {
          lastActiveLocoSource = val;
        }
        if (val !== 'gesture') {
          for (const h of Object.values(trackers)) h.resetLocomotion();
        }
        sendLocoConfigToMain();
      } else if (groupName === 'locoKeyPreset') {
        sendLocoConfigToMain();
      }
      saveSettings(settings);
      syncUiFromSettings();
    });
  });

  els.tiltSlider.addEventListener('input', () => {
    settings.cameraTiltDeg = Number(els.tiltSlider.value);
    saveSettings(settings, false);
    syncUiFromSettings();
  });

  els.tiltSlider.addEventListener('change', () => {
    settings.cameraTiltDeg = Number(els.tiltSlider.value);
    saveSettings(settings, true);
    syncUiFromSettings();
  });

  els.btnZeroTilt.addEventListener('click', () => {
    settings.cameraTiltDeg = 0;
    saveSettings(settings, true);
    syncUiFromSettings();
  });

  els.chkMirror.addEventListener('change', () => {
    settings.mirrorFrame = els.chkMirror.checked;
    saveSettings(settings, true);
  });

  els.chkInvertDepth.addEventListener('change', () => {
    settings.invertDepth = els.chkInvertDepth.checked;
    // Keep the calibrated center, release held objects and discard stale filters.
    invalidateTracking();
    refreshPreview();
    syncUiFromSettings();
    saveSettings();
  });

  els.chkSourceMirrored.addEventListener('change', () => {
    settings.sourceMirrored = els.chkSourceMirrored.checked;
    resetCenter();
    refreshPreview();
    syncUiFromSettings();
    saveSettings();
  });

  for (const [control, key] of [[els.chkFlipPalm, 'flipPalm'], [els.chkInvertWrist, 'invertWrist']]) {
    control.addEventListener('change', () => {
      settings[key] = control.checked;
      for (const h of Object.values(trackers)) {
        h.quatFilter.reset();
        h.aimState = null;
      }
      saveSettings();
    });
  }

  if (els.chkSwapHands) {
    els.chkSwapHands.addEventListener('change', () => {
      if (settings.swapHands !== els.chkSwapHands.checked) {
        [settings.spanLeft, settings.spanRight] = [settings.spanRight, settings.spanLeft];
      }
      settings.swapHands = els.chkSwapHands.checked;
      invalidateTracking();
      syncUiFromSettings();
      saveSettings(settings, true);
    });
  }

  els.chkCamOnHmd.addEventListener('change', () => setMount(els.chkCamOnHmd.checked));

  if (els.chkGesturesEnabled) {
    els.chkGesturesEnabled.addEventListener('change', () => {
      settings.gesturesEnabled = els.chkGesturesEnabled.checked;
      syncScene();
      if (!settings.gesturesEnabled) {
        releaseOffscreenGrips();
        for (const h of Object.values(trackers)) {
          h.resetInputs();
        }
      }
      saveSettings(settings, true);
    });
  }

  if (els.chkLocoAutoSprint) {
    els.chkLocoAutoSprint.addEventListener('change', () => {
      settings.locoAutoSprint = els.chkLocoAutoSprint.checked;
      saveSettings(settings, true);
    });
  }

  if (els.chkLocoSprint) {
    els.chkLocoSprint.addEventListener('change', () => {
      settings.locoSprint = els.chkLocoSprint.checked;
      saveSettings(settings, true);
      sendLocoConfigToMain();
      updateLocoLiveUi();
    });
  }

  els.cameraSelect.addEventListener('change', () => {
    switchCameraTo(els.cameraSelect.value);
  });

  const refreshCameras = () => enumerateVideoCameras(false).catch(err => {
    write(els.cameraMeta, 'camRefreshFailed', { error: err });
  });
  els.btnRefreshCameras.addEventListener('click', refreshCameras);
  navigator.mediaDevices?.addEventListener?.('devicechange', () => {
    if (!cameraBusy) refreshCameras();
  });

  els.btnApplyOsc.addEventListener('click', async () => {
    releaseOffscreenGrips();
    settings.oscIp = els.oscIp.value.trim() || '127.0.0.1';
    settings.oscPort = sanitizeSettings({ oscPort: els.oscPort.value }).oscPort;
    els.oscPort.value = settings.oscPort;
    saveSettings(settings, true);
    await window.vrApi.setEndpoint(settings.oscIp, settings.oscPort);
  });

  els.btnResetSettings.addEventListener('click', async () => {
    clearDeskHeading();
    const { cameraDeviceId, cameraLabel, locale, theme, colors } = settings;
    Object.assign(settings, DEFAULT_SETTINGS, { cameraDeviceId, cameraLabel, locale, theme, colors });
    playground.setDefaultView('mirror');
    invalidateTracking();
    applyPresetToTrackers(true);
    refreshPreview();
    saveSettings(settings, true);
    await window.vrApi.setEndpoint(settings.oscIp, settings.oscPort);
    await sendLocoConfigToMain();
    syncTrackingStatusToMain(false);
    syncUiFromSettings();
  });

  els.btnRefreshVmt.addEventListener('click', recheckVmt);

  els.btnEnableVmt.addEventListener('click', async () => {
    const result = await window.vrApi.enableVmtSettings().catch(err => ({ error: err.message }));
    keepSetupMessage = !result.ok;
    if (!result.ok) write(els.bannerDesc, 'vmtEnableError', { error: result.error });
    await refreshVmtStatus();
  });

  els.btnInstallVmt.addEventListener('click', async () => {
    els.btnInstallVmt.disabled = true;
    els.installProgressWrap.classList.remove('hidden');
    els.installProgressBar.style.width = '5%';
    write(els.bannerDesc, 'vmtDownloading');
    const unsub = window.vrApi.onVmtInstallProgress((prog) => {
      if (prog && prog.percent !== null) {
        els.installProgressBar.style.width = `${prog.percent}%`;
        write(els.bannerDesc, 'vmtProgress', { percent: prog.percent });
      }
    });
    const res = await window.vrApi.installVmtDriver().catch(err => ({ error: err.message }));
    unsub();
    els.btnInstallVmt.disabled = false;
    if (res && res.ok) {
      await recheckVmt();
      els.installProgressBar.style.width = '100%';
      write(els.bannerDesc, 'vmtLaunched');
    } else {
      write(els.bannerDesc, 'vmtInstallError', { error: res?.error });
    }
    keepSetupMessage = true;
  });

  window.addEventListener('beforeunload', () => {
    if (saveDebounceTimer) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = null;
      writeSettingsToMain({ ...settings });
    }
  });

  window.vrApi.onLocoState((data) => {
    if (!data || typeof data !== 'object') return;
    if (typeof data.globalReady === 'boolean') globalLocoState.globalReady = data.globalReady;
    if (data.left) globalLocoState.left = data.left;
    if (data.right) globalLocoState.right = data.right;
    updateLocoLiveUi();
  });

  window.addEventListener('keydown', (ev) => {
    if (els.replayDialog.open || colorEditor?.editing || ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key === 'Escape') {
      if (capture) setCapture(null);
      else releaseOffscreenGrips();
      return;
    }
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (ev.key === ' ' && (tag === 'BUTTON' || tag === 'SUMMARY')) return;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    if (ev.repeat && !['BracketLeft', 'BracketRight'].includes(ev.code)) return;
    const key = ev.key;
    const lower = key.toLowerCase();

    if (key === ' ') {
      ev.preventDefault();
      calibrateCenter();
    } else if (lower === 'v' || ev.code === 'KeyV') {
      setPreviewMode(settings.previewMode === 'pose' ? 'camera' : 'pose');
    } else if (lower === 'l' || ev.code === 'KeyL') {
      if (settings.locoSource === 'off') {
        settings.locoSource = lastActiveLocoSource || 'gesture';
      } else {
        lastActiveLocoSource = settings.locoSource;
        settings.locoSource = 'off';
        for (const h of Object.values(trackers)) h.resetLocomotion();
      }
      saveSettings(settings, true);
      sendLocoConfigToMain();
      syncUiFromSettings();
    } else if (lower === 'g' || ev.code === 'KeyG') {
      toggleControllerMode();
    } else if (
      (lower === 's' || ev.code === 'KeyS') &&
      !(settings.locoSource === 'keyboard' && settings.locoKeyPreset === 'wasd')
    ) {
      const levels = ['low', 'med', 'high'];
      settings.smoothLevel = levels[(levels.indexOf(settings.smoothLevel) + 1) % levels.length];
      applyPresetToTrackers(false);
      saveSettings(settings, true);
      syncUiFromSettings();
    } else if (
      (lower === 'w' || ev.code === 'KeyW') &&
      !(settings.locoSource === 'keyboard' && settings.locoKeyPreset === 'wasd')
    ) {
      settings.lensMode = settings.lensMode === 'wide' ? 'normal' : 'wide';
      resetCenter();
      saveSettings(settings, true);
      syncUiFromSettings();
    } else if (lower === 'f' || ev.code === 'KeyF') {
      settings.flipPalm = !settings.flipPalm;
      for (const h of Object.values(trackers)) {
        h.quatFilter.reset();
        h.aimState = null;
      }
      saveSettings(settings, true);
      syncUiFromSettings();
    } else if (lower === 'm' || ev.code === 'KeyM') {
      if (els.chkMirror.disabled) return;
      settings.mirrorFrame = !settings.mirrorFrame;
      saveSettings(settings, true);
      syncUiFromSettings();
    } else if (lower === 'h' || ev.code === 'KeyH') {
      const modes = ['auto', 'hmd', 'room'];
      settings.spaceMode = modes[(modes.indexOf(settings.spaceMode) + 1) % modes.length];
      saveSettings(settings, true);
      syncTrackingStatusToMain(false);
      syncUiFromSettings();
    } else if (lower === 'c' || ev.code === 'KeyC') {
      setMount(!settings.cameraOnHmd);
    } else if (key === '[' || ev.code === 'BracketLeft') {
      if (settings.cameraOnHmd) return;
      settings.cameraTiltDeg = clamp(settings.cameraTiltDeg - 5, -60, 60);
      saveSettings(settings, true);
      syncUiFromSettings();
    } else if (key === ']' || ev.code === 'BracketRight') {
      if (settings.cameraOnHmd) return;
      settings.cameraTiltDeg = clamp(settings.cameraTiltDeg + 5, -60, 60);
      saveSettings(settings, true);
      syncUiFromSettings();
    } else if (lower === 'n' || ev.code === 'KeyN') {
      const opts = Array.from(els.cameraSelect.options).filter((o) => o.value);
      if (opts.length > 1) {
        const curIdx = opts.findIndex((o) => o.value === settings.cameraDeviceId);
        const nextOpt = opts[(curIdx + 1) % opts.length];
        switchCameraTo(nextOpt.value);
      }
    } else if (/^[0-5]$/.test(key)) {
      const idx = Number(key);
      const opt = els.cameraSelect.options[idx];
      if (opt && opt.value && opt.value !== settings.cameraDeviceId) {
        switchCameraTo(opt.value);
      }
    }
  });
}

function toggleControllerMode() {
  settings.controlMode = settings.controlMode === 'wand' ? 'hands' : 'wand';
  invalidateTracking();
  applyPresetToTrackers(true);
  saveSettings();
  syncUiFromSettings();
}

async function runSmokeTest() {
  try {
    await initHandLandmarker();
    const smokeCanvas = new OffscreenCanvas(640, 360);
    const context = smokeCanvas.getContext('2d');
    for (let i = 0; i < 5; i++) {
      context.fillStyle = i % 2 ? '#e5e7eb' : '#111827';
      context.fillRect(0, 0, 640, 360);
      const res = await detector.detect(smokeCanvas, ++lastDetectTsMs);
      if (!Array.isArray(res?.landmarks)) throw new Error('Unexpected HandLandmarkerResult format');
    }
    detector.close();
    window.vrApi.reportSmokeResult({ ok: true, delegate: aiDelegate });
  } catch (err) {
    window.vrApi.reportSmokeResult({
      ok: false,
      error: err && err.stack ? err.stack : String(err),
    });
  }
}

async function bootstrap() {
  iconSource = await (await fetch('/renderer/veylohand.svg')).text();
  if (!window.vrApi.isSmokeTest) {
    await loadPersistedSettings();
  }
  initPanels(document);
  colorEditor = initColorEditor({ document, settings, source: iconSource, resolvedTheme, preview: applyTheme, write,
    commit(colors) {
      settings.colors = colors;
      settings.theme = 'custom';
      applyAppearance();
      saveSettings();
    },
  });
  applyAppearance();
  applyPresetToTrackers(false);
  playground.setDefaultView(settings.cameraOnHmd ? 'back' : 'mirror');
  refreshPreview();
  syncUiFromSettings();
  bindEvents();

  if (window.vrApi.isSmokeTest) {
    await runSmokeTest();
    return;
  }

  setCameraBusy(true);
  initReplay({
    document, t, write, drawHandOverlay,
    begin() {
      stopTracking('replayFinished');
      detector?.close();
      detector = null;
      updateDetectorBadge();
      return { settings: { ...settings }, colors: currentColors, ...referenceFrame() };
    },
  });
  const info = await window.vrApi.getAppInfo();
  document.getElementById('appVersion').textContent = '· v' + info.version;
  await window.vrApi.setEndpoint(settings.oscIp, settings.oscPort);
  await sendLocoConfigToMain();
  await refreshVmtStatus();
  setInterval(refreshVmtStatus, 1000);

  setOverlay('aiLoading');
  setInterval(() => {
    if (isRunning && performance.now() - lastResultMs > 4000) {
      stopTracking('camPaused');
    }
  }, 500);
  setCameraBusy(false);
  await startTracking();
}

bootstrap().catch((err) => {
  console.error(err);
  if (window.vrApi && window.vrApi.isSmokeTest) {
    window.vrApi.reportSmokeResult({ ok: false, error: err && err.message ? err.message : String(err) });
  } else {
    setCameraBusy(false);
    setOverlay('startupError', { error: err });
  }
});
