const dgram = require('dgram');

// Для эмулируемых контроллеров Valve Index (Knuckles) в driver_vmt.dll:
// joyIdx 0 -> /input/trackpad/*, joyIdx 1 -> /input/thumbstick/*
const VMT_JOYSTICK_THUMBSTICK = 1;
// UDP может потерять одиночный пакет. Повторяем стабильные значения при следующих кадрах.
const INPUT_REFRESH_MS = 150;

function clampUnit(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0.0;
  return n < -1.0 ? -1.0 : n > 1.0 ? 1.0 : n;
}

function encodeOscString(str) {
  const sBuf = Buffer.from(String(str), 'utf8');
  const pad = 4 - (sBuf.length % 4);
  return Buffer.concat([sBuf, Buffer.alloc(pad, 0)]);
}

function encodeOscMessage(address, args = []) {
  const parts = [encodeOscString(address)];
  let tagStr = ',';
  const payload = [];

  for (const arg of args) {
    const t = arg.type;
    tagStr += t;
    if (t === 'i') {
      const b = Buffer.allocUnsafe(4);
      b.writeInt32BE(arg.value | 0, 0);
      payload.push(b);
    } else if (t === 'f') {
      const b = Buffer.allocUnsafe(4);
      b.writeFloatBE(Number(arg.value) || 0, 0);
      payload.push(b);
    } else if (t === 's') {
      payload.push(encodeOscString(arg.value));
    } else {
      throw new Error(`Unsupported OSC arg type: ${t}`);
    }
  }

  parts.push(encodeOscString(tagStr), ...payload);
  return Buffer.concat(parts);
}

function readOscString(buf, offset) {
  let end = offset;
  while (end < buf.length && buf[end] !== 0) {
    end++;
  }
  const str = buf.toString('utf8', offset, end);
  const next = end + (4 - (end % 4));
  return { value: str, nextOffset: next };
}

function decodeOscMessage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0 || buf[0] !== 0x2f) {
    return null;
  }
  const addrRes = readOscString(buf, 0);
  if (addrRes.nextOffset >= buf.length) {
    return { address: addrRes.value, args: [] };
  }
  const tagRes = readOscString(buf, addrRes.nextOffset);
  let offset = tagRes.nextOffset;
  const args = [];
  const tags = tagRes.value.startsWith(',') ? tagRes.value.slice(1) : tagRes.value;

  for (const t of tags) {
    if (t === 'i') {
      if (offset + 4 > buf.length) break;
      args.push(buf.readInt32BE(offset));
      offset += 4;
    } else if (t === 'f') {
      if (offset + 4 > buf.length) break;
      args.push(buf.readFloatBE(offset));
      offset += 4;
    } else if (t === 's') {
      const sRes = readOscString(buf, offset);
      args.push(sRes.value);
      offset = sRes.nextOffset;
    } else if (t === 'T') {
      args.push(true);
    } else if (t === 'F') {
      args.push(false);
    }
  }
  return { address: addrRes.value, args };
}

class VmtOscBridge {
  constructor(ip = '127.0.0.1', port = 39570, listenPort = 39571) {
    this.ip = ip;
    this.port = port;
    this.listenPort = listenPort;
    this.sendSocket = null;
    this.recvSocket = null;
    this.pollTimer = null;

    this._clearDriverStatus();
    this.listenConflict = false;

    this.lastPose = { 1: null, 2: null };
    this.externalJoystick = {
      1: { active: false, x: 0.0, y: 0.0, touch: false, click: false },
      2: { active: false, x: 0.0, y: 0.0, touch: false, click: false },
    };
    this.lastZeroButtonsMs = { 1: 0, 2: 0 };
    this.lastSentJoyActive = { 1: false, 2: false };
    this.digitalInputs = new Map();
  }

  _clearDriverStatus() {
    this.lastAliveTimeMs = null;
    this.vmtVersion = '';
    this.hmdConnected = false;
    this.unavailableReason = '';
  }

  start() {
    if (!this.sendSocket) {
      this.sendSocket = dgram.createSocket('udp4');
      this.sendSocket.on('error', () => {});
    }

    if (!this.recvSocket) {
      const srv = dgram.createSocket('udp4');
      srv.once('listening', () => { this.listenConflict = false; });
      srv.on('message', (msg) => {
        const parsed = decodeOscMessage(msg);
        if (!parsed) return;
        this._handleIncoming(parsed);
      });
      srv.on('error', (err) => {
        if (err && err.code === 'EADDRINUSE') {
          this.listenConflict = true;
        }
        try {
          srv.close();
        } catch {}
        this.recvSocket = null;
      });
      try {
        srv.bind(this.listenPort, '127.0.0.1');
        this.recvSocket = srv;
      } catch {
        this.listenConflict = true;
        this.recvSocket = null;
      }
    }

    this.sendInitRoomMatrix();
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        this.send('/VMT/Get/Devices/List', []);
      }, 2000);
    }
  }

  stop() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.recvSocket) {
      try {
        this.recvSocket.close();
      } catch {}
      this.recvSocket = null;
    }
    if (this.sendSocket) {
      try {
        this.sendSocket.close();
      } catch {}
      this.sendSocket = null;
    }
  }

  setEndpoint(ip, port) {
    const nextIp = String(ip || '').trim() || this.ip;
    const p = Number(port);
    const nextPort = Number.isInteger(p) && p > 0 && p <= 65535 ? p : this.port;
    if (this.ip !== nextIp || this.port !== nextPort) {
      for (const devIdx of [1, 2]) {
        // Не отключаем чужие контроллеры при загрузке сохранённых настроек до первого кадра.
        if (this.lastPose[devIdx] || this.digitalInputs.has(devIdx) || this.lastSentJoyActive[devIdx]) {
          const external = this.externalJoystick[devIdx];
          this.disableHand(devIdx);
          this.externalJoystick[devIdx] = external;
        }
        this.lastZeroButtonsMs[devIdx] = 0;
      }
      this.digitalInputs.clear();
      this._clearDriverStatus();
      this.ip = nextIp;
      this.port = nextPort;
    }
    this.sendInitRoomMatrix();
  }

  send(address, args = []) {
    if (!this.sendSocket) return;
    try {
      const buf = encodeOscMessage(address, args);
      this.sendSocket.send(buf, 0, buf.length, this.port, this.ip);
    } catch {}
  }

  sendInitRoomMatrix() {
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0].map((v) => ({ type: 'f', value: v }));
    this.send('/VMT/SetRoomMatrix/Temporary', identity);
    this.send('/VMT/SetAutoPoseUpdate', [{ type: 'i', value: 1 }]);
    this.send('/VMT/Get/Devices/List', []);
  }

  _handleIncoming(parsed) {
    const now = Date.now();
    if (parsed.address === '/VMT/Out/Alive') {
      this.lastAliveTimeMs = now;
      if (parsed.args.length > 0) this.vmtVersion = String(parsed.args[0]);
    } else if (parsed.address === '/VMT/Out/Devices/List') {
      this.lastAliveTimeMs = now;
      const lines = String(parsed.args[0] || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      this.hmdConnected = lines.some((l) => l.startsWith('0:'));
    } else if (parsed.address === '/VMT/Out/Unavailable') {
      this.lastAliveTimeMs = now;
      if (parsed.args.length && Number(parsed.args[0]) !== 0) {
        this.unavailableReason = String(parsed.args[1] || '').trim() || `Ошибка VMT (код ${parsed.args[0]})`;
      } else {
        this.unavailableReason = '';
      }
    }
  }

  sendPose(payload) {
    const { devIdx, enableCode, pos, quat, attachToHmd } = payload;
    const base = [
      { type: 'i', value: devIdx },
      { type: 'i', value: enableCode },
      { type: 'f', value: 0.0 },
      { type: 'f', value: pos[0] },
      { type: 'f', value: pos[1] },
      { type: 'f', value: pos[2] },
      { type: 'f', value: quat[0] },
      { type: 'f', value: quat[1] },
      { type: 'f', value: quat[2] },
      { type: 'f', value: quat[3] },
    ];
    if (attachToHmd) {
      this.send('/VMT/Joint/Driver', [...base, { type: 's', value: 'HMD' }]);
    } else {
      this.send('/VMT/Room/Driver', base);
    }
    if (enableCode > 0 && (devIdx === 1 || devIdx === 2)) {
      this.lastPose[devIdx] = {
        devIdx,
        enableCode,
        pos: [...pos],
        quat: [...quat],
        attachToHmd: Boolean(attachToHmd),
        ts: Date.now(),
      };
    }
  }

  _sendDigital(address, devIdx, index, pressed) {
    let cache = this.digitalInputs.get(devIdx);
    if (!cache) {
      cache = new Map();
      this.digitalInputs.set(devIdx, cache);
    }
    const key = address + ':' + index;
    const prev = cache.get(key);
    const now = Date.now();
    const value = pressed ? 1 : 0;
    if (prev && prev.value === value && now >= prev.time && now - prev.time < INPUT_REFRESH_MS) return;
    this.send(address, [
      { type: 'i', value: devIdx },
      { type: 'i', value: index },
      { type: 'f', value: 0.0 },
      { type: 'i', value },
    ]);
    cache.set(key, { value, time: now });
  }

  sendZeroControls(devIdx) {
    // Гарантируем, что отключённые триггеры/хваты/кнопки остаются в состоянии 0
    for (const trigIdx of [0, 1, 2]) {
      this.send('/VMT/Input/Trigger', [
        { type: 'i', value: devIdx },
        { type: 'i', value: trigIdx },
        { type: 'f', value: 0.0 },
        { type: 'f', value: 0.0 },
      ]);
    }
    this._sendDigital('/VMT/Input/Trigger/Touch', devIdx, 0, false);
    this._sendDigital('/VMT/Input/Trigger/Touch', devIdx, 1, false);
    this._sendDigital('/VMT/Input/Trigger/Click', devIdx, 0, false);
    for (const btnIdx of [0, 1, 3]) {
      this._sendDigital('/VMT/Input/Button', devIdx, btnIdx, false);
    }
    this.lastZeroButtonsMs[devIdx] = Date.now();
  }

  sendJoystick({ devIdx, joyIdx = VMT_JOYSTICK_THUMBSTICK, x = 0.0, y = 0.0, touch = false, click = false }) {
    const cx = clampUnit(x);
    const cy = clampUnit(y);
    const isTouched = Boolean(touch) || Math.abs(cx) > 0.01 || Math.abs(cy) > 0.01;

    this.send('/VMT/Input/Joystick', [
      { type: 'i', value: devIdx },
      { type: 'i', value: joyIdx },
      { type: 'f', value: 0.0 },
      { type: 'f', value: cx },
      { type: 'f', value: cy },
    ]);
    this._sendDigital('/VMT/Input/Joystick/Touch', devIdx, joyIdx, isTouched);
    this._sendDigital('/VMT/Input/Joystick/Click', devIdx, joyIdx, click);
    if (joyIdx === VMT_JOYSTICK_THUMBSTICK) {
      this.lastSentJoyActive[devIdx] = isTouched || Boolean(click) || cx !== 0 || cy !== 0;
    }
  }

  setExternalJoystick(devIdx, state = {}, sendNow = true) {
    if (devIdx !== 1 && devIdx !== 2) return;
    const next = {
      active: Boolean(state.active),
      x: clampUnit(state.x),
      y: clampUnit(state.y),
      touch: Boolean(state.touch),
      click: Boolean(state.click),
    };
    this.externalJoystick[devIdx] = next;
    if (sendNow && (next.active || this.lastSentJoyActive[devIdx])) {
      this.sendJoystick({
        devIdx,
        joyIdx: VMT_JOYSTICK_THUMBSTICK,
        x: next.x,
        y: next.y,
        touch: next.touch,
        click: next.click,
      });
    }
  }

  sendKeepaliveForActiveJoysticks(attachToHmd = true) {
    const now = Date.now();
    for (const devIdx of [1, 2]) {
      const ext = this.externalJoystick[devIdx];
      if (!ext || !ext.active) continue;
      const lp = this.lastPose[devIdx];
      if (!lp || now - lp.ts >= 250) {
        if (lp) {
          this.sendPose({
            ...lp,
            attachToHmd: lp.attachToHmd !== undefined ? lp.attachToHmd : Boolean(attachToHmd),
          });
        } else {
          const neutralPos =
            devIdx === 1
              ? [-0.22, attachToHmd ? -0.22 : 1.05, -0.35]
              : [0.22, attachToHmd ? -0.22 : 1.05, -0.35];
          this.sendPose({
            devIdx,
            enableCode: devIdx === 1 ? 5 : 6,
            pos: neutralPos,
            quat: [0.0, 0.0, 0.0, 1.0],
            attachToHmd: Boolean(attachToHmd),
          });
        }
        if (now - (this.lastZeroButtonsMs[devIdx] || 0) >= 2000) {
          this.sendZeroControls(devIdx);
        }
      }
      this.sendJoystick({
        devIdx,
        joyIdx: VMT_JOYSTICK_THUMBSTICK,
        x: ext.x,
        y: ext.y,
        touch: ext.touch,
        click: ext.click,
      });
    }
  }

  sendInputs({
    devIdx,
    curls = [0, 0, 0, 0, 0],
    triggerVal = 0.0,
    triggerClick = false,
    gripVal = 0.0,
    btnA = false,
    btnB = false,
    btnSys = false,
    joyX = 0.0,
    joyY = 0.0,
    joyTouch = false,
    joyClick = false,
  }) {
    const trig = Math.max(0, clampUnit(triggerVal));
    const grip = Math.max(0, clampUnit(gripVal));

    this.send('/VMT/Input/Trigger', [
      { type: 'i', value: devIdx },
      { type: 'i', value: 0 },
      { type: 'f', value: 0.0 },
      { type: 'f', value: trig },
    ]);
    this._sendDigital('/VMT/Input/Trigger/Touch', devIdx, 0, trig > 0.12);
    this._sendDigital('/VMT/Input/Trigger/Click', devIdx, 0, triggerClick);

    this.send('/VMT/Input/Trigger', [
      { type: 'i', value: devIdx },
      { type: 'i', value: 1 },
      { type: 'f', value: 0.0 },
      { type: 'f', value: grip },
    ]);
    this._sendDigital('/VMT/Input/Trigger/Touch', devIdx, 1, grip > 0.15);
    this.send('/VMT/Input/Trigger', [
      { type: 'i', value: devIdx },
      { type: 'i', value: 2 },
      { type: 'f', value: 0.0 },
      { type: 'f', value: grip },
    ]);

    for (let offset = 0; offset < 4; offset++) {
      this.send('/VMT/Input/Trigger', [
        { type: 'i', value: devIdx },
        { type: 'i', value: 3 + offset },
        { type: 'f', value: 0.0 },
        { type: 'f', value: curls[1 + offset] || 0.0 },
      ]);
    }

    const wristOpenness = 1.0 - ((curls[1] + curls[2] + curls[3] + curls[4]) / 4.0);
    this.send('/VMT/Skeleton/Scalar', [
      { type: 'i', value: devIdx },
      { type: 'i', value: 0 },
      { type: 'f', value: wristOpenness },
      { type: 'i', value: 0 },
      { type: 'i', value: 0 },
    ]);
    for (let fingerIdx = 1; fingerIdx <= 5; fingerIdx++) {
      this.send('/VMT/Skeleton/Scalar', [
        { type: 'i', value: devIdx },
        { type: 'i', value: fingerIdx },
        { type: 'f', value: 1.0 - (curls[fingerIdx - 1] || 0.0) },
        { type: 'i', value: 0 },
        { type: 'i', value: 0 },
      ]);
    }
    this.send('/VMT/Skeleton/Apply', [
      { type: 'i', value: devIdx },
      { type: 'f', value: 0.0 },
    ]);

    this._sendDigital('/VMT/Input/Button', devIdx, 0, btnSys);
    this._sendDigital('/VMT/Input/Button', devIdx, 1, btnA);
    this._sendDigital('/VMT/Input/Button', devIdx, 3, btnB);

    const ext = this.externalJoystick[devIdx];
    const finalX = ext && ext.active ? ext.x : clampUnit(joyX);
    const finalY = ext && ext.active ? ext.y : clampUnit(joyY);
    const finalTouch = ext && ext.active ? ext.touch : Boolean(joyTouch);
    const finalClick = ext && ext.active ? ext.click : Boolean(joyClick);

    const joyActiveNow =
      finalTouch || finalClick || Math.abs(finalX) > 0.01 || Math.abs(finalY) > 0.01;
    if (joyActiveNow || this.lastSentJoyActive[devIdx]) {
      this.sendJoystick({
        devIdx,
        joyIdx: VMT_JOYSTICK_THUMBSTICK,
        x: finalX,
        y: finalY,
        touch: finalTouch,
        click: finalClick,
      });
    }
  }

  sendHandFrame(payload) {
    this.sendPose(payload);
    this.sendInputs(payload);
  }

  resetHandInputs(devIdx, forceZeroJoystick = false) {
    if (forceZeroJoystick && (devIdx === 1 || devIdx === 2)) {
      this.digitalInputs.delete(devIdx); // Отправить полный сброс перед отключением.
      this.externalJoystick[devIdx] = { active: false, x: 0.0, y: 0.0, touch: false, click: false };
      this.lastSentJoyActive[devIdx] = true;
    }
    this.sendInputs({
      devIdx,
      curls: [0, 0, 0, 0, 0],
      triggerVal: 0.0,
      triggerClick: false,
      gripVal: 0.0,
      btnA: false,
      btnB: false,
      btnSys: false,
      joyX: 0.0,
      joyY: 0.0,
      joyTouch: false,
      joyClick: false,
    });
  }

  disableHand(devIdx, pos = [0, 1, -0.4], quat = [0, 0, 0, 1]) {
    this.resetHandInputs(devIdx, true);
    this.digitalInputs.delete(devIdx);
    if (devIdx === 1 || devIdx === 2) {
      this.lastPose[devIdx] = null;
    }
    this.sendPose({ devIdx, enableCode: 0, pos, quat, attachToHmd: false });
  }

  parkAllHands() {
    this.disableHand(1);
    this.disableHand(2);
  }

  getStatus() {
    const alive = this.lastAliveTimeMs !== null && Date.now() - this.lastAliveTimeMs < 3500;
    return {
      alive,
      ready: alive && !this.unavailableReason && !this.listenConflict,
      version: this.vmtVersion,
      hmdConnected: alive && this.hmdConnected,
      unavailableReason: this.unavailableReason,
      listenConflict: this.listenConflict,
      ip: this.ip,
      port: this.port,
    };
  }
}

module.exports = {
  VMT_JOYSTICK_THUMBSTICK,
  encodeOscString,
  encodeOscMessage,
  decodeOscMessage,
  VmtOscBridge,
};
