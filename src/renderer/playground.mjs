import { clamp } from '../shared/handMath.mjs';
import { createCamera, canvasPixel } from './poseCamera.mjs';
import { CubeScene, MAX_CUBES } from './cubeScene.mjs';

// The playground has no handle to the tracking bridge or saved settings.
export function initPlayground({ document, canvas, write, redraw }) {
  const el = id => document.getElementById(id);
  const tools = el('sceneTools'), select = el('sceneView');
  const add = el('addCube'), clear = el('clearCubes'), hint = el('sceneHint');
  const scene = new CubeScene();
  let active = false, canGrab = false, drag = null, view = 'back';
  let camera = createCamera(view);

  function refresh() {
    const count = scene.cubes.length;
    tools.hidden = !active;
    add.disabled = count >= MAX_CUBES;
    clear.disabled = count === 0;
    canvas.classList.toggle('scene-active', active);
    canvas.classList.toggle('has-cubes', active && count > 0);
    const help = count === 0 ? 'orbitHelp' : canGrab ? 'grabHelp' : 'mouseHelp';
    write(hint, help);
    if (add.disabled) write(hint, 'cubeLimit');
  }
  function endDrag() {
    canvas.style.cursor = '';
    if (!drag) return;
    const { id } = drag;
    drag = null;
    scene.endDrag();
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }
  function release() {
    endDrag();
    scene.releaseAll();
  }
  function sync(enabled, gestures) {
    if (!enabled || (canGrab && !gestures)) release();
    active = enabled;
    canGrab = gestures;
    refresh();
  }
  function setView(next) {
    camera = createCamera(next);
    view = next;
    select.value = typeof view === 'string' ? view : 'orbit';
    redraw();
  }
  select.addEventListener('change', () => {
    endDrag();
    setView(select.value);
  });
  add.addEventListener('click', () => {
    if (active && scene.spawn()) { refresh(); redraw(); }
  });
  clear.addEventListener('click', () => {
    endDrag();
    scene.clear();
    refresh();
    redraw();
  });

  const inside = ([x, y]) => x >= 0 && x <= canvas.width && y >= 0 && y <= canvas.height;
  canvas.addEventListener('pointerdown', event => {
    if (!active || drag || event.button !== 0) return;
    const pixel = canvasPixel(canvas, event);
    if (!inside(pixel)) return;
    const cube = camera.pick(pixel, scene.cubes);
    if (cube && !scene.beginDrag(cube)) return;
    const origin = cube ? camera.project(cube.center) : pixel;
    // Keep one drag plane. Clamping a cube at the bounds must not move the
    // plane on the next pointer event, or a stationary pointer changes depth.
    drag = { id: event.pointerId, cube, start: pixel, yaw: camera.yaw, pitch: camera.pitch,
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
      const cube = inside(pixel) && camera.pick(pixel, scene.cubes);
      canvas.style.cursor = cube ? (cube.heldBy ? 'not-allowed' : 'move') : '';
      return;
    }
    if (event.pointerId !== drag.id) return;
    if (drag.cube) {
      const target = pixel.map((n, i) => n + drag.offset[i]);
      scene.moveDrag(camera.unproject(target, drag.depth));
      redraw();
    } else {
      const [x, y] = drag.start;
      setView({ yaw: drag.yaw - (pixel[0] - x) * 0.005,
        pitch: clamp(drag.pitch + (pixel[1] - y) * 0.004, 0, Math.PI / 2) });
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, event => {
      if (drag?.id !== event.pointerId) return;
      endDrag();
      redraw();
    });
  }
  canvas.addEventListener('wheel', event => {
    if (!active || event.deltaY === 0 || (drag && !drag.cube)) return;
    const pixel = canvasPixel(canvas, event);
    const cube = drag?.cube || (inside(pixel) && camera.pick(pixel, scene.cubes));
    if (!cube || (!drag && !scene.beginDrag(cube))) return;
    event.preventDefault();
    const step = event.deltaMode === 0 ? clamp(event.deltaY / 100, -2, 2) : Math.sign(event.deltaY);
    const d = camera.depth(cube.center) - step * 0.045;
    scene.moveDrag(camera.unproject(camera.project(cube.center), d));
    if (drag) drag.depth = camera.depth(cube.center);
    else scene.endDrag();
    redraw();
  }, { passive: false });

  function update(hands, attached) {
    if (!active || !scene.cubes.length || !canGrab) return;
    const base = attached ? -0.18 : 1.15;
    scene.update(hands.map(({ hand, smoothPos: [x, y, z] }) => ({
      label: hand.label, center: [x, y - base, z],
      closed: hand.gripClicked, closing: hand.gripOnFrames > 0,
    })));
  }
  return { sync, update, release, get view() { return view; }, get cubes() { return scene.cubes; } };
}
