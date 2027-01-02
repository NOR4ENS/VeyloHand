// Точная 6DoF-математика, 31-костный базис VMT OpenVR, 1€-фильтры и распознавание жестов.

export const VMT_DISABLE = 0;
export const VMT_ENABLE_LEFT_KNUCKLES = 5;
export const VMT_ENABLE_RIGHT_KNUCKLES = 6;

export const LEFT_DEVICE_IDX = 1;
export const RIGHT_DEVICE_IDX = 2;

export const PALM_PAIRS = [
  [0, 5],
  [0, 9],
  [0, 17],
  [5, 9],
  [9, 13],
  [13, 17],
  [5, 17],
];

// Индексы соединений MediaPipe Hands для отрисовки скелета на canvas
export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

// VMT v0.15 OpenHandParentSpaceBones, composed into /pose/raw space.
// Up runs from wrist 1 to (7 + 2*12 + 17)/4, exactly as in compute6DofPose.
// Use 7→22 only to define the plane. The knuckles aren't level at rest.
export const HAND_B_LOCAL_RIGHT_T = [
  [-0.02522766, -0.79828066, 0.60175705],
  [0.09706641, -0.60106040, -0.79328715],
  [0.99495813, 0.03839761, 0.09264959],
];

export const HAND_B_LOCAL_LEFT_T = [
  [-0.02522765, 0.79828063, -0.60175709],
  [-0.09706648, -0.60106044, -0.79328712],
  [-0.99495812, 0.03839767, 0.09264963],
];

// Centroid of wrist and index, middle, little finger MCPs (bones 1, 7, 12, 22).
export const HAND_PALM_OFFSET_RIGHT = [0.03961711, -0.00511281, 0.11804773];
export const HAND_PALM_OFFSET_LEFT = [-0.03961711, -0.00511282, 0.11804773];

export const LENS_PRESETS = {
  wide: { label: "0.5x", focalX: 0.46, refDist: 0.55, xyGain: 1.05, zGain: 1.00 },
  normal: { label: "1x", focalX: 0.85, refDist: 0.48, xyGain: 1.25, zGain: 1.15 },
};

export const SMOOTH_PRESETS = {
  low: {
    posMc: 1.50, posBeta: 0.060, posDz: 0.002,
    distMc: 0.60, distBeta: 0.035,
    motion: { thresholdM: 0.006, gain: 220, maxHz: 8 },
    rotMc: 2.30, rotBeta: 0.065, rotDzDeg: 0.6,
  },
  med: {
    posMc: 0.85, posBeta: 0.030, posDz: 0.004,
    distMc: 0.35, distBeta: 0.018,
    motion: { thresholdM: 0.009, gain: 160, maxHz: 5 },
    rotMc: 1.45, rotBeta: 0.040, rotDzDeg: 1.1,
  },
  high: {
    posMc: 0.48, posBeta: 0.014, posDz: 0.007,
    distMc: 0.21, distBeta: 0.009,
    motion: { thresholdM: 0.013, gain: 110, maxHz: 3 },
    rotMc: 0.90, rotBeta: 0.022, rotDzDeg: 1.9,
  },
};

export const LOCO_SENSITIVITY = {
  low: { deadzone: 0.025, maxTravel: 0.18 },
  med: { deadzone: 0.020, maxTravel: 0.13 },
  high: { deadzone: 0.015, maxTravel: 0.09 },
};

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function vSub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vScale(a, s) {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function vDot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function vNorm(a) {
  return Math.hypot(a[0], a[1], a[2]);
}

function vNormalize(a, fallback = [0, 0, 1]) {
  const n = Math.hypot(a[0], a[1], a[2]);
  if (n < 1e-6) return [...fallback];
  return [a[0] / n, a[1] / n, a[2] / n];
}

export function vAngle(v1, v2) {
  const n1 = vNorm(v1);
  const n2 = vNorm(v2);
  if (n1 < 1e-6 || n2 < 1e-6) return 0.0;
  const c = clamp(vDot(v1, v2) / (n1 * n2), -1.0, 1.0);
  return Math.acos(c);
}

export function rotateVecX(v, deg) {
  const rad = (deg * Math.PI) / 180.0;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
}

export function mat3FromCols(c0, c1, c2) {
  return [
    [c0[0], c1[0], c2[0]],
    [c0[1], c1[1], c2[1]],
    [c0[2], c1[2], c2[2]],
  ];
}

export function mat3Mul(A, B) {
  const out = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      out[i][j] = A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j];
    }
  }
  return out;
}

export function mat3ToQuat(M) {
  const m00 = M[0][0], m01 = M[0][1], m02 = M[0][2];
  const m10 = M[1][0], m11 = M[1][1], m12 = M[1][2];
  const m20 = M[2][0], m21 = M[2][1], m22 = M[2][2];
  const trace = m00 + m11 + m22;
  let qx, qy, qz, qw;
  if (trace > 0.0) {
    const s = 2.0 * Math.sqrt(trace + 1.0);
    qw = 0.25 * s;
    qx = (m21 - m12) / s;
    qy = (m02 - m20) / s;
    qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2.0 * Math.sqrt(1.0 + m00 - m11 - m22);
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2.0 * Math.sqrt(1.0 + m11 - m00 - m22);
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = 2.0 * Math.sqrt(1.0 + m22 - m00 - m11);
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }
  const norm = Math.hypot(qx, qy, qz, qw);
  if (norm < 1e-8) return [0.0, 0.0, 0.0, 1.0];
  return [qx / norm, qy / norm, qz / norm, qw / norm];
}

export function quatApply(q, v) {
  const [qx, qy, qz, qw] = q;
  const u = [qx, qy, qz];
  const t = vScale(vCross(u, v), 2.0);
  const ct = vCross(u, t);
  return [
    v[0] + qw * t[0] + ct[0],
    v[1] + qw * t[1] + ct[1],
    v[2] + qw * t[2] + ct[2],
  ];
}

function smoothingFactor(dt, cutoff) {
  const tau = 1.0 / (2.0 * Math.PI * cutoff);
  return 1.0 / (1.0 + tau / Math.max(dt, 1e-4));
}

export class OneEuroFilterVec {
  constructor({
    minCutoff = 1.3,
    beta = 0.045,
    dCutoff = 1.0,
    deadzone = 0.0,
    maxStep = null,
    motion = null,
  } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.deadzone = deadzone;
    this.maxStep = maxStep;
    this.motion = motion;
    this.xPrev = null;
    this.dxPrev = null;
    this.tPrev = null;
  }

  reset() {
    this.xPrev = null;
    this.dxPrev = null;
    this.tPrev = null;
  }

  filter(xIn, t, damp = 1.0) {
    const x = Array.from(xIn, Number);
    const n = x.length;
    if (this.tPrev === null || this.xPrev === null || this.dxPrev === null) {
      this.xPrev = x.slice();
      this.dxPrev = new Array(n).fill(0.0);
      this.tPrev = t;
      return x.slice();
    }

    const dt = Math.max(t - this.tPrev, 1e-4);
    this.tPrev = t;

    const delta = new Array(n);
    let distSq = 0.0;
    for (let i = 0; i < n; i++) {
      delta[i] = x[i] - this.xPrev[i];
      distSq += delta[i] * delta[i];
    }
    let dist = Math.sqrt(distSq);

    if (this.maxStep !== null && dist > this.maxStep && dist > 1e-8) {
      const ratio = this.maxStep / dist;
      for (let i = 0; i < n; i++) {
        delta[i] *= ratio;
        x[i] = this.xPrev[i] + delta[i];
      }
      dist = this.maxStep;
    }

    const aD = smoothingFactor(dt, this.dCutoff);
    let dxNormSq = 0.0;
    const dxHat = new Array(n);
    for (let i = 0; i < n; i++) {
      const dx = delta[i] / dt;
      dxHat[i] = aD * dx + (1.0 - aD) * this.dxPrev[i];
      dxNormSq += dxHat[i] * dxHat[i];
    }

    let dzScale = 1.0;
    if (this.deadzone > 0.0 && dist < this.deadzone) {
      const r = dist / this.deadzone;
      dzScale = Math.max(0.08, r * r);
    }

    const speed = Math.sqrt(dxNormSq);
    let cutoff = this.minCutoff + this.beta * speed;
    if (this.motion) {
      // Направленный сдвиг в метрах почти не зависит от FPS. В покое шум
      // меняет знак и гасится фильтром производной, при движении растёт срез.
      const { thresholdM, gain, maxHz } = this.motion;
      cutoff = Math.min(maxHz, cutoff + gain * Math.max(0, speed * dt - thresholdM));
    }
    cutoff *= Math.max(damp, 1e-3) * dzScale;
    const a = smoothingFactor(dt, cutoff);
    const xHat = new Array(n);
    for (let i = 0; i < n; i++) {
      xHat[i] = a * x[i] + (1.0 - a) * this.xPrev[i];
    }

    this.xPrev = xHat;
    this.dxPrev = dxHat;
    return xHat.slice();
  }
}

function quatDot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
}

export class QuaternionSmoother {
  constructor({
    minCutoff = 1.35,
    beta = 0.035,
    deadzoneDeg = 1.2,
    glitchAngleDeg = 85.0,
  } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.deadzoneDeg = deadzoneDeg;
    this.glitchAngleDeg = glitchAngleDeg;
    this.reset();
  }

  reset() {
    this.qPrev = null;
    this.tPrev = null;
    this.lastAccepted = null;
    this.pendingTurn = null;
  }

  filter(qNew, t, damp = 1.0) {
    const norm = Math.hypot(qNew[0], qNew[1], qNew[2], qNew[3]);
    if (!Number.isFinite(norm) || norm < 1e-8) {
      this.pendingTurn = null;
      return this.qPrev?.slice() ?? [0, 0, 0, 1];
    }
    let q = [qNew[0] / norm, qNew[1] / norm, qNew[2] / norm, qNew[3] / norm];

    if (this.qPrev === null || this.tPrev === null) {
      this.qPrev = this.lastAccepted = q;
      this.tPrev = t;
      return q.slice();
    }

    const dt = Math.max(t - this.tPrev, 1e-4);
    this.tPrev = t;

    // Detect jumps between measurements. The smoothed pose can legitimately lag
    // behind a fast turn by >85° for several frames. Two unrelated outliers must
    // not confirm one another, and q and -q describe the same orientation.
    const halfAngle = this.glitchAngleDeg * Math.PI / 360;
    if (dt <= 0.15 && Math.abs(quatDot(this.lastAccepted, q)) < Math.cos(halfAngle) &&
        (!this.pendingTurn || Math.abs(quatDot(this.pendingTurn, q)) < Math.cos(halfAngle / 2))) {
      this.pendingTurn = q;
      return this.qPrev.slice();
    }
    this.pendingTurn = null;
    this.lastAccepted = q;

    let dot = quatDot(this.qPrev, q);
    if (dot < 0.0) {
      q = [-q[0], -q[1], -q[2], -q[3]];
      dot = -dot;
    }

    const dotClamped = clamp(dot, -1.0, 1.0);
    const angle = 2.0 * Math.acos(dotClamped);

    const dzRad = (this.deadzoneDeg * Math.PI) / 180.0;
    let dzScale = 1.0;
    if (dzRad > 0.0 && angle < dzRad) {
      const r = angle / dzRad;
      dzScale = Math.max(0.08, r * r);
    }

    const angVel = angle / dt;
    const cutoff = (this.minCutoff + this.beta * angVel) * Math.max(damp, 1e-3) * dzScale;
    const alpha = smoothingFactor(dt, cutoff);

    const b0 = (1.0 - alpha) * this.qPrev[0] + alpha * q[0];
    const b1 = (1.0 - alpha) * this.qPrev[1] + alpha * q[1];
    const b2 = (1.0 - alpha) * this.qPrev[2] + alpha * q[2];
    const b3 = (1.0 - alpha) * this.qPrev[3] + alpha * q[3];
    const bNorm = Math.max(Math.hypot(b0, b1, b2, b3), 1e-8);
    const blended = [b0 / bNorm, b1 / bNorm, b2 / bNorm, b3 / bNorm];

    this.qPrev = blended;
    return blended.slice();
  }
}

export class HandTrackerState {
  constructor(label, deviceIdx, vmtEnableCode) {
    this.label = label;
    this.deviceIdx = deviceIdx;
    this.vmtEnableCode = vmtEnableCode;

    this.xyFilter = new OneEuroFilterVec();
    // Even a confirmed change in palm scale can be a bad depth fit.
    // Bound the filter input per update without limiting lateral swipes.
    this.zFilter = new OneEuroFilterVec({ maxStep: 0.14 });
    this.lastMeasurement = null;
    this.pendingJump = null;
    this.curlFilter = new OneEuroFilterVec({ minCutoff: 3.2, beta: 0.18 });
    this.pinchFilter = new OneEuroFilterVec({ minCutoff: 4.5, beta: 0.25 });
    this.quatFilter = new QuaternionSmoother({ minCutoff: 1.45, beta: 0.040, deadzoneDeg: 1.1 });

    this.lastSeenTime = 0.0;
    this.activeInVr = false;
    this.lastPos = [0.0, 1.0, -0.4];
    this.lastQuat = [0.0, 0.0, 0.0, 1.0];
    this.lastCurls = [0.0, 0.0, 0.0, 0.0, 0.0];
    this.lastGripVal = 0;
    this.resumingGrip = false;
    this.lastPalmPos = null;
    this.reacquire = null;
    this.aimState = null;
    this.lastUv = null;
    this.labelConflictSince = null;
    this.identity = null;

    this.triggerClicked = false;
    this.trigOnFrames = 0;
    this.trigOffFrames = 0;

    this.gripClicked = false;
    this.gripOnFrames = 0;
    this.gripOffFrames = 0;

    this.btnAPressed = false;
    this.btnAOnFrames = 0;
    this.btnAOffFrames = 0;

    this.btnBPressed = false;
    this.btnBOnFrames = 0;
    this.btnBOffFrames = 0;

    this.btnSysPressed = false;
    this.sysPinchStart = null;

    this.locoActive = false;
    this.locoOnFrames = 0;
    this.locoOffFrames = 0;
    this.locoAnchorPos = null;
    this.locoAnchorUv = null;
    this.joyX = 0.0;
    this.joyY = 0.0;
    this.joyTouch = false;
    this.joyClick = false;

    this.rawCamX = 0.0;
    this.rawCamY = 0.0;
    this.rawDist = 0.55;
    this.applySmoothPreset('med', 'hands');
  }

  applySmoothPreset(smoothLevel, controlMode, resetFilters = false) {
    const sp = SMOOTH_PRESETS[smoothLevel] || SMOOTH_PRESETS.med;
    this.xyFilter.minCutoff = sp.posMc;
    this.xyFilter.beta = sp.posBeta;
    this.xyFilter.deadzone = sp.posDz;
    this.xyFilter.motion = sp.motion;
    this.zFilter.minCutoff = sp.distMc;
    this.zFilter.beta = sp.distBeta;
    this.zFilter.deadzone = sp.posDz;
    this.zFilter.motion = sp.motion;

    this.quatFilter.minCutoff = sp.rotMc;
    this.quatFilter.beta = sp.rotBeta;
    this.quatFilter.deadzoneDeg = sp.rotDzDeg;

    if (controlMode === "hands") {
      this.curlFilter.minCutoff = 3.2;
      this.curlFilter.beta = 0.18;
    } else {
      this.curlFilter.minCutoff = 2.0;
      this.curlFilter.beta = 0.06;
    }

    if (resetFilters) {
      this.resetPose();
    }
  }

  filterPosition(position, nowSec) {
    // Большой скачок принимаем со второго кадра в том же направлении.
    // Не подмешиваем одиночный выброс даже в оценку скорости фильтров.
    if (this.lastMeasurement) {
      const dt = nowSec - this.xyFilter.tPrev;
      const delta = vSub(position, this.lastMeasurement);
      const distance = vNorm(delta);
      if (distance > Math.max(0.09, 2.5 * dt) &&
          (!this.pendingJump || vDot(delta, this.pendingJump) < 0.5 * distance * vNorm(this.pendingJump))) {
        this.pendingJump = delta;
        return [...this.xyFilter.xPrev, this.zFilter.xPrev[0]];
      }
    }
    // XY и Z фильтруются параллельно. Шум глубины не ускоряет движение по XY.
    const xy = this.xyFilter.filter([position[0], position[1]], nowSec);
    let depth = position[2];
    // Dampen only the part unsupported by the previous observation.
    // A large jump already confirmed above must not be delayed twice.
    if (this.lastMeasurement && !this.pendingJump && nowSec - this.zFilter.tPrev <= 0.12) {
      const previous = this.zFilter.xPrev[0];
      const delta = depth - previous;
      const confirmed = Math.max(0, (this.lastMeasurement[2] - previous) * Math.sign(delta));
      const excess = Math.max(0, Math.abs(delta) - 1.6 * confirmed - 0.005);
      depth -= 0.75 * Math.sign(delta) * excess;
    }
    this.pendingJump = null;
    this.lastMeasurement = position.slice();
    const z = this.zFilter.filter([depth], nowSec);
    return [xy[0], xy[1], z[0]];
  }

  resetLocomotion() {
    this.locoActive = false;
    this.locoOnFrames = 0;
    this.locoOffFrames = 0;
    this.locoAnchorPos = null;
    this.locoAnchorUv = null;
    this.joyX = 0.0;
    this.joyY = 0.0;
    this.joyTouch = false;
    this.joyClick = false;
  }

  resetPose({ keepIdentity = false, keepAnchor = false } = {}) {
    this.aimState = null;
    this.reacquire = null;
    this.xyFilter.reset();
    this.zFilter.reset();
    this.lastMeasurement = null;
    this.pendingJump = null;
    this.labelConflictSince = null;
    if (!keepIdentity) this.identity = null;
    this.quatFilter.reset();
    this.pinchFilter.reset();
    if (!keepAnchor) this.lastUv = null;
    this.resetLocomotion();
  }

  resetInputs() {
    this.aimState = null;
    this.lastGripVal = 0;
    this.resumingGrip = false;
    this.lastCurls = [0.0, 0.0, 0.0, 0.0, 0.0];
    this.triggerClicked = false;
    this.trigOnFrames = 0;
    this.trigOffFrames = 0;
    this.gripClicked = false;
    this.gripOnFrames = 0;
    this.gripOffFrames = 0;
    this.btnAPressed = false;
    this.btnAOnFrames = 0;
    this.btnAOffFrames = 0;
    this.btnBPressed = false;
    this.btnBOnFrames = 0;
    this.btnBOffFrames = 0;
    this.btnSysPressed = false;
    this.sysPinchStart = null;
    this.resetLocomotion();
  }
}

export function compute3dFingerCurls(worldPts) {
  const curls = [0, 0, 0, 0, 0];

  const angThumb =
    vAngle(vSub(worldPts[2], worldPts[1]), vSub(worldPts[3], worldPts[2])) +
    vAngle(vSub(worldPts[3], worldPts[2]), vSub(worldPts[4], worldPts[3]));
  const palmWidth = Math.max(vNorm(vSub(worldPts[5], worldPts[17])), 0.04);
  const thumbAcross = vNorm(vSub(worldPts[4], worldPts[17])) / palmWidth;
  const curlThumbAng = clamp((angThumb - 0.18) / 1.05, 0.0, 1.0);
  const curlThumbPos = clamp((1.40 - thumbAcross) / 0.65, 0.0, 1.0);
  curls[0] = clamp(0.60 * curlThumbAng + 0.40 * curlThumbPos, 0.0, 1.0);

  const fingerChains = [
    [1, 5, 6, 7, 8],
    [2, 9, 10, 11, 12],
    [3, 13, 14, 15, 16],
    [4, 17, 18, 19, 20],
  ];
  for (const [outIdx, mcp, pip, dip, tip] of fingerChains) {
    const v0 = vSub(worldPts[mcp], worldPts[0]);
    const v1 = vSub(worldPts[pip], worldPts[mcp]);
    const v2 = vSub(worldPts[dip], worldPts[pip]);
    const v3 = vSub(worldPts[tip], worldPts[dip]);
    const totalBend = vAngle(v0, v1) + vAngle(v1, v2) + vAngle(v2, v3);
    curls[outIdx] = clamp((totalBend - 0.22) / 2.40, 0.0, 1.0);
  }

  return curls;
}

export function computePinchStrength(imgPts, worldPts, tipIdx, aspectHOverW) {
  const palm3d = Math.max(vNorm(vSub(worldPts[0], worldPts[9])), 0.05);
  const ratio3d = vNorm(vSub(worldPts[4], worldPts[tipIdx])) / palm3d;
  const s3d = clamp((0.64 - ratio3d) / (0.64 - 0.28), 0.0, 1.0);

  const palm2d = Math.max(
    Math.hypot(imgPts[0][0] - imgPts[9][0], (imgPts[0][1] - imgPts[9][1]) * aspectHOverW),
    0.04
  );
  const tip2d = Math.hypot(
    imgPts[4][0] - imgPts[tipIdx][0],
    (imgPts[4][1] - imgPts[tipIdx][1]) * aspectHOverW
  );
  const ratio2d = tip2d / palm2d;
  const s2d = clamp((0.60 - ratio2d) / (0.60 - 0.24), 0.0, 1.0);

  return Math.min(s3d, s2d);
}

function knuckleCenter(points) {
  return [0, 1, 2].map(i => (points[5][i] + 2 * points[9][i] + points[13][i]) / 4);
}

function palmSpan(points) {
  let sum = 0;
  for (const [i, j] of PALM_PAIRS) {
    const edge = vSub(points[i], points[j]);
    sum += vDot(edge, edge);
  }
  return Math.sqrt(sum);
}

// Image Z is in units of image width. A small signed area is ambiguous
// (edge-on, foreshortened or skewed), so never infer the side from it.
function projectedPalm(img, aspect) {
  const imgAxis = vSub(knuckleCenter(img), img[0]);
  const imgAcross = vSub(img[17], img[5]);
  imgAxis[1] *= aspect;
  imgAcross[1] *= aspect;
  const normal = vCross(imgAcross, imgAxis);
  const length = Math.hypot(imgAxis[0], imgAxis[1]);
  const width = Math.hypot(imgAcross[0], imgAcross[1]);
  if (length < 1e-5 || width < 0.45 * length || width > 1.25 * length ||
      Math.abs(normal[2]) < 0.8 * Math.max(vNorm(normal), width * length)) return null;
  return { area: normal[2], length };
}

// Recovering finger bends and depth requires a fully visible, open hand.
export function recoverOpenPalm(img, world, aspect, referenceSpan) {
  const projected = projectedPalm(img, aspect);
  if (!projected) return null;
  const { length, area } = projected;
  const axis = vSub(knuckleCenter(world), world[0]);
  const across = vSub(world[17], world[5]);
  const reversed = area * vCross(across, axis)[2] < 0;

  // A small hand with normal proportions is still a valid fit. Fade in
  // the correction as both span and relative width shrink, so noisy
  // measurements near either threshold do not switch poses each frame.
  const expected = referenceSpan ?? 0.17;
  const span = palmSpan(world);
  const middleLength = vNorm(vSub(world[10], world[9])) + vNorm(vSub(world[11], world[10]))
    + vNorm(vSub(world[12], world[11]));
  const relativeWidth = vNorm(across) / Math.max(middleLength, 1e-6);
  const collapse = clamp(Math.min((0.85 - span / expected) / 0.15, (0.60 - relativeWidth) / 0.10), 0, 1);
  if (!collapse && !reversed) return null;
  // Landmarks beyond the image edge are predictions, not visible joints.
  if (img.some(([x, y], i) => (i === 0 || i >= 5) && (x < 0 || x > 1 || y < 0 || y > 1))) return null;

  const points = img.map(([x, y, z]) => [x, y * aspect, z]);
  const curls = compute3dFingerCurls(points);
  for (let i = 1; i <= 4; i++) {
    const mcp = 4 * i + 1;
    const [x, y] = vSub(points[mcp], points[0]);
    const [dx, dy] = vSub(points[mcp + 3], points[mcp]);
    // A folded finger can also look straight, but points back at the wrist.
    if (curls[i] > 0.42 || dx * x + dy * y <= 0.5 * length * Math.hypot(x, y)) return null;
  }
  // Blend wrist-relative coordinates. Interpolating across opposite
  // knuckle orders would pass through a zero-width palm.
  const weight = reversed ? 1 : collapse;
  const targetSpan = reversed ? span + collapse * (expected - span) : expected;
  const scale = targetSpan / palmSpan(points);
  const corrected = points.map((p, i) => {
    const target = vScale(vSub(p, points[0]), scale);
    if (weight === 1) return target;
    const fit = vSub(world[i], world[0]);
    return fit.map((v, j) => v + weight * (target[j] - v));
  });
  return { points: corrected, curls, weight };
}

// A closed fist, a trigger pull or cropped fingertips must not disable the
// wrist check. Verify the winding of all four visible knuckles independently
// of the tips. Only the rotation uses these points, never curls or scale.
function rotationPalm(img, world, aspect) {
  if (!img[13]) return world;
  const axis = vSub(knuckleCenter(world), world[0]);
  const across = vSub(world[17], world[5]);
  const area = vCross(across, axis)[2];
  const projected = projectedPalm(img, aspect);
  if (!projected || (area * projected.area > 0 && vNorm(across) > 0.30 * vNorm(axis))) return world;
  // Perspective can reverse the apparent order near a grazing angle.
  if (Math.hypot(axis[0], axis[1]) < 0.5 * vNorm(axis)) return world;
  const points = {};
  for (const i of [0, 5, 9, 13, 17]) {
    const [x, y, z] = img[i];
    if (x < 0 || x > 1 || y < 0 || y > 1) return world;
    points[i] = [x, y * aspect, z];
  }
  const row = vSub(points[17], points[5]);
  const widthSq = row[0] ** 2 + row[1] ** 2;
  for (const i of [5, 9, 13]) {
    const [dx, dy] = vSub(points[i + 4], points[i]);
    if (dx * row[0] + dy * row[1] < 0.08 * widthSq) return world;
  }
  return points;
}

// When the fingers point along the lens, the wrist can overlap the MCPs.
// Both a collapsed world Z and a stale upright fit would then point up.
// Use the visible knuckle width as a ruler only in this foreshortened pose.
function palmForPose(img, world, aspect, focalX, cameraOnHmd) {
  const result = { points: world, world, widthWeight: 0, widthDistance: 0 };
  if (!img[13]) return result; // A distance override can omit this landmark.
  const width = Math.hypot(img[5][0] - img[17][0], (img[5][1] - img[17][1]) * aspect);
  if (width < 1e-5) return result;
  const axis = vSub(knuckleCenter(img), img[0]);
  const dx = axis[0] / width, dy = axis[1] * aspect / width;
  const rawRatio = Math.hypot(dx, dy);

  const span = Math.hypot(world[5][0] - world[17][0], world[5][1] - world[17][1]);
  if (span < 1e-5) return result;
  const skew = Math.abs(world[5][2] - world[17][2]) / span;
  const mid = knuckleCenter(world);
  const dz = mid[2] - world[0][2];
  const projected = Math.hypot(mid[0] - world[0][0], mid[1] - world[0][1]) / span;
  const imageZ = (axis[2] || 0) / width;
  const sign = Math.abs(imageZ) > 0.15 ? Math.sign(imageZ)
    : Math.abs(dz) > 0.15 * span ? Math.sign(dz) : cameraOnHmd ? 1 : -1;
  const rx = (img[0][0] - 0.5) / focalX;
  const ry = (img[0][1] - 0.5) * aspect / focalX;

  // A palm pointing straight ahead can look long at the edge of a wide
  // lens. Discount the predicted perspective offset only if it matches
  // the *direction* of the measured offset and another cue agrees.
  const edgeOn = clamp((0.75 - projected) / 0.2, 0, 1);
  const depthCue = clamp((Math.abs(imageZ) - 0.45) / 0.35, 0, 1);
  const residual = Math.hypot(dx + rx * sign * 1.4, dy + ry * sign * 1.4);
  const support = Math.max(edgeOn, depthCue) * clamp((0.55 - residual) / 0.25, 0, 1);
  const ratio = rawRatio - support * Math.max(0, rawRatio - residual);
  // A lagging pitch fit can already bias reach before the hand looks
  // horizontal. The knuckle row is still a useful ruler if it is not
  // itself turned away. Fade it out when the two depth estimates agree.
  const across = clamp((0.65 - skew) / 0.4, 0, 1);
  const lag = clamp((Math.abs(imageZ) - Math.abs(dz) / span - 0.12) / 0.28, 0, 1);
  result.widthDistance = focalX * span / width;
  result.widthWeight = across * lag * clamp((Math.abs(imageZ) - 0.25) / 0.40, 0, 1);
  // Apply the length cutoff only after accounting for perspective.
  if (ratio >= 1.3) return result;
  const shortAxis = clamp((0.8 - ratio) / 0.25, 0, 1);
  const evidence = Math.max(shortAxis, clamp((1.3 - ratio) / 0.30, 0, 1) * depthCue);
  if (!evidence) return result;

  // Typical wrist-to-MCP length is about 1.4 times the index-to-pinky span.
  // Trust a credible fit. A stale one may still carry a nonzero Z, but
  // project a much longer wrist-to-MCP axis than is visible in the image.
  const inferred = Math.sqrt(1.4 ** 2 - ratio ** 2) * span;
  const depthRatio = Math.abs(dz) / inferred;
  const error = Math.max(1 - depthRatio, (projected - ratio) * clamp((1.1 - depthRatio) / 0.35, 0, 1));
  const weight = evidence * clamp((error - 0.2) / 0.4, 0, 1);
  result.widthWeight = Math.max(result.widthWeight, across * Math.max(weight, edgeOn) * shortAxis);
  if (!weight) return result;
  // Undo perspective before inferring the wrist. In units of knuckle
  // width the true palm axis is [dx + rx*t, dy + ry*t, t], where (rx,ry)
  // is the lens ray through the wrist. Solve for a length of 1.4 widths.
  const a = 1 + rx * rx + ry * ry, b = rx * dx + ry * dy;
  const discriminant = b * b + a * (1.4 ** 2 - rawRatio ** 2);
  if (discriminant < 0) return result;
  const t = (sign * Math.sqrt(discriminant) - b) / a;
  const wrist = vSub(mid, [(dx + rx*t) * span, (dy + ry*t) * span, t * span]);
  result.points = world.slice();
  result.points[0] = wrist.map((value, i) => world[0][i] + weight * (value - world[0][i]));
  return result;
}

// A joint at relative depth z lies on the ray r at (D + z) * r.
// For each palm edge, W = D * I + k * P, where I is the ray difference,
// W the model XY edge and P the difference of z * r. Fit the common center
// depth D and perspective strength k together. A cropped detector can return
// an almost orthographic fit (k near 0), even on a wide-angle camera.
function measurePalm(img, { points, world, widthWeight, widthDistance }, aspect, focalX) {
  const centerZ = (world[0][2] + world[5][2] + world[9][2] + world[17][2]) / 4;
  let ii = 0, iw = 0, ip = 0, ww = 0, wp = 0, pp = 0;
  for (const [i, j] of PALM_PAIRS) {
    const zi = world[i][2] - centerZ, zj = world[j][2] - centerZ;
    for (let axis = 0; axis < 2; axis++) {
      const scale = (axis === 0 ? 1 : aspect) / focalX;
      const u = (img[i][axis] - 0.5) * scale, v = (img[j][axis] - 0.5) * scale;
      const ray = u - v, shift = zi * u - zj * v;
      const edge = world[i][axis] - world[j][axis];
      ii += ray * ray;
      iw += ray * edge;
      ip += ray * shift;
      ww += edge * edge;
      wp += edge * shift;
      pp += shift * shift;
    }
  }
  ii = Math.max(ii, 1e-8);
  // Only the component perpendicular to I distinguishes a change in
  // perspective from a real reach. Clamp when that direction is ambiguous.
  const shiftSq = Math.max(1e-12, pp - ip * ip / ii);
  const k = clamp((wp - iw * ip / ii) / shiftSq, 0, 1);
  const projectedSq = Math.max(1e-10, ww - 2 * k * wp + k * k * pp);
  const depth = (iw - k * ip) / ii;
  const errorSq = Math.max(0, projectedSq - ii * depth * depth);
  // Only compensate the part of the perspective shift that stands out
  // above the residual. Near the optical axis noisy Z often fits either
  // projection equally well. Prefer the stable length estimate there.
  const signalSq = Math.max(0.025 ** 2 * projectedSq, k * k * shiftSq);
  const trust = depth > 0 ? signalSq / (signalSq + 4 * errorSq) : 0;
  // Reorienting a lagging wrist should not resize a calibrated hand.
  // Only recover scale as well if the original 3D palm actually collapsed.
  let span = palmSpan(world);
  if (points !== world) {
    const recovered = palmSpan(points);
    span += clamp((0.93 - span / recovered) / 0.18, 0, 1) * (recovered - span);
  }
  const fallback = Math.sqrt(Math.max(ww, (0.58 * span) ** 2) / ii);
  const range = fallback + widthWeight * (widthDistance - fallback);
  const distM = range + trust * (depth - range);
  return { distM: clamp(distM, 0.15, 1.85), palmSpan: span };
}

export function computeRawDepth(imgPts, worldPts, aspectHOverW, focalX = 0.46) {
  return measurePalm(imgPts, palmForPose(imgPts, worldPts, aspectHOverW, focalX, false), aspectHOverW, focalX).distM;
}

export function compute6DofPose(
  imgPts,
  worldPts,
  handLabel,
  aspectHOverW,
  cameraOnHmd,
  controlMode,
  cameraTiltDeg = 0.0,
  focalX = 0.46,
  flipPalm = false,
  distOverride = null,
  palmRollDeg = 0,
  invertWrist = true
) {
  const palm = palmForPose(imgPts, worldPts, aspectHOverW, focalX, cameraOnHmd);
  const { distM, palmSpan } = distOverride === null
    ? measurePalm(imgPts, palm, aspectHOverW, focalX)
    : { distM: Number(distOverride), palmSpan: null };

  const palmUvX = 0.25 * (imgPts[0][0] + imgPts[5][0] + imgPts[9][0] + imgPts[17][0]);
  const palmUvY = 0.25 * (imgPts[0][1] + imgPts[5][1] + imgPts[9][1] + imgPts[17][1]);
  const camX = ((palmUvX - 0.5) / focalX) * distM;
  const camY = ((-(palmUvY - 0.5) * aspectHOverW) / focalX) * distM;

  const rotZScale = 0.85;
  const zSign = cameraOnHmd ? -1.0 : 1.0;
  const rotation = rotationPalm(imgPts, palm.points, aspectHOverW);
  const ovrIdx = [0, 5, 9, 13, 17];
  const ovrPts = {};
  for (const idx of ovrIdx) {
    const p = rotation[idx];
    let pt = [p[0], -p[1], p[2] * zSign * rotZScale];
    if (Math.abs(cameraTiltDeg) > 1e-3) {
      pt = rotateVecX(pt, -cameraTiltDeg);
    }
    // Reflect the corrected palm landmarks in the player's XY plane. Rebuilding
    // the normal below reverses pitch and yaw while preserving roll and reach.
    if (invertWrist) pt[2] = -pt[2];
    ovrPts[idx] = pt;
  }

  const uUp = vNormalize(vSub(knuckleCenter(ovrPts), ovrPts[0]), [0, 1, 0]);
  let uRight =
    handLabel === "Right"
      ? vNormalize(vSub(ovrPts[17], ovrPts[5]), [1, 0, 0])
      : vNormalize(vSub(ovrPts[5], ovrPts[17]), [1, 0, 0]);

  let zPalm = vNormalize(vCross(uRight, uUp), [0, 0, 1]);
  const palmFacing = Math.abs(zPalm[2]);

  if (flipPalm) {
    uRight = vScale(uRight, -1.0);
    zPalm = vScale(zPalm, -1.0);
  }

  let rotMat;
  if (controlMode === "wand") {
    const zAxis = vScale(uUp, -1.0);
    const proj = vDot(zPalm, zAxis);
    const yAxisInit = vNormalize(vSub(zPalm, vScale(zAxis, proj)), [0, 0, 1]);
    const xAxis = vNormalize(vCross(yAxisInit, zAxis), [1, 0, 0]);
    const yAxis = vCross(zAxis, xAxis);
    rotMat = mat3FromCols(xAxis, yAxis, zAxis);
  } else {
    const proj = vDot(uUp, zPalm);
    const wUpInit = vNormalize(vSub(uUp, vScale(zPalm, proj)), [0, 1, 0]);
    const wRight = vNormalize(vCross(wUpInit, zPalm), [1, 0, 0]);
    const wUp = vCross(zPalm, wRight);
    const bWorld = mat3FromCols(wRight, wUp, zPalm);
    const bLocalT = handLabel === "Right" ? HAND_B_LOCAL_RIGHT_T : HAND_B_LOCAL_LEFT_T;
    // Roll around the palm normal, keeping the palm center fixed even at ±90°.
    if (palmRollDeg) {
      const a = palmRollDeg * Math.PI / 180;
      const c = Math.cos(a), s = Math.sin(a);
      const roll = [[c, s, 0], [-s, c, 0], [0, 0, 1]];
      rotMat = mat3Mul(mat3Mul(bWorld, roll), bLocalT);
    } else {
      rotMat = mat3Mul(bWorld, bLocalT);
    }
  }

  const quat = mat3ToQuat(rotMat);
  return { camX, camY, distM, palmSpan, quat, palmFacing };
}

function uvDist(a, b, aspect = 1) {
  if (!a || !b) return 99.0;
  return Math.hypot(a[0] - b[0], (a[1] - b[1]) * aspect);
}

// @mediapipe/tasks-vision HandLandmarker возвращает метки с точки зрения незеркального кадра
// (в отличие от legacy mediapipe.solutions.hands), поэтому при mirrorFrame=true инвертируем L/R.
export function resolveHandLabel(rawCategoryName, mirrorFrame, swapHands = false) {
  let label = rawCategoryName === 'Left' ? 'Left' : 'Right';
  if (mirrorFrame) {
    label = label === 'Right' ? 'Left' : 'Right';
  }
  if (swapHands) {
    label = label === 'Right' ? 'Left' : 'Right';
  }
  return label;
}

// After one hand leaves the frame the detector can fit two differently
// sized copies to the same palm. Compare corresponding joints in units
// of palm length. Close centers alone also occur during real crossings.
function samePalm(a, b, aspect) {
  if (!a.lm || !b.lm || a.rawLabel !== b.rawLabel) return false;
  const distance = (p, q) => Math.hypot(p.x - q.x, (p.y - q.y) * aspect);
  const length = Math.max(distance(a.lm[0], a.lm[9]), distance(b.lm[0], b.lm[9]));
  if (length < 1e-5 || Math.hypot(a.uv[0] - b.uv[0], (a.uv[1] - b.uv[1]) * aspect) > 0.10 * length) return false;
  let error = 0;
  for (const i of [0, 5, 9, 13, 17]) error += distance(a.lm[i], b.lm[i]) ** 2;
  return error < 5 * (0.20 * length) ** 2;
}

// Compare the projected wrist and knuckle axes with the previous observation,
// never with a fixed left/right winding. A hand can show either face. At a
// grazing angle a label change needs confirmation once the palm opens up.
function identityPalm(lm, aspect) {
  if (!lm?.[0] || !lm[5] || !lm[9] || !lm[17]) return null;
  const x = lm[9].x - lm[0].x, y = (lm[9].y - lm[0].y) * aspect;
  const u = lm[17].x - lm[5].x, v = (lm[17].y - lm[5].y) * aspect;
  const scale = Math.hypot(x, y, u, v);
  if (!(scale > 1e-5)) return null;
  return {
    x: x / scale, y: y / scale, u: u / scale, v: v / scale,
    edge: Math.abs(x * v - y * u) < 0.28 * scale * scale,
  };
}

function palmChange(a, b) {
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.u - b.u, a.v - b.v) : 0;
}

// Short prediction only for association, never for the reported controller.
// Ignore history from rejected measurements, stale tracks or playback seeks.
function matchCost(hand, d, palm, nowSec, aspect, maxLead = 0.18) {
  const dt = nowSec - hand.lastSeenTime;
  const dist = uvDist(hand.lastUv, d.uv, aspect);
  const prev = hand.identity;
  if (!prev || prev.time !== hand.lastSeenTime || dt <= 0 || dt > 0.14) return dist;
  const lead = Math.min(dt, 0.075, maxLead / Math.max(0.001, Math.hypot(prev.vx, prev.vy * aspect)));
  const predicted = [hand.lastUv[0] + lead * prev.vx, hand.lastUv[1] + lead * prev.vy];
  return 0.2 * dist + 0.8 * uvDist(predicted, d.uv, aspect)
    + 0.065 * palmChange(prev.palm, palm);
}

function rememberMatch(hand, uv, palm, nowSec, tentative = null, corrected = false) {
  if (!hand || !uv) return;
  const dt = nowSec - hand.lastSeenTime;
  let vx = 0, vy = 0;
  // A change of assignment is not motion across the image.
  if (!corrected && hand.lastUv && dt > 0 && dt <= 0.10) {
    const prev = hand.identity?.time === hand.lastSeenTime ? hand.identity : null;
    const weight = prev ? 0.7 : 1;
    const rate = weight / Math.max(dt, 1 / 120);
    vx = rate * (uv[0] - hand.lastUv[0]) + (1 - weight) * (prev?.vx ?? 0);
    vy = rate * (uv[1] - hand.lastUv[1]) + (1 - weight) * (prev?.vy ?? 0);
  }
  hand.identity = { time: nowSec, vx, vy, palm, tentative };
}

function singleLabel(d, palm, trackers, nowSec, aspect) {
  const label = d.rawLabel === 'Left' ? 'Left' : 'Right';
  const other = label === 'Left' ? 'Right' : 'Left';
  const cand = trackers?.[label], prev = trackers?.[other];
  if (cand) cand.labelConflictSince = null;
  if (!prev || !cand) return label;
  const gap = nowSec - prev.lastSeenTime;
  const distance = prev.lastUv ? matchCost(prev, d, palm, nowSec, aspect) : Infinity;
  const recent = cand.lastUv && nowSec - cand.lastSeenTime < 0.40;
  const rawCost = recent ? matchCost(cand, d, palm, nowSec, aspect) : Infinity;
  if (prev.missing && cand.missing && gap > 0.14 && distance > 0.16 && d.score >= 0.85) {
    prev.labelConflictSince = null;
    return label;
  }
  // A sustained mislabel on the surviving hand must not open the other
  // controller's frozen grip. Once both tracks break, accept the returning
  // hand's own label immediately, even if it comes back open.
  if (cand.missing && cand.gripClicked) {
    prev.labelConflictSince = null;
    if (prev.missing) return label;
    if (gap < 0.20 && rawCost + 0.05 >= distance &&
        Math.min(distance, uvDist(d.uv, prev.lastUv, aspect)) < 0.12) return other;
  }
  if (gap < 0.40 && distance < 0.16 && recent && distance + 0.05 < rawCost) {
    prev.labelConflictSince = null;
    return other;
  }
  if (gap >= 0.40 || distance >= 0.22 || (recent && (!cand.missing || rawCost <= distance))) {
    prev.labelConflictSince = null;
    return label;
  }
  if (palm?.edge) {
    prev.labelConflictSince = null;
    return other;
  }
  // Allow a genuine initial error to recover on a sustained, clear view.
  // Keep the shorter fallback for detections with no landmark context.
  prev.labelConflictSince ??= nowSec;
  const holdSec = palm ? (d.score >= 0.85 ? 0.24 : 0.50) : (d.score >= 0.85 ? 0.10 : 0.25);
  if (nowSec - prev.labelConflictSince < holdSec) return other;
  prev.labelConflictSince = null;
  return label;
}

export function assignHandDetections(detections, trackers, nowSec, swapHands = false, aspect = 1) {
  if (!Array.isArray(detections)) detections = [];
  const left = trackers?.Left, right = trackers?.Right;
  const recent = h => h?.lastUv && nowSec - h.lastSeenTime < 0.40;
  const bothRecent = recent(left) && recent(right);
  let [a, b] = detections;
  let pa = identityPalm(a?.lm, aspect);
  const pb = identityPalm(b?.lm, aspect);
  if (a && b) {
    // With two established tracks, distinct knuckle directions can still
    // identify a fast crossing that would otherwise look like a double fit.
    let duplicate = !bothRecent && samePalm(a, b, aspect);
    const unreliableAxes = (pa?.edge || pb?.edge) && a.rawLabel === b.rawLabel;
    if (bothRecent && (unreliableAxes || palmChange(pa, pb) < 0.50) && uvDist(a.uv, b.uv, aspect) < 0.06 &&
        uvDist(left.lastUv, right.lastUv, aspect) > 0.25) {
      const farthest = h => Math.max(uvDist(a.uv, h.lastUv, aspect), uvDist(b.uv, h.lastUv, aspect));
      const dl = farthest(left), dr = farthest(right);
      duplicate = Math.min(dl, dr) < 0.10 && Math.max(dl, dr) > 0.25;
    }
    if (duplicate) {
      if (b.score > a.score) { a = b; pa = pb; }
      b = null;
    }
  }
  if (!a || b) {
    if (left) left.labelConflictSince = null;
    if (right) right.labelConflictSince = null;
  }
  if (!a) return [];
  if (!b) {
    const label = singleLabel(a, pa, trackers, nowSec, aspect);
    rememberMatch(trackers?.[label], a.uv, pa, nowSec);
    return [{ ...a, label }];
  }

  let aIsLeft, tentative = null, corrected = false;
  const clearPair = a.rawLabel !== b.rawLabel && a.score >= 0.85 && b.score >= 0.85 &&
    pa && pb && !pa.edge && !pb.edge;
  if (bothRecent) {
    // A shaky classification must not outweigh two consistent trajectories.
    const penalty = (d, palm) => palm?.edge ? 0.005 : 0.055 * clamp(((d.score ?? 0.8) - 0.5) * 2, 0, 1);
    // At contact a reversal looks like a crossing to a velocity predictor.
    // Trust two clear palm fits over a long extrapolation in that case.
    const maxLead = clearPair && uvDist(left.lastUv, right.lastUv, aspect) < 0.065 ? 0.055 : 0.18;
    const cost = (h, label, d, palm) => matchCost(h, d, palm, nowSec, aspect, maxLead)
      + (d.rawLabel === label ? 0 : penalty(d, palm));
    const direct = cost(left, 'Left', a, pa) + cost(right, 'Right', b, pb);
    const crossed = cost(right, 'Right', a, pa) + cost(left, 'Left', b, pb);
    aIsLeft = direct <= crossed;
  } else {
    // One hand → two. Preserve a continuing hand even when the hands are
    // crossed and the detector gives both the same label.
    const known = recent(left) ? left : recent(right) ? right : null;
    if (known) {
      const da = matchCost(known, a, pa, nowSec, aspect), db = matchCost(known, b, pb, nowSec, aspect);
      if (Math.min(da, db) < 0.16 && Math.abs(da - db) >= 0.08) aIsLeft = (da < db) === (known === left);
    }
    if (aIsLeft === undefined) {
      aIsLeft = a.rawLabel !== b.rawLabel ? a.rawLabel === 'Left'
        : ((a.uv?.[0] ?? 0) <= (b.uv?.[0] ?? 1)) !== swapHands;
    }
  }
  // A confident first pair can be inverted too. Track immediately, but
  // require a run of clear observations to confirm or correct the pair.
  // Recheck after an ambiguous overlap even if both fits survived it.
  const interrupted = !bothRecent || left.missing || right.missing ||
    nowSec - Math.min(left.lastSeenTime, right.lastSeenTime) >= 0.35 ||
    (!clearPair && uvDist(a.uv, b.uv, aspect) < 0.065);
  const prior = !interrupted && left.identity?.tentative && right.identity?.tentative;
  if (interrupted || prior) {
    if (!clearPair || left?.gripClicked || right?.gripClicked) {
      tentative = {};
    } else {
      const conflict = aIsLeft !== (a.rawLabel === 'Left');
      const continuing = prior?.conflict === conflict;
      const since = continuing ? prior.since : nowSec;
      const count = continuing ? prior.count + 1 : 1;
      if (count < 3 || nowSec - since < 0.24) tentative = { conflict, since, count };
      else if (conflict) {
        aIsLeft = !aIsLeft;
        corrected = true;
      }
    }
  }
  const first = aIsLeft ? 'Left' : 'Right', second = aIsLeft ? 'Right' : 'Left';
  rememberMatch(trackers?.[first], a.uv, pa, nowSec, tentative, corrected);
  rememberMatch(trackers?.[second], b.uv, pb, nowSec, tentative, corrected);
  return [{ ...a, label: first, corrected }, { ...b, label: second, corrected }];
}

export function evaluateLocomotion(
  hand,
  smoothPos,
  curUv,
  curls,
  pinchIndex,
  pinchMiddle,
  pinchRing,
  locoConfig = {}
) {
  const {
    enabled = true,
    axis = 'xy',
    sensitivity = 'med',
    autoSprint = false,
  } = locoConfig;

  if (!enabled) {
    hand.resetLocomotion();
    return { active: false, joyX: 0.0, joyY: 0.0, joyTouch: false, joyClick: false };
  }

  if (!hand.locoActive) {
    const nonFist =
      (curls[3] + curls[4]) / 2.0 < 0.65 &&
      !hand.gripClicked &&
      !hand.triggerClicked;
    const cleanPinch =
      pinchMiddle >= 0.68 &&
      pinchMiddle > pinchIndex + 0.08 &&
      pinchMiddle > pinchRing + 0.08;

    if (nonFist && cleanPinch) {
      hand.locoOnFrames += 1;
      if (hand.locoOnFrames >= 2) {
        hand.locoActive = true;
        hand.locoOnFrames = 0;
        hand.locoOffFrames = 0;
        hand.locoAnchorPos = [smoothPos[0], smoothPos[1], smoothPos[2]];
        hand.locoAnchorUv = curUv ? [curUv[0], curUv[1]] : null;
      }
    } else {
      hand.locoOnFrames = 0;
    }

    if (!hand.locoActive) {
      hand.joyX = 0.0;
      hand.joyY = 0.0;
      hand.joyTouch = false;
      hand.joyClick = false;
      return { active: false, joyX: 0.0, joyY: 0.0, joyTouch: false, joyClick: false };
    }
  } else {
    const wantRelease =
      pinchMiddle <= 0.34 ||
      (curls[3] >= 0.85 && curls[4] >= 0.85 && pinchMiddle < 0.50);
    if (wantRelease) {
      hand.locoOffFrames += 1;
      if (hand.locoOffFrames >= 4) {
        hand.resetLocomotion();
        return { active: false, joyX: 0.0, joyY: 0.0, joyTouch: false, joyClick: false };
      }
    } else {
      hand.locoOffFrames = 0;
    }
  }

  if (!hand.locoAnchorPos) {
    hand.locoAnchorPos = [smoothPos[0], smoothPos[1], smoothPos[2]];
  }

  const cfg = LOCO_SENSITIVITY[sensitivity] || LOCO_SENSITIVITY.med;
  const span = Math.max(cfg.maxTravel - cfg.deadzone, 1e-4);

  let tx = 0.0;
  let ty = 0.0;

  if (hand.label === 'Left') {
    const dx = smoothPos[0] - hand.locoAnchorPos[0];
    const dy =
      axis === 'xz'
        ? -(smoothPos[2] - hand.locoAnchorPos[2])
        : smoothPos[1] - hand.locoAnchorPos[1];
    const r = Math.hypot(dx, dy);
    if (r > cfg.deadzone && r > 1e-6) {
      const mag = clamp((r - cfg.deadzone) / span, 0.0, 1.0);
      tx = (dx / r) * mag;
      ty = (dy / r) * mag;
    }
  } else {
    const dx = smoothPos[0] - hand.locoAnchorPos[0];
    const ax = Math.abs(dx);
    if (ax > cfg.deadzone) {
      tx = Math.sign(dx) * clamp((ax - cfg.deadzone) / span, 0.0, 1.0);
    }
  }

  hand.joyX += 0.45 * (tx - hand.joyX);
  hand.joyY += 0.45 * (ty - hand.joyY);
  if (tx === 0.0 && ty === 0.0 && Math.hypot(hand.joyX, hand.joyY) < 0.04) {
    hand.joyX = 0.0;
    hand.joyY = 0.0;
  }

  hand.joyTouch = true;
  hand.joyClick = Boolean(hand.label === 'Left' && autoSprint && hand.joyY >= 0.88);

  return {
    active: true,
    joyX: hand.joyX,
    joyY: hand.joyY,
    joyTouch: hand.joyTouch,
    joyClick: hand.joyClick,
  };
}

export function evaluateHandGestures(
  hand,
  curls,
  pinchIndex,
  pinchMiddle,
  pinchRing,
  pinchPinky,
  palmFacing,
  controlMode,
  nowSec,
  options = {}
) {
  const {
    enabled = true,
    locoUsingMiddle = false,
    locoActive = false,
  } = options;

  if (!enabled || locoActive) {
    hand.triggerClicked = false;
    hand.trigOnFrames = 0;
    hand.trigOffFrames = 0;
    hand.gripClicked = false;
    hand.gripOnFrames = 0;
    hand.gripOffFrames = 0;
    hand.btnAPressed = false;
    hand.btnAOnFrames = 0;
    hand.btnAOffFrames = 0;
    hand.btnBPressed = false;
    hand.btnBOnFrames = 0;
    hand.btnBOffFrames = 0;
    hand.btnSysPressed = false;
    hand.sysPinchStart = null;
    return { triggerVal: 0.0, gripVal: 0.0, palmConfident: true };
  }

  const gripMean = (curls[2] + curls[3] + curls[4]) / 3.0;
  const gripMin = Math.min(curls[2], curls[3], curls[4]);
  const gripRaw = 0.6 * gripMean + 0.4 * gripMin;
  const gripVal = clamp((gripRaw - 0.42) / 0.46, 0.0, 1.0);

  if (!hand.gripClicked) {
    if (gripVal >= 0.74) {
      hand.gripOnFrames += 1;
      if (hand.gripOnFrames >= 2) {
        hand.gripClicked = true;
        hand.gripOnFrames = 0;
        hand.gripOffFrames = 0;
      }
    } else {
      hand.gripOnFrames = 0;
    }
  } else if (gripVal <= 0.42) {
    hand.gripOffFrames += 1;
    if (hand.gripOffFrames >= 3) {
      hand.gripClicked = false;
      hand.gripOnFrames = 0;
      hand.gripOffFrames = 0;
    }
  } else {
    hand.gripOffFrames = 0;
  }

  const pinchPull = clamp((pinchIndex - 0.30) / 0.55, 0.0, 1.0);
  let triggerVal = 0.0;
  if (controlMode === 'hands') {
    const indexCurlPull = clamp((curls[1] - 0.48) / 0.42, 0.0, 1.0);
    if (gripVal < 0.75 || hand.triggerClicked) {
      triggerVal = Math.max(pinchPull, indexCurlPull);
    }
  } else {
    const isIndexBest = pinchIndex >= Math.max(pinchMiddle, pinchRing, pinchPinky);
    if ((isIndexBest || hand.triggerClicked) && (gripVal < 0.72 || hand.triggerClicked)) {
      triggerVal = pinchPull;
    }
  }

  if (!hand.triggerClicked) {
    if (triggerVal >= 0.74) {
      hand.trigOnFrames += 1;
      if (hand.trigOnFrames >= 2) {
        hand.triggerClicked = true;
        hand.trigOnFrames = 0;
        hand.trigOffFrames = 0;
      }
    } else {
      hand.trigOnFrames = 0;
    }
  } else if (triggerVal <= 0.44) {
    hand.trigOffFrames += 1;
    if (hand.trigOffFrames >= 3) {
      hand.triggerClicked = false;
      hand.trigOnFrames = 0;
      hand.trigOffFrames = 0;
    }
  } else {
    hand.trigOffFrames = 0;
  }

  if (controlMode === 'hands') {
    hand.btnAPressed = false;
    hand.btnAOnFrames = 0;
    hand.btnAOffFrames = 0;
    hand.btnBPressed = false;
    hand.btnBOnFrames = 0;
    hand.btnBOffFrames = 0;

    if (palmFacing >= 0.35 && pinchPinky >= 0.82 && curls[1] < 0.38 && curls[2] < 0.38) {
      if (hand.sysPinchStart === null) {
        hand.sysPinchStart = nowSec;
      } else if (nowSec - hand.sysPinchStart >= 0.65) {
        hand.btnSysPressed = true;
      }
    } else {
      hand.sysPinchStart = null;
      hand.btnSysPressed = false;
    }

    return { triggerVal, gripVal, palmConfident: true };
  }

  const palmConfident = palmFacing >= 0.15;
  const canPressButtons = palmFacing >= 0.30 && gripVal < 0.40 && !hand.triggerClicked;

  if (locoUsingMiddle) {
    hand.btnBPressed = false;
    hand.btnBOnFrames = 0;
    hand.btnBOffFrames = 0;
  } else if (!hand.btnBPressed) {
    if (
      canPressButtons &&
      pinchMiddle >= 0.76 &&
      pinchMiddle > pinchIndex + 0.14 &&
      pinchMiddle > pinchRing + 0.14
    ) {
      hand.btnBOnFrames += 1;
      if (hand.btnBOnFrames >= 3) {
        hand.btnBPressed = true;
        hand.btnBOnFrames = 0;
        hand.btnBOffFrames = 0;
      }
    } else {
      hand.btnBOnFrames = 0;
    }
  } else if (pinchMiddle <= 0.44) {
    hand.btnBOffFrames += 1;
    if (hand.btnBOffFrames >= 3) {
      hand.btnBPressed = false;
      hand.btnBOnFrames = 0;
      hand.btnBOffFrames = 0;
    }
  } else {
    hand.btnBOffFrames = 0;
  }

  if (!hand.btnAPressed) {
    if (
      canPressButtons &&
      pinchRing >= 0.76 &&
      pinchRing > pinchMiddle + 0.14 &&
      pinchRing > pinchPinky + 0.14
    ) {
      hand.btnAOnFrames += 1;
      if (hand.btnAOnFrames >= 3) {
        hand.btnAPressed = true;
        hand.btnAOnFrames = 0;
        hand.btnAOffFrames = 0;
      }
    } else {
      hand.btnAOnFrames = 0;
    }
  } else if (pinchRing <= 0.44) {
    hand.btnAOffFrames += 1;
    if (hand.btnAOffFrames >= 3) {
      hand.btnAPressed = false;
      hand.btnAOnFrames = 0;
      hand.btnAOffFrames = 0;
    }
  } else {
    hand.btnAOffFrames = 0;
  }

  if (canPressButtons && pinchPinky >= 0.80 && pinchPinky > pinchRing + 0.14) {
    if (hand.sysPinchStart === null) {
      hand.sysPinchStart = nowSec;
    } else if (nowSec - hand.sysPinchStart >= 0.60) {
      hand.btnSysPressed = true;
    }
  } else {
    hand.sysPinchStart = null;
    hand.btnSysPressed = false;
  }

  return { triggerVal, gripVal, palmConfident };
}
