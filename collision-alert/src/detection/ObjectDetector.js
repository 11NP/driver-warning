// ObjectDetector — COCO-SSD via TensorFlow.js with frame skipping
class ObjectDetector {
  constructor() {
    this.model = null;
    this.isLoaded = false;
    this.isDetecting = false;
    this.frameCount = 0;
    this.detectionInterval = 2; // run every N frames (performance)
    this.lastDetections = [];
    
    // Only detect these classes for collision relevance
    this.relevantClasses = new Set([
      'person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train',
      'truck', 'boat', 'traffic light', 'fire hydrant', 'stop sign',
      'parking meter', 'bench', 'cat', 'dog', 'horse', 'sheep', 'cow',
      'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'suitcase'
    ]);
  }

  async load(onProgress) {
    try {
      // Configure TF backend
      await tf.ready();
      
      // Try WebGL first, fallback to WASM, then CPU
      const backends = ['webgl', 'wasm', 'cpu'];
      for (const backend of backends) {
        try {
          await tf.setBackend(backend);
          await tf.ready();
          console.log(`[TF] Using backend: ${tf.getBackend()}`);
          break;
        } catch (e) {
          console.warn(`[TF] Backend ${backend} failed:`, e.message);
        }
      }

      if (onProgress) onProgress(0.3, 'Loading COCO-SSD model...');

      this.model = await cocoSsd.load({
        base: 'lite_mobilenet_v2' // Fastest, best for mobile
      });

      this.isLoaded = true;
      console.log('[Detector] COCO-SSD loaded successfully');
      if (onProgress) onProgress(1.0, 'Detection model ready');
      bus.emit('detector:loaded');
      return true;
    } catch (err) {
      console.error('[Detector] Failed to load model:', err);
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
      const rawPredictions = await this.model.detect(videoElement, 20, 0.35);
      const elapsed = performance.now() - t0;

      // Filter to relevant classes only
      const predictions = rawPredictions.filter(p => 
        this.relevantClasses.has(p.class) && p.score > 0.40
      );

      this.lastDetections = predictions;
      bus.emit('detector:detections', { predictions, latency: elapsed });
      window.perfMonitor?.recordDetection(elapsed);
      return predictions;

    } catch (err) {
      // Gracefully handle inference errors (e.g., context loss)
      console.warn('[Detector] Inference error:', err.message);
      return this.lastDetections;
    } finally {
      this.isDetecting = false;
      // Aggressively clean up tensors
      tf.dispose();
    }
  }

  setFrameInterval(n) {
    this.detectionInterval = Math.max(1, Math.min(10, n));
  }

  getLastDetections() { return this.lastDetections; }
}

window.ObjectDetector = ObjectDetector;
