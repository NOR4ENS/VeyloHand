import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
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

console.log('TEST_INPUT_OK');
