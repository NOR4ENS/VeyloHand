const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const { promisify } = require('util');
const execFile = promisify(require('child_process').execFile);
const files = fs.promises;

const VMT_SETUP_URL =
  'https://github.com/gpsnmeajp/VirtualMotionTracker/releases/download/v0.15/VirtualMotionTrackerSetup_0.15.exe';

async function exists(file) {
  try {
    await files.access(file);
    return true;
  } catch {
    return false;
  }
}

async function findSteamPath() {
  if (process.platform === 'win32') {
    try {
      const { stdout: out } = await execFile(
        'reg',
        ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
        { encoding: 'utf8', timeout: 3000, windowsHide: true }
      );
      const m = out.match(/SteamPath\s+REG_SZ\s+(.+)/i);
      if (m && m[1]) {
        const cleaned = path.normalize(m[1].trim());
        if (await exists(cleaned)) return cleaned;
      }
    } catch {}
  }

  for (const candidate of [
    'C:\\Program Files (x86)\\Steam',
    'C:\\Program Files\\Steam',
    'D:\\Steam',
    'E:\\Steam',
  ]) {
    if (await exists(candidate)) return candidate;
  }
  return null;
}

async function findSteamLibraries(steamPath) {
  const libs = new Set([steamPath]);
  const vdfPath = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
  if (await exists(vdfPath)) {
    try {
      const raw = await files.readFile(vdfPath, 'utf8');
      const regex = /"path"\s+"([^"]+)"/g;
      let match;
      while ((match = regex.exec(raw)) !== null) {
        const libPath = path.normalize(match[1].replace(/\\\\/g, '\\'));
        libs.add(libPath);
      }
    } catch {}
  }
  return Array.from(libs);
}

async function findSteamVrPath(steamPath) {
  if (!steamPath) return null;
  for (const lib of await findSteamLibraries(steamPath)) {
    const candidate = path.join(lib, 'steamapps', 'common', 'SteamVR');
    if (await exists(candidate)) return candidate;
  }
  return null;
}

async function readVrSettings(steamPath) {
  if (!steamPath) return { path: null, data: null };
  const settingsPath = path.join(steamPath, 'config', 'steamvr.vrsettings');
  try {
    return { path: settingsPath, data: JSON.parse(await files.readFile(settingsPath, 'utf8')) };
  } catch {
    return { path: settingsPath, data: null };
  }
}

async function inspectVmtSetup() {
  const steamPath = await findSteamPath();
  const steamVrPath = await findSteamVrPath(steamPath);
  const vmtManifest = steamVrPath
    ? path.join(steamVrPath, 'drivers', 'vmt', 'driver.vrdrivermanifest')
    : null;
  const vmtInstalled = Boolean(vmtManifest && await exists(vmtManifest));

  const { path: settingsPath, data: settings } = await readVrSettings(steamPath);
  let vmtEnabled = vmtInstalled;
  let safeModeEnabled = false;
  let blockedBySafeMode = false;

  if (settings) {
    if (settings.steamvr && settings.steamvr.enableSafeMode === true) {
      safeModeEnabled = true;
    }
    if (settings.driver_vmt) {
      if (settings.driver_vmt.enable === false) vmtEnabled = false;
      if (settings.driver_vmt.blocked_by_safe_mode === true) blockedBySafeMode = true;
    }
  }

  let statusText = 'Драйвер VMT готов к работе';
  if (!steamPath) {
    statusText = 'Steam не найден на ПК';
  } else if (!steamVrPath) {
    statusText = 'SteamVR не найден (установите SteamVR в Steam)';
  } else if (!vmtInstalled) {
    statusText = 'Драйвер VMT v0.15 не установлен в SteamVR';
  } else if (safeModeEnabled) {
    statusText = 'В SteamVR включён безопасный режим. Проверьте настройки SteamVR и перезапустите его вручную.';
  } else if (blockedBySafeMode || !vmtEnabled) {
    statusText = 'Драйвер VMT отключен или заблокирован Safe Mode в SteamVR';
  }

  return {
    steamFound: Boolean(steamPath),
    steamPath,
    steamVrFound: Boolean(steamVrPath),
    steamVrPath,
    settingsPath,
    vmtInstalled,
    vmtEnabled,
    safeModeEnabled,
    blockedBySafeMode,
    ready: vmtInstalled && vmtEnabled && !safeModeEnabled && !blockedBySafeMode,
    statusText,
  };
}

async function enableVmtInSettings({ settingsPath }) {
  if (!settingsPath || !(await exists(settingsPath))) {
    return { ok: false, error: 'Файл steamvr.vrsettings не найден (запустите SteamVR хотя бы раз).' };
  }

  const backupPath = settingsPath + '.vmt-' + Date.now() + '.bak';
  const tmpPath = backupPath + '.tmp';
  let tempCreated = false;
  try {
    const original = await files.readFile(settingsPath, 'utf8');
    const data = JSON.parse(original);
    const validObject = (obj) => obj && typeof obj === 'object' && !Array.isArray(obj);
    if (!validObject(data) || (data.driver_vmt !== undefined && !validObject(data.driver_vmt))) {
      return { ok: false, error: 'Неизвестный формат настроек SteamVR. Файл не изменён.' };
    }
    data.driver_vmt = { ...data.driver_vmt, enable: true, blocked_by_safe_mode: false };

    // Сохраняем исходный файл перед заменой. Глобальный Safe Mode остаётся без изменений.
    await files.writeFile(backupPath, original, { flag: 'wx' });
    await files.writeFile(tmpPath, JSON.stringify(data, null, 3) + '\n', { flag: 'wx' });
    tempCreated = true;
    if (await files.readFile(settingsPath, 'utf8') !== original) {
      return { ok: false, error: 'SteamVR изменил настройки. Повторите включение VMT.', backupPath };
    }
    await files.rename(tmpPath, settingsPath);
    tempCreated = false;
    return { ok: true, backupPath };
  } catch (err) {
    return { ok: false, error: 'Не удалось включить VMT. ' + err.message };
  } finally {
    if (tempCreated) await files.unlink(tmpPath).catch(() => {});
  }
}

function downloadFileWithRedirects(url, destPath, onProgress, hopsLeft = 5) {
  return new Promise((resolve, reject) => {
    if (hopsLeft <= 0) {
      reject(new Error('Too many HTTP redirects'));
      return;
    }
    const req = https.get(
      url,
      { headers: { 'User-Agent': 'VeyloHand' } },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          downloadFileWithRedirects(nextUrl, destPath, onProgress, hopsLeft - 1)
            .then(resolve)
            .catch(reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }

        const total = Number(res.headers['content-length'] || 0);
        let received = 0;
        const out = fs.createWriteStream(destPath);

        res.on('data', (chunk) => {
          received += chunk.length;
          if (onProgress) {
            const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null;
            onProgress({ received, total, percent });
          }
        });
        res.pipe(out);
        out.on('finish', () => {
          out.close(() => resolve(destPath));
        });
        out.on('error', (err) => {
          out.close(() => reject(err));
        });
      }
    );
    req.on('error', reject);
  });
}

async function downloadAndRunVmtSetup(shell, onProgress) {
  const dest = path.join(os.tmpdir(), 'VirtualMotionTrackerSetup_0.15.exe');
  await downloadFileWithRedirects(VMT_SETUP_URL, dest, onProgress);
  const openErr = await shell.openPath(dest);
  if (openErr) {
    return { ok: false, error: openErr, installerPath: dest };
  }
  return { ok: true, installerPath: dest };
}

module.exports = {
  VMT_SETUP_URL,
  inspectVmtSetup,
  enableVmtInSettings,
  downloadAndRunVmtSetup,
};
