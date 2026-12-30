const { EventEmitter } = require('events');
const { spawn } = require('child_process');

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
    this._stdoutBuf = '';
  }

  start() {
    if (process.platform !== 'win32' || this.proc) {
      return;
    }
    const psScript = `
$ProgressPreference = 'SilentlyContinue'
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
    if ($mask -ne $prev) {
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
    this._stdoutBuf = '';
    this.proc = child;
    child.stdout.on('data', (chunk) => {
      if (this.proc !== child) return; // Запоздалые данные после остановки или перезапуска.
      this._stdoutBuf += chunk.toString('utf8');
      const lines = this._stdoutBuf.split(/\r?\n/);
      this._stdoutBuf = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line === 'READY') {
          this.ready = true;
          this.emit('ready');
        } else if (line.startsWith('M:')) {
          const val = Number.parseInt(line.slice(2), 10);
          if (Number.isFinite(val)) {
            this.lastMask = val;
            this.emit('mask', val);
          }
        }
      }
    });

    const disconnect = () => {
      if (this.proc !== child) return;
      this.proc = null;
      this.stopped = true;
      this.ready = false;
      this.lastMask = 0;
      this._stdoutBuf = '';
      // Сбросить движение и обновить индикатор готовности даже при нулевой маске.
      this.emit('mask', 0);
    };
    child.on('error', disconnect);
    child.on('exit', disconnect);
  }

  stop() {
    this.stopped = true;
    this.ready = false;
    const hadNonZero = this.lastMask !== 0;
    this.lastMask = 0;

    if (this.proc) {
      const child = this.proc;
      this.proc = null;
      try {
        child.kill();
      } catch {}
    }

    if (hadNonZero) {
      this.emit('mask', 0);
    }
  }
}

module.exports = {
  VK_LIST,
  decodeKeyMaskToJoystick,
  GlobalInputPoller,
};
