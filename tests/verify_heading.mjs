import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { quatApply } from '../src/shared/handMath.mjs';
import { VmtOscBridge, decodeOscMessage, encodeOscMessage } from '../src/main/vmtOsc.js';

const pose = {
  devIdx: 2, enableCode: 6, pos: [0.2, -0.18, -0.4], quat: [0.6, 0, 0, 0.8],
  attachToHmd: true, followHmd: true,
};
const approx = (a, b) => assert.ok(a.length === b.length && Math.hypot(...a.map((x, i) => x - b[i])) < 1e-6,
  JSON.stringify({ actual: a, expected: b }));
const list = { address: '/VMT/Out/Devices/List', args: ['0:Test headset\n1:VMT_1'] };
const subscribed = '/VMT/Out/SubscribedDevice';
const toRad = deg => deg * Math.PI / 180;
function headset(yaw, pitch = 0) {
  const a = toRad(yaw) / 2, b = toRad(pitch) / 2;
  return ['HMD', 1, 2, 3, Math.cos(a) * Math.sin(b), Math.sin(a) * Math.cos(b),
    -Math.sin(a) * Math.sin(b), Math.cos(a) * Math.cos(b)];
}

const realNow = Date.now;
let time = 5000;
Date.now = () => time;
const bridge = new VmtOscBridge();
const sent = [];
bridge.send = (address, args) => sent.push({ address, args: args.map(a => a.value), port: bridge.port });
const observe = args => {
  time += 50;
  bridge._handleIncoming({ address: subscribed, args });
};
try {
  assert.equal(await bridge.alignDesk(), false);
  bridge._handleIncoming(list);
  for (const deg of [-90, 0, 90, 180]) {
    const result = bridge.alignDesk();
    assert.deepEqual(sent.at(-1).args, ['HMD']);
    assert.equal(sent.at(-1).address, '/VMT/Subscribe/Device');
    assert.equal(await bridge.alignDesk(), false);
    for (let i = 0; i < 6; i++) {
      observe(['VMT_1', ...headset(42).slice(1)]);
      observe(headset(i * 20));
      observe(headset(40, 89));
      observe(['HMD', 0, 0, 0, 0, NaN, 0, 1]);
    }
    // Include both sides of ±180 and head tilt. Only horizontal yaw should survive.
    for (const d of [-1, 1, -1, 1]) observe(headset(deg + d, -28));
    assert.equal(await result, true);
    assert.equal(sent.at(-1).address, '/VMT/Unsubscribe/Device');
    assert.equal(Math.abs(bridge.getStatus().deskHeading), Math.abs(deg));
    const c = Math.cos(toRad(deg)), s = Math.sin(toRad(deg));
    const rotate = ([x, y, z]) => [x * c + z * s, y, z * c - x * s];
    bridge.sendPose(pose);
    const packet = sent.at(-1);
    assert.equal(packet.address, '/VMT/Follow/Driver');
    approx(packet.args.slice(3, 6), rotate(pose.pos));
    for (const axis of [[0, 0, -1], [0, 1, 0], [1, 0, 0]]) {
      approx(quatApply(packet.args.slice(6, 10), axis), rotate(quatApply(pose.quat, axis)));
    }
    bridge.setExternalJoystick(2, { active: true, y: 1 });
    time += 400;
    bridge.sendKeepaliveForActiveJoysticks(true, true);
    assert.deepEqual(sent.filter(p => p.address === packet.address).at(-1), packet, 'No double rotation');
    for (const attachToHmd of [true, false]) {
      bridge.sendPose({ ...pose, attachToHmd, followHmd: false });
      approx(sent.at(-1).args.slice(3, 10), [...pose.pos, ...pose.quat]);
    }
    bridge._handleIncoming(list);
  }
  const lost = bridge.alignDesk();
  bridge._handleIncoming({ address: list.address, args: ['1:VMT_1'] });
  assert.equal(await lost, false);
  assert.equal(bridge.getStatus().deskHeading, null);
  bridge._handleIncoming(list);
  observe(headset(15));
  const prior = sent.length;
  const shared = bridge.alignDesk();
  for (let i = 0; i < 4; i++) observe(headset(15));
  assert.equal(await shared, true);
  assert.equal(sent.length, prior, 'Leave a shared HMD subscription intact');
  time += 650;
  const cancelled = bridge.alignDesk();
  bridge.setEndpoint('127.0.0.1', 39580);
  assert.equal(await cancelled, false);
  assert.equal(sent.findLast(p => p.address === '/VMT/Unsubscribe/Device').port, 39570);
  assert.equal(bridge.getStatus().deskHeading, null);

  // Even a missing-matrix error can be the first reply. Retry at a bounded
  // rate while the driver stays online, without looping on list replies.
  const alive = { address: '/VMT/Out/Alive', args: ['0.15'] };
  const missing = { address: '/VMT/Out/Unavailable', args: [1, 'Room Matrix has not been set.'] };
  const ok = { address: missing.address, args: [0, 'OK'] };
  sent.length = 0;
  const inits = () => sent.filter(p => p.address === '/VMT/SetRoomMatrix/Temporary').length;
  bridge._handleIncoming(missing);
  assert.equal(inits(), 1);
  for (let i = 1; i <= 8; i++) {
    time += 500;
    bridge._handleIncoming(alive);
    bridge._handleIncoming(missing);
    bridge._handleIncoming(list);
    assert.equal(inits(), 1 + Math.floor(i / 4));
    assert.equal(bridge.getStatus().ready, false);
  }
  time += 2000;
  bridge._handleIncoming({ address: missing.address, args: [2, 'Other error'] });
  bridge._handleIncoming(ok);
  assert.equal(inits(), 3);
  assert.equal(bridge.getStatus().ready, true);

  async function align(deg) {
    const result = bridge.alignDesk();
    for (let i = 0; i < 4; i++) observe(headset(deg));
    assert.equal(await result, true);
    assert.equal(bridge.getStatus().deskHeading, deg);
  }
  bridge._handleIncoming(list);
  await align(90);
  const replacement = bridge.alignDesk();
  bridge._handleIncoming({ address: list.address, args: ['0:Replacement headset'] });
  assert.equal(await replacement, false);
  assert.equal(bridge.getStatus().hmdConnected, true);
  assert.equal(bridge.getStatus().deskHeading, null);

  // A missed list is fine. Alive and Unavailable(0) alone cannot confirm
  // a headset forever, even if the renderer hasn't polled status yet.
  bridge._handleIncoming(list);
  await align(-90);
  for (let i = 0; i < 2; i++) {
    time += 2000;
    bridge._handleIncoming(alive);
    bridge._handleIncoming(ok);
  }
  assert.equal(bridge.getStatus().deskHeading, -90);
  const expired = bridge.alignDesk();
  time += 1000;
  observe(headset(90));
  assert.equal(await expired, false);
  assert.equal(bridge.getStatus().ready, true);
  assert.equal(bridge.getStatus().hmdConnected, false);
  assert.equal(bridge.getStatus().deskHeading, null);
  assert.equal(await bridge.alignDesk(), false);
  bridge._handleIncoming(list);
  assert.equal(bridge.getStatus().deskHeading, null);
  await align(90);
  const interrupted = bridge.alignDesk();
  time += 3600;
  bridge.sendPose(pose);
  approx(sent.at(-1).args.slice(3, 10), [...pose.pos, ...pose.quat]);
  assert.equal(await interrupted, false);
  assert.equal(bridge.getStatus().alive, false);
  bridge._handleIncoming(missing);
  assert.equal(inits(), 4);
} finally {
  bridge.stop();
  Date.now = realNow;
}

// Exercise real OSC encoding and UDP in both directions, without touching SteamVR.
const driver = dgram.createSocket('udp4');
driver.bind(0, '127.0.0.1');
await once(driver, 'listening');
const local = new VmtOscBridge('127.0.0.1', driver.address().port, 0);
const messages = [];
driver.on('message', msg => messages.push(decodeOscMessage(msg)));
async function waitFor(check) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await delay(10);
  }
  assert.fail('OSC timeout: ' + messages.map(m => m.address).join(', '));
}
try {
  local.start();
  await once(local.recvSocket, 'listening');
  const send = (address, args) => driver.send(encodeOscMessage(address, args.map(value =>
    ({ type: typeof value === 'string' ? 's' : 'f', value }))), local.recvSocket.address().port, '127.0.0.1');
  // Keep the simulated driver online when only the pose stream goes silent.
  driver.on('message', msg => {
    if (decodeOscMessage(msg)?.address === '/VMT/Get/Devices/List') send(list.address, list.args);
  });
  send(list.address, list.args);
  await waitFor(() => local.getStatus().hmdConnected);
  const ok = local.alignDesk();
  await waitFor(() => messages.some(m => m.address === '/VMT/Subscribe/Device' && m.args[0] === 'HMD'));
  for (let i = 0; i < 20 && local.getStatus().deskHeading === null; i++) {
    send(subscribed, headset(90, 17));
    await delay(30);
  }
  assert.equal(await ok, true);
  local.sendPose(pose);
  await waitFor(() => messages.some(m => m.address === '/VMT/Follow/Driver'));
  assert.equal(messages.filter(m => m.address === '/VMT/Unsubscribe/Device').length, 1);
  approx(messages.find(m => m.address === '/VMT/Follow/Driver').args.slice(3, 6), [-0.4, -0.18, -0.2]);
  const unavailable = local.alignDesk();
  assert.equal(await unavailable, false);
  assert.equal(local.getStatus().deskHeading, 90, 'Keep previous direction on sample timeout');
  local.heading.reset();
  assert.equal(local.getStatus().deskHeading, null);
} finally {
  local.stop();
  driver.close();
}
console.log('TEST_DESK_HEADING_AND_OSC_LOOPBACK_OK');
