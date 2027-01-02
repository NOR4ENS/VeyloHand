// VMT Follow inherits the HMD translation but keeps the room axes. A desk
// camera may face a different direction. Sample yaw only, once on request.
function horizontalHeading([x, y, z, w]) {
  if (![x, y, z, w].every(Number.isFinite)) return null;
  const norm = Math.hypot(x, y, z, w);
  if (Math.abs(norm - 1) > 0.02) return null;
  // Rotate forward (0, 0, -1) and project onto the room floor.
  const left = 2 * (x * z + w * y) / (norm * norm);
  const forward = 1 - 2 * (x * x + y * y) / (norm * norm);
  if (Math.hypot(left, forward) < 0.5) return null;
  return Math.atan2(left, forward);
}

class DeskHeading {
  constructor(send) {
    this.send = send;
    this.pending = null;
    this.lastOutput = null;
    this.yaw = null;
  }

  reset(disconnected = false) {
    this.pending?.finish(null);
    this.yaw = null;
    if (disconnected) this.lastOutput = null;
  }

  measure() {
    if (this.pending) return Promise.resolve(false);
    return new Promise(resolve => {
      // VMT subscriptions are shared. Leave an existing HMD stream alone.
      let subscribed = false;
      const device = [{ type: 's', value: 'HMD' }];
      const subscribe = () => {
        subscribed = true;
        this.send('/VMT/Subscribe/Device', device);
      };
      const finish = yaw => {
        clearTimeout(timeout);
        clearTimeout(retry);
        this.pending = null;
        if (subscribed) {
          this.send('/VMT/Unsubscribe/Device', device);
          this.lastOutput = null;
        }
        if (yaw !== null) this.yaw = yaw;
        resolve(yaw !== null);
      };
      const timeout = setTimeout(() => finish(null), 3000);
      // Recover from a lost request or a delayed packet from a previous sample.
      const retry = setTimeout(() => {
        if (this.lastOutput === null || Date.now() - this.lastOutput > 300) subscribe();
      }, 600);
      this.pending = { finish, count: 0 };
      if (this.lastOutput === null || Date.now() - this.lastOutput > 500) subscribe();
    });
  }

  observe(args) {
    // /VMT/Out/SubscribedDevice serial, x, y, z, qx, qy, qz, qw
    if (args.length !== 8 || args[0] !== 'HMD') return;
    const now = Date.now();
    this.lastOutput = now;
    const sample = this.pending;
    if (!sample) return;
    const angle = horizontalHeading(args.slice(4));
    if (angle === null) {
      sample.count = 0;
      return;
    }
    if (!sample.count || now - sample.last > 180 || now < sample.last ||
        Math.cos(angle - sample.first) < Math.cos(5 * Math.PI / 180)) {
      Object.assign(sample, { start: now, first: angle, count: 0, sin: 0, cos: 0 });
    }
    sample.last = now;
    sample.count++;
    sample.sin += Math.sin(angle);
    sample.cos += Math.cos(angle);
    if (sample.count >= 4 && now - sample.start >= 150) {
      sample.finish(Math.atan2(sample.sin, sample.cos));
    }
  }

  // Apply the same yaw to both the position and the controller basis.
  // The cache and preview stay in player space, including for keepalives.
  rotate([px, py, pz], [x, y, z, w]) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const a = Math.cos(this.yaw / 2), b = Math.sin(this.yaw / 2);
    return {
      pos: [c * px + s * pz, py, c * pz - s * px],
      quat: [a * x + b * z, a * y + b * w, a * z - b * x, a * w - b * y],
    };
  }
}

module.exports = { DeskHeading };
