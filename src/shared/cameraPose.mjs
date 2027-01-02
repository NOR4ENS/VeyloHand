import { clamp, HAND_PALM_OFFSET_LEFT, HAND_PALM_OFFSET_RIGHT, LENS_PRESETS, quatApply } from './handMath.mjs';

export function defaultCenter(lensMode) {
  return { centerCamX: 0, centerCamY: -0.04, refDistM: LENS_PRESETS[lensMode].refDist,
    spanLeft: null, spanRight: null };
}

// Follow borrows the headset origin without rotating a stationary camera with it.
// Joint is appropriate only when the camera physically turns with the headset.
export function trackingSpace(settings, hmdConnected) {
  if (settings.spaceMode === 'room' || settings.spaceMode === 'hmd') return settings.spaceMode;
  if (!hmdConnected) return 'room';
  return settings.cameraOnHmd ? 'hmd' : 'follow';
}

// Detect on the original frame. For a desk camera facing the user, screen left
// is the user's right. A forward-facing headset camera already sees player X.
export function playerX(x, cameraOnHmd) {
  return cameraOnHmd ? x : 1 - x;
}

export function controllerPosition(center, quat, label, mode) {
  if (mode !== 'hands') return center;
  const offset = quatApply(quat, label === 'Right' ? HAND_PALM_OFFSET_RIGHT : HAND_PALM_OFFSET_LEFT);
  return center.map((value, i) => value - offset[i]);
}

// Root sum of squared palm edge lengths, in meters (not a single bone).
export function validPalmSpan(span) {
  return Number.isFinite(span) && span >= 0.07 && span <= 0.32;
}

// MediaPipe's estimate of physical hand size can shrink when fingers curl.
// Remove most of that change, preserving the measured foreshortening and
// image scale. Scale all axes on the same camera ray, without temporal lag.
export function stabilizePalm(pose, reference) {
  if (!validPalmSpan(reference) || !validPalmSpan(pose.palmSpan)) return pose;
  const ratio = clamp(reference / pose.palmSpan, 0.80, 1.25);
  const distM = clamp(pose.distM * (1 + 0.85 * (ratio - 1)), 0.15, 1.85);
  const factor = distM / pose.distM;
  return { ...pose, distM, camX: pose.camX * factor, camY: pose.camY * factor };
}

// Only compute6DofPose corrects palm orientation for desk tilt. Rotating the
// position too would mix reach with height and change the effective gains.
export function cameraToVr(pose, settings, lens, attachToHmd) {
  const baseY = attachToHmd ? -0.18 : 1.15;
  const x = (pose.camX - settings.centerCamX) * lens.xyGain;
  const y = (pose.camY - settings.centerCamY) * lens.xyGain;
  // Reflect only the displacement from the calibrated distance. Reflecting
  // absolute Z would put either controller behind the player.
  const distance = settings.invertDepth === true
    ? settings.refDistM - (pose.distM - settings.refDistM)
    : pose.distM;
  const z = settings.cameraOnHmd ? -distance * lens.zGain
    : -0.42 + (distance - settings.refDistM) * lens.zGain;
  return [x, baseY + y, clamp(z, -1.05, -0.10)];
}

// Use a short median for calibration only. It never delays the live pose.
export function calibratedCenter(hand, now, reference) {
  const samples = hand.samples.filter(p => now - p.time <= 0.20).map(p => stabilizePalm(p, reference));
  if (!samples.length) return null;
  return ['camX', 'camY', 'distM'].map(key => {
    const v = samples.map(p => p[key]).sort((a, b) => a - b);
    return (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2;
  });
}
