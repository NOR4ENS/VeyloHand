const { app, BrowserWindow, ipcMain, nativeImage, session, shell } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { VmtOscBridge } = require('./vmtOsc');
const vmtInstaller = require('./vmtInstaller');
const { loadSettingsFromFile, saveSettingsToFile } = require('./settingsStore');
const { GlobalInputPoller, decodeKeyMaskToJoystick } = require('./globalInputPoller');

const isSmokeTest = process.argv.includes('--smoke-test');
const PREFERRED_HTTP_PORT = 39579;
const FRAME_TIMEOUT_MS = 1500;
// Both editions share the original settings and camera permissions across upgrades.
app.setPath('userData', path.join(app.getPath('appData'), 'vr-hand-tracking'));
const getSettingsFilePath = () => path.join(app.getPath('userData'), 'settings.json');

function installerLocale() {
  if (!app.isPackaged) return null;
  try {
    const file = path.join(process.resourcesPath, 'installer-language.txt');
    const language = fs.readFileSync(file, 'utf8').trim();
    if (language === 'en' || language === 'ru') return language;
  } catch { /* The portable edition has no installer preference. */ }
  return null;
}

const primaryInstance = isSmokeTest || app.requestSingleInstanceLock();
if (!primaryInstance) app.quit();
if (isSmokeTest) app.commandLine.appendSwitch('use-fake-device-for-media-stream');

// Предотвращаем замедление FPS, когда поверх окна запущена полноэкранная VR-игра
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

let mainWindow = null;
let staticServer = null;
let serverOrigin = '';
const vmtBridge = new VmtOscBridge('127.0.0.1', 39570, 39571);
const globalPoller = new GlobalInputPoller();

let locoConfig = { source: 'gesture', preset: 'wasd', sprintEnabled: true };
let trackingRequested = false;
let trackingActive = false;
let frameTimer = null;
let attachToHmdHint = true;
let followHmdHint = false;
let lastKeyMask = 0;
let keepaliveTimer = null;
let vmtSetupPromise = null;

function getVmtSetup(refresh = false) {
  if (refresh || !vmtSetupPromise) {
    vmtSetupPromise = vmtInstaller.inspectVmtSetup().catch((err) => ({
      ready: false,
      statusText: 'Не удалось проверить VMT. ' + err.message,
    }));
  }
  return vmtSetupPromise;
}

// При зависании камеры или renderer нельзя полагаться на команды сброса из окна.
function releaseTracking() {
  clearTimeout(frameTimer);
  frameTimer = null;
  if (!trackingActive) return;
  trackingActive = false;
  syncKeepaliveTimer(false);
  const wasIdle = lastKeyMask === 0;
  globalPoller.stop();
  if (wasIdle && locoConfig.source === 'keyboard') applyGlobalKeyMask(0);
  lastKeyMask = 0;
  vmtBridge.parkAllHands();
}

function stopTracking() {
  trackingRequested = false;
  releaseTracking();
}

function trackingHeartbeat() {
  if (!trackingRequested) return;
  if (frameTimer) {
    frameTimer.refresh();
    return;
  }
  frameTimer = setTimeout(releaseTracking, FRAME_TIMEOUT_MS);
  trackingActive = true;
  if (locoConfig.source === 'keyboard') globalPoller.start();
  applyGlobalKeyMask(0);
}

function syncKeepaliveTimer(activeAny) {
  if (trackingActive && locoConfig.source === 'keyboard' && activeAny) {
    if (!keepaliveTimer) {
      keepaliveTimer = setInterval(() => {
        vmtBridge.sendKeepaliveForActiveJoysticks(attachToHmdHint, followHmdHint);
      }, 33);
    }
  } else if (keepaliveTimer) {
    clearInterval(keepaliveTimer);
    keepaliveTimer = null;
  }
}

function applyGlobalKeyMask(mask) {
  lastKeyMask = mask | 0;
  const kbEnabled = locoConfig.source === 'keyboard';
  const decoded = kbEnabled
    ? decodeKeyMaskToJoystick(lastKeyMask, locoConfig)
    : {
        left: { active: false, x: 0.0, y: 0.0, touch: false, click: false },
        right: { active: false, x: 0.0, y: 0.0, touch: false, click: false },
      };

  if (trackingActive && kbEnabled) {
    vmtBridge.setExternalJoystick(1, decoded.left, true);
    vmtBridge.setExternalJoystick(2, decoded.right, true);
  } else {
    vmtBridge.setExternalJoystick(1, { active: false, x: 0.0, y: 0.0, touch: false, click: false }, false);
    vmtBridge.setExternalJoystick(2, { active: false, x: 0.0, y: 0.0, touch: false, click: false }, false);
  }

  syncKeepaliveTimer(decoded.left.active || decoded.right.active);

  const contents = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null;
  if (contents && !contents.isDestroyed() && !contents.isCrashed()) {
    contents.send('loco:state', {
      left: decoded.left,
      right: decoded.right,
      globalReady: globalPoller.ready,
    });
  }
}

globalPoller.on('mask', applyGlobalKeyMask);
globalPoller.on('ready', () => applyGlobalKeyMask(lastKeyMask));

function resolveResourceDirs() {
  const appRoot = path.resolve(__dirname, '..', '..');
  if (app.isPackaged) {
    return {
      renderer: path.join(__dirname, '..', 'renderer'),
      shared: path.join(__dirname, '..', 'shared'),
      mediapipe: path.join(process.resourcesPath, 'mediapipe'),
      wasm: path.join(process.resourcesPath, 'wasm'),
      models: path.join(process.resourcesPath, 'models'),
    };
  }
  return {
    renderer: path.join(appRoot, 'src', 'renderer'),
    shared: path.join(appRoot, 'src', 'shared'),
    mediapipe: path.join(appRoot, 'node_modules', '@mediapipe', 'tasks-vision'),
    wasm: path.join(appRoot, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm'),
    models: path.join(appRoot, 'assets', 'models'),
  };
}

function safeResolveFile(baseDir, relPath) {
  const normalizedBase = path.resolve(baseDir);
  const full = path.resolve(normalizedBase, relPath);
  if (full !== normalizedBase && !full.startsWith(normalizedBase + path.sep)) {
    return null;
  }
  return full;
}

function startStaticServer() {
  const dirs = resolveResourceDirs();
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      let urlPath;
      try {
        urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
        if (urlPath.includes('\0')) throw new URIError();
      } catch {
        res.writeHead(400).end();
        return;
      }
      let targetPath = null;

      if (urlPath === '/' || urlPath === '/index.html') {
        targetPath = safeResolveFile(dirs.renderer, 'index.html');
      } else if (urlPath.startsWith('/renderer/')) {
        targetPath = safeResolveFile(dirs.renderer, urlPath.slice('/renderer/'.length));
      } else if (urlPath.startsWith('/shared/')) {
        targetPath = safeResolveFile(dirs.shared, urlPath.slice('/shared/'.length));
      } else if (urlPath.startsWith('/mediapipe/')) {
        targetPath = safeResolveFile(dirs.mediapipe, urlPath.slice('/mediapipe/'.length));
      } else if (urlPath.startsWith('/wasm/')) {
        targetPath = safeResolveFile(dirs.wasm, urlPath.slice('/wasm/'.length));
      } else if (urlPath.startsWith('/models/')) {
        targetPath = safeResolveFile(dirs.models, urlPath.slice('/models/'.length));
      } else {
        targetPath = safeResolveFile(dirs.renderer, urlPath.replace(/^\/+/, ''));
      }

      if (!targetPath || !fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
        res.statusCode = 404;
        res.end('Not Found');
        return;
      }

      const ext = path.extname(targetPath).toLowerCase();
      res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store');
      fs.createReadStream(targetPath).on('error', () => res.destroy()).pipe(res);
    });

    let retriedFallback = false;
    srv.on('error', (err) => {
      if (!retriedFallback && err && err.code === 'EADDRINUSE') {
        retriedFallback = true;
        srv.listen(0, '127.0.0.1');
        return;
      }
      reject(err);
    });
    srv.once('listening', () => {
      const addr = srv.address();
      serverOrigin = `http://127.0.0.1:${addr.port}`;
      staticServer = srv;
      resolve(serverOrigin);
    });
    srv.listen(PREFERRED_HTTP_PORT, '127.0.0.1');
  });
}

const iconThemes = new Set(['dark', 'light', 'forest', 'gray']);
let iconMask = null;
let currentIconKey = '';

function loadIcon(theme) {
  const file = path.join(__dirname, '..', 'renderer', 'icons', theme + '.png');
  const icon = nativeImage.createFromBuffer(fs.readFileSync(file));
  if (icon.isEmpty()) throw new Error('Invalid theme icon: ' + theme);
  return icon;
}

function isIconPalette(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === 2 && ['palm', 'tile'].every(key =>
      Object.hasOwn(value, key) && typeof value[key] === 'string' && /^#[0-9a-f]{6}$/i.test(value[key]));
}

function iconBgr(hex) {
  const rgb = Number.parseInt(hex.slice(1), 16);
  return [rgb & 255, (rgb >> 8) & 255, rgb >> 16];
}

function colorizeIcon(palette) {
  iconMask ??= loadIcon('mono');
  const pixels = iconMask.toBitmap();
  const palm = iconBgr(palette.palm);
  const tile = iconBgr(palette.tile);
  // Windows uses premultiplied BGRA. White and black coverage sum to alpha,
  // preserving the antialiased hand and the translucent outer border.
  for (let i = 0; i < pixels.length; i += 4) {
    const white = pixels[i];
    const black = pixels[i + 3] - white;
    for (let c = 0; c < 3; c++) {
      pixels[i + c] = Math.round((white * palm[c] + black * tile[c]) / 255);
    }
  }
  const icon = nativeImage.createFromBitmap(pixels, iconMask.getSize());
  if (icon.isEmpty()) throw new Error('Invalid custom window icon');
  return icon;
}

function applyWindowIcon(theme) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const preset = iconThemes.has(theme);
  if (!preset && !isIconPalette(theme)) return;
  const key = preset ? theme : (theme.palm + theme.tile).toLowerCase();
  if (key === currentIconKey) return;
  mainWindow.setIcon(preset ? loadIcon(theme) : colorizeIcon(theme));
  currentIconKey = key;
}

function registerIpcHandlers() {
  ipcMain.on('app:theme-icon', (event, theme) => {
    if (event.sender !== mainWindow?.webContents) return;
    try { applyWindowIcon(theme); } catch (error) { console.warn(error); }
  });
  ipcMain.handle('settings:load', () => ({
    settings: loadSettingsFromFile(getSettingsFilePath()),
    path: getSettingsFilePath(),
    installerLocale: installerLocale(),
  }));

  ipcMain.handle('app:open-licenses', async () => {
    const folder = app.isPackaged ? path.join(process.resourcesPath, 'legal') : path.join(app.getAppPath(), 'licenses');
    return (await shell.openPath(folder)) === '';
  });

  ipcMain.handle('settings:save', (_ev, nextSettings) => {
    if (!nextSettings || typeof nextSettings !== 'object' || Array.isArray(nextSettings)) {
      return false;
    }
    return saveSettingsToFile(getSettingsFilePath(), nextSettings);
  });

  ipcMain.on('vmt:send-hand', (_ev, payload) => {
    if (trackingActive && payload) vmtBridge.sendHandFrame(payload);
  });

  ipcMain.on('vmt:send-joystick', (_ev, payload) => {
    if (trackingActive && locoConfig.source !== 'off' && payload) {
      vmtBridge.sendGamepadJoystick(payload, attachToHmdHint, followHmdHint);
    }
  });

  ipcMain.handle('loco:set-config', (_ev, cfg) => {
    const prevSource = locoConfig.source;
    if (cfg && typeof cfg === 'object') {
      const nextSrc =
        cfg.source === 'keyboard' || cfg.source === 'off' ? cfg.source : 'gesture';
      locoConfig = {
        source: nextSrc,
        preset: cfg.preset === 'arrows' ? 'arrows' : 'wasd',
        sprintEnabled: cfg.sprintEnabled !== false,
      };
    }
    const needPoller = locoConfig.source === 'keyboard';
    if (trackingActive && needPoller) globalPoller.start();
    else globalPoller.stop();
    if (prevSource !== locoConfig.source && trackingActive) {
      for (const devIdx of [1, 2]) vmtBridge.releaseJoystick(devIdx);
    }
    applyGlobalKeyMask(lastKeyMask);
    return { globalReady: globalPoller.ready };
  });

  ipcMain.on('tracking:heartbeat', trackingHeartbeat);
  ipcMain.on('tracking:set-active', (_ev, payload) => {
    if (!payload) return;
    const prevAttach = attachToHmdHint;
    const prevFollow = followHmdHint;
    if (typeof payload.attachToHmd === 'boolean') attachToHmdHint = payload.attachToHmd;
    followHmdHint = attachToHmdHint && Boolean(payload.followHmd);
    if (payload.active === false) stopTracking();
    if (payload.active === true) trackingRequested = true;
    if (trackingActive && (prevAttach !== attachToHmdHint || prevFollow !== followHmdHint)) {
      vmtBridge.updateJoystickSpace(attachToHmdHint, followHmdHint);
    }
  });

  ipcMain.on('vmt:reset-hand', (_ev, devIdx) => {
    if (trackingActive && typeof devIdx === 'number') vmtBridge.resetHandInputs(devIdx);
  });

  ipcMain.on('vmt:disable-hand', (_ev, payload) => {
    if (trackingActive && payload && typeof payload.devIdx === 'number') {
      vmtBridge.disableHand(payload.devIdx, payload.pos, payload.quat);
      if (payload.keepKeyboard && locoConfig.source === 'keyboard') applyGlobalKeyMask(lastKeyMask);
    }
  });

  ipcMain.handle('vmt:park-all', () => {
    vmtBridge.parkAllHands();
    return true;
  });

  ipcMain.handle('vmt:get-status', async () => ({
    ...vmtBridge.getStatus(),
    vmtSetup: await getVmtSetup(),
  }));

  ipcMain.handle('vmt:desk-heading', (event, action) => {
    if (event.sender !== mainWindow?.webContents) return false;
    if (action === 'reset') {
      vmtBridge.heading.reset();
      return true;
    }
    return action === 'align' ? vmtBridge.alignDesk() : false;
  });

  ipcMain.handle('vmt:set-endpoint', (_ev, ip, port) => {
    vmtBridge.setEndpoint(ip, port);
    return { ip: vmtBridge.ip, port: vmtBridge.port };
  });

  ipcMain.handle('vmt:inspect', () => getVmtSetup(true));
  ipcMain.handle('vmt:enable-settings', async () => {
    const info = await getVmtSetup(true);
    const result = await vmtInstaller.enableVmtInSettings(info);
    return { ...result, status: await getVmtSetup(true) };
  });

  ipcMain.handle('vmt:install-driver', async () => {
    try {
      const result = await vmtInstaller.downloadAndRunVmtSetup(shell, (prog) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('vmt:install-progress', prog);
        }
      });
      if (result.ok) await getVmtSetup(true);
      return result;
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  });

  ipcMain.handle('app:open-external', (_ev, url) => {
    if (typeof url === 'string' && url.startsWith('https://')) {
      return shell.openExternal(url);
    }
    return false;
  });

  ipcMain.handle('app:get-info', () => ({
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    smokeTest: isSmokeTest,
  }));
}

async function createWindow() {
  const origin = await startStaticServer();
  const windowSession = isSmokeTest ? session.fromPartition('smoke') : session.defaultSession;
  windowSession.setPermissionCheckHandler((_wc, permission, reqOrigin) => {
    return !isSmokeTest && (reqOrigin === origin || reqOrigin === origin + '/') && permission === 'media';
  });
  windowSession.setPermissionRequestHandler((_wc, permission, callback, details) => {
    const url = details?.requestingUrl;
    const allowed = !isSmokeTest && (url === origin || url?.startsWith(origin + '/')) && permission === 'media';
    callback(allowed);
  });

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 780,
    minWidth: 1020,
    minHeight: 660,
    show: !isSmokeTest,
    backgroundColor: '#0d1117',
    autoHideMenuBar: true,
    title: 'VeyloHand',
    icon: app.isPackaged ? path.join(process.resourcesPath, 'icon.ico') : path.join(app.getAppPath(), 'build', 'icon.ico'),
    webPreferences: {
      session: windowSession,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  if (isSmokeTest) {
    try {
      for (const theme of iconThemes) applyWindowIcon(theme);
      applyWindowIcon({ palm: '#14b8A6', tile: '#182436' });
    } catch (error) {
      console.error('[SMOKE_FAIL]', error);
      cleanupAndExit(1);
      return;
    }
    mainWindow.webContents.on('console-message', details => {
      if (details.level === 'error' || details.level === 'warning') console.log('[Renderer]', details.message);
    });
    const timer = setTimeout(() => {
      console.error('[SMOKE_FAIL] Timeout waiting for renderer smoke test');
      cleanupAndExit(1);
    }, 40000);

    ipcMain.once('smoke:result', (_ev, res) => {
      clearTimeout(timer);
      if (res && res.ok) {
        console.log('[SMOKE_OK] delegate=' + res.delegate + ' camera=skipped');
        cleanupAndExit(0);
      } else {
        console.error(`[SMOKE_FAIL] ${res && res.error ? res.error : 'Unknown error'}`);
        cleanupAndExit(1);
      }
    });

    mainWindow.webContents.on('did-fail-load', (_e, code, desc) => {
      clearTimeout(timer);
      console.error(`[SMOKE_FAIL] did-fail-load ${code}: ${desc}`);
      cleanupAndExit(1);
    });

    mainWindow.webContents.on('render-process-gone', (_e, details) => {
      clearTimeout(timer);
      console.error(`[SMOKE_FAIL] render-process-gone: ${details.reason}`);
      cleanupAndExit(1);
    });
  } else {
    mainWindow.webContents.on('render-process-gone', stopTracking);
    mainWindow.webContents.on('did-navigate', stopTracking);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    currentIconKey = '';
    stopTracking();
  });

  await mainWindow.loadURL(isSmokeTest ? `${origin}/?smoke=1` : `${origin}/`);
}

function cleanupAndExit(code) {
  staticServer?.close();
  app.exit(code);
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  if (!primaryInstance) return;
  if (!isSmokeTest) {
    vmtBridge.start();
    registerIpcHandlers();
  }
  await createWindow();
});

app.on('before-quit', () => {
  if (primaryInstance && !isSmokeTest) {
    stopTracking();
    vmtBridge.stop();
  }
  staticServer?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
