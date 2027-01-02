import { openDetector, openWorkerDetector } from './detector.mjs';
import { drawPoseView } from './poseView.mjs';
import { createTrackers, holdingOffscreen, markMissing, trackHands } from '../shared/trackingFrame.mjs';
import { calibratedCenter, defaultCenter } from '../shared/cameraPose.mjs';

export function videoTime(seconds) {
  const ticks = Math.max(0, Math.round(seconds * 100));
  const pad = n => String(n).padStart(2, '0');
  return Math.floor(ticks / 6000) + ':' + pad(Math.floor(ticks / 100) % 60) + '.' + pad(ticks % 100);
}

// A clip owns its filters and a copy of the live preferences. No IPC or
// global input, even when the file contains a pinch or a system gesture.
export class ReplayTracking {
  constructor(settings, attachToHmd) {
    this.original = { ...settings };
    this.attachToHmd = attachToHmd;
    this.restore();
  }

  restore() {
    this.settings = { ...this.original };
    this.reset();
  }

  adjust(key, value) {
    const s = this.settings;
    if (s[key] === value) return;
    if (key === 'cameraOnHmd') {
      s.mirrorFrame = !value;
      s.invertDepth = false;
    }
    if (key === 'swapHands') [s.spanLeft, s.spanRight] = [s.spanRight, s.spanLeft];
    s[key] = value;
    if (key === 'cameraOnHmd' || key === 'sourceMirrored' || key === 'lensMode') {
      Object.assign(s, defaultCenter(s.lensMode));
    }
    this.reset();
  }

  reset() {
    this.trackers = createTrackers();
    for (const hand of Object.values(this.trackers)) {
      hand.applySmoothPreset(this.settings.smoothLevel, this.settings.controlMode);
    }
    this.time = null;
    this.hands = [];
  }

  process(result, time, aspect) {
    if (this.time !== null && (time <= this.time || time - this.time > 0.35)) this.reset();
    this.time = time;
    this.hands = trackHands(result, this.trackers, this.settings, time, aspect, this.attachToHmd);
    for (const hand of Object.values(this.trackers)) {
      if (!hand.missing && !this.hands.some(item => item.hand === hand)) markMissing(hand);
    }
    return this.hands;
  }

  // Only the virtual view gets a frozen hand. The video overlay and center
  // calculation still use actual detections from this frame.
  get poses() {
    return [...this.hands.map(({ hand }) => hand), ...Object.values(this.trackers).filter(holdingOffscreen)];
  }

  center() {
    if (!this.hands.length) return false;
    const samples = this.hands.map(({ hand }) =>
      calibratedCenter(hand, this.time, this.settings['span' + hand.label]));
    const mean = i => samples.reduce((sum, p) => sum + p[i], 0) / samples.length;
    Object.assign(this.settings, { centerCamX: mean(0), centerCamY: mean(1), refDistM: mean(2) });
    this.reset();
    return true;
  }
}

export function initReplay({ document, t, write, begin, drawHandOverlay }) {
  const el = id => document.getElementById(id);
  const fileInput = el('videoFile'), dialog = el('replayDialog'), open = el('btnOpenVideo');
  const play = el('replayPlay'), seek = el('replaySeek'), speed = el('replaySpeed');
  const back = el('replayBack'), forward = el('replayForward');
  const center = el('replayCenter'), status = el('replayStatus'), clock = el('replayClock');
  const source = el('replayCamera'), pose = el('replayPose'), view = el('clipView');
  const readouts = [['Left', el('clipLeftHand')], ['Right', el('clipRightHand')]];
  const mount = el('clipMount'), lens = el('clipLens'), mode = el('clipMode');
  const mirrored = el('clipMirrored'), swap = el('clipSwap'), restore = el('clipReset');
  const rolls = { rollLeft: el('clipRollLeft'), rollRight: el('clipRollRight') };
  const style = el('clipHandStyle'), invertDepth = el('clipInvertDepth');
  const invertWrist = el('clipInvertWrist');
  const options = [view, style, mount, lens, mode, mirrored, invertDepth, invertWrist, swap, restore, ...Object.values(rolls)];
  const sourceCtx = source.getContext('2d', { alpha: false });
  const poseCtx = pose.getContext('2d', { alpha: false });

  function updateReadouts(tracking) {
    for (const [side, marker] of readouts) {
      const visible = !!tracking?.hands.some(({ hand }) => hand.label === side);
      const held = !!tracking && holdingOffscreen(tracking.trackers[side]);
      marker.classList.toggle('is-visible', visible);
      marker.classList.toggle('is-held', held);
      write(marker, held ? (side === 'Left' ? 'leftHeld' : 'rightHeld') : (side === 'Left' ? 'leftHand' : 'rightHand'));
      marker.title = t(held ? 'clipHeld' : visible ? 'handTracked' : 'handNotTracked');
    }
  }

  open.onclick = () => fileInput.click();
  el('replayClose').onclick = () => dialog.close();
  fileInput.onchange = () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file || open.disabled || dialog.open) return;
    const { settings, attachToHmd, colors } = begin();
    const tracking = new ReplayTracking(settings, attachToHmd);
    view.value = settings.cameraOnHmd ? 'back' : 'mirror';
    for (const [side, marker] of readouts) {
      marker.style.setProperty('--marker', side === 'Left' ? colors.leftHand : colors.rightHand);
    }
    updateReadouts();
    const loading = new AbortController();
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    const url = URL.createObjectURL(file);
    const input = new OffscreenCanvas(640, 360);
    const inputCtx = input.getContext('2d', { alpha: false });
    // Keep the exact video pixels for the matching inference, including when
    // the worker takes longer than a video frame or the user pauses.
    let snapshot = new OffscreenCanvas(640, 360);
    let displayed = new OffscreenCanvas(640, 360);
    let detector, last, frameId, deadline;
    let busy = false, pendingFrame = null, generation = 0, closed = false;
    let realigning = false, discardedFrame = false;
    let timestamp = 0;
    for (const [key, select] of Object.entries(rolls)) {
      const degrees = new Set([-90, 0, 90, 180, settings[key] ?? 0]);
      select.replaceChildren(...[...degrees].sort((a, b) => a - b).map(value => {
        const option = document.createElement('option');
        option.value = String(value);
        option.textContent = (value > 0 ? '+' : '') + value + '°';
        return option;
      }));
    }
    function syncOptions(disabled) {
      const s = tracking.settings;
      mount.value = s.cameraOnHmd ? 'hmd' : 'desk';
      lens.value = s.lensMode;
      mode.value = s.controlMode;
      mirrored.checked = !!s.sourceMirrored;
      invertDepth.checked = !!s.invertDepth;
      invertWrist.checked = s.invertWrist !== false;
      style.value = s.handStyle ?? 'realistic';
      style.hidden = s.controlMode !== 'hands';
      swap.checked = !!s.swapHands;
      for (const control of options) control.disabled = disabled;
      for (const [key, select] of Object.entries(rolls)) {
        select.value = String(s[key] ?? 0);
        select.disabled = disabled || s.controlMode !== 'hands';
      }
    }
    function setControls(disabled) {
      play.disabled = seek.disabled = speed.disabled = back.disabled = forward.disabled = disabled;
      syncOptions(disabled);
      if (disabled) center.disabled = true;
    }
    setControls(true);
    seek.max = '1';
    seek.value = '0';
    speed.value = '1';
    clock.textContent = videoTime(0) + ' / ' + videoTime(0);
    status.classList.remove('error');
    write(status, 'aiLoading');
    write(play, 'playVideo');
    dialog.showModal();

    function invalidateFrame() {
      generation++;
      pendingFrame = null;
      if (frameId != null) video.cancelVideoFrameCallback(frameId);
      frameId = null;
    }
    function cleanup() {
      if (closed) return;
      closed = true;
      dialog.onbeforetoggle = null;
      loading.abort();
      clearTimeout(deadline);
      invalidateFrame();
      video.onpause = video.onplay = video.onended = video.onseeked = video.onerror = video.onloadeddata = null;
      play.onclick = seek.oninput = speed.onchange = center.onclick = null;
      back.onclick = forward.onclick = null;
      for (const control of options) control.onchange = null;
      restore.onclick = dialog.onkeydown = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      detector?.close();
      last = null;
      sourceCtx.clearRect(0, 0, source.width, source.height);
      poseCtx.clearRect(0, 0, pose.width, pose.height);
      updateReadouts();
      setControls(true);
    }
    // A queued 'close' event can arrive after the next file is already open.
    // Dispose synchronously on both Esc and the close button.
    dialog.onbeforetoggle = event => {
      if (event.newState === 'closed') cleanup();
    };
    function fail(error) {
      if (closed) return;
      cleanup();
      status.classList.add('error');
      write(status, error ? 'replayDetectorError' : 'replayError', { error });
    }

    // Change the angle without rerunning the tracker or advancing the video.
    function paintPose() {
      drawPoseView(poseCtx, tracking.poses, tracking.settings.controlMode,
        attachToHmd, colors, t, view.value, [], style.value);
    }
    style.onchange = () => {
      if (!last || closed || style.disabled) return;
      tracking.settings.handStyle = style.value;
      paintPose();
    };
    view.onchange = () => {
      if (last && !closed && !view.disabled) paintPose();
    };

    function paint() {
      const s = tracking.settings;
      const hands = tracking.process(last.result, last.time, input.height / input.width);
      sourceCtx.save();
      if (Boolean(s.mirrorFrame) !== Boolean(s.sourceMirrored)) {
        sourceCtx.translate(source.width, 0);
        sourceCtx.scale(-1, 1);
      }
      sourceCtx.drawImage(displayed, 0, 0, source.width, source.height);
      sourceCtx.restore();
      for (const { hand, imgPts, gestures } of hands) {
        drawHandOverlay(sourceCtx, imgPts, hand, hand.lastCurls,
          gestures.palmConfident, source.width, source.height, s);
      }
      paintPose();
      updateReadouts(tracking);
      center.disabled = !hands.length;
      seek.value = String(last.time);
      clock.textContent = videoTime(last.time) + ' / ' + videoTime(video.duration);
      seek.setAttribute('aria-valuetext', clock.textContent);
    }

    async function frame(time, reusePixels = false) {
      if (closed || (!reusePixels && (video.seeking || video.readyState < 2))) return;
      if (busy) {
        pendingFrame = { time, reusePixels };
        return;
      }
      busy = true;
      const current = generation;
      try {
        if (!reusePixels) {
          snapshot.getContext('2d', { alpha: false }).drawImage(video, 0, 0, snapshot.width, snapshot.height);
        }
        // Keep the raw pixels even when correcting a mirrored input. A paused
        // comparison must not decode or analyze a different frame.
        const pixels = reusePixels ? displayed : snapshot;
        // The decoder can seek backwards. MediaPipe timestamps must never do so.
        const detect = () => {
          inputCtx.save();
          if (tracking.settings.sourceMirrored) {
            inputCtx.translate(input.width, 0);
            inputCtx.scale(-1, 1);
          }
          inputCtx.drawImage(pixels, 0, 0, input.width, input.height);
          inputCtx.restore();
          timestamp = Math.max(timestamp + 2, performance.now());
          const discontinuity = discardedFrame || reusePixels || !last || time <= last.time || time - last.time > 0.35;
          discardedFrame = false;
          return detector.detect(input, timestamp, discontinuity);
        };
        let result;
        try {
          result = await detect();
        } catch (error) {
          // As in live tracking, a worker can fail on its first inference.
          if (closed || last || !detector.closed) throw error;
          detector = await openDetector();
          if (closed) return detector.close();
          result = await detect();
        }
        if (closed) return;
        if (current !== generation || (!reusePixels && video.seeking)) {
          // Pause can discard a result while the model still remembers a
          // future frame. Resume from the visible pose, not those regions.
          discardedFrame = true;
          return;
        }
        if (!reusePixels) [displayed, snapshot] = [snapshot, displayed];
        if (!last) syncOptions(false);
        last = { result, time };
        paint();
        if (reusePixels) setControls(false);
      } catch (error) {
        fail(error);
      } finally {
        busy = false;
        if (pendingFrame && !closed) {
          const next = pendingFrame;
          pendingFrame = null;
          frame(next.time, next.reusePixels);
        }
      }
    }

    function schedule() {
      if (closed || video.paused || video.seeking || frameId != null) return;
      frameId = video.requestVideoFrameCallback((_, metadata) => {
        frameId = null;
        // Do not combine an old timestamp with pixels decoded later.
        if (!busy && !video.paused && metadata.mediaTime !== last?.time) frame(metadata.mediaTime);
        schedule();
      });
    }
    function start() {
      video.play().catch(error => {
        if (!closed && error.name !== 'AbortError') fail();
      });
    }
    function pause() {
      video.pause();
      // A seek has no displayed result yet. Keep its in-flight inference.
      if (!last) return;
      invalidateFrame();
      // Freeze exactly what was on screen when Pause was pressed. The decoder
      // may have advanced while the worker was still processing the next pose.
      if (Math.abs(video.currentTime - last.time) > 0.04) {
        realigning = true;
        video.currentTime = last.time;
      }
    }
    play.onclick = () => video.paused ? start() : pause();
    video.onplay = () => { write(play, 'pauseVideo'); schedule(); };
    video.onpause = () => write(play, 'playVideo');
    video.onended = () => {
      invalidateFrame();
      frame(video.duration);
      write(play, 'repeatVideo');
    };
    video.onseeked = () => {
      if (realigning) {
        realigning = false;
      } else {
        tracking.reset();
        frame(video.currentTime);
      }
      if (video.paused) write(play, video.ended ? 'repeatVideo' : 'playVideo');
      schedule();
    };
    function seekTo(seconds) {
      invalidateFrame();
      realigning = false;
      last = null;
      syncOptions(true);
      center.disabled = true;
      video.currentTime = Math.max(0, Math.min(video.duration, seconds));
      seek.value = String(video.currentTime);
    }
    seek.oninput = () => seekTo(Number(seek.value));
    function step(delta) {
      video.pause();
      seekTo((last?.time ?? video.currentTime) + delta);
    }
    back.onclick = () => step(-0.1);
    forward.onclick = () => step(0.1);
    dialog.onkeydown = event => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
          play.disabled || event.target.tagName === 'SELECT' || event.target.tagName === 'INPUT') return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        step(event.key === 'ArrowLeft' ? -0.1 : 0.1);
      }
    };
    speed.onchange = () => { video.playbackRate = Number(speed.value); };
    function adjust(key, value) {
      if (!last || closed) return;
      const wasMirrored = !!tracking.settings.sourceMirrored;
      if (key) {
        tracking.adjust(key, value);
        if (['cameraOnHmd', 'sourceMirrored', 'lensMode'].includes(key)) write(status, 'clipRecenter');
      } else {
        tracking.restore();
        view.value = settings.cameraOnHmd ? 'back' : 'mirror';
        write(status, 'replayHint');
      }
      if (wasMirrored !== !!tracking.settings.sourceMirrored) {
        pause();
        setControls(true);
        frame(last.time, true);
      } else {
        syncOptions(false);
        paint();
      }
    }
    mount.onchange = () => {
      const mounted = mount.value === 'hmd';
      if (view.value === (mounted ? 'mirror' : 'back')) view.value = mounted ? 'back' : 'mirror';
      adjust('cameraOnHmd', mounted);
    };
    invertDepth.onchange = () => adjust('invertDepth', invertDepth.checked);
    invertWrist.onchange = () => adjust('invertWrist', invertWrist.checked);
    lens.onchange = () => adjust('lensMode', lens.value);
    mode.onchange = () => adjust('controlMode', mode.value);
    mirrored.onchange = () => adjust('sourceMirrored', mirrored.checked);
    swap.onchange = () => adjust('swapHands', swap.checked);
    restore.onclick = () => adjust();
    for (const [key, select] of Object.entries(rolls)) {
      select.onchange = () => adjust(key, Number(select.value));
    }
    center.onclick = () => {
      if (last && tracking.center()) {
        paint();
        write(status, 'replayCentered');
      }
    };
    video.onerror = () => fail();
    deadline = setTimeout(() => fail(), 12000);
    video.onloadeddata = async () => {
      clearTimeout(deadline);
      const { videoWidth: w, videoHeight: h, duration } = video;
      if (!w || !h || !Number.isFinite(duration) || duration <= 0) return fail();
      const scale = Math.min(1, 640 / w, 1280 / h);
      source.width = input.width = snapshot.width = displayed.width = Math.max(1, Math.round(w * scale));
      source.height = input.height = snapshot.height = displayed.height = Math.max(1, Math.round(h * scale));
      try {
        try {
          detector = await openWorkerDetector(loading.signal);
        } catch {
          if (closed) return;
          detector = await openDetector();
        }
        if (closed) return detector.close();
        seek.max = String(duration);
        // First inference can take several seconds while shaders compile.
        // Do not let the video play past the part the user wanted to inspect.
        await frame(0);
        if (closed) return;
        setControls(false);
        play.focus({ preventScroll: true });
        write(status, 'replayHint');
        start();
      } catch (error) {
        fail(error);
      }
    };
    video.src = url;
  };
}
