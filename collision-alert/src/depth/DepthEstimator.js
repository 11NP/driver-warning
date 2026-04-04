// DepthEstimator — Bounding-box heuristic depth estimation with EMA smoothing
// MiDaS is too heavy for mobile browsers; this gives real-world-calibrated estimates
class DepthEstimator {
  constructor() {
    // Smoothing: track last N distance estimates per object track ID
    this.smoothingHistory = new Map();
    this.alpha = 0.35; // EMA factor — lower = smoother, higher = more responsive

    // Reference sizes in meters (average real-world widths)
    this.referenceWidths = {
      person: 0.5,
      car: 1.8,
      truck: 2.5,
      bus: 2.6,
      motorcycle: 0.8,
      bicycle: 0.6,
      'traffic light': 0.3,
      'stop sign': 0.75,
      default: 0.6
    };

    // Focal length approximation (pixels) for a 640px wide frame
    // f = (w_pixels * real_distance) / real_width
    // Calibrated empirically for typical mobile cameras
    this.focalLengthBase = 700; // at 640 width
    this.frameWidth = 640;
  }

  setFrameWidth(w) {
    // Scale focal length proportionally
    this.focalLengthBase = 700 * (w / 640);
    this.frameWidth = w;
  }

  /**
   * Estimate distance for a single detection.
   * @param {Object} detection - { bbox: [x, y, w, h], class: string }
   * @param {string} trackId - unique ID for smoothing
   * @returns {number} distance in meters
   */
  estimate(detection, trackId) {
    const t0 = performance.now();
    const [, , bboxW, bboxH] = detection.bbox;
    const cls = detection.class;

    // Use the larger dimension for more stable estimate
    const bboxSize = Math.max(bboxW, bboxH * 0.7); // slight vertical discount

    // Get reference real-world width
    const refWidth = this.referenceWidths[cls] || this.referenceWidths.default;

    // Distance formula: D = (f * W_real) / W_pixels
    let rawDist = (this.focalLengthBase * refWidth) / bboxSize;

    // Clamp to reasonable range [0.5m, 50m]
    rawDist = Math.max(0.5, Math.min(50, rawDist));

    // Apply EMA smoothing
    const smoothed = this._smooth(trackId, rawDist);
    const elapsed = performance.now() - t0;

    window.perfMonitor?.recordDepth(elapsed);
    return smoothed;
  }

  /**
   * Batch estimate for all detections
   */
  estimateAll(detections) {
    return detections.map((det, i) => {
      const trackId = `${det.class}_${i}`;
      return {
        ...det,
        distance: this.estimate(det, trackId)
      };
    });
  }

  _smooth(id, newValue) {
    if (!this.smoothingHistory.has(id)) {
      this.smoothingHistory.set(id, newValue);
      return newValue;
    }
    const prev = this.smoothingHistory.get(id);
    const smoothed = this.alpha * newValue + (1 - this.alpha) * prev;
    this.smoothingHistory.set(id, smoothed);
    return smoothed;
  }

  // Clean up old track IDs to prevent memory leak
  pruneHistory(activeIds) {
    const activeSet = new Set(activeIds);
    for (const id of this.smoothingHistory.keys()) {
      if (!activeSet.has(id)) this.smoothingHistory.delete(id);
    }
  }
}

window.DepthEstimator = DepthEstimator;
