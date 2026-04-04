// ObjectDetector — COCO-SSD via TensorFlow.js
class ObjectDetector {
  constructor() {
    this.model = null;
    this.isLoaded = false;
    this.isDetecting = false;
    this.frameCount = 0;
    this.detectionInterval = 3; // default; adjusted after warmup
    this.lastDetections = [];

    // Collision-relevant classes only
    this.relevantClasses = new Set([
      'person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train',
      'truck', 'boat', 'traffic light', 'fire hydrant', 'stop sign',
      'parking meter', 'bench', 'cat', 'dog', 'horse', 'sheep', 'cow',
      'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'suitcase'
    ]);
  }

  async load(onProgress) {
    try {
      await tf.ready();

      // Try backends in order: WebGL (GPU) → WASM → CPU
      for (const backend of ['webgl', 'wasm', 'cpu']) {
        try {
          await tf.setBackend(backend);
          await tf.ready();
          console.log(`[TF] Backend: ${tf.getBackend()}`);
          break;
        } catch (e) {
          console.warn(`[TF] ${backend} failed, trying next...`);
        }
      }

      if (onProgress) onProgress(0.3, 'Loading COCO-SSD model...');

      // lite_mobilenet_v2 = fastest, lowest memory, best for mobile
      this.model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });

      this.isLoaded = true;
      console.log('[Detector] COCO-SSD loaded');
      if (onProgress) onProgress(1.0, 'Model ready');
      bus.emit('detector:loaded');
      return true;

    } catch (err) {
      console.error('[Detector] Load failed:', err);
      bus.emit('detector:error', { message: err.message });
      throw err;
    }
  }

  async detect(videoElement) {
    if (!this.isLoaded || this.isDetecting) return this.lastDetections;

    this.frameCount++;
    if (this.frameCount % this.detectionInterval !== 0) return this.lastDetections;

    this.isDetecting = true;
    const t0 = performance.now();

    try {
      const raw = await this.model.detect(videoElement, 20, 0.35);
      const elapsed = performance.now() - t0;

      this.lastDetections = raw.filter(p =>
        this.relevantClasses.has(p.class) && p.score > 0.40
      );

      window.perfMonitor?.recordDetection(elapsed);
      return this.lastDetections;

    } catch (err) {
      console.warn('[Detector] Inference error:', err.message);
      return this.lastDetections;
    } finally {
      this.isDetecting = false;
      tf.dispose();
    }
  }

  setFrameInterval(n) {
    this.detectionInterval = Math.max(1, Math.min(10, n));
  }

  getLastDetections() { return this.lastDetections; }
}

window.ObjectDetector = ObjectDetector;
