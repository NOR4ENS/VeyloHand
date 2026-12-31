import { clamp } from './handMath.mjs';

// Only compute6DofPose corrects palm orientation for desk tilt. Rotating the
// position too would mix reach with height and change the effective gains.
export function cameraToVr(pose, settings, lens, attachToHmd) {
  const baseY = attachToHmd ? -0.18 : 1.15;
  const x = (pose.camX - settings.centerCamX) * lens.xyGain;
  const y = (pose.camY - settings.centerCamY) * lens.xyGain;
  const z = settings.cameraOnHmd ? -pose.distM * lens.zGain
    : -0.42 + (pose.distM - settings.refDistM) * lens.zGain;
  return [x, baseY + y, clamp(z, -1.05, -0.10)];
}

// Use a short median for calibration only. It never delays the live pose.
export function calibratedCenter(hand, now) {
  const samples = hand.samples.filter(p => now - p.time <= 0.20);
  if (!samples.length) return null;
  return ['camX', 'camY', 'distM'].map(key => {
    const v = samples.map(p => p[key]).sort((a, b) => a - b);
    return (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2;
  });
}
