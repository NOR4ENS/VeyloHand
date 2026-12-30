(() => {
  const canvas = document.querySelector('.demo canvas');
  const c = canvas.getContext('2d');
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
  function pose(t) {
    const points = [
      [2, 192, 0],
      [-76, 135, 15],
      [-122, 88, 32],
      [-167, 42, 42],
      [-198, -5, 49],
    ];
    const fingers = [
      [-73, -19, 6, -0.26, 86, 56, 45],
      [-20, -35, 0, -0.02, 98, 65, 49],
      [34, -26, -5, 0.19, 90, 58, 46],
      [84, 1, 3, 0.47, 68, 42, 39],
    ];
    for (const [i, [px, py, pz, spread, ...lengths]] of fingers.entries()) {
      let p = [px, py, pz];
      points.push(p);
      const a = spread + 0.038 * sin(t * 1.4 + i * 0.84);
      for (const [j, length] of lengths.entries()) {
        const curl = (0.17 + 0.14 * sin(t * 1.8 + i * 0.73)) * (j + 1) - 0.16;
        p = [
          p[0] + length * sin(a) * cos(curl),
          p[1] - length * cos(a) * cos(curl),
          p[2] + length * sin(curl),
        ];
        points.push(p);
      }
    }
    for (let i = 2; i <= 4; i++) points[i][2] += (i - 1) * 6 * sin(t);
    return points;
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
    circle(300, 300, 228, '#62e2d124');
    circle(300, 300, 172, '#62e2d117');
    for (let i = 0; i < 120; i++) {
      const a = (i * tau) / 120 + t * 0.03,
        len = i % 5 ? 4 : 10;
      stroke(
        [234, 234 + len].map((r) => [300 + r * cos(a), 300 + r * sin(a)]),
        i % 5 ? '#7fffe02a' : '#7fffe067',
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
          '#70ccbf80',
          1.4,
        );
        for (let k = 1; k < 4; k++) circle(a, b - dy * (k * 9 + 26), 1, '#7fffe06b', true);
      }
    const hand = pose(t),
      nodes = hand.map(project);
    // Draw the translucent sections of a tapered hand and their longitudinal seams.
    c.globalCompositeOperation = 'lighter';
    function skin(path, segments) {
      const rails = Array.from({ length: segments }, () => []);
      for (let i = 1; i < path.length; i++) {
        const start = path[i - 1],
          end = path[i];
        const steps = Math.max(1, Math.ceil(Math.hypot(end[0] - start[0], end[1] - start[1]) / 5));
        for (let s = 0; s < steps; s++) {
          const [cx, cy, cz, rx, rz, tilt, alpha = 1] = start.map((v, j) => mix(v, end[j], s / steps));
          const ring = [];
          for (let j = 0; j < segments; j++) {
            const angle = (j * tau) / segments,
              u = rx * cos(angle);
            const p = project([cx + u * cos(tilt), cy + u * sin(tilt), cz + rz * sin(angle)]);
            ring.push(p);
            rails[j].push(p);
            if (j % 2 === 0) {
              c.fillStyle = 'rgba(92,255,228,' + 0.45 * alpha + ')';
              c.fillRect(p[0] - 0.65, p[1] - 0.65, 1.3, 1.3);
            }
          }
          stroke(ring, 'rgba(22,180,167,' + 0.3 * alpha + ')', 0.85, true);
        }
      }
      for (let i = 0; i < segments; i++)
        stroke(rails[i], i % 4 ? '#19baa329' : '#48f5d960', i % 4 ? 0.65 : 1);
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
      const tilt = Math.atan2(q[0] - p[0], p[1] - q[1]);
      const radius = [24, 21, 21.5, 20, 17][i];
      const part = (a, b, f, size) => [
        ...a.map((v, j) => mix(v, b[j], f)),
        radius * size,
        radius * 0.91 * size,
        tilt,
        1,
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
      stroke(line, '#1cc7b523', 8);
      stroke(line, '#6cffe9b5', 2.2);
      stroke(line, '#ccfff9', 0.7);
    }
    for (const [i, [a, b]] of nodes.entries()) {
      const tip = i > 0 && !(i % 4);
      const radius = tip ? 6 : 4.5;
      const light = c.createRadialGradient(a, b, 0, a, b, 26);
      light.addColorStop(0, '#52ffe9c0');
      light.addColorStop(0.3, '#31f5d352');
      light.addColorStop(1, '#26ffcd00');
      circle(a, b, 26, light, true);
      circle(a, b, radius, '#befff6', true);
      circle(a, b, radius + 3, '#6bffe6ad', false, 1.1);
      if (tip) circle(a, b, 14 + 2 * sin(t * 2 + i), '#63ffe15c');
    }
    c.globalCompositeOperation = 'source-over';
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
  canvas.onpointermove = (e) => {
    aimX = e.offsetX / canvas.clientWidth - 0.5;
    aimY = e.offsetY / canvas.clientHeight - 0.5;
  };
  canvas.onpointerleave = () => {
    aimX = aimY = 0;
  };
  button.hidden = false;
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
