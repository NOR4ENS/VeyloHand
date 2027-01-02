// Both the worker and the compatibility path use exactly the same model and options.
export async function openDetector() {
  const { FilesetResolver, HandLandmarker } = await import('/mediapipe/vision_bundle.mjs');
  // Module workers require the ESM loader, the renderer uses the classic script.
  const vision = await FilesetResolver.forVisionTasks('/wasm', typeof document === 'undefined');
  return createDetector(delegate => HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate },
    runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.50,
    minHandPresenceConfidence: 0.45, minTrackingConfidence: 0.45,
  }));
}

function singleHandScore(result) {
  if (result?.landmarks?.length !== 1) return undefined;
  return (result.handedness || result.handednesses)?.[0]?.[0]?.score;
}

// Some GPU backends initialize successfully but fail on the first inference
// or after losing the graphics context. Retry the same image once on CPU.
export async function createDetector(createModel) {
  let model, delegate = 'GPU', closed = false;
  let blank, previousTime = null, hasHands = false;
  function dispose() {
    const previous = model;
    model = null;
    blank = previousTime = null;
    hasHands = false;
    try { previous?.close(); } catch (error) { console.warn(error); }
  }
  async function useCPU() {
    dispose();
    delegate = 'CPU';
    model = await createModel(delegate);
    if (closed) {
      dispose();
      throw new Error('detectStopped');
    }
  }
  try {
    model = await createModel(delegate);
  } catch {
    await useCPU();
  }
  return {
    get delegate() { return delegate; },
    get closed() { return closed; },
    close() { closed = true; dispose(); },
    async detect(image, time, discontinuity = false) {
      if (closed) throw new Error('detectStopped');
      function run() {
        const flush = discontinuity && hasHands;
        // Reserve distinct timestamps for a flush and for an optional
        // second look, even when seeking or decoding frames in quick succession.
        let stamp = previousTime === null ? time : Math.max(time, previousTime + (flush ? 2 : 1));
        // VIDEO mode reuses hand regions from the previous image. After a
        // seek, reflection or camera switch, flush those regions with a blank
        // frame before measuring the new image. Never expose it to the UI.
        if (flush) {
          if (!blank || blank.width !== image.width || blank.height !== image.height) {
            blank = new OffscreenCanvas(image.width, image.height);
            blank.getContext('2d', { alpha: false }).fillRect(0, 0, image.width, image.height);
          }
          model.detectForVideo(blank, (previousTime + stamp) / 2);
        }
        let result = model.detectForVideo(image, stamp);
        if (!Array.isArray(result?.landmarks)) throw new Error('noResult');
        // A weak first label can lock the wrong controller onto the hand.
        // Refit its new region once on the same image, before assignment.
        // Use only a stronger label at the same knuckle, retaining the
        // original geometry. Continuous tracks need just one inference.
        if ((!hasHands || discontinuity) && singleHandScore(result) < 0.8) {
          const retry = model.detectForVideo(image, ++stamp);
          const a = result.landmarks[0][9], b = retry?.landmarks?.[0]?.[9];
          if (singleHandScore(retry) >= 0.85 && a && b && Math.hypot(a.x - b.x, a.y - b.y) < 0.08) {
            const handedness = retry.handedness || retry.handednesses;
            result = { ...result, handedness, handednesses: handedness };
          }
        }
        previousTime = stamp;
        hasHands = result.landmarks.length > 0;
        return result;
      }
      try {
        return run();
      } catch (error) {
        if (delegate === 'CPU') throw error;
        await useCPU();
        return run();
      }
    },
  };
}

// One in-flight request. The capture loop discards frames while detection is busy.
export async function openWorkerDetector(signal) {
  signal?.throwIfAborted();
  const worker = new Worker('/renderer/visionWorker.mjs', { type: 'module' });
  let pending = null;
  let failed = null;
  let delegate;
  function finish(error, value) {
    if (failed) return;
    if (error) {
      failed = error;
      worker.terminate();
    }
    if (!pending) return;
    clearTimeout(pending.timer);
    const { resolve, reject } = pending;
    pending = null;
    if (error) reject(error);
    else resolve(value);
  }
  function request(message, timeout) {
    if (failed) return Promise.reject(failed);
    if (pending) return Promise.reject(new Error('Предыдущий кадр ещё обрабатывается'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('MediaPipe не отвечает')), timeout);
      pending = { resolve, reject, timer };
      try {
        worker.postMessage(message, message.image ? [message.image] : []);
      } catch (error) {
        message.image?.close();
        finish(error);
      }
    });
  }
  worker.onmessage = ({ data }) => {
    if (data.delegate) delegate = data.delegate;
    finish(data.error ? new Error(data.error) : null, data.value);
  };
  worker.onerror = event => finish(new Error(event.message || 'Ошибка запуска MediaPipe'));
  worker.onmessageerror = () => finish(new Error('Не удалось прочитать результат MediaPipe'));
  const close = () => finish(new Error('detectStopped'));
  // A video can be closed while the model is still loading, before the
  // caller receives a detector it can close itself.
  signal?.addEventListener('abort', close, { once: true });
  try {
    delegate = await request({ init: true }, 12000);
    let first = true;
    return { get delegate() { return delegate; }, get closed() { return Boolean(failed); }, close, detect(canvas, time, discontinuity = false) {
      // Refuse before transferring ownership of the bitmap.
      if (failed) return Promise.reject(failed);
      if (pending) return Promise.reject(new Error('busy'));
      const timeout = first ? 10000 : 2500;
      first = false;
      return request({ image: canvas.transferToImageBitmap(), time, discontinuity }, timeout);
    } };
  } catch (error) {
    close();
    throw error;
  } finally {
    signal?.removeEventListener('abort', close);
  }
}
