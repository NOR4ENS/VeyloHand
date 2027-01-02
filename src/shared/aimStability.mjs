// Finger motion can bias both the estimated depth and the wrist rotation.
// Check the image independently, excluding the index and thumb. Measure
// displacement in palm lengths so a close camera doesn't release aim sooner.
function palmMotion(before, after, aspect) {
  const distance = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * aspect);
  const span = Math.max(0.02, distance(before[0], before[9]), distance(before[9], before[17]));
  const movement = [0, 9, 13, 17].map(i => distance(before[i], after[i]));
  return Math.hypot(...movement) / (2 * span);
}

function ramp(value, start, end) {
  return Math.min(1, Math.max(0, (value - start) / (end - start)));
}

// Apply after the ordinary filters and before the controller offset. The
// filters keep following the real hand and gestures keep their normal timing.
export function stabilizeAim(hand, pos, quat, now, {
  enabled, mode, trigger, grip, indexCurl, indexPinch, imgPts, aspect,
}) {
  if (!enabled) {
    hand.aimState = null;
    return { pos, quat };
  }
  const prev = hand.aimState;
  const clicked = hand.triggerClicked;
  const state = { pos, quat, time: now, mode, trigger, clicked, indexCurl, indexPinch, imgPts };
  hand.aimState = state;
  if (!prev || prev.mode !== mode || now <= prev.time || now - prev.time > 0.20) return { pos, quat };

  // Raw fingers lead the filtered analog signal. Only hold briefly until
  // the trigger confirms the motion. Wand mode uses pinches exclusively.
  const starting = !prev.anchor && grip < 0.40 && !prev.clicked && prev.trigger < 0.12 && (
    (prev.indexPinch < 0.34 && indexPinch >= 0.34 && indexPinch - prev.indexPinch > 0.15) ||
    (mode === 'hands' && prev.indexCurl < 0.50 && indexCurl >= 0.50 && indexCurl - prev.indexCurl > 0.10)
  );
  const pulling = (prev.trigger < 0.12 && trigger >= 0.12) || (prev.trigger < 0.7 && trigger >= 0.7);
  const releasing = prev.clicked && prev.trigger >= 0.7 && trigger < 0.7;
  // Fingers begin to open before the filtered analog trigger falls.
  const opening = prev.clicked && (
    (mode === 'hands' && prev.indexCurl - indexCurl > 0.12) ||
    prev.indexPinch - indexPinch > 0.15 ||
    prev.trigger - trigger > 0.10
  );
  let anchor = prev.anchor;
  if (pulling || releasing || opening || clicked !== prev.clicked || starting) {
    // A second pull can start as the last hold fades. Anchor at the current
    // reticle instead of reviving an old, partially released correction.
    if (!anchor || (pulling && !prev.clicked && prev.time > anchor.until)) {
      anchor = { pos: prev.pos, quat: prev.quat, imgPts: prev.imgPts, start: now, until: now, blend: 0 };
    }
    // Allow the analog filter and click debounce to settle. Limit the total
    // hold even if the trigger oscillates around its threshold.
    const duration = pulling || releasing || (clicked && !prev.clicked) ? 0.30 : 0.08;
    anchor.until = Math.min(anchor.start + 0.55, Math.max(anchor.until, now + duration));
  }
  if (!anchor) return { pos, quat };
  // A fist can briefly look like a trigger pull on the way to a grab.
  if (grip >= 0.75 && !clicked && !trigger) anchor.until = Math.min(anchor.until, now);

  // Deliberate movement breaks out early, even during the click frame.
  // Depth alone is a weak cue: a pinch can easily bias it by 8 cm.
  const dot = quat.reduce((sum, v, i) => sum + v * anchor.quat[i], 0);
  const degrees = Math.acos(Math.min(1, Math.abs(dot))) * 360 / Math.PI;
  const lateral = Math.hypot(pos[0] - anchor.pos[0], pos[1] - anchor.pos[1]);
  anchor.blend = Math.max(anchor.blend,
    ramp(now - anchor.until, 0, 0.14),
    ramp(palmMotion(anchor.imgPts, imgPts, aspect), 0.08, 0.20),
    ramp(lateral, 0.015, 0.045),
    ramp(Math.abs(pos[2] - anchor.pos[2]), 0.10, 0.16),
    ramp(degrees, 11, 26));
  if (anchor.blend >= 1) return { pos, quat };
  state.anchor = anchor;
  const t = anchor.blend ** 2 * (3 - 2 * anchor.blend);
  state.pos = anchor.pos.map((v, i) => v + t * (pos[i] - v));
  const sign = dot < 0 ? -1 : 1;
  const q = anchor.quat.map((v, i) => v + t * (sign * quat[i] - v));
  const norm = Math.hypot(...q);
  state.quat = q.map(v => v / norm);
  return { pos: state.pos, quat: state.quat };
}
