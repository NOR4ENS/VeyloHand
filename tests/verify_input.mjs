import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import dgram from 'node:dgram';
import { GlobalInputPoller, decodeKeyMaskToJoystick } from '../src/main/globalInputPoller.js';
import { VmtOscBridge } from '../src/main/vmtOsc.js';

// Не запускаем PowerShell, не используем камеру и реальный UDP-порт VMT.
function captureBridge() {
  const bridge = new VmtOscBridge();
  const sent = [];
  bridge.send = (address, args) => {
    sent.push({ address, args: args.map((a) => a.value), port: bridge.port });
  };
  return { bridge, sent };
}

const frame = {
  devIdx: 1, enableCode: 5, pos: [0, 1, -0.4], quat: [0, 0, 0, 1],
  triggerClick: true, triggerVal: 0.9, btnB: true,
};
const joystick = '/VMT/Input/Joystick';
const buttons = '/VMT/Input/Button';

{
  const { bridge, sent } = captureBridge();
  bridge.setExternalJoystick(1, { active: true, x: 0.25 });
  bridge.sendKeepaliveForActiveJoysticks(true, true);
  bridge.sendKeepaliveForActiveJoysticks(true, false);
  bridge.sendKeepaliveForActiveJoysticks(false, false);
  const poses = sent.filter(p => p.address.endsWith('/Driver'));
  assert.deepEqual(poses.map(p => p.address), ['/VMT/Follow/Driver', '/VMT/Joint/Driver', '/VMT/Room/Driver']);
  assert.deepEqual(poses.map(p => p.args[4]), [-0.22, -0.22, 1.05]);
}

for (const event of ['error', 'exit']) {
  const { bridge, sent } = captureBridge();
  const poller = new GlobalInputPoller();
  const masks = [];
  poller.on('mask', (mask) => {
    masks.push(mask);
    bridge.setExternalJoystick(1, decodeKeyMaskToJoystick(mask).left);
  });
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter() });
  poller._attachChild(child);
  child.stdout.emit('data', Buffer.from('READY\nM:1\n'));
  assert.equal(poller.ready, true);
  child.emit(event, event === 'error' ? new Error('test') : 1);
  child.emit('exit', 1);
  child.stdout.emit('data', Buffer.from('READY\nM:1\n'));
  assert.deepEqual(masks, [1, 0]);
  assert.equal(poller.ready, false);
  assert.equal(poller.lastMask, 0);
  bridge.sendKeepaliveForActiveJoysticks();
  assert.deepEqual(sent.filter((p) => p.address === joystick).map((p) => p.args[4]), [1, 0]);
  poller.stop();
  bridge.stop();
}

{
  const { bridge, sent } = captureBridge();
  bridge.sendJoystick({ devIdx: 1, x: 1, click: true });
  bridge.resetHandInputs(1);
  for (const suffix of ['', '/Touch', '/Click']) {
    assert.deepEqual(sent.filter((p) => p.address === joystick + suffix).map((p) => p.args[3]), [1, 0]);
  }
}

{
  const { bridge, sent } = captureBridge();
  bridge._handleIncoming({ address: '/VMT/Out/Alive', args: ['v0.15'] });
  bridge._handleIncoming({ address: '/VMT/Out/Devices/List', args: ['0:HMD'] });
  assert.equal(bridge.getStatus().ready, true);
  bridge._handleIncoming({ address: '/VMT/Out/Unavailable', args: [1, 'test'] });
  assert.equal(bridge.getStatus().alive, true);
  assert.equal(bridge.getStatus().ready, false);
  assert.equal(bridge.getStatus().unavailableReason, 'test');
  bridge._handleIncoming({ address: '/VMT/Out/Unavailable', args: [0, ''] });
  assert.equal(bridge.getStatus().ready, true);
  bridge.sendHandFrame(frame);
  bridge.setExternalJoystick(1, { active: true, y: 1 });
  sent.length = 0;
  bridge.setEndpoint('127.0.0.1', 39580);
  assert.deepEqual(sent.find((p) => p.address === joystick).args.slice(3), [0, 0]);
  const disable = sent.find((p) => p.address === '/VMT/Room/Driver');
  assert.equal(disable.port, 39570);
  assert.equal(disable.args[1], 0);
  assert.equal(sent.at(-1).port, 39580);
  assert.equal(bridge.getStatus().alive, false);
  assert.equal(bridge.getStatus().version, '');
  assert.equal(bridge.getStatus().hmdConnected, false);
  bridge.sendHandFrame(frame);
  assert.equal(sent.filter((p) => p.address === joystick).at(-1).args[4], 1);
  assert.equal(sent.filter((p) => p.address === buttons && p.port === 39580).length, 3);
}

const clock = Date.now;
let now = 10000;
try {
  Date.now = () => now;
  const { bridge, sent } = captureBridge();
  bridge.sendHandFrame({ ...frame, gripVal: 0.96, attachToHmd: true, followHmd: true });
  bridge.setExternalJoystick(1, { active: true, y: 1 });
  sent.length = 0;
  now += 400;
  bridge.sendKeepaliveForActiveJoysticks(true, true);
  assert.ok(sent.some(p => p.address === '/VMT/Follow/Driver'));
  assert.ok(!sent.some(p => p.address === '/VMT/Input/Trigger'), 'A keyboard keepalive must not release a real grip');
  bridge.parkAllHands();
  assert.deepEqual(sent.filter(p => p.address === '/VMT/Input/Trigger' && p.args[0] === 1 &&
    [1, 2].includes(p.args[1])).map(p => p.args[3]), [0, 0]);
  bridge.stop();
} finally {
  Date.now = clock;
}
try {
  Date.now = () => now;
  const { bridge, sent } = captureBridge();
  bridge.sendHandFrame(frame);
  assert.equal(sent.length, 21);
  sent.length = 0;
  now += 16;
  bridge.sendHandFrame(frame);
  assert.equal(sent.length, 15);
  assert.equal(sent.filter((p) => p.address === buttons).length, 0);
  sent.length = 0;
  bridge.sendHandFrame({ ...frame, btnB: false });
  assert.deepEqual(sent.filter((p) => p.address === buttons).map((p) => p.args), [[1, 3, 0, 0]]);
  sent.length = 0;
  now += 160;
  bridge.sendHandFrame({ ...frame, btnB: false });
  assert.equal(sent.filter((p) => p.address === buttons).length, 3);
  sent.length = 0;
  bridge.disableHand(1);
  assert.deepEqual(sent.filter((p) => p.address === buttons).map((p) => p.args[3]), [0, 0, 0]);
} finally {
  Date.now = clock;
}

{
  const { bridge, sent } = captureBridge();
  bridge.sendGamepadJoystick({ devIdx: 1, x: 0.75, touch: true }, true, true);
  assert.equal(bridge.lastPose[1].placeholder, true);
  assert.equal(sent[0].address, '/VMT/Follow/Driver');
  bridge.sendGamepadJoystick({ devIdx: 1, x: 0 }, true, true);
  assert.equal(bridge.lastPose[1], null);
  assert.equal(sent.at(-1).args[1], 0);
  bridge.setExternalJoystick(1, { active: true, x: 1 });
  bridge.sendKeepaliveForActiveJoysticks(true, false);
  bridge.setExternalJoystick(1, { active: false });
  assert.equal(bridge.lastPose[1], null);
  bridge.sendHandFrame({ ...frame, joySource: 'KB', joyY: 1, joyTouch: true });
  assert.equal(bridge.lastSentJoyActive[1], false, 'A late frame must not re-apply a released key');
  bridge.sendGamepadJoystick({ devIdx: 1, y: 1 }, false, false);
  bridge.sendGamepadJoystick({ devIdx: 1 }, false, false);
  assert.equal(bridge.lastPose[1].placeholder, false);
  assert.equal(bridge.releaseTimers.size, 1);
  bridge.sendJoystick({ devIdx: 1, x: 1 });
  assert.equal(bridge.releaseTimers.size, 0);
  bridge.stop();
}

{
  const { bridge, sent } = captureBridge();
  const hello = () => bridge._handleIncoming({ address: '/VMT/Out/Alive', args: ['0.15'] });
  hello();
  bridge._handleIncoming({ address: '/VMT/Out/Devices/List', args: ['0:HMD'] });
  bridge._handleIncoming({ address: '/VMT/Out/Unavailable', args: [1, 'offline'] });
  assert.equal(bridge.getStatus().hmdConnected, true);
  bridge.lastAliveTimeMs -= 5000;
  assert.equal(bridge.getStatus().unavailableReason, '');
  hello();
  hello();
  assert.equal(bridge.getStatus().ready, true);
  assert.equal(bridge.getStatus().hmdConnected, false);
  assert.equal(sent.filter(p => p.address === '/VMT/SetRoomMatrix/Temporary').length, 2);
}

// A stalled helper must stop movement, reject a late mask and schedule a retry.
{
  const poller = new GlobalInputPoller();
  const masks = [];
  poller.on('mask', m => masks.push(m));
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), kill() { this.killed = true; } });
  poller._attachChild(child);
  child.stdout.emit('data', 'READY\nM:');
  child.stdout.emit('data', '1\nM:1\nM:1garbage\nM:4096\n');
  assert.deepEqual(masks, [1]);
  const released = once(poller, 'mask');
  let guard;
  try {
    await Promise.race([released, new Promise((_, reject) => {
      guard = setTimeout(() => reject(new Error('Stalled poller did not release keys')), 2500);
    })]);
    assert.deepEqual(masks, [1, 0]);
    assert.equal(child.killed, true);
    assert.ok(poller.retryTimer);
    child.stdout.emit('data', 'READY\nM:1\n');
    assert.deepEqual(masks, [1, 0]);
  } finally {
    clearTimeout(guard);
    poller.stop();
  }
  assert.equal(poller.retryTimer, null);
}

// Use an ephemeral local port. Do not contact the real driver.
{
  const blocker = dgram.createSocket('udp4');
  blocker.bind(0, '127.0.0.1');
  await once(blocker, 'listening');
  const { bridge } = captureBridge();
  bridge.listenPort = blocker.address().port;
  try {
    bridge.start();
    await once(bridge.recvSocket, 'error');
    assert.equal(bridge.getStatus().listenConflict, true);
    blocker.close();
    await once(blocker, 'close');
    bridge._listen();
    await once(bridge.recvSocket, 'listening');
    assert.equal(bridge.getStatus().listenConflict, false);
  } finally {
    bridge.stop();
    try { blocker.close(); } catch {}
  }
}
console.log('TEST_INPUT_OK');
