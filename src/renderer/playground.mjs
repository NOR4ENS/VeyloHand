import { clamp } from '../shared/handMath.mjs';
import { createCamera, canvasPixel } from './poseCamera.mjs';
import { CubeScene, MAX_CUBES } from './cubeScene.mjs';

// The playground has no handle to the tracking bridge or saved settings.
export function initPlayground({ document, canvas, write, redraw }) {
  const el = id => document.getElementById(id);
  const tools = el('sceneTools'), select = el('sceneView'), scenario = el('sceneScenario');
  const togglePause = el('scenePause'), step = el('sceneStep'), slow = el('sceneSlow');
  const add = el('addCube'), clear = el('clearCubes'), hint = el('sceneHint');
  const scene = new CubeScene();
  let active = false, canGrab = false, drag = null, view = 'back';
  let paused = false, slowMotion = false;
  let camera = createCamera(view);
  const win = document.defaultView;
  let frame = null, lastStep = 0, lastPaint = -Infinity;
  function painted() { lastPaint = performance.now(); }

  // The camera stream can be off or stalled. Only run while something is
  // moving and share the 30 fps preview budget with ordinary tracking paints.
  function animate() {
    if (frame !== null || !win || !active || paused || document.hidden || !scene.moving) return;
    lastStep = performance.now();
    frame = win.requestAnimationFrame(tick);
  }
  function tick() {
    frame = null;
    if (!active || paused || document.hidden || !scene.cubes.length) return;
    const now = performance.now();
    if (scene.moving) {
      scene.step((now - lastStep) / 1000 * (slowMotion ? 0.25 : 1));
      lastStep = now;
    }
    // A held cube can wake and settle on every detector frame. Defer its
    // final paint too, unless the regular tracking preview already drew it.
    if (lastPaint < lastStep && now - lastPaint >= 32) {
      redraw();
      painted();
    }
    if (scene.moving || lastPaint < lastStep) frame = win.requestAnimationFrame(tick);
  }
  function cancelFrame() {
    if (frame !== null) win.cancelAnimationFrame(frame);
    frame = null;
  }
  document.addEventListener?.('visibilitychange', () => document.hidden ? cancelFrame() : animate());

  function refresh() {
    const count = scene.cubes.length;
    tools.hidden = !active;
    add.disabled = count >= MAX_CUBES;
    clear.disabled = count === 0;
    if (togglePause) write(togglePause, paused ? 'sceneResume' : 'scenePause');
    if (step) step.disabled = !paused || !scene.moving;
    canvas.classList.toggle('scene-active', active);
    canvas.classList.toggle('has-cubes', active && count > 0);
    const help = count === 0 ? 'orbitHelp' : canGrab ? 'grabHelp' : 'mouseHelp';
    write(hint, paused ? 'scenePausedHint' : add.disabled ? 'cubeLimit' : help);
  }
  function endDrag(throwing = false) {
    canvas.style.cursor = '';
    if (!drag) return;
    const { id } = drag;
    drag = null;
    scene.endDrag(throwing);
    animate();
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }
  function release() {
    endDrag();
    scene.releaseAll();
    animate();
  }
  function sync(enabled, gestures) {
    if (!enabled || (canGrab && !gestures)) release();
    active = enabled;
    canGrab = gestures;
    if (!active) cancelFrame();
    else animate();
    refresh();
  }
  function setView(next) {
    camera = createCamera(next);
    view = next;
    select.value = typeof view === 'string' ? view : 'orbit';
    redraw();
  }
  function setDefaultView(next) {
    endDrag();
    setView(next);
  }
  select.addEventListener('change', () => setDefaultView(select.value));
  function loadScenario(name) {
    endDrag();
    cancelFrame();
    const selected = scene.loadScenario(name);
    if (scenario) scenario.value = selected;
    refresh();
    redraw();
    animate();
    return selected;
  }
  scenario?.addEventListener('change', () => loadScenario(scenario.value));
  el('sceneRestart')?.addEventListener('click', () => loadScenario(scenario.value));
  togglePause?.addEventListener('click', () => {
    paused = !paused;
    if (paused) {
      cancelFrame();
      endDrag();
      scene.pause();
    } else animate();
    refresh();
    redraw();
  });
  step?.addEventListener('click', () => {
    if (!active || !paused || !scene.moving) return;
    scene.step(1 / 30);
    refresh();
    redraw();
  });
  slow?.addEventListener('click', () => {
    slowMotion = !slowMotion;
    slow.setAttribute('aria-pressed', String(slowMotion));
  });
  add.addEventListener('click', () => {
    if (active && scene.spawn()) { refresh(); redraw(); animate(); }
  });
  clear.addEventListener('click', () => {
    endDrag();
    scene.clear();
    cancelFrame();
    refresh();
    redraw();
  });

  const inside = ([x, y]) => x >= 0 && x <= canvas.width && y >= 0 && y <= canvas.height;
  canvas.addEventListener('contextmenu', event => {
    if (active && scene.cubes.length) event.preventDefault();
  });
  canvas.addEventListener('pointerdown', event => {
    const rotate = event.button === 2;
    if (!active || drag || (!rotate && event.button !== 0)) return;
    const pixel = canvasPixel(canvas, event);
    if (!inside(pixel)) return;
    const cube = !paused && camera.pick(pixel, scene.cubes);
    if (rotate && !cube) return;
    if (cube && !scene.beginDrag(cube)) return;
    const origin = cube ? camera.project(cube.center) : pixel;
    // Keep one drag plane. Clamping a cube at the bounds must not move the
    // plane on the next pointer event, or a stationary pointer changes depth.
    drag = { id: event.pointerId, cube, rotate, start: pixel, yaw: camera.yaw, pitch: camera.pitch,
      mirror: camera.mirror,
      depth: cube && camera.depth(cube.center),
      offset: origin.map((v, i) => v - pixel[i]) };
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
    event.preventDefault();
    if (cube) redraw();
  });
  canvas.addEventListener('pointermove', event => {
    if (!active) return;
    const pixel = canvasPixel(canvas, event);
    if (!drag) {
      const cube = !paused && inside(pixel) && camera.pick(pixel, scene.cubes);
      canvas.style.cursor = cube ? (cube.heldBy ? 'not-allowed' : 'move') : '';
      return;
    }
    if (event.pointerId !== drag.id) return;
    if (drag.rotate) {
      // The screen basis is reflected in Mirror view, so reverse the axial
      // vector there to keep the near face moving with the pointer.
      const [dx, dy] = pixel.map((n, i) => (n - drag.start[i]) * (camera.mirror ? -0.012 : 0.012));
      drag.start = pixel;
      scene.rotateDrag(camera.toward.map((n, i) => event.shiftKey ? -dx * n
        : dx * camera.up[i] + dy * camera.right[i]));
      animate();
      redraw();
    } else if (drag.cube) {
      const target = pixel.map((n, i) => n + drag.offset[i]);
      scene.moveDrag(camera.unproject(target, drag.depth));
      animate();
      redraw();
    } else {
      const [x, y] = drag.start;
      setView({ mirror: drag.mirror, yaw: drag.yaw - (drag.mirror ? -1 : 1) * (pixel[0] - x) * 0.005,
        pitch: clamp(drag.pitch + (pixel[1] - y) * 0.004, 0, Math.PI / 2) });
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, event => {
      if (drag?.id !== event.pointerId) return;
      endDrag(type === 'pointerup' && !drag.rotate);
      redraw();
    });
  }
  canvas.addEventListener('wheel', event => {
    if (!active || paused || event.deltaY === 0 || (drag && !drag.cube)) return;
    const pixel = canvasPixel(canvas, event);
    const cube = drag?.cube || (inside(pixel) && camera.pick(pixel, scene.cubes));
    if (!cube || (!drag && !scene.beginDrag(cube))) return;
    event.preventDefault();
    const step = event.deltaMode === 0 ? clamp(event.deltaY / 100, -2, 2) : Math.sign(event.deltaY);
    const d = camera.depth(cube.center) + step * 0.045;
    scene.moveDrag(camera.unproject(camera.project(cube.center), d));
    if (drag) drag.depth = camera.depth(cube.center);
    else scene.endDrag();
    animate();
    redraw();
  }, { passive: false });

  function update(hands, attached) {
    if (!active || paused || !scene.cubes.length || !canGrab) return;
    const base = attached ? -0.18 : 1.15;
    scene.update(hands.map(({ hand, smoothPos: [x, y, z], heldPose, reacquiring }) => ({
      label: hand.label, center: [x, y - base, z], quat: hand.lastQuat, heldPose, reacquiring,
      closed: hand.gripClicked, closing: hand.gripOnFrames > 0,
    })));
    animate();
  }
  function releaseHand(label) {
    scene.releaseHand(label);
    animate();
  }
  return { sync, update, release, releaseHand, painted, setDefaultView, loadScenario,
    get view() { return view; }, get cubes() { return scene.cubes; } };
}
