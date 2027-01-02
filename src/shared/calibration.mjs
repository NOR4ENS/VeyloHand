import { stabilizePalm, validPalmSpan } from './cameraPose.mjs';

// Only paired samples from one uninterrupted hold count. Use the original
// camera coordinates so that smoothing and the previous center cannot bias it.
const HOLD_SEC = 0.75;
const MAX_GAP_SEC = 0.20;
const TIMEOUT_SEC = 15;
const axes = ['camX', 'camY', 'distM'];

function valid(p) {
  return p && axes.every(key => Number.isFinite(p[key])) && p.distM > 0.15 && p.distM < 1.85;
}

function median(values) {
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return (values[mid] + values[values.length - 1 - mid]) / 2;
}

function heldPalm(frames, side) {
  const samples = frames.map(frame => frame[side]);
  const sizes = samples.map(p => p.palmSpan).filter(validPalmSpan);
  const reference = sizes.length >= samples.length * 0.8 ? median(sizes) : null;
  return { reference, samples: samples.map(p => stabilizePalm(p, reference)) };
}

export class CenterCapture {
  constructor(start) {
    this.start = start;
    this.frames = [];
  }

  update(time, left, right) {
    const frames = this.frames;
    if (time - this.start >= TIMEOUT_SEC) return { key: 'holdTimeout', progress: 0, done: true };
    if (!valid(left) || !valid(right)) {
      frames.length = 0;
      return { key: 'holdBoth', progress: 0 };
    }
    if (Math.abs(left.camX - right.camX) < 0.08) {
      frames.length = 0;
      return { key: 'holdApart', progress: 0 };
    }
    const previous = frames.at(-1);
    if (previous && (time <= previous.time || time - previous.time > MAX_GAP_SEC)) frames.length = 0;
    frames.push({ time, left, right });
    // Test each hand separately. Opposite movements can have a stationary midpoint.
    // Ignore isolated detection spikes, but never accept a drifting or moving hand.
    const elapsed = time - frames[0].time;
    if (frames.length < 5) return { key: 'holdStill', progress: elapsed / HOLD_SEC };
    const l = heldPalm(frames, 'left'), r = heldPalm(frames, 'right');
    for (const { samples } of [l, r]) {
      for (const key of axes) {
        const values = samples.map(p => p[key]).sort((a, b) => a - b);
        const trim = Math.floor(values.length * 0.12);
        if (values[values.length - 1 - trim] - values[trim] > (key === 'distM' ? 0.075 : 0.045)) {
          frames.splice(0, frames.length - 1);
          return { key: 'holdStill', progress: 0 };
        }
      }
    }
    if (elapsed < HOLD_SEC || frames.length < 6) {
      return { key: 'holdStill', progress: Math.min(0.99, elapsed / HOLD_SEC) };
    }
    const center = axes.map(key => median(l.samples.map((p, i) => (p[key] + r.samples[i][key]) / 2)));
    return { key: 'holdComplete', progress: 1, done: true, center,
      spanLeft: l.reference, spanRight: r.reference };
  }
}
