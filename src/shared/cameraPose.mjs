import { clamp, rotateVecX } from './handMath.mjs';

// Camera axes are transformed about the calibrated center, before applying lens gains.
export function cameraToVr(pose, settings, lens, attachToHmd) {
  const baseY = attachToHmd ? -0.18 : 1.15;
  const offset = [pose.camX - settings.centerCamX, pose.camY - settings.centerCamY,
    pose.distM - settings.refDistM];
  const [x, y, z] = settings.cameraOnHmd ? offset : rotateVecX(offset, -settings.cameraTiltDeg);
  return [x * lens.xyGain, baseY + y * lens.xyGain,
    clamp(settings.cameraOnHmd ? -pose.distM * lens.zGain : -0.42 + z * lens.zGain, -1.05, -0.10)];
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
