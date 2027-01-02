import assert from 'node:assert/strict';
import { createDetector, openWorkerDetector } from '../src/renderer/detector.mjs';

const image = {};
for (const failure of ['init', 'warmup', 'runtime', 'empty']) {
  const attempts = [], closed = [];
  const detector = await createDetector(async delegate => {
    attempts.push(delegate);
    if (delegate === 'GPU' && failure === 'init') throw new Error('GPU unavailable');
    return {
      detectForVideo(frame, time) {
        assert.equal(frame, image);
        if (delegate === 'GPU') {
          if (failure === 'empty') return null;
          if (failure === 'warmup' || time > 0) throw new Error('Context lost');
        }
        return { landmarks: [], time };
      },
      close() { closed.push(delegate); },
    };
  });
  for (const time of [0, 30, 60]) assert.equal((await detector.detect(image, time)).time, time);
  assert.deepEqual(attempts, ['GPU', 'CPU']);
  assert.equal(detector.delegate, 'CPU');
  detector.close();
  detector.close();
  assert.deepEqual(closed, failure === 'init' ? ['CPU'] : ['GPU', 'CPU']);
  await assert.rejects(detector.detect(image, 90), /detectStopped/);
}

{
  let resolveCPU, released = 0;
  const detector = await createDetector(delegate => delegate === 'GPU'
    ? { detectForVideo() { throw new Error('GPU lost'); }, close() { released++; } }
    : new Promise(resolve => { resolveCPU = resolve; }));
  const pending = detector.detect(image, 20);
  detector.close();
  resolveCPU({ close() { released++; } });
  await assert.rejects(pending, /detectStopped/);
  assert.equal(released, 2);
}

// VIDEO mode keeps regions across calls. Only flush those regions when
// jumping between unrelated images, and never return the sentinel frame.
{
  const calls = [];
  const savedCanvas = globalThis.OffscreenCanvas;
  globalThis.OffscreenCanvas = class {
    constructor(width, height) { Object.assign(this, { width, height }); }
    getContext() { return { fillRect: () => { this.blank = true; } }; }
  };
  const detector = await createDetector(() => ({
    detectForVideo(frame, time) {
      calls.push({ frame, time });
      return { landmarks: frame.blank || frame.empty ? [] : [frame] };
    },
    close() {},
  }));
  try {
    const a = { width: 640, height: 360 }, b = { width: 360, height: 640 };
    await detector.detect(a, 10, true);
    await detector.detect(a, 12);
    assert.equal(calls.length, 2);
    assert.deepEqual((await detector.detect(b, 14, true)).landmarks, [b]);
    await detector.detect(b, 16, true);
    await detector.detect({ ...a, empty: true }, 18, true);
    await detector.detect(a, 20, true);
    assert.deepEqual(calls.map(c => c.time), [10, 12, 13, 14, 15, 16, 17, 18, 20]);
    assert.ok(calls[2].frame.blank);
    assert.equal(calls[2].frame, calls[4].frame);
    assert.equal(calls[2].frame.width, b.width);
    assert.equal(calls[6].frame.height, a.height);
  } finally {
    detector.close();
    if (savedCanvas === undefined) delete globalThis.OffscreenCanvas;
    else globalThis.OffscreenCanvas = savedCanvas;
  }
}

let worker, transferred = 0;
const canvas = { transferToImageBitmap() { transferred++; return {}; } };
const previous = globalThis.Worker;
globalThis.Worker = class {
  constructor() { worker = this; this.terminated = 0; }
  postMessage(message) {
    this.last = message;
    if (message.init) queueMicrotask(() => this.onmessage({ data: { value: 'GPU' } }));
  }
  terminate() { this.terminated++; }
};
try {
  const loading = new AbortController();
  const opening = openWorkerDetector(loading.signal);
  loading.abort();
  await assert.rejects(opening, /detectStopped/);
  assert.equal(worker.terminated, 1, 'Closing during initialization must release the worker immediately');
  await assert.rejects(openWorkerDetector(loading.signal), { name: 'AbortError' });
  const detector = await openWorkerDetector();
  const pending = detector.detect(canvas, 10, true);
  assert.equal(worker.last.discontinuity, true);
  await assert.rejects(detector.detect(canvas, 20), /busy/);
  assert.equal(transferred, 1);
  worker.onmessage({ data: { delegate: 'CPU', value: { landmarks: [] } } });
  assert.deepEqual(await pending, { landmarks: [] });
  assert.equal(detector.delegate, 'CPU');
  const next = detector.detect(canvas, 30);
  assert.equal(worker.last.discontinuity, false);
  worker.onerror({ message: 'Unexpected error' });
  await assert.rejects(next, /Unexpected error/);
  assert.equal(detector.closed, true);
  detector.close();
  assert.equal(worker.terminated, 1);
  await assert.rejects(detector.detect(canvas, 40), /Unexpected error/);
  assert.equal(transferred, 2);
} finally {
  if (previous === undefined) delete globalThis.Worker;
  else globalThis.Worker = previous;
}
console.log('TEST_DETECTOR_RECOVERY_OK');
