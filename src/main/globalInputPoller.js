const { EventEmitter } = require('events');
const { spawn } = require('child_process');

const STARTUP_TIMEOUT_MS = 10000;
const POLL_TIMEOUT_MS = 1000;
const RETRY_DELAY_MS = 1000;

// Фиксированная битовая раскладка виртуальных клавиш движения (без перехвата ввода текста)
const VK_LIST = [
  0x57, // 0: W
  0x41, // 1: A
  0x53, // 2: S
  0x44, // 3: D
  0x26, // 4: ArrowUp
  0x25, // 5: ArrowLeft
  0x28, // 6: ArrowDown
  0x27, // 7: ArrowRight
  0x51, // 8: Q
  0x45, // 9: E
  0xa0, // 10: LShift
  0xa1, // 11: RShift
];

function decodeKeyMaskToJoystick(mask, { preset = 'wasd', sprintEnabled = true } = {}) {
  const m = Number(mask) | 0;
  const has = (bit) => (m & (1 << bit)) !== 0;

  let up = false;
  let left = false;
  let down = false;
  let right = false;

  if (preset === 'arrows') {
    up = has(4);
    left = has(5);
    down = has(6);
    right = has(7);
  } else {
    up = has(0);
    left = has(1);
    down = has(2);
    right = has(3);
  }

  let lx = (right ? 1 : 0) - (left ? 1 : 0);
  let ly = (up ? 1 : 0) - (down ? 1 : 0);
  if (lx !== 0 && ly !== 0) {
    lx *= Math.SQRT1_2;
    ly *= Math.SQRT1_2;
  }

  const leftActive = lx !== 0 || ly !== 0;
  const shiftHeld = has(10) || has(11);
  const leftClick = Boolean(sprintEnabled && leftActive && shiftHeld);

  const rx = (has(9) ? 1 : 0) - (has(8) ? 1 : 0);
  const rightActive = rx !== 0;

  return {
    left: {
      active: leftActive,
      x: lx,
      y: ly,
      touch: leftActive,
      click: leftClick,
    },
    right: {
      active: rightActive,
      x: rx,
      y: 0.0,
      touch: rightActive,
      click: false,
    },
  };
}

class GlobalInputPoller extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.ready = false;
    this.lastMask = 0;
    this.stopped = true;
    this.retryTimer = null;
    this.watchdog = null;
    this.retryDelay = RETRY_DELAY_MS;
  }

  start() {
    if (process.platform !== 'win32' || this.proc || this.retryTimer) {
      return;
    }
    const psScript = `
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class VrKeyPoller {
    [DllImport("user32.dll")]
    public static extern short GetAsyncKeyState(int vKey);
    public static int PollMask(int[] vks) {
        int mask = 0;
        for (int i = 0; i < vks.Length; i++) {
            if ((GetAsyncKeyState(vks[i]) & 0x8000) != 0) mask |= (1 << i);
        }
        return mask;
    }
}
"@
$vks = [int[]]@(${VK_LIST.join(',')})
$parentPid = ${process.pid}
$prev = -1
$iter = 0
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()
while ($true) {
    $mask = [VrKeyPoller]::PollMask($vks)
    if ($mask -ne $prev -or ($iter % 12) -eq 0) {
        $prev = $mask
        [Console]::Out.WriteLine("M:$mask")
        [Console]::Out.Flush()
    }
    $iter++
    if (($iter % 60) -eq 0) {
        try {
            $null = [System.Diagnostics.Process]::GetProcessById($parentPid)
        } catch {
            break
        }
    }
    [System.Threading.Thread]::Sleep(16)
}
`;

    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    );

    this._attachChild(child);
  }

  _attachChild(child) {
    this.stopped = false;
    this.ready = false;
    this.proc = child;
    let stdoutBuf = '';
    const disconnect = () => {
      if (this.proc !== child) return;
      this._detach();
      // Never keep moving after an exit, a blocked pipe or a stalled poller.
      this.emit('mask', 0);
      if (this.stopped || this.proc) return;
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        if (!this.stopped) this.start();
      }, this.retryDelay);
      this.retryTimer.unref();
      this.retryDelay = Math.min(30000, this.retryDelay * 2);
    };
    // Allow time for Add-Type before expecting the ~200 ms periodic samples.
    this.watchdog = setTimeout(disconnect, STARTUP_TIMEOUT_MS);
    this.watchdog.unref();
    child.on('error', disconnect);
    child.on('exit', disconnect);
    child.stdout.on('error', disconnect);
    child.stdout.on('end', disconnect);
    child.stdout.on('data', (chunk) => {
      if (this.proc !== child) return; // Запоздалые данные после остановки или перезапуска.
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() || '';
      for (const rawLine of lines) {
        if (this.proc !== child) return;
        const line = rawLine.trim();
        if (!this.ready && line === 'READY') {
          clearTimeout(this.watchdog);
          this.watchdog = setTimeout(disconnect, POLL_TIMEOUT_MS);
          this.watchdog.unref();
          this.ready = true;
          this.emit('ready');
        } else if (this.ready && /^M:\d{1,4}$/.test(line)) {
          const val = Number(line.slice(2));
          if (val >= (1 << VK_LIST.length)) continue;
          this.watchdog.refresh();
          this.retryDelay = RETRY_DELAY_MS;
          if (val !== this.lastMask) {
            this.lastMask = val;
            this.emit('mask', val);
          }
        }
      }
    });
  }

  _detach() {
    clearTimeout(this.watchdog);
    this.watchdog = null;
    this.ready = false;
    this.lastMask = 0;
    if (this.proc) {
      const child = this.proc;
      this.proc = null;
      try {
        child.kill();
      } catch {}
    }
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.retryDelay = RETRY_DELAY_MS;
    const hadNonZero = this.lastMask !== 0;
    this._detach();
    if (hadNonZero) this.emit('mask', 0);
  }
}

module.exports = {
  VK_LIST,
  decodeKeyMaskToJoystick,
  GlobalInputPoller,
};
