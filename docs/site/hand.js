(() => {
  const canvas = document.querySelector('.demo canvas');
  const c = canvas.getContext('2d');
  if (!c) return;
  const button = document.getElementById('motion');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const tau = 2 * Math.PI,
    { sin, cos } = Math;
  const mix = (a, b, t) => a + (b - a) * t;
  let x = 0,
    y = 0,
    aimX = 0,
    aimY = 0,
    time = 0,
    previous = 0,
    request;
  let visible = true,
    paused = motion.matches;
  // The 21 landmarks use the detector's order, starting at the wrist.
  const bones = [
    [0, 1, 2, 3, 4],
    [0, 5, 6, 7, 8],
    [5, 9, 10, 11, 12],
    [9, 13, 14, 15, 16],
    [13, 17, 18, 19, 20],
    [0, 17],
  ];
  const demo = canvas.parentElement;
  const reset = document.getElementById('reset-pose');
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  let drag = null,
    hover = 0,
    focus = 0,
    nodes = [],
    pointer = null;
  const settings = [
    // Base, natural spread and lengths of the three moving segments.
    [[-76, 135, 15], -0.78, [68, 65, 57]],
    [[-73, -19, 6], -0.26, [86, 56, 45]],
    [[-20, -35, 0], -0.02, [98, 65, 49]],
    [[34, -26, -5], 0.19, [90, 58, 46]],
    [[84, 1, 3], 0.47, [68, 42, 39]],
  ];
  const fingers = settings.map(([base, spread, lengths], i) => ({
    base,
    spread,
    lengths,
    thumb: !i,
    angles: null,
    handles: [],
  }));
  function idle(i, t) {
    if (!i) return [0.23 + 0.08 * sin(t), 0, -0.78, 0];
    const bend = 0.17 + 0.14 * sin(t * 1.8 + (i - 1) * 0.73);
    return [bend - 0.16, bend, fingers[i].spread + 0.038 * sin(t * 1.4 + (i - 1) * 0.84), 0];
  }
  // Rotate the flexion plane around the extended finger. Each bone keeps its length.
  function chain(finger, [knuckle, curl, spread, twist], count = 3) {
    const points = [finger.base];
    for (let j = 0; j < count; j++) {
      const [px, py, pz] = points[j];
      const a = spread + (finger.thumb && j === 2 ? 0.19 : 0);
      const bend = knuckle + curl * [0, 1, 1.67][j];
      const length = finger.lengths[j];
      const forward = length * cos(bend),
        side = length * sin(bend) * sin(twist);
      points.push([
        px + forward * sin(a) + side * cos(a),
        py - forward * cos(a) + side * sin(a),
        pz + length * sin(bend) * cos(twist),
      ]);
    }
    return points;
  }
  // Fit the grabbed joint to the current perspective projection. A damped two-row
  // Jacobian keeps the solution continuous even when a finger points at the viewer.
  function bendTo(finger, joint, target, project) {
    const angles = finger.angles;
    const side = finger.thumb ? 1.2 : 0.63;
    const limits = [
      [-0.28, 1.7],
      [0, finger.thumb ? 1.25 : 1.87],
      [finger.spread - side, finger.spread + side],
      [-0.95, 0.95],
    ];
    const position = () => project(chain(finger, angles, joint)[joint]);
    const weights = [1, joint === 1 ? 0 : 1.35, 0.46, 0.65];
    let bestError = Infinity,
      best;
    for (let pass = 0; pass <= 24; pass++) {
      // A straight bone can also point away from the viewer. Try a palmward
      // starting pose if that branch stalls, keeping the closest reachable pose.
      if (pass === 12) {
        if (bestError < 2.25) break;
        angles[0] = joint === 1 ? 1.1 : 0.72;
        angles[1] = joint === 1 ? best[1] : 0.86;
        angles[2] = finger.spread;
        angles[3] = 0;
      }
      const [u, v] = position(),
        dx = target[0] - u,
        dy = target[1] - v;
      const error = dx * dx + dy * dy;
      if (error < bestError) {
        bestError = error;
        best = angles.slice();
      }
      if (error < 0.16) break;
      let xx = 64,
        xy = 0,
        yy = 64;
      const columns = angles.map((angle, k) => {
        angles[k] = angle + 0.001;
        const [a, b] = position();
        angles[k] = angle;
        const du = (a - u) * 1000,
          dv = (b - v) * 1000;
        const direction = dx * du + dy * dv;
        const [lo, hi] = limits[k];
        const w = (angle <= lo && direction < 0) || (angle >= hi && direction > 0) ? 0 : weights[k];
        xx += w * du * du;
        xy += w * du * dv;
        yy += w * dv * dv;
        return [du * w, dv * w];
      });
      const det = xx * yy - xy * xy;
      const du = (yy * dx - xy * dy) / det,
        dv = (xx * dy - xy * dx) / det;
      const step = columns.map(([a, b]) => a * du + b * dv);
      const rate = 0.22 / Math.max(0.22, ...step.map(Math.abs));
      for (let k = 0; k < 4; k++) angles[k] = clamp(angles[k] + rate * step[k], ...limits[k]);
    }
    finger.angles = best;
  }
  function pose(t, project) {
    const hand = [[2, 192, 0]];
    for (const [i, finger] of fingers.entries()) {
      if (drag?.moved && drag.finger === finger) bendTo(finger, drag.joint, drag.target, project);
      hand.push(...chain(finger, finger.angles || idle(i, t)));
    }
    return hand;
  }

  function stroke(points, color, width = 1, close = false) {
    c.beginPath();
    c.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) c.lineTo(...points[i]);
    if (close) c.closePath();
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
  function circle(x, y, r, color, fill = false, width = 1) {
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    if (fill) {
      c.fillStyle = color;
      c.fill();
    } else {
      c.lineWidth = width;
      c.strokeStyle = color;
      c.stroke();
    }
  }
  function render(t) {
    const scale = canvas.width / 600;
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.clearRect(0, 0, 600, 600);
    const yaw = 0.23 * sin(t * 0.66) + 0.16 + x * 0.5,
      pitch = 0.13 * cos(t * 0.88) + y * 0.32,
      roll = 0.19 + 0.07 * sin(t * 0.74);
    const sy = sin(yaw),
      cy = cos(yaw),
      sp = sin(pitch),
      cp = cos(pitch),
      sr = sin(roll),
      cr = cos(roll);
    function project([px, py, pz]) {
      const a = px * cy + pz * sy,
        b = pz * cy - px * sy,
        d = py * cp - b * sp,
        k = 980 / (980 - b * cp - py * sp);
      return [307 + (a * cr - d * sr) * k, 310 + (d * cr + a * sr) * k + 6 * sin(t * 1.2)];
    }
    // Calibration marks around the hand.
    circle(300, 300, 228, '#c8b8ff38');
    circle(300, 300, 172, '#baacff1c');
    for (let i = 0; i < 120; i++) {
      const a = (i * tau) / 120 + t * 0.03,
        len = i % 5 ? 4 : 10;
      stroke(
        [234, 234 + len].map((r) => [300 + r * cos(a), 300 + r * sin(a)]),
        i % 5 ? '#d4c7ff3e' : '#e0cdff94',
      );
    }
    for (const dx of [-1, 1])
      for (const dy of [-1, 1]) {
        const a = 300 + dx * 258,
          b = 300 + dy * 223;
        stroke(
          [
            [a - dx * 18, b],
            [a, b],
            [a, b - dy * 18],
          ],
          '#dccbffa3',
          1.4,
        );
        for (let k = 1; k < 4; k++) circle(a, b - dy * (k * 9 + 26), 1, '#d4bcff99', true);
      }
    const hand = pose(t, project);
    nodes = hand.map(project);
    hover = pointer ? hit(pointer) : 0;
    demo.classList.toggle('over-joint', Boolean(hover));
    const scalePx = canvas.clientWidth / 600;
    for (const [i, finger] of fingers.entries()) {
      for (const [j, handle] of finger.handles.entries()) {
        const [u, v] = nodes[i * 4 + j + 1];
        handle.style.transform =
          'translate(' + u * scalePx + 'px,' + v * scalePx + 'px) translate(-50%,-50%)';
      }
    }

    // Draw the translucent sections of a tapered hand and their longitudinal seams.
    c.globalCompositeOperation = 'lighter';
    // The lattice shifts from cool blue at the wrist to pink at the fingertips.
    const mesh = c.createLinearGradient(250, 530, 398, 63);
    mesh.addColorStop(0, '#7096ff');
    mesh.addColorStop(0.52, '#ae8dff');
    mesh.addColorStop(1, '#ffa2d5');
    function skin(path, segments) {
      const rails = Array.from({ length: segments }, () => []);
      for (let i = 1; i < path.length; i++) {
        const start = path[i - 1],
          end = path[i];
        const steps = Math.max(1, Math.ceil(Math.hypot(end[0] - start[0], end[1] - start[1]) / 5));
        for (let s = 0; s < steps; s++) {
          const [cx, cy, cz, rx, rz, tilt, alpha = 1, bend = 0, twist = 0] = start.map((v, j) =>
            mix(v, end[j], s / steps),
          );
          const ring = [];
          for (let j = 0; j < segments; j++) {
            const angle = (j * tau) / segments;
            const u = rx * cos(angle),
              v = rz * sin(angle);
            // Rotate each cross section with the local bone, including end-on views.
            const across = u * cos(twist) + v * cos(bend) * sin(twist);
            const along = -v * sin(bend);
            const p = project([
              cx + across * cos(tilt) + along * sin(tilt),
              cy + across * sin(tilt) - along * cos(tilt),
              cz - u * sin(twist) + v * cos(bend) * cos(twist),
            ]);

            ring.push(p);
            rails[j].push(p);
            if (j % 2 === 0) {
              c.fillStyle = 'rgba(225,215,255,' + 0.48 * alpha + ')';
              c.fillRect(p[0] - 0.65, p[1] - 0.65, 1.3, 1.3);
            }
          }
          c.globalAlpha = 0.37 * alpha;
          stroke(ring, mesh, 0.85, true);
          c.globalAlpha = 1;
        }
      }
      for (let i = 0; i < segments; i++) {
        c.globalAlpha = i % 4 ? 0.22 : 0.48;
        stroke(rails[i], mesh, i % 4 ? 0.65 : 1);
      }
      c.globalAlpha = 1;
    }
    skin(
      [
        [1, 274, 0, 69, 36, 0, 0],
        [1, 212, 0, 62, 32, 0, 0.55],
        [2, 183, 0, 65, 31, 0, 1],
        [-4, 142, 3, 83, 37, 0, 1],
        [-5, 95, 6, 98, 40, 0.05, 1],
        [0, 48, 1, 103, 36, 0.08, 1],
        [5, 5, 0, 105, 29, 0.12, 1],
        [4, -20, 0, 100, 21, 0.12, 0.8],
        [-10, -40, 0, 69, 8, 0.04, 0.1],
      ],
      56,
    );
    for (let i = 0; i < 5; i++) {
      const base = 1 + i * 4;
      const [p, q, r, h] = hand.slice(base, base + 4);
      const [knuckle, curl, tilt, twist] = fingers[i].angles || idle(i, t);
      const radius = [24, 21, 21.5, 20, 17][i];
      const part = (a, b, f, size) => [
        ...a.map((v, j) => mix(v, b[j], f)),
        radius * size,
        radius * 0.91 * size,
        tilt,
        1,
        knuckle + curl * (a === p ? 0 : a === q ? 1 : 1.67),
        twist,
      ];
      skin(
        [
          part(p, q, -0.07, 1.13),
          part(p, q, 0.56, 0.94),
          part(q, r, 0, 0.99),
          part(q, r, 0.58, 0.82),
          part(r, h, 0, 0.84),
          part(r, h, 0.78, 0.74),
          part(r, h, 1, 0.68),
          part(r, h, 1.17, 0.51),
          part(r, h, 1.27, 0.05),
        ],
        22,
      );
    }
    c.lineJoin = 'round';
    c.lineCap = 'round';
    for (const chain of bones) {
      const line = chain.map((i) => nodes[i]);
      stroke(line, '#a68aff40', 8);
      stroke(line, '#d8c2ffca', 2.2);
      stroke(line, '#fff9ff', 0.7);
    }
    for (const [i, [a, b]] of nodes.entries()) {
      const tip = i > 0 && !(i % 4);
      const radius = tip ? 6 : 4.5;
      const light = c.createRadialGradient(a, b, 0, a, b, 26);
      light.addColorStop(0, '#d7b3ffc9');
      light.addColorStop(0.3, '#a978ff64');
      light.addColorStop(1, '#9975ff00');
      circle(a, b, 26, light, true);
      circle(a, b, radius, '#fff8ff', true);
      circle(a, b, radius + 3, '#ead4ffcc', false, 1.1);
      if (tip) circle(a, b, 14 + 2 * sin(t * 2 + i), '#ffc2efa3');
    }
    c.globalCompositeOperation = 'source-over';
    const selected = drag?.index || focus || hover;
    if (selected) {
      const [u, v] = nodes[selected];
      circle(u, v, drag ? 19 : 16, '#211642bd', false, 4);
      circle(u, v, drag ? 19 : 16, drag ? '#ffffff' : '#ffceea', false, 1.8);
    }
  }
  function frame(now) {
    if (now - previous >= 32) {
      time += Math.min(0.06, (now - previous) / 1000);
      previous = now;
      x += (aimX - x) * 0.11;
      y += (aimY - y) * 0.11;
      render(time);
    }
    request = requestAnimationFrame(frame);
  }
  function sync() {
    cancelAnimationFrame(request);
    const ru = document.documentElement.lang === 'ru';
    const names = ru
      ? ['Большой', 'Указательный', 'Средний', 'Безымянный', 'Мизинец']
      : ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
    fingers.forEach((finger, i) =>
      finger.handles[3].setAttribute('aria-label', (ru ? 'Сгиб пальца · ' : 'Finger bend · ') + names[i]),
    );
    reset.title = ru ? 'Сбросить позу' : 'Reset pose';
    reset.setAttribute('aria-label', reset.title);
    button.title = paused
      ? ru
        ? 'Включить анимацию'
        : 'Play animation'
      : ru
        ? 'Остановить анимацию'
        : 'Pause animation';
    button.setAttribute('aria-label', button.title);
    button.querySelector('path').setAttribute('d', paused ? 'M6 4v16l13-8z' : 'M8 5v14m8-14v14');
    if (!paused && visible && !document.hidden) request = requestAnimationFrame(frame);
  }
  function hit([u, v], touch = false) {
    let closest = 0,
      distance = ((touch ? 22 : 16) * 600) / canvas.clientWidth;
    for (let i = 1; i < nodes.length; i++) {
      const d = Math.hypot(nodes[i][0] - u, nodes[i][1] - v);
      if (d <= distance) {
        closest = i;
        distance = d;
      }
    }
    return closest;
  }
  function locate(e) {
    const box = canvas.getBoundingClientRect();
    return [((e.clientX - box.left) * 600) / box.width, ((e.clientY - box.top) * 600) / box.height];
  }
  function redraw() {
    cancelAnimationFrame(request);
    request = requestAnimationFrame(() => {
      render(time);
      sync();
    });
  }
  function changePose() {
    reset.hidden = !fingers.some((f) => f.angles);
    for (const f of fingers) {
      const [base, curl] = f.angles || [0, 0];
      f.handles[3].setAttribute('aria-valuenow', Math.round(clamp((base + curl) / 2.8, 0, 1) * 100));
    }
  }
  function finish(cancel = false) {
    if (!drag) return;
    const { id, finger, before, moved } = drag;
    drag = null;
    if (cancel || !moved) finger.angles = before;
    if (demo.hasPointerCapture(id)) demo.releasePointerCapture(id);
    demo.classList.remove('dragging');
    changePose();
    redraw();
  }
  function clearPose() {
    finish(true);
    for (const finger of fingers) finger.angles = null;
    changePose();
    redraw();
  }
  reset.onclick = clearPose;
  demo.addEventListener('pointerdown', (e) => {
    if (drag || e.button !== 0 || !e.isPrimary || e.target.closest('button')) return;
    const start = locate(e),
      index = hit(start, e.pointerType === 'touch');
    if (!index) return;
    e.preventDefault();
    const i = Math.floor((index - 1) / 4),
      finger = fingers[i];
    const joint = (index - 1) % 4;
    // A palm knuckle is anchored, so it controls the first moving joint like a lever.
    const origin = nodes[joint ? index : index + 1];
    drag = {
      id: e.pointerId,
      finger,
      index,
      joint: joint || 1,
      start,
      origin,
      before: finger.angles,
      moved: false,
    };
    finger.angles = finger.angles?.slice() || idle(i, time);
    demo.setPointerCapture(e.pointerId);
    demo.classList.add('dragging');
    if (paused) redraw();
  });
  function move(e) {
    if (!e.isPrimary || (drag && e.pointerId !== drag.id)) return;
    pointer = locate(e);
    aimX = clamp(pointer[0] / 600 - 0.5, -0.5, 0.5);
    aimY = clamp(pointer[1] / 600 - 0.5, -0.5, 0.5);
    if (drag) {
      const dx = pointer[0] - drag.start[0],
        dy = pointer[1] - drag.start[1];
      if (Math.hypot(dx, dy) > 2) drag.moved = true;
      drag.target = [drag.origin[0] + dx, drag.origin[1] + dy];
    }
    if (paused && (drag || hit(pointer) !== hover)) redraw();
  }
  demo.addEventListener('pointermove', move);
  demo.addEventListener('pointerleave', () => {
    if (drag) return;
    pointer = null;
    aimX = aimY = 0;
    if (paused) redraw();
  });
  demo.addEventListener('pointerup', (e) => {
    if (drag?.id !== e.pointerId) return;
    move(e);
    if (drag.moved) render(time);
    if (e.pointerType === 'touch') {
      pointer = null;
      aimX = aimY = 0;
    }
    finish();
  });
  for (const event of ['pointercancel', 'lostpointercapture']) {
    demo.addEventListener(event, (e) => {
      if (drag?.id === e.pointerId) finish(true);
    });
  }
  window.addEventListener('blur', () => finish(true));
  document.addEventListener('keydown', (e) => {
    if (drag && e.key === 'Escape') finish(true);
  });

  // Only the hit areas block touch scrolling. Each fingertip also acts as a keyboard slider.
  for (const [i, finger] of fingers.entries()) {
    for (let j = 0; j < 4; j++) {
      const handle = document.createElement('span');
      handle.className = 'joint';
      demo.append(handle);
      finger.handles.push(handle);
      if (j !== 3) continue;
      handle.tabIndex = 0;
      handle.setAttribute('role', 'slider');
      handle.setAttribute('aria-valuemin', '0');
      handle.setAttribute('aria-valuemax', '100');
      handle.onfocus = () => {
        focus = 4 * i + 4;
        redraw();
      };
      handle.onblur = () => {
        focus = 0;
        redraw();
      };
      handle.onkeydown = (e) => {
        if (drag) return;
        const value = Number(handle.getAttribute('aria-valuenow'));
        const next = {
          ArrowRight: value + 10,
          ArrowUp: value + 10,
          ArrowLeft: value - 10,
          ArrowDown: value - 10,
          Home: 0,
          End: 100,
        }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        const fraction = clamp(next, 0, 100) / 100;
        finger.angles = finger.thumb
          ? [1.55 * fraction, 1.25 * fraction, finger.spread + 0.5 * fraction, 0.55 * fraction]
          : [1.12 * fraction, 1.68 * fraction, finger.spread * (1 - fraction), 0];
        changePose();
        redraw();
      };
    }
  }
  changePose();

  demo.querySelector('figcaption').hidden = false;
  button.onclick = () => {
    paused = !paused;
    sync();
  };
  document.addEventListener('translated', sync);
  document.addEventListener('visibilitychange', sync);
  motion.onchange = () => {
    paused = motion.matches;
    sync();
  };
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(canvas);
  new ResizeObserver(() => {
    canvas.width = canvas.height = Math.min(
      1400,
      Math.round(canvas.clientWidth * Math.max(1.5, devicePixelRatio)),
    );
    render(time);
  }).observe(canvas);
  render(0);
  sync();

  // A different pose highlights the contact points of each control.
  const poses = [
    [
      [23, 60, 34, 49, 47, 44, 52, 40],
      [24, 32, 24, 24, 27, 39, 30, 47],
      [36, 29, 37, 21, 39, 38, 40, 48],
      [48, 30, 50, 23, 51, 39, 50, 49],
      [60, 34, 63, 29, 62, 41, 60, 49],
    ],
    [
      [18, 58, 9, 43, 10, 29, 18, 20],
      [29, 39, 33, 21, 27, 14, 18, 20],
      [41, 38, 42, 23, 44, 13, 46, 4],
      [52, 41, 57, 28, 61, 19, 64, 11],
      [62, 46, 69, 37, 74, 31, 78, 24],
    ],
    [
      [21, 60, 17, 44, 23, 33, 35, 29],
      [30, 41, 26, 25, 23, 15, 21, 8],
      [41, 39, 47, 20, 40, 18, 35, 29],
      [52, 41, 56, 26, 58, 17, 59, 7],
      [62, 46, 68, 34, 72, 26, 76, 20],
    ],
    [
      [22, 60, 32, 53, 43, 49, 55, 49],
      [30, 39, 26, 24, 23, 14, 21, 7],
      [41, 37, 41, 21, 40, 12, 40, 3],
      [52, 40, 56, 26, 59, 17, 62, 10],
      [63, 45, 68, 33, 60, 39, 55, 49],
    ],
  ];
  document.querySelectorAll('.moves article').forEach((el, i) => {
    const pts = [[40, 74]];
    for (const f of poses[i]) for (let j = 0; j < 8; j += 2) pts.push(f.slice(j, j + 2));
    const paths = bones.map(
      (chain) => '<polyline points="' + chain.map((k) => pts[k].join(',')).join(' ') + '"/>',
    );
    const dots = pts.map(
      ([a, b], k) =>
        '<circle cx="' +
        a +
        '" cy="' +
        b +
        '" r="' +
        (k === 4 || (i === 0 && k % 4 === 0 && k) ? 4 : 1.65) +
        '" fill="' +
        (k === 4 ? 'white' : 'currentColor') +
        '"/>',
    );
    el.insertAdjacentHTML(
      'afterbegin',
      '<svg viewBox="0 0 84 82" aria-hidden="true">' + paths.join('') + dots.join('') + '</svg>',
    );
  });
})();
