import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import installer from '../src/main/vmtInstaller.js';
import pollerModule from '../src/main/globalInputPoller.js';

// Execute the real main IPC handlers with fake Electron, timers, sockets and keyboard.
const source = await fs.readFile(new URL('../src/main/main.js', import.meta.url), 'utf8');
async function launch(smoke = false) {
  const app = new EventEmitter();
  const ipcMain = new EventEmitter();
  const contents = new EventEmitter();
  const poller = new EventEmitter();
  const calls = { starts: 0, parks: 0, frames: 0, scans: 0, polls: 0 };
  const handlers = new Map();
  const intervals = new Set();
  const timers = new Set();
  const session = {
    setPermissionCheckHandler(fn) { this.check = fn; },
    setPermissionRequestHandler(fn) { this.request = fn; },
  };
  const server = new EventEmitter();
  server.address = () => ({ port: 39579 });
  server.listen = () => server.emit('listening');
  server.close = () => {};
  let ready;
  app.whenReady = () => ({ then(fn) { ready = fn(); } });
  app.commandLine = { appendSwitch() {} };
  app.requestSingleInstanceLock = () => true;
  app.getAppPath = () => import.meta.dirname;
  app.getPath = (key) => key === 'userData' ? calls.userData : os.tmpdir();
  app.setPath = (key, value) => { calls[key] = value; };
  app.exit = (code) => { calls.exit = code; };
  ipcMain.handle = (name, fn) => handlers.set(name, fn);
  contents.send = () => {};
  contents.isDestroyed = contents.isCrashed = () => false;
  poller.start = () => { calls.polls++; };
  poller.stop = () => { poller.emit('mask', 0); };
  class BrowserWindow extends EventEmitter {
    webContents = contents;
    setIcon(icon) { (calls.icons ??= []).push(icon); }
    isDestroyed() { return false; }
    async loadURL(url) { calls.url = url; }
  }
  const nativeImage = {
    createFromBuffer(file) {
      if (path.basename(file) === 'mono.png') calls.maskLoads = (calls.maskLoads ?? 0) + 1;
      return {
        file, isEmpty: () => false, getSize: () => ({ width: 3, height: 2 }),
        toBitmap: () => Buffer.from([
          255, 255, 255, 255,   0, 0, 0, 255,         128, 128, 128, 255,
          64, 64, 64, 128,      128, 128, 128, 128,   0, 0, 0, 0,
        ]),
      };
    },
    createFromBitmap: (pixels, size) => ({ pixels, size, isEmpty: () => false }),
  };
  const modules = {
    electron: { app, ipcMain, BrowserWindow, nativeImage, session: { defaultSession: session, fromPartition: () => session } },
    http: { createServer: () => server }, fs: { readFileSync: file => file }, path,
    './settingsStore': { loadSettingsFromFile: () => ({ theme: 'forest' }) },
    './globalInputPoller': { ...pollerModule, GlobalInputPoller: class { constructor() { return poller; } } },
    './vmtInstaller': {
      inspectVmtSetup: async () => ({ scan: ++calls.scans }),
      downloadAndRunVmtSetup: async () => ({ ok: true }),
      enableVmtInSettings: async () => ({ ok: true }),
    },
    './vmtOsc': { VmtOscBridge: class {
      heading = { reset() { calls.heading = null; } };
      alignDesk() { calls.heading = 90; return true; }
      start() { calls.starts++; }
      stop() {}
      sendHandFrame() { calls.frames++; }
      parkAllHands() { calls.parks++; }
      setExternalJoystick(id, joy) { if (id === 1) calls.left = joy.y; }
      getStatus() { return {}; }
    } },
  };
  vm.runInNewContext(source, {
    require: (name) => modules[name], __dirname: import.meta.dirname,
    process: { argv: smoke ? ['--smoke-test'] : [] },
    setInterval(fn) { intervals.add(fn); return fn; },
    clearInterval: (fn) => intervals.delete(fn),
    setTimeout(fn, ms) {
      const timer = { fn, ms, refresh() { calls.refreshed = true; } };
      timers.add(timer);
      return timer;
    },
    clearTimeout: (timer) => timers.delete(timer),
  });
  await ready;
  const send = (name, payload, sender = contents) => ipcMain.emit(name, { sender }, payload);
  const invoke = (name, payload, sender = contents) => handlers.get(name)({ sender }, payload);
  return { send, invoke, handlers, timers, intervals, calls, contents, poller, session, app };
}

{
  const { send, invoke, timers, intervals, calls, contents, poller, app } = await launch();
  const prefs = invoke('settings:load');
  assert.equal(prefs.path, path.join(os.tmpdir(), 'vr-hand-tracking', 'settings.json'));
  assert.equal(prefs.settings.theme, 'forest');
  assert.equal(prefs.installerLocale, null);
  assert.equal(invoke('vmt:desk-heading', 'align', {}), false);
  assert.equal(invoke('vmt:desk-heading', 'unknown'), false);
  assert.equal(calls.heading, undefined);
  assert.equal(await invoke('vmt:desk-heading', 'align'), true);
  assert.equal(calls.heading, 90);
  assert.equal(await invoke('vmt:desk-heading', 'reset'), true);
  assert.equal(calls.heading, null);
  send('app:theme-icon', 'gray', {});
  send('app:theme-icon', 'unknown');
  send('app:theme-icon', 'forest');
  const palette = { palm: '#fF8040', tile: '#001020' };
  send('app:theme-icon', palette, {});
  for (const invalid of [null, [], 'mono', { palm: palette.palm }, { ...palette, extra: 1 },
    { ...palette, tile: '#fff' }, { ...palette, palm: [palette.palm] },
    { ...palette, tile: '#001020ff' }, { ...palette, palm: '#gg0000' }]) {
    send('app:theme-icon', invalid);
  }
  assert.deepEqual(calls.icons.map(icon => path.basename(icon.file)), ['forest.png']);
  send('app:theme-icon', palette);
  send('app:theme-icon', { ...palette, palm: '#FF8040' });
  assert.equal(calls.icons.length, 2);
  assert.deepEqual(calls.icons[1].size, { width: 3, height: 2 });
  assert.deepEqual([...calls.icons[1].pixels], [
    64, 128, 255, 255,   32, 16, 0, 255,     48, 72, 128, 255,
    24, 36, 64, 128,     32, 64, 128, 128,   0, 0, 0, 0,
  ]);
  send('app:theme-icon', { ...palette, tile: '#abcdef' });
  assert.equal(calls.maskLoads, 1);
  assert.deepEqual([...calls.icons[2].pixels.slice(4, 8)], [239, 205, 171, 255]);
  send('app:theme-icon', 'forest');
  assert.equal(path.basename(calls.icons[3].file), 'forest.png');
  await Promise.all([invoke('vmt:get-status'), invoke('vmt:get-status')]);
  assert.equal(calls.scans, 1);
  await invoke('vmt:inspect');
  assert.equal((await invoke('vmt:get-status')).vmtSetup.scan, 2);
  await invoke('vmt:install-driver');
  assert.equal((await invoke('vmt:get-status')).vmtSetup.scan, 3);
  const result = await invoke('vmt:enable-settings');
  assert.ok(result.status.scan > 3);
  assert.equal((await invoke('vmt:get-status')).vmtSetup.scan, result.status.scan);

  invoke('loco:set-config', { source: 'keyboard' });
  send('tracking:set-active', { active: true });
  send('vmt:send-hand', {});
  assert.equal(calls.frames, 0);
  assert.equal(calls.polls, 0);
  send('tracking:heartbeat');
  send('tracking:heartbeat');
  assert.equal(calls.refreshed, true);
  assert.equal(timers.size, 1);
  assert.equal(calls.polls, 1);
  send('vmt:send-hand', {});
  poller.emit('mask', 1);
  assert.equal(calls.left, 1);
  assert.equal(intervals.size, 1);
  const [watchdog] = timers;
  assert.equal(watchdog.ms, 1500);
  watchdog.fn();
  assert.equal(calls.parks, 1);
  assert.equal(calls.left, 0);
  assert.equal(intervals.size, 0);
  send('vmt:send-hand', {});
  assert.equal(calls.frames, 1);
  send('tracking:heartbeat');
  send('vmt:send-hand', {});
  assert.equal(calls.frames, 2);
  assert.equal(calls.left, 0);
  assert.equal(calls.polls, 2);
  contents.emit('render-process-gone');
  send('tracking:heartbeat');
  send('vmt:send-hand', {});
  assert.equal(calls.frames, 2);
  assert.equal(calls.parks, 2);
  assert.equal(timers.size, 0);
  app.emit('before-quit');
  assert.equal(calls.parks, 2);
}

{
  const { handlers, calls, send, session, app } = await launch(true);
  assert.equal(handlers.size, 0);
  assert.deepEqual(calls.icons.slice(0, 4).map(icon => path.basename(icon.file)),
    ['dark.png', 'light.png', 'forest.png', 'gray.png']);
  assert.equal(calls.icons.length, 5);
  assert.ok(calls.icons[4].pixels);
  assert.equal(session.check({}, 'media', new URL(calls.url).origin), false);
  send('smoke:result', { ok: true });
  app.emit('before-quit');
  assert.equal(calls.exit, 0);
  assert.equal(calls.starts + calls.parks + calls.polls + calls.scans, 0);
}

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vr-lifecycle-'));
try {
  const settingsPath = path.join(dir, 'steamvr.vrsettings');
  const enable = () => installer.enableVmtInSettings({ settingsPath });
  assert.equal((await enable()).ok, false);
  for (const malformed of ['{', '[]', '{"driver_vmt":42}']) {
    await fs.writeFile(settingsPath, malformed);
    assert.equal((await enable()).ok, false);
    assert.equal(await fs.readFile(settingsPath, 'utf8'), malformed);
  }
  const data = { steamvr: { enableSafeMode: true }, driver_vmt: { enable: false, blocked_by_safe_mode: true, other: 3 } };
  const original = JSON.stringify(data);
  await fs.writeFile(settingsPath, original);
  const result = await enable();
  assert.equal(result.ok, true);
  assert.equal(await fs.readFile(result.backupPath, 'utf8'), original);
  data.driver_vmt.enable = true;
  data.driver_vmt.blocked_by_safe_mode = false;
  assert.deepEqual(JSON.parse(await fs.readFile(settingsPath, 'utf8')), data);
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}
console.log('TEST_LIFECYCLE_OK');
