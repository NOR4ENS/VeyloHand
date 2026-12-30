// Both the worker and the compatibility path use exactly the same model and options.
export async function openDetector() {
  const { FilesetResolver, HandLandmarker } = await import('/mediapipe/vision_bundle.mjs');
  // Module workers require the ESM loader, the renderer uses the classic script.
  const vision = await FilesetResolver.forVisionTasks('/wasm', typeof document === 'undefined');
  for (const delegate of ['GPU', 'CPU']) {
    try {
      const model = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate },
        runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.50,
        minHandPresenceConfidence: 0.45, minTrackingConfidence: 0.45,
      });
      return { delegate, detect: (image, time) => model.detectForVideo(image, time), close: () => model.close() };
    } catch (error) {
      if (delegate === 'CPU') throw error;
      console.warn('MediaPipe GPU', error);
    }
  }
}

// One in-flight request. The capture loop discards frames while detection is busy.
export async function openWorkerDetector() {
  const worker = new Worker('/renderer/visionWorker.mjs', { type: 'module' });
  let pending = null;
  let failed = null;
  function finish(error, value) {
    if (error) failed = error;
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
  worker.onmessage = ({ data }) => finish(data.error ? new Error(data.error) : null, data.value);
  worker.onerror = event => finish(new Error(event.message || 'Ошибка запуска MediaPipe'));
  worker.onmessageerror = () => finish(new Error('Не удалось прочитать результат MediaPipe'));
  const close = () => {
    worker.terminate();
    finish(new Error('Распознавание остановлено'));
  };
  try {
    const delegate = await request({ init: true }, 12000);
    let first = true;
    return { delegate, close, detect(canvas, time) {
      const timeout = first ? 10000 : 2500;
      first = false;
      return request({ image: canvas.transferToImageBitmap(), time }, timeout);
    } };
  } catch (error) {
    close();
    throw error;
  }
}
