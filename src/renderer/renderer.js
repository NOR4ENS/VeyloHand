import { openDetector, openWorkerDetector } from './detector.mjs';
import { createLocalizer, preferredLanguage, setupKey } from './i18n.mjs';
import { palette, paint, iconUrl } from './palette.mjs';
import { initColorEditor } from './colorEditor.mjs';
import { initPanels } from './panels.mjs';
import { cameraToVr, calibratedCenter } from '../shared/cameraPose.mjs';
import {
  LEFT_DEVICE_IDX,
  RIGHT_DEVICE_IDX,
  VMT_ENABLE_LEFT_KNUCKLES,
  VMT_ENABLE_RIGHT_KNUCKLES,
  HAND_CONNECTIONS,
  HAND_PALM_OFFSET_LEFT,
  HAND_PALM_OFFSET_RIGHT,
  LENS_PRESETS,
  HandTrackerState,
  clamp,
  quatApply,
  compute3dFingerCurls,
  computePinchStrength,
  compute6DofPose,
  resolveHandLabel,
  assignHandDetections,
  evaluateLocomotion,
  evaluateHandGestures,
} from '/shared/handMath.mjs';

const STORAGE_KEY = 'vrHandTrackingSettings.v1';

const DEFAULT_SETTINGS = {
  locale: preferredLanguage(null, null, navigator.language),
  theme: 'system',
  colors: null,
  previewEnabled: true,
  cameraDeviceId: '',
  cameraLabel: '',
  controlMode: 'hands',
  gesturesEnabled: true,
  smoothLevel: 'med',
  lensMode: 'wide',
  spaceMode: 'auto',
  cameraTiltDeg: 0,
  mirrorFrame: true,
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
  centerCamX: 0.0,
  centerCamY: -0.04,
  refDistM: LENS_PRESETS.wide.refDist,
};

const VALID_ENUMS = {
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
  merged.centerCamX = Number.isFinite(Number(merged.centerCamX)) ? Number(merged.centerCamX) : DEFAULT_SETTINGS.centerCamX;
  merged.centerCamY = Number.isFinite(Number(merged.centerCamY)) ? Number(merged.centerCamY) : DEFAULT_SETTINGS.centerCamY;
  merged.refDistM = Number.isFinite(Number(merged.refDistM)) ? Number(merged.refDistM) : DEFAULT_SETTINGS.refDistM;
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
  stageOverlay: document.getElementById('stageOverlay'),
  stageMessage: document.getElementById('stageMessage'),
  btnToggleRun: document.getElementById('btnToggleRun'),
  btnCalibrate: document.getElementById('btnCalibrate'),
  btnQuickMode: document.getElementById('btnQuickMode'),
  calibrationStatus: document.getElementById('calibrationStatus'),
  cameraSelect: document.getElementById('cameraSelect'),
  btnRefreshCameras: document.getElementById('btnRefreshCameras'),
  cameraMeta: document.getElementById('cameraMeta'),
  tiltSlider: document.getElementById('tiltSlider'),
  tiltValue: document.getElementById('tiltValue'),
  btnZeroTilt: document.getElementById('btnZeroTilt'),
  chkMirror: document.getElementById('chkMirror'),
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

const trackers = {
  Left: new HandTrackerState('Left', LEFT_DEVICE_IDX, VMT_ENABLE_LEFT_KNUCKLES),
  Right: new HandTrackerState('Right', RIGHT_DEVICE_IDX, VMT_ENABLE_RIGHT_KNUCKLES),
};

for (const hand of Object.values(trackers)) {
  hand.samples = [];
  hand.missing = false;
  hand.nextReset = 0;
}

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

let lastVideoTime = -1;
let lastDetectTsMs = 0;
let lastFramePerfMs = performance.now();
let fpsEma = 0;
let currentSeenLabels = new Set();
let vmtStatus = { alive: false, version: '', hmdConnected: false, vmtSetup: null };

let lastSentAttachToHmd = null;
let lastActiveLocoSource = 'gesture';
const globalLocoState = {
  globalReady: false,
  left: { active: false, x: 0.0, y: 0.0, touch: false, click: false },
  right: { active: false, x: 0.0, y: 0.0, touch: false, click: false },
};
const prevGamepadActive = { Left: false, Right: false };

function computeAttachToHmd() {
  if (settings.spaceMode === 'hmd') return true;
  if (settings.spaceMode === 'room') return false;
  return Boolean(vmtStatus.hmdConnected);
}

function syncTrackingStatusToMain(force = false) {
  const attachToHmd = computeAttachToHmd();
  if (!force && attachToHmd === lastSentAttachToHmd) return;
  if (lastSentAttachToHmd !== null && lastSentAttachToHmd !== attachToHmd) resetAllTrackedPose();
  lastSentAttachToHmd = attachToHmd;
  window.vrApi.setTrackingActive({ active: isRunning, attachToHmd });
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

  els.tiltSlider.value = String(settings.cameraTiltDeg);
  els.tiltValue.textContent = `${settings.cameraTiltDeg > 0 ? '+' : ''}${settings.cameraTiltDeg}°`;
  els.chkPreview.checked = settings.previewEnabled;
  els.chkMirror.checked = Boolean(settings.mirrorFrame);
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
  const signed = n => (n >= 0 ? '+' : '') + n.toFixed(2);
  write(els.calibrationStatus, 'centerValues', {
    x: signed(settings.centerCamX), y: signed(settings.centerCamY), d: settings.refDistM.toFixed(2),
  });
  updateLocoLiveUi();
}

function resetAllTrackedPose() {
  currentSeenLabels.clear();
  for (const hand of Object.values(trackers)) {
    hand.samples.length = 0;
    hand.resetPose();
    hand.resetInputs();
    hand.curlFilter.reset();
  }
}

async function initHandLandmarker() {
  if (detector) return;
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
  aiDelegate = detector.delegate + (useWorker ? ' · Worker' : '');
  write(els.pillDelegate, useWorker ? 'aiWorker' : 'aiBackend', { delegate: detector.delegate });
  els.pillDelegate.className = detector.delegate === 'GPU' ? 'pill pill-good' : 'pill pill-warn';
}

async function enumerateVideoCameras(requestPermIfHidden = true) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    return [];
  }
  let list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  if (requestPermIfHidden && list.length > 0 && list.every((d) => !d.label)) {
    try {
      const tempStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      for (const tr of tempStream.getTracks()) tr.stop();
      list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    } catch {}
  }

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

  const chosen = list.find(d => prevId && d.deviceId === prevId) ||
    list.find(d => d.label && d.label === prevLabel) || list[0];
  els.cameraSelect.value = chosen.deviceId;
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
  }
}

function setCameraBusy(busy) {
  cameraBusy = busy;
  els.btnToggleRun.disabled = busy;
  els.cameraSelect.disabled = busy;
  els.btnRefreshCameras.disabled = busy;
}

function refreshPreview() {
  els.previewCanvas.classList.toggle('hidden', !settings.previewEnabled);
  lastPreviewMs = -Infinity;
  if (isRunning) setOverlay(settings.previewEnabled ? '' : 'previewOff');
}

async function startTracking(requestedId = null) {
  if (cameraBusy || isRunning) return;
  setCameraBusy(true);
  const id = ++sessionId;
  let timeout;
  try {
    await initHandLandmarker();
    setOverlay('camStarting');
    if (requestedId === null) {
      const cameras = await enumerateVideoCameras(Boolean(settings.cameraLabel));
      if (!cameras.length) throw new Error('camConnect');
    }
    const deviceId = requestedId ?? els.cameraSelect.value;
    const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } };
    if (deviceId) video.deviceId = { exact: deviceId };
    const deadline = new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error('camTimeout')), 10000);
    });
    const opening = navigator.mediaDevices.getUserMedia({ video, audio: false }).then(stream => {
      if (id !== sessionId) {
        stream.getTracks().forEach(track => track.stop());
        throw new Error('camDisconnected');
      }
      return stream;
    });
    mediaStream = await Promise.race([opening, deadline]);
    videoEl = document.createElement('video');
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.srcObject = mediaStream;
    const track = mediaStream.getVideoTracks()[0];
    track.onended = () => {
      if (id === sessionId) stopTracking('camDisconnected');
    };
    await Promise.race([videoEl.play(), deadline]);
    if (id !== sessionId) return;
    if (track.readyState === 'ended') throw new Error('camDisconnected');
    settings.cameraDeviceId = track.getSettings().deviceId || deviceId;
    settings.cameraLabel = track.label || els.cameraSelect.selectedOptions[0]?.dataset.label || '';
    els.cameraSelect.value = settings.cameraDeviceId;
    saveSettings();
    if (!els.cameraSelect.selectedOptions[0]?.dataset.label) enumerateVideoCameras(false).catch(console.warn);
    lastVideoTime = -1;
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
      els.cameraSelect.value = settings.cameraDeviceId;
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
  window.vrApi.setTrackingActive({ active: false, attachToHmd: computeAttachToHmd() });
  lastSentAttachToHmd = null;
  cancelFrame();
  stopMediaStream();
  clearHands();
  previewCtx.clearRect(0, 0, els.previewCanvas.width, els.previewCanvas.height);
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
    settings.cameraDeviceId = deviceId;
    settings.cameraLabel = els.cameraSelect.selectedOptions[0]?.dataset.label || '';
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
    ctx.fillText(label, cx - 4, y - r - 6);
  }
  ctx.restore();
}

function drawHandOverlay(ctx, imgPts, hand, smoothPos, curls, palmConfident, w, h) {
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
    const ax = hand.locoAnchorUv[0] * w;
    const ay = hand.locoAnchorUv[1] * h;
    const r = 38;
    const kx = ax + hand.joyX * r;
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

  const tags = [t(hand.label.toLowerCase())];
  if (!palmConfident) tags.push(t('side'));
  if (hand.locoActive) tags.push(t(hand.label === 'Left' ? 'walk' : 'turn'));
  if (hand.joyClick) tags.push(t('run'));
  if (hand.triggerClicked) tags.push('TRIG');
  if (hand.gripClicked) tags.push('GRIP');
  if (hand.btnAPressed) tags.push('A');
  if (hand.btnBPressed) tags.push('B');
  if (hand.btnSysPressed) tags.push('SYS');

  const lblX = Math.max(8, Math.round(imgPts[0][0] * w) - 60);
  const lblY = Math.max(24, Math.round(imgPts[0][1] * h) - 14);
  const posText = `${tags.join(':')} (${smoothPos[0].toFixed(2)},${smoothPos[1].toFixed(2)},${smoothPos[2].toFixed(2)})`;

  ctx.font = 'bold 14px Segoe UI, sans-serif';
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  const tw = ctx.measureText(posText).width;
  ctx.fillRect(lblX - 4, lblY - 14, tw + 8, 18);
  ctx.fillStyle = color;
  ctx.fillText(posText, lblX, lblY);

  const barY0 = Math.min(h - 28, lblY + 8);
  curls.forEach((curlV, fi) => {
    const bx = lblX + fi * 10;
    ctx.fillStyle = '#374151';
    ctx.fillRect(bx, barY0, 7, 24);
    const fillH = Math.round(24 * curlV);
    if (fillH > 0) {
      ctx.fillStyle = color;
      ctx.fillRect(bx, barY0 + 24 - fillH, 7, fillH);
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
    detector?.close();
    detector = null;
    useWorker = false;
  } finally {
    frameBusy = false;
  }
}

async function detectFrame(id) {
  const nowMs = performance.now();
  const mirror = settings.mirrorFrame;
  const draw = settings.previewEnabled && !document.hidden && nowMs - lastPreviewMs >= 1000 / 30;
  const srcW = videoEl.videoWidth || 640;
  const srcH = videoEl.videoHeight || 480;
  const pScale = srcW > 1280 ? 1280 / srcW : 1.0;
  const pW = Math.max(1, Math.round(srcW * pScale));
  const pH = Math.max(1, Math.round(srcH * pScale));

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

  detectCtx.save();
  if (settings.mirrorFrame) {
    detectCtx.translate(dW, 0);
    detectCtx.scale(-1, 1);
  }
  detectCtx.drawImage(videoEl, 0, 0, dW, dH);
  detectCtx.restore();

  const detectTs = Math.max(lastDetectTsMs + 0.1, nowMs);
  lastDetectTsMs = detectTs;
  const started = performance.now();
  const pending = detector.detect(detectCanvas, detectTs);
  if (draw) {
    lastPreviewMs = Math.max(lastPreviewMs + 1000 / 30, nowMs - 2);
    previewCtx.save();
    if (mirror) {
      previewCtx.translate(pW, 0);
      previewCtx.scale(-1, 1);
    }
    previewCtx.drawImage(videoEl, 0, 0, pW, pH);
    previewCtx.restore();
  }
  const result = await pending;
  const done = performance.now();
  if (!Array.isArray(result?.landmarks)) throw new Error('noResult');
  if (!isRunning || sessionId !== id || mirror !== settings.mirrorFrame || done - started > 500) return;
  if (done - lastResultMs >= 1500) clearHands();
  else if (done - lastResultMs >= 350) resetAllTrackedPose();
  lastResultMs = done;
  window.vrApi.trackingHeartbeat();
  const dtMs = Math.max(1, nowMs - lastFramePerfMs);
  lastFramePerfMs = nowMs;
  fpsEma = fpsEma ? 1000 / (0.9 * 1000 / fpsEma + 0.1 * dtMs) : 1000 / dtMs;
  detectMs = detectMs ? 0.9 * detectMs + 0.1 * (done - started) : done - started;
  const nowSec = nowMs / 1000;
  const showPreview = draw && settings.previewEnabled;
  const landmarksList = result?.landmarks || [];
  const worldList = result?.worldLandmarks || [];
  const handednessList = result?.handedness || result?.handednesses || [];

  const lensCfg = LENS_PRESETS[settings.lensMode] || LENS_PRESETS.wide;
  const focalX = lensCfg.focalX;
  const aspectHOverW = dH / Math.max(dW, 1);

  const attachToHmd = computeAttachToHmd();
  syncTrackingStatusToMain(false);

  const effLoco = getEffectiveLocoState();
  if (!document.hidden && nowMs - lastStatsMs >= 200) {
    lastStatsMs = nowMs;
    write(els.pillFps, 'fps', { fps: Math.round(fpsEma), ms: detectMs.toFixed(1) });
    updateLocoLiveUi(effLoco);
  }

  const rawDetections = [];
  for (let i = 0; i < landmarksList.length && i < worldList.length && i < handednessList.length; i++) {
    const rawCat = handednessList[i]?.[0]?.categoryName || 'Right';
    const rawLabel = resolveHandLabel(rawCat, settings.mirrorFrame, settings.swapHands);
    const lm = landmarksList[i];
    const valid = points => points?.length === 21 && points.every(p =>
      Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z ?? 0));
    if (!valid(lm) || !valid(worldList[i])) continue;
    const uv = [
      0.25 * (lm[0].x + lm[5].x + lm[9].x + lm[17].x),
      0.25 * (lm[0].y + lm[5].y + lm[9].y + lm[17].y),
    ];
    rawDetections.push({ index: i, rawLabel, uv, score: handednessList[i]?.[0]?.score });
  }

  const assigned = assignHandDetections(rawDetections, trackers, nowSec);
  const seenLabels = new Set();

  for (const { index: i, label, uv: curUv } of assigned) {
    if (seenLabels.has(label) || !trackers[label]) continue;
    seenLabels.add(label);

    const imgPts = landmarksList[i].map((p) => [p.x, p.y, p.z || 0]);
    const worldPts = worldList[i].map((p) => [p.x, p.y, p.z || 0]);

    const hand = trackers[label];
    if (hand.missing && nowSec - hand.lastSeenTime >= 0.35) hand.resetPose();
    hand.missing = false;
    hand.nextReset = 0;
    hand.lastSeenTime = nowSec;
    hand.lastUv = curUv;

    const pose = compute6DofPose(
      imgPts,
      worldPts,
      label,
      aspectHOverW,
      settings.cameraOnHmd,
      settings.controlMode,
      settings.cameraOnHmd ? 0.0 : settings.cameraTiltDeg,
      focalX,
      settings.flipPalm
    );
    if (![pose.camX, pose.camY, pose.distM, ...pose.quat].every(Number.isFinite)) {
      seenLabels.delete(label);
      continue;
    }
    hand.samples.push({ time: nowSec, camX: pose.camX, camY: pose.camY, distM: pose.distM });
    if (hand.samples.length > 15) hand.samples.shift();
    const smoothPos = hand.filterPosition(cameraToVr(pose, settings, lensCfg, attachToHmd), nowSec);
    const smoothQuat = hand.quatFilter.filter(pose.quat, nowSec);

    let posePos = smoothPos;
    if (settings.controlMode === 'hands') {
      const palmOff = label === 'Right' ? HAND_PALM_OFFSET_RIGHT : HAND_PALM_OFFSET_LEFT;
      const rotatedOff = quatApply(smoothQuat, palmOff);
      posePos = [
        smoothPos[0] - rotatedOff[0],
        smoothPos[1] - rotatedOff[1],
        smoothPos[2] - rotatedOff[2],
      ];
    }

    const rawCurls = compute3dFingerCurls(worldPts);
    const curls = hand.curlFilter.filter(rawCurls, nowSec).map((v) => clamp(v, 0.0, 1.0));

    const rawPinches = [
      computePinchStrength(imgPts, worldPts, 8, aspectHOverW),
      computePinchStrength(imgPts, worldPts, 12, aspectHOverW),
      computePinchStrength(imgPts, worldPts, 16, aspectHOverW),
      computePinchStrength(imgPts, worldPts, 20, aspectHOverW),
    ];
    const [pIdx, pMid, pRing, pPinky] = hand.pinchFilter.filter(rawPinches, nowSec);

    const loco = evaluateLocomotion(
      hand,
      smoothPos,
      curUv,
      curls,
      pIdx,
      pMid,
      pRing,
      {
        enabled: settings.locoSource === 'gesture',
        axis: settings.locoAxis,
        sensitivity: settings.locoSensitivity,
        autoSprint: settings.locoAutoSprint,
      }
    );

    const gestures = evaluateHandGestures(
      hand,
      curls,
      pIdx,
      pMid,
      pRing,
      pPinky,
      pose.palmFacing,
      settings.controlMode,
      nowSec,
      {
        enabled: Boolean(settings.gesturesEnabled),
        locoUsingMiddle: settings.locoSource === 'gesture',
        locoActive: loco.active,
      }
    );

    hand.lastPos = posePos;
    hand.lastQuat = smoothQuat;
    hand.lastCurls = curls;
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
      attachToHmd,
      curls,
      triggerVal: gestures.triggerVal,
      triggerClick: hand.triggerClicked,
      gripVal: gestures.gripVal,
      btnA: hand.btnAPressed,
      btnB: hand.btnBPressed,
      btnSys: hand.btnSysPressed,
      joyX: outJoyX,
      joyY: outJoyY,
      joyTouch: outJoyTouch,
      joyClick: outJoyClick,
    });

    if (showPreview) drawHandOverlay(previewCtx, imgPts, hand, smoothPos, curls, gestures.palmConfident, pW, pH);
  }

  currentSeenLabels = seenLabels;

  // Руки, вышедшие из кадра
  for (const [label, hand] of Object.entries(trackers)) {
    if (seenLabels.has(label)) continue;
    const sideEff = label === 'Left' ? effLoco.left : effLoco.right;
    const pad = sideEff.source === 'PAD';
    const missingSec = nowSec - hand.lastSeenTime;
    if (hand.activeInVr && !hand.missing) {
      // Release buttons and their debounce state together, retaining the last visible fingers briefly.
      const curls = hand.lastCurls;
      hand.resetInputs();
      hand.lastCurls = curls;
      hand.pinchFilter.reset();
      hand.curlFilter.reset();
      hand.samples.length = 0;
      hand.missing = true;
    }
    // A long gap can skip the short hold entirely. Release hand buttons even if a stick is held.
    if (hand.activeInVr && (missingSec < 0.35 || (sideEff.active && nowSec >= hand.nextReset))) {
      if (missingSec >= 0.35) hand.nextReset = nowSec + 0.20;
      window.vrApi.sendHandFrame({
        devIdx: hand.deviceIdx, enableCode: hand.vmtEnableCode,
        pos: hand.lastPos, quat: hand.lastQuat, attachToHmd,
        curls: missingSec < 0.35 ? hand.lastCurls : [0, 0, 0, 0, 0],
        triggerVal: 0, triggerClick: false, gripVal: 0, btnA: false, btnB: false, btnSys: false,
        joyX: sideEff.x, joyY: sideEff.y, joyTouch: sideEff.active, joyClick: sideEff.click,
      });
    } else if (hand.activeInVr && missingSec >= 1.5 && !sideEff.active) {
      hand.resetPose();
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
  if (showPreview) drawStickHud(previewCtx, effLoco, pH);
}

function calibrateCenter() {
  const now = performance.now() / 1000;
  const visible = [...currentSeenLabels].map(label => calibratedCenter(trackers[label], now)).filter(Boolean);
  if (!visible.length) {
    write(els.calibrationStatus, 'noHands');
    return;
  }
  const mean = i => visible.reduce((sum, p) => sum + p[i], 0) / visible.length;
  settings.centerCamX = mean(0);
  settings.centerCamY = mean(1);
  settings.refDistM = mean(2);
  resetAllTrackedPose();
  saveSettings();
  syncUiFromSettings();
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
  els.pillVmt.title = els.pillVmt.textContent;
  updateLocoLiveUi();
}

function bindEvents() {
  els.languageSelect.addEventListener('change', () => {
    settings.locale = els.languageSelect.value;
    applyAppearance();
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
    saveSettings();
  });
  els.btnCalibrate.addEventListener('click', calibrateCenter);

  els.btnQuickMode.addEventListener('click', () => {
    settings.controlMode = settings.controlMode === 'wand' ? 'hands' : 'wand';
    applyPresetToTrackers(true);
    saveSettings(settings);
    syncUiFromSettings();
  });

  document.querySelectorAll('.segmented').forEach((groupEl) => {
    const groupName = groupEl.dataset.group;
    groupEl.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-value]');
      if (!btn) return;
      const val = btn.dataset.value;
      settings[groupName] = val;
      if (groupName === 'lensMode') {
        settings.refDistM = (LENS_PRESETS[val] || LENS_PRESETS.wide).refDist;
        resetAllTrackedPose();
      } else if (groupName === 'controlMode') {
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
    resetAllTrackedPose();
    saveSettings(settings, true);
  });

  els.chkFlipPalm.addEventListener('change', () => {
    settings.flipPalm = els.chkFlipPalm.checked;
    for (const h of Object.values(trackers)) h.quatFilter.reset();
    saveSettings(settings, true);
  });

  if (els.chkSwapHands) {
    els.chkSwapHands.addEventListener('change', () => {
      settings.swapHands = els.chkSwapHands.checked;
      resetAllTrackedPose();
      saveSettings(settings, true);
    });
  }

  els.chkCamOnHmd.addEventListener('change', () => {
    settings.cameraOnHmd = els.chkCamOnHmd.checked;
    settings.mirrorFrame = !settings.cameraOnHmd;
    resetAllTrackedPose();
    saveSettings(settings, true);
    syncUiFromSettings();
  });

  if (els.chkGesturesEnabled) {
    els.chkGesturesEnabled.addEventListener('change', () => {
      settings.gesturesEnabled = els.chkGesturesEnabled.checked;
      if (!settings.gesturesEnabled) {
        for (const h of Object.values(trackers)) {
          h.triggerClicked = false;
          h.gripClicked = false;
          h.btnAPressed = false;
          h.btnBPressed = false;
          h.btnSysPressed = false;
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

  els.btnRefreshCameras.addEventListener('click', () => enumerateVideoCameras(!isRunning).catch(err => {
    write(els.cameraMeta, 'camRefreshFailed', { error: err });
  }));

  els.btnApplyOsc.addEventListener('click', async () => {
    settings.oscIp = els.oscIp.value.trim() || '127.0.0.1';
    settings.oscPort = sanitizeSettings({ oscPort: els.oscPort.value }).oscPort;
    els.oscPort.value = settings.oscPort;
    saveSettings(settings, true);
    await window.vrApi.setEndpoint(settings.oscIp, settings.oscPort);
  });

  els.btnResetSettings.addEventListener('click', async () => {
    const { cameraDeviceId, cameraLabel, locale, theme, colors } = settings;
    Object.assign(settings, DEFAULT_SETTINGS, { cameraDeviceId, cameraLabel, locale, theme, colors });
    resetAllTrackedPose();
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
    if (colorEditor?.editing || ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (ev.key === ' ' && (tag === 'BUTTON' || tag === 'SUMMARY')) return;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    if (ev.repeat && !['BracketLeft', 'BracketRight'].includes(ev.code)) return;
    const key = ev.key;
    const lower = key.toLowerCase();

    if (key === ' ') {
      ev.preventDefault();
      calibrateCenter();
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
      settings.controlMode = settings.controlMode === 'wand' ? 'hands' : 'wand';
      applyPresetToTrackers(true);
      saveSettings(settings, true);
      syncUiFromSettings();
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
      settings.refDistM = LENS_PRESETS[settings.lensMode].refDist;
      resetAllTrackedPose();
      saveSettings(settings, true);
      syncUiFromSettings();
    } else if (lower === 'f' || ev.code === 'KeyF') {
      settings.flipPalm = !settings.flipPalm;
      for (const h of Object.values(trackers)) h.quatFilter.reset();
      saveSettings(settings, true);
      syncUiFromSettings();
    } else if (lower === 'm' || ev.code === 'KeyM') {
      settings.mirrorFrame = !settings.mirrorFrame;
      resetAllTrackedPose();
      saveSettings(settings, true);
      syncUiFromSettings();
    } else if (lower === 'h' || ev.code === 'KeyH') {
      const modes = ['auto', 'hmd', 'room'];
      settings.spaceMode = modes[(modes.indexOf(settings.spaceMode) + 1) % modes.length];
      saveSettings(settings, true);
      syncTrackingStatusToMain(false);
      syncUiFromSettings();
    } else if (lower === 'c' || ev.code === 'KeyC') {
      settings.cameraOnHmd = !settings.cameraOnHmd;
      settings.mirrorFrame = !settings.cameraOnHmd;
      resetAllTrackedPose();
      saveSettings(settings, true);
      syncUiFromSettings();
    } else if (key === '[' || ev.code === 'BracketLeft') {
      settings.cameraTiltDeg = clamp(settings.cameraTiltDeg - 5, -60, 60);
      saveSettings(settings, true);
      syncUiFromSettings();
    } else if (key === ']' || ev.code === 'BracketRight') {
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
  syncUiFromSettings();
  bindEvents();

  if (window.vrApi.isSmokeTest) {
    await runSmokeTest();
    return;
  }

  setCameraBusy(true);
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
