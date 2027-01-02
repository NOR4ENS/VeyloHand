import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { cameraToVr, controllerPosition, trackingSpace } from '../src/shared/cameraPose.mjs';
import {
  SMOOTH_PRESETS,
  OneEuroFilterVec,
  QuaternionSmoother,
  HandTrackerState,
  VMT_ENABLE_LEFT_KNUCKLES,
  VMT_ENABLE_RIGHT_KNUCKLES,
  rotateVecX,
  mat3ToQuat,
  quatApply,
  compute6DofPose,
  resolveHandLabel,
  assignHandDetections,
  evaluateLocomotion,
  evaluateHandGestures,
} from '../src/shared/handMath.mjs';

const require = createRequire(import.meta.url);
const {
  VMT_JOYSTICK_THUMBSTICK,
  encodeOscMessage,
  decodeOscMessage,
  VmtOscBridge,
} = require('../src/main/vmtOsc.js');
const { loadSettingsFromFile, saveSettingsToFile } = require('../src/main/settingsStore.js');
const { decodeKeyMaskToJoystick } = require('../src/main/globalInputPoller.js');

// VMT v0.15 open hand, after composing parent bones in /pose/raw coordinates.
// Fixture is independent of production axes, calibration offsets and quaternions.
function skeleton(hand) {
  return [
    [0.03403769, 0.03650266, 0.16472160], // 1 wrist
    [0.04255127, 0.00226170, 0.07599278], // 7 index
    [0.04315938, -0.01743053, 0.09608614], // 12 middle
    [0.04095790, -0.02992787, 0.11549040], // 17 ring
    [0.03872008, -0.04178507, 0.13539039], // 22 little
  ].map(([x, y, z]) => [hand === 'Left' ? -x : x, y, z]);
}

function normVec(v) {
  const n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n];
}

// 1. Проверка round-trip mat3ToQuat / quatApply на разных углах (в т.ч. 180°)
{
  const axes = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    normVec([1, 1, 0]),
    normVec([0.3, -0.7, 0.6]),
  ];
  for (const deg of [0, 35, 90, 179.5, 180, -125]) {
    for (const ax of axes) {
      // Строим матрицу поворота Родригаса R(ax, deg)
      const rad = (deg * Math.PI) / 180;
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      const [kx, ky, kz] = ax;
      const R = [
        [c + kx * kx * (1 - c), kx * ky * (1 - c) - kz * s, kx * kz * (1 - c) + ky * s],
        [ky * kx * (1 - c) + kz * s, c + ky * ky * (1 - c), ky * kz * (1 - c) - kx * s],
        [kz * kx * (1 - c) - ky * s, kz * ky * (1 - c) + kx * s, c + kz * kz * (1 - c)],
      ];
      const q = mat3ToQuat(R);
      const vTest = [0.27, -0.81, 0.52];
      const rv = [
        R[0][0] * vTest[0] + R[0][1] * vTest[1] + R[0][2] * vTest[2],
        R[1][0] * vTest[0] + R[1][1] * vTest[1] + R[1][2] * vTest[2],
        R[2][0] * vTest[0] + R[2][1] * vTest[1] + R[2][2] * vTest[2],
      ];
      const qv = quatApply(q, vTest);
      const err = Math.hypot(rv[0] - qv[0], rv[1] - qv[1], rv[2] - qv[2]);
      assert.ok(err < 1e-6, `Quaternion round-trip err=${err} at deg=${deg}`);
    }
  }
  console.log('TEST_QUAT_ROUNDTRIP_OK');
}

function makeEmptyLandmarks() {
  return Array.from({ length: 21 }, () => [0, 0, 0]);
}

function rotateY(v, deg) {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

function makeMpHand(yawDeg = 0, hand = 'Right') {
  const wOvr = makeEmptyLandmarks();
  const sgn = hand === 'Right' ? 1.0 : -1.0;
  wOvr[0] = [0, 0, 0];
  wOvr[9] = [0, 0.09, 0];
  wOvr[13] = [0.015 * sgn, 0.085, 0];
  wOvr[5] = [-0.03 * sgn, 0.085, 0];
  wOvr[17] = [0.03 * sgn, 0.08, 0];

  const mpW = wOvr.map((p) => {
    const r = Math.abs(yawDeg) > 1e-6 ? rotateY(p, yawDeg) : p;
    return [r[0], -r[1], r[2] / 0.85];
  });
  const img = mpW.map((p) => [0.5 + p[0] * 1.5, 0.5 + p[1] * 1.5, 0]);
  return { img, mpW };
}

function handWorldBasisFromQuat(quat, hand) {
  const [wrist, index, middle, ring, little] = skeleton(hand).map(v => quatApply(quat, v));
  const wUp = normVec(wrist.map((x, i) => (index[i] + 2 * middle[i] + ring[i]) / 4 - x));
  const across = little.map((x, i) => (x - index[i]) * (hand === 'Left' ? -1 : 1));
  const wZPalm = normVec(across.map((_, i) => {
    const j = (i + 1) % 3, k = (i + 2) % 3;
    return across[j] * wUp[k] - across[k] * wUp[j];
  }));
  return { wUp, wZPalm };
}

// Check the controller and skeleton together. Raw pose must pivot around the visible palm.
for (const hand of ['Right', 'Left']) {
  for (const mounted of [false, true]) {
    const { img, mpW } = makeMpHand(0, hand);
    // Center the weighted knuckles exactly above the wrist, removing the fixture's small slant.
    mpW[13][0] = -mpW[5][0];
    for (const roll of [-180, -90, -15, 0, 35, 90, 180]) {
      for (const tilt of [-35, 0, 35]) {
        const pose = compute6DofPose(img, mpW, hand, 0.5625, mounted, 'hands', tilt, 0.46, false, null, roll);
        const { wUp } = handWorldBasisFromQuat(pose.quat, hand);
        const a = roll * Math.PI / 180;
        const expected = rotateVecX([Math.sin(a), Math.cos(a), 0], tilt);
        assert.ok(wUp.every((v, i) => Math.abs(v - expected[i]) < 1e-5), hand + ' up ' + wUp);
        const center = [0.12, -0.15, -0.59];
        const pos = controllerPosition(center, pose.quat, hand, 'hands');
        const bones = skeleton(hand).map(v => quatApply(pose.quat, v));
        const actual = pos.map((v, i) => v + (bones[0][i] + bones[1][i] + bones[2][i] + bones[4][i]) / 4);
        assert.ok(actual.every((v, i) => Math.abs(v - center[i]) < 1e-6));
        assert.deepEqual(controllerPosition(center, pose.quat, hand, 'wand'), center);
      }
    }
    // Reproject a rigid palm at three distances. In VR, forward is always -Z.
    for (const lens of [{ focalX: 0.46, xyGain: 1.05, zGain: 1 }, { focalX: 0.85, xyGain: 1.25, zGain: 1.15 }]) {
      const cfg = { cameraOnHmd: mounted, centerCamX: 0, centerCamY: 0, refDistM: 0.55 };
      const positions = [0, 0.15, 0].map(reach => {
        const distance = 0.55 + (mounted ? reach : -reach);
        const scale = lens.focalX / distance;
        const pixels = mpW.map(([x, y]) => [0.5 + x * scale, 0.5 + y * scale / 0.5625, 0]);
        const pose = compute6DofPose(pixels, mpW, hand, 0.5625, mounted, 'hands', 30, lens.focalX);
        return cameraToVr(pose, cfg, lens, true);
      });
      assert.ok(Math.abs(positions[1][2] - positions[0][2] + 0.15 * lens.zGain) < 1e-6);
      assert.deepEqual(positions[0], positions[2]);
    }
  }
}
for (const mounted of [false, true]) {
  for (const connected of [false, true]) {
    const cfg = { cameraOnHmd: mounted, spaceMode: 'auto' };
    assert.equal(trackingSpace(cfg, connected), !connected ? 'room' : mounted ? 'hmd' : 'follow');
    for (const spaceMode of ['hmd', 'room']) assert.equal(trackingSpace({ ...cfg, spaceMode }, connected), spaceMode);
  }
}
console.log('TEST_VMT_BONES_AND_REACH_OK');

// 2. Проверка 6DoF ориентации HANDS + flipPalm + 360° без скачков + наклон камеры 35°
{
  for (const hand of ['Right', 'Left']) {
    {
      const { img, mpW } = makeMpHand(0, hand);
      const pose = compute6DofPose(img, mpW, hand, 0.5625, false, 'hands', 0.0, 0.46, false);
      const { wUp, wZPalm } = handWorldBasisFromQuat(pose.quat, hand);
      assert.ok(wUp[1] > 0.98 && wZPalm[2] > 0.95, `${hand} UP_PALM_AWAY failed: up=${wUp} z=${wZPalm}`);
    }
    {
      const { img, mpW } = makeMpHand(180, hand);
      const pose = compute6DofPose(img, mpW, hand, 0.5625, false, 'hands', 0.0, 0.46, false);
      const { wUp, wZPalm } = handWorldBasisFromQuat(pose.quat, hand);
      assert.ok(wUp[1] > 0.98 && wZPalm[2] < -0.95, `${hand} UP_PALM_FACE failed: up=${wUp} z=${wZPalm}`);
    }
    {
      const { img, mpW } = makeMpHand(0, hand);
      const pose = compute6DofPose(img, mpW, hand, 0.5625, false, 'hands', 0.0, 0.46, true);
      const { wUp, wZPalm } = handWorldBasisFromQuat(pose.quat, hand);
      assert.ok(wUp[1] > 0.98 && wZPalm[2] < -0.95, `${hand} FLIP_PALM failed: up=${wUp} z=${wZPalm}`);
    }
  }

  // Полный оборот 360° без «стоп-крана»
  let maxStepDeg = 0;
  for (const hand of ['Right', 'Left']) {
    let prevQ = null;
    for (let deg = 0; deg < 360; deg += 5) {
      const { img, mpW } = makeMpHand(deg, hand);
      const pose = compute6DofPose(img, mpW, hand, 0.5625, false, 'hands', 0.0, 0.46, false);
      const { wZPalm } = handWorldBasisFromQuat(pose.quat, hand);
      const expected = rotateY([0, 0, 1], -deg);
      assert.ok(wZPalm.every((v, i) => Math.abs(v - expected[i]) < 1e-5), hand + ' yaw ' + deg);
      if (prevQ) {
        const dot = Math.abs(
          prevQ[0] * pose.quat[0] +
            prevQ[1] * pose.quat[1] +
            prevQ[2] * pose.quat[2] +
            prevQ[3] * pose.quat[3]
        );
        const stepDeg = (2.0 * Math.acos(Math.min(1.0, dot)) * 180.0) / Math.PI;
        if (stepDeg > maxStepDeg) maxStepDeg = stepDeg;
      }
      prevQ = pose.quat;
    }
  }
  assert.ok(maxStepDeg <= 6.5, `360 yaw discontinuity: maxStepDeg=${maxStepDeg}`);
  console.log(`TEST_6DOF_360_YAW_OK maxStepDeg=${maxStepDeg.toFixed(2)}`);

  // Наклон камеры стола +35°
  const rad = (35.0 * Math.PI) / 180.0;
  const ex = [1, 0, 0];
  const eyUp = [0, Math.cos(rad), -Math.sin(rad)];
  const ezUser = [0, Math.sin(rad), Math.cos(rad)];
  const realPts = { 0: [0, 0, 0], 9: [0, 0, -0.09], 13: [0.015, 0, -0.085], 5: [-0.03, 0, -0.085], 17: [0.03, 0, -0.08] };
  const mpTilt = makeEmptyLandmarks();
  for (const [idxStr, p] of Object.entries(realPts)) {
    const idx = Number(idxStr);
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    mpTilt[idx] = [dot(p, ex), -dot(p, eyUp), dot(p, ezUser) / 0.85];
  }
  const imgTilt = mpTilt.map((p) => [0.5 + p[0] * 1.5, 0.5 + p[1] * 1.5, 0]);
  const poseTilt = compute6DofPose(imgTilt, mpTilt, 'Right', 0.5625, false, 'hands', 35.0, 0.46, false);
  const { wUp: upT, wZPalm: zpT } = handWorldBasisFromQuat(poseTilt.quat, 'Right');
  assert.ok(upT[2] > 0.95 && zpT[1] < -0.95, `DESK_TILT_35 failed: up=${upT} zp=${zpT}`);
  console.log('TEST_DESK_TILT_35_OK');
}

// 3. Проверка непрерывности трекинга обеих рук (anti-swap при перевороте/быстром движении)
{
  const trackers = {
    Left: new HandTrackerState('Left', 1, VMT_ENABLE_LEFT_KNUCKLES),
    Right: new HandTrackerState('Right', 2, VMT_ENABLE_RIGHT_KNUCKLES),
  };
  trackers.Left.lastSeenTime = 10.0;
  trackers.Left.lastUv = [0.25, 0.50];
  trackers.Right.lastSeenTime = 10.0;
  trackers.Right.lastUv = [0.75, 0.50];

  // Случай 1: MediaPipe перепутал метки обеих рук -> assignHandDetections удерживает по UV
  const swapped2 = assignHandDetections(
    [
      { index: 0, rawLabel: 'Right', uv: [0.27, 0.51] },
      { index: 1, rawLabel: 'Left', uv: [0.74, 0.49] },
    ],
    trackers,
    10.02
  );
  assert.equal(swapped2[0].label, 'Left');
  assert.equal(swapped2[1].label, 'Right');

  // Случай 2: Видна только одна рука, которая быстро сдвинулась на 0.19 UV (ранее порог был 0.14)
  trackers.Left.lastSeenTime = 8.0; // левая давно вышла из кадра
  trackers.Right.lastSeenTime = 10.0;
  trackers.Right.lastUv = [0.72, 0.50];
  const singleFast = assignHandDetections(
    [{ index: 0, rawLabel: 'Left', uv: [0.55, 0.52] }],
    trackers,
    10.05
  );
  assert.equal(singleFast[0].label, 'Right');

  // Случай 3: Проверка сопоставления меток HandLandmarker для зеркального/обычного кадра и ручного swapHands
  assert.equal(resolveHandLabel('Left', true, false), 'Right');
  assert.equal(resolveHandLabel('Right', true, false), 'Left');
  assert.equal(resolveHandLabel('Right', false, false), 'Right');
  assert.equal(resolveHandLabel('Left', false, false), 'Left');
  assert.equal(resolveHandLabel('Left', true, true), 'Left');
  assert.equal(resolveHandLabel('Right', false, true), 'Left');
  console.log('TEST_HAND_CONTINUITY_OK');
}

// 4. Проверка фильтров стабилизации (1€ POS MED/HIGH + depth spike + 1-frame 175° glitch + 90° convergence)
{
  // Детерминированный псевдошум
  let seed = 1337;
  const randNorm = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const u1 = Math.max(1e-7, seed / 4294967296);
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const u2 = seed / 4294967296;
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  const samples = Array.from({ length: 120 }, () => [randNorm() * 0.015, randNorm() * 0.015, randNorm() * 0.015]);
  const rawRms = Math.sqrt(samples.reduce((s, p) => s + p[0] ** 2 + p[1] ** 2 + p[2] ** 2, 0) / samples.length);

  for (const [level, minRed] of [['med', 0.6], ['high', 0.75]]) {
    const sp = SMOOTH_PRESETS[level];
    const pf = new OneEuroFilterVec({ minCutoff: sp.posMc, beta: sp.posBeta, deadzone: sp.posDz, maxStep: 0.18 });
    const outs = samples.map((p, i) => pf.filter(p, i / 60.0));
    const tail = outs.slice(15);
    const filtRms = Math.sqrt(tail.reduce((s, p) => s + p[0] ** 2 + p[1] ** 2 + p[2] ** 2, 0) / tail.length);
    const red = 1.0 - filtRms / rawRms;
    assert.ok(red > minRed, `${level} RMS reduction=${red}`);
    console.log(`TEST_FILTER_${level.toUpperCase()}_OK reduction=${(red * 100).toFixed(1)}%`);
  }

  const df = new OneEuroFilterVec({ minCutoff: 0.60, beta: 0.018, deadzone: 0.004, maxStep: 0.08 });
  const d0 = df.filter([0.55], 0.0)[0];
  const d1 = df.filter([1.05], 1.0 / 60.0)[0];
  assert.ok(d1 - d0 < 0.012, `Depth spike not clamped: delta=${d1 - d0}`);

  const qf = new QuaternionSmoother({ minCutoff: 1.35, beta: 0.035, deadzoneDeg: 1.2 });
  const qId = [0, 0, 0, 1];
  const rad175 = (175 * Math.PI) / 180;
  const q175 = [0, Math.sin(rad175 / 2), 0, Math.cos(rad175 / 2)];
  const rad90 = (90 * Math.PI) / 180;
  const q90 = [0, Math.sin(rad90 / 2), 0, Math.cos(rad90 / 2)];

  qf.filter(qId, 0.0);
  qf.filter(qId, 1 / 60);
  const qGlitch = qf.filter(q175, 2 / 60);
  const devDeg = (2 * Math.acos(Math.min(1, Math.abs(qGlitch[3]))) * 180) / Math.PI;
  assert.ok(devDeg < 5.0, `1-frame glitch devDeg=${devDeg}`);

  let qConv = qGlitch;
  for (let k = 1; k < 60; k++) {
    qConv = qf.filter(q90, 3 / 60 + k / 60);
  }
  const convDot = Math.abs(qConv[0] * q90[0] + qConv[1] * q90[1] + qConv[2] * q90[2] + qConv[3] * q90[3]);
  const convErrDeg = (2 * Math.acos(Math.min(1, convDot)) * 180) / Math.PI;
  assert.ok(convErrDeg < 3.0, `90deg convergence errDeg=${convErrDeg}`);
  console.log(`TEST_QUAT_SMOOTHER_OK glitchDev=${devDeg.toFixed(2)} convErr=${convErrDeg.toFixed(2)}`);
}

// 5. Проверка OSC бинарного формата и UDP loopback VmtOscBridge
{
  const wire = encodeOscMessage('/VMT/Joint/Driver', [
    { type: 'i', value: 2 },
    { type: 'i', value: 6 },
    { type: 'f', value: 0.0 },
    { type: 'f', value: 0.25 },
    { type: 'f', value: -0.18 },
    { type: 'f', value: -0.42 },
    { type: 'f', value: 0.0 },
    { type: 'f', value: 0.0 },
    { type: 'f', value: 0.0 },
    { type: 'f', value: 1.0 },
    { type: 's', value: 'HMD' },
  ]);
  assert.equal(wire.length % 4, 0, 'OSC packet length must be multiple of 4');
  const dec = decodeOscMessage(wire);
  assert.equal(dec.address, '/VMT/Joint/Driver');
  assert.equal(dec.args.length, 11);
  assert.equal(dec.args[0], 2);
  assert.equal(dec.args[1], 6);
  assert.ok(Math.abs(dec.args[3] - 0.25) < 1e-6);
  assert.equal(dec.args[10], 'HMD');

  // Проверка VmtOscBridge на свободных временных портах
  const dummyDriver = dgram.createSocket('udp4');
  const packets = [];
  const fullMessages = [];
  await new Promise((resolve) => dummyDriver.bind(0, '127.0.0.1', resolve));
  const drvPort = dummyDriver.address().port;

  // Берём свободный порт слушателя
  const probeSock = dgram.createSocket('udp4');
  await new Promise((resolve) => probeSock.bind(0, '127.0.0.1', resolve));
  const listenPort = probeSock.address().port;
  await new Promise((resolve) => probeSock.close(resolve));

  dummyDriver.on('message', (msg) => {
    const parsed = decodeOscMessage(msg);
    if (parsed) {
      packets.push(parsed.address);
      fullMessages.push(parsed);
    }
  });

  const bridge = new VmtOscBridge('127.0.0.1', drvPort, listenPort);
  bridge.start();
  bridge.sendHandFrame({
    devIdx: 2,
    enableCode: 6,
    pos: [0.1, 1.1, -0.4],
    quat: [0, 0, 0, 1],
    attachToHmd: false,
    curls: [0.2, 0.4, 0.6, 0.8, 1.0],
    triggerVal: 0.78,
    triggerClick: true,
    gripVal: 0.66,
    btnA: false,
    btnB: true,
    btnSys: false,
    joyX: -0.65,
    joyY: 0.85,
    joyTouch: true,
    joyClick: true,
  });

  // Проверяем внешний глобальный джойстик + keepalive, даже когда руки отпущены на клавиатуру
  bridge.setExternalJoystick(1, { active: true, x: 0.0, y: 1.0, touch: true, click: true }, true);
  bridge.sendKeepaliveForActiveJoysticks(true);

  const { img, mpW } = makeMpHand(0, 'Right');
  const { quat } = compute6DofPose(img, mpW, 'Right', 0.5625, false, 'hands');
  const pos = controllerPosition([0.12, -0.18, -0.42], quat, 'Right', 'hands');
  bridge.sendPose({ devIdx: 2, enableCode: 6, pos, quat, attachToHmd: true, followHmd: true });
  bridge.setExternalJoystick(2, { active: true, x: 0.2 });
  bridge.lastPose[2].ts -= 500;
  bridge.setExternalJoystick(1, { active: false });
  bridge.sendKeepaliveForActiveJoysticks(true, true);

  // Отправляем ответ VMT -> bridge
  const aliveBuf = encodeOscMessage('/VMT/Out/Alive', [{ type: 's', value: 'v0.15' }]);
  const listBuf = encodeOscMessage('/VMT/Out/Devices/List', [{ type: 's', value: '0:vridge_hmd\n1:VMT_1' }]);
  dummyDriver.send(aliveBuf, listenPort, '127.0.0.1');
  dummyDriver.send(listBuf, listenPort, '127.0.0.1');

  await new Promise((r) => setTimeout(r, 90));
  bridge.parkAllHands();
  await new Promise((r) => setTimeout(r, 80));

  const st = bridge.getStatus();
  bridge.stop();
  await new Promise((resolve) => dummyDriver.close(resolve));

  assert.equal(st.alive, true, 'Expected bridge alive=true');
  assert.equal(st.version, 'v0.15');
  assert.equal(st.hmdConnected, true);
  const follow = fullMessages.filter(m => m.address === '/VMT/Follow/Driver');
  assert.equal(follow.length, 2);
  assert.deepEqual(follow[0].args, follow[1].args);
  assert.deepEqual(follow[0].args.slice(0, 3), [2, 6, 0]);
  assert.equal(follow[0].args[10], 'HMD');
  assert.ok([...pos, ...quat].every((v, i) => Math.abs(v - follow[0].args[i + 3]) < 1e-6));
  const { wUp } = handWorldBasisFromQuat(follow[0].args.slice(6, 10), 'Right');
  assert.ok(wUp[1] > 0.99);
  assert.ok(packets.includes('/VMT/Room/Driver'));
  assert.ok(packets.includes('/VMT/Joint/Driver'), 'Expected pose keepalive for active Left external joystick');
  assert.ok(packets.includes('/VMT/Skeleton/Apply'));
  assert.ok(packets.includes('/VMT/Input/Trigger'));
  assert.ok(packets.includes('/VMT/Input/Trigger/Click'));
  assert.ok(packets.includes('/VMT/Input/Button'));
  assert.ok(packets.includes('/VMT/Input/Joystick'));
  assert.ok(packets.includes('/VMT/Input/Joystick/Touch'));
  assert.ok(packets.includes('/VMT/Input/Joystick/Click'));

  const trig0 = fullMessages.find((m) => m.address === '/VMT/Input/Trigger' && m.args[0] === 2 && m.args[1] === 0);
  const grip1 = fullMessages.find((m) => m.address === '/VMT/Input/Trigger' && m.args[0] === 2 && m.args[1] === 1);
  const click0 = fullMessages.find((m) => m.address === '/VMT/Input/Trigger/Click' && m.args[0] === 2 && m.args[1] === 0);
  const btnB3 = fullMessages.find((m) => m.address === '/VMT/Input/Button' && m.args[0] === 2 && m.args[1] === 3);
  assert.ok(trig0 && Math.abs(trig0.args[3] - 0.78) < 1e-5, 'Expected Trigger idx=0 value 0.78');
  assert.ok(grip1 && Math.abs(grip1.args[3] - 0.66) < 1e-5, 'Expected Grip idx=1 value 0.66');
  assert.equal(click0.args[3], 1, 'Expected Trigger/Click = 1');
  assert.equal(btnB3.args[3], 1, 'Expected Button B = 1');

  const joyMsgs = fullMessages.filter((m) => m.address === '/VMT/Input/Joystick');
  const joy2Active = joyMsgs.find((m) => m.args[0] === 2 && m.args[1] === VMT_JOYSTICK_THUMBSTICK && Math.abs(m.args[3]) > 0.1);
  assert.ok(joy2Active, 'Expected devIdx=2 joystick message');
  assert.ok(Math.abs(joy2Active.args[3] - -0.65) < 1e-5);
  assert.ok(Math.abs(joy2Active.args[4] - 0.85) < 1e-5);

  const joy1AfterPark = joyMsgs.filter((m) => m.args[0] === 1).pop();
  const joy2AfterPark = joyMsgs.filter((m) => m.args[0] === 2).pop();
  assert.equal(joy1AfterPark.args[3], 0);
  assert.equal(joy1AfterPark.args[4], 0);
  assert.equal(joy2AfterPark.args[3], 0);
  assert.equal(joy2AfterPark.args[4], 0);
  console.log(`TEST_OSC_LOOPBACK_OK packets=${packets.length}`);
}

// 5b. Проверка стабилизированных жестов (TRIG / GRIP / A / B + дребезг + отключение) и жестового стика
{
  // 1) Расслабленная ладонь НЕ должна ложно срабатывать на TRIG или GRIP
  const h = new HandTrackerState('Right', 2, VMT_ENABLE_RIGHT_KNUCKLES);
  const relaxed = [0.25, 0.35, 0.35, 0.35, 0.35];
  const gRel = evaluateHandGestures(h, relaxed, 0.25, 0.1, 0.1, 0.1, 1.0, 'hands', 1.0, { enabled: true });
  assert.equal(gRel.triggerVal, 0);
  assert.equal(gRel.gripVal, 0);
  assert.equal(h.triggerClicked, false);
  assert.equal(h.gripClicked, false);

  // 2) Намеренный кулак: включается за 2 кадра, НЕ срывается на 1-2 кадровый провал, отпускается за 3 кадра
  const fist = [0.5, 0.2, 0.92, 0.92, 0.92];
  evaluateHandGestures(h, fist, 0.1, 0.1, 0.1, 0.1, 0.0, 'hands', 2.0, { enabled: true });
  evaluateHandGestures(h, fist, 0.1, 0.1, 0.1, 0.1, 0.0, 'hands', 2.02, { enabled: true });
  assert.equal(h.gripClicked, true);

  // Двухкадровый сбой до открытых пальцев НЕ должен сбросить gripClicked
  evaluateHandGestures(h, relaxed, 0.1, 0.1, 0.1, 0.1, 0.0, 'hands', 2.04, { enabled: true });
  evaluateHandGestures(h, relaxed, 0.1, 0.1, 0.1, 0.1, 0.0, 'hands', 2.06, { enabled: true });
  assert.equal(h.gripClicked, true);

  // Третий подряд открытый кадр аккуратно отпускает Grip
  evaluateHandGestures(h, relaxed, 0.1, 0.1, 0.1, 0.1, 0.0, 'hands', 2.08, { enabled: true });
  assert.equal(h.gripClicked, false);

  // 3) Trigger (сгиб указательного): 2 кадра on -> удерживает 2-кадровый провал -> 3 кадра off
  const idxCurl = [0.2, 0.92, 0.2, 0.2, 0.2];
  evaluateHandGestures(h, idxCurl, 0.1, 0.1, 0.1, 0.1, 1.0, 'hands', 3.0, { enabled: true });
  evaluateHandGestures(h, idxCurl, 0.1, 0.1, 0.1, 0.1, 1.0, 'hands', 3.02, { enabled: true });
  assert.equal(h.triggerClicked, true);
  evaluateHandGestures(h, relaxed, 0.1, 0.1, 0.1, 0.1, 1.0, 'hands', 3.04, { enabled: true });
  evaluateHandGestures(h, relaxed, 0.1, 0.1, 0.1, 0.1, 1.0, 'hands', 3.06, { enabled: true });
  assert.equal(h.triggerClicked, true);
  evaluateHandGestures(h, relaxed, 0.1, 0.1, 0.1, 0.1, 1.0, 'hands', 3.08, { enabled: true });
  assert.equal(h.triggerClicked, false);

  // 4) Отключение жестов через enabled: false обнуляет триггеры и кнопки
  const gOff = evaluateHandGestures(h, idxCurl, 0.95, 0.1, 0.1, 0.1, 1.0, 'hands', 4.0, { enabled: false });
  assert.equal(gOff.triggerVal, 0);
  assert.equal(gOff.gripVal, 0);
  assert.equal(h.triggerClicked, false);
  assert.equal(h.gripClicked, false);

  // 5) Жестовая ходьба (Left 2D + 3D + autoSprint + защита от 2-кадрового дребезга пинча + Right поворот + WAND B)
  const left = new HandTrackerState('Left', 1, VMT_ENABLE_LEFT_KNUCKLES);
  const open = [0.1, 0.15, 0.35, 0.15, 0.15];
  const l0 = evaluateLocomotion(left, [0.0, 1.0, -0.4], [0.4, 0.5], open, 0.1, 0.82, 0.1, {
    enabled: true,
    axis: 'xy',
    sensitivity: 'med',
    autoSprint: true,
  });
  assert.equal(l0.active, false);
  const l1 = evaluateLocomotion(left, [0.0, 1.0, -0.4], [0.4, 0.5], open, 0.1, 0.82, 0.1, {
    enabled: true,
    axis: 'xy',
    sensitivity: 'med',
    autoSprint: true,
  });
  assert.equal(l1.active, true);
  assert.equal(l1.joyX, 0);
  assert.equal(l1.joyY, 0);

  // Сдвиг вверх + проверяем устойчивость при кратковременном провале пинча на 2 кадра
  for (let k = 0; k < 12; k++) {
    evaluateLocomotion(left, [0.0, 1.15, -0.4], [0.4, 0.3], open, 0.1, 0.80, 0.1, {
      enabled: true,
      axis: 'xy',
      sensitivity: 'med',
      autoSprint: true,
    });
  }
  assert.ok(left.joyY > 0.95 && left.joyClick === true, `Expected forward sprint: y=${left.joyY}`);

  // 2 кадра с низким пинчем не обрывают движение
  const dip1 = evaluateLocomotion(left, [0.0, 1.15, -0.4], [0.4, 0.3], open, 0.1, 0.25, 0.1, {
    enabled: true,
    axis: 'xy',
    sensitivity: 'med',
    autoSprint: true,
  });
  const dip2 = evaluateLocomotion(left, [0.0, 1.15, -0.4], [0.4, 0.3], open, 0.1, 0.25, 0.1, {
    enabled: true,
    axis: 'xy',
    sensitivity: 'med',
    autoSprint: true,
  });
  assert.equal(dip1.active, true);
  assert.equal(dip2.active, true);

  // Пока активен стик, жесты TRIG/GRIP/B подавляются
  left.triggerClicked = true;
  left.btnBPressed = true;
  const gSup = evaluateHandGestures(left, [0.5, 0.95, 0.95, 0.95, 0.95], 0.95, 0.85, 0.9, 0.9, 1.0, 'wand', 5.0, {
    enabled: true,
    locoUsingMiddle: true,
    locoActive: true,
  });
  assert.equal(gSup.triggerVal, 0);
  assert.equal(left.triggerClicked, false);
  assert.equal(left.btnBPressed, false);

  // Режим 3D XZ (-Z даёт вперёд)
  let l3d = null;
  for (let k = 0; k < 6; k++) {
    l3d = evaluateLocomotion(left, [0.065, 1.0, -0.55], [0.45, 0.45], open, 0.1, 0.80, 0.1, {
      enabled: true,
      axis: 'xz',
      sensitivity: 'med',
      autoSprint: false,
    });
  }
  assert.equal(l3d.active, true);
  assert.ok(l3d.joyX > 0.3 && l3d.joyY > 0.8, `Expected XZ forward-right: ${l3d.joyX},${l3d.joyY}`);

  // 4 открытых кадра аккуратно сбрасывают стик
  let rOff = l3d;
  for (let k = 0; k < 4; k++) {
    rOff = evaluateLocomotion(left, [0.065, 1.0, -0.55], [0.45, 0.45], open, 0.1, 0.20, 0.1, {
      enabled: true,
    });
  }
  assert.equal(rOff.active, false);
  assert.equal(rOff.joyX, 0);
  assert.equal(rOff.joyY, 0);

  // Правая рука -> поворот (joyY === 0) и WAND B при отключённой жестовой ходьбе
  const right = new HandTrackerState('Right', 2, VMT_ENABLE_RIGHT_KNUCKLES);
  evaluateLocomotion(right, [0.2, 1.0, -0.4], [0.6, 0.5], open, 0.1, 0.85, 0.1, { enabled: true });
  evaluateLocomotion(right, [0.2, 1.0, -0.4], [0.6, 0.5], open, 0.1, 0.85, 0.1, { enabled: true });
  let rTurn = null;
  for (let k = 0; k < 12; k++) {
    rTurn = evaluateLocomotion(right, [0.05, 1.12, -0.5], [0.5, 0.4], open, 0.1, 0.85, 0.1, {
      enabled: true,
      axis: 'xy',
      sensitivity: 'med',
    });
  }
  assert.equal(rTurn.active, true);
  assert.ok(rTurn.joyX < -0.95 && rTurn.joyY === 0.0, `Expected left turn: ${rTurn.joyX},${rTurn.joyY}`);

  for (let k = 0; k < 4; k++) {
    evaluateHandGestures(right, open, 0.1, 0.86, 0.1, 0.1, 1.0, 'wand', 6.0 + k * 0.02, {
      enabled: true,
      locoUsingMiddle: false,
      locoActive: false,
    });
  }
  assert.equal(right.btnBPressed, true);
  console.log('TEST_STABILIZED_GESTURES_AND_LOCOMOTION_OK');
}

// 6. Проверка глобального декодера клавиш WASD / Стрелки + Q/E + Shift
{
  const invSqrt2 = Math.SQRT1_2;
  // W + D + Shift (WASD preset) -> диагональ + sprint click
  const wdShift = decodeKeyMaskToJoystick((1 << 0) | (1 << 3) | (1 << 10), { preset: 'wasd', sprintEnabled: true });
  assert.equal(wdShift.left.active, true);
  assert.ok(Math.abs(wdShift.left.x - invSqrt2) < 1e-6);
  assert.ok(Math.abs(wdShift.left.y - invSqrt2) < 1e-6);
  assert.equal(wdShift.left.touch, true);
  assert.equal(wdShift.left.click, true);
  assert.equal(wdShift.right.active, false);

  // Противоположные клавиши W + S -> ровно 0, но не зависает
  const wsZero = decodeKeyMaskToJoystick((1 << 0) | (1 << 2), { preset: 'wasd', sprintEnabled: true });
  assert.equal(wsZero.left.active, false);
  assert.equal(wsZero.left.x, 0);
  assert.equal(wsZero.left.y, 0);
  assert.equal(wsZero.left.click, false);

  // Стрелка Вниз + Лево в пресете arrows + Q (поворот влево)
  const arrQ = decodeKeyMaskToJoystick((1 << 6) | (1 << 5) | (1 << 8) | (1 << 11), {
    preset: 'arrows',
    sprintEnabled: false,
  });
  assert.equal(arrQ.left.active, true);
  assert.ok(Math.abs(arrQ.left.x - -invSqrt2) < 1e-6);
  assert.ok(Math.abs(arrQ.left.y - -invSqrt2) < 1e-6);
  assert.equal(arrQ.left.click, false);
  assert.equal(arrQ.right.active, true);
  assert.equal(arrQ.right.x, -1);

  // E (поворот вправо)
  const eRight = decodeKeyMaskToJoystick(1 << 9, { preset: 'wasd', sprintEnabled: true });
  assert.equal(eRight.right.active, true);
  assert.equal(eRight.right.x, 1);
  console.log('TEST_GLOBAL_KEY_DECODER_OK');
}

// 7. Проверка сохранения и загрузки settings.json
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vr-hand-settings-'));
  try {
    const filePath = path.join(tmpDir, 'nested', 'settings.json');
    assert.deepEqual(loadSettingsFromFile(filePath), {});

    const sample = {
      cameraDeviceId: 'abc123',
      cameraLabel: 'OBS Virtual Camera',
      controlMode: 'hands',
      locoEnabled: true,
      locoAxis: 'xz',
      cameraTiltDeg: -15,
    };
    assert.equal(saveSettingsToFile(filePath, sample), true);
    assert.deepEqual(loadSettingsFromFile(filePath), sample);

    const badPath = path.join(tmpDir, 'bad.json');
    fs.writeFileSync(badPath, '{not json', 'utf8');
    assert.deepEqual(loadSettingsFromFile(badPath), {});
    fs.writeFileSync(badPath, '[1,2,3]', 'utf8');
    assert.deepEqual(loadSettingsFromFile(badPath), {});
    console.log('TEST_SETTINGS_STORE_OK');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

console.log('ALL_MATH_OSC_TESTS_PASSED');
