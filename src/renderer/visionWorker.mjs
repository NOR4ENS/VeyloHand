import { openDetector } from './detector.mjs';

let detector;
self.onmessage = async ({ data }) => {
  try {
    if (data.init) {
      detector = await openDetector();
      self.postMessage({ value: detector.delegate });
    } else {
      const result = await detector.detect(data.image, data.time, data.discontinuity);
      self.postMessage({ delegate: detector.delegate, value: {
        landmarks: result.landmarks,
        worldLandmarks: result.worldLandmarks,
        handedness: result.handedness || result.handednesses,
      } });
    }
  } catch (error) {
    self.postMessage({ error: error.message || String(error) });
  } finally {
    data.image?.close();
  }
};
