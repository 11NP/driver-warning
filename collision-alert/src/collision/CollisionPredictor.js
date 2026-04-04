// CollisionPredictor — motion tracking + risk classification
class CollisionPredictor {
  constructor() {
    this.tracks = new Map(); // id -> track history
    this.maxHistory = 8;     // frames to keep per track
    this.frameNum = 0;

    // Risk thresholds (meters)
    this.thresholds = {
      safe: 5.0,
      medium: 2.0
    };

    this.currentRisk = 'NONE';
    this.riskCounts = { NONE: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 };
  }

  /**
   * Process detections with distances, return enriched predictions with risk
   */
  process(detections) {
    this.frameNum++;
    const results = [];
    const activeIds = new Set();

    for (let i = 0; i < detections.length; i++) {
      const det = detections[i];
      const id = this._assignTrackId(det, i);
      activeIds.add(id);

      // Update track
      const track = this._updateTrack(id, det);

      // Calculate velocity (pixels/frame)
      const velocity = this._calcVelocity(track);

      // Estimate time-to-collision
      const ttc = this._calcTTC(det.distance, velocity);

      // Risk classification
      const risk = this._classifyRisk(det.distance, ttc, velocity);

      results.push({
        ...det,
        trackId: id,
        velocity,
        ttc,
        risk
      });
    }

    // Prune stale tracks
    for (const id of this.tracks.keys()) {
      if (!activeIds.has(id)) {
        const track = this.tracks.get(id);
        if (this.frameNum - track.lastFrame > 10) {
          this.tracks.delete(id);
        }
      }
    }

    // Compute overall scene risk
    this.currentRisk = this._sceneRisk(results);
    return results;
  }

  _assignTrackId(det, idx) {
    // Simple IoU-based matching
    const [x, y, w, h] = det.bbox;
    const cx = x + w / 2;
    const cy = y + h / 2;

    let bestId = null;
    let bestDist = Infinity;

    for (const [id, track] of this.tracks) {
      if (track.class !== det.class) continue;
      const [px, py] = track.centroid;
      const dist = Math.hypot(cx - px, cy - py);
      if (dist < 80 && dist < bestDist) { // 80px max match distance
        bestDist = dist;
        bestId = id;
      }
    }

    return bestId || `${det.class}_${this.frameNum}_${idx}`;
  }

  _updateTrack(id, det) {
    const [x, y, w, h] = det.bbox;
    const centroid = [x + w / 2, y + h / 2];

    if (!this.tracks.has(id)) {
      this.tracks.set(id, {
        id,
        class: det.class,
        centroid,
        history: [centroid],
        distanceHistory: [det.distance],
        lastFrame: this.frameNum
      });
    } else {
      const track = this.tracks.get(id);
      track.centroid = centroid;
      track.history.push(centroid);
      track.distanceHistory.push(det.distance);
      track.lastFrame = this.frameNum;
      if (track.history.length > this.maxHistory) track.history.shift();
      if (track.distanceHistory.length > this.maxHistory) track.distanceHistory.shift();
    }

    return this.tracks.get(id);
  }

  _calcVelocity(track) {
    const h = track.history;
    if (h.length < 2) return { dx: 0, dy: 0, speed: 0 };
    const n = Math.min(3, h.length - 1);
    const dx = (h[h.length - 1][0] - h[h.length - 1 - n][0]) / n;
    const dy = (h[h.length - 1][1] - h[h.length - 1 - n][1]) / n;
    return { dx, dy, speed: Math.hypot(dx, dy) };
  }

  _calcTTC(distance, velocity) {
    // TTC = distance / approach speed
    // Positive dy means moving toward bottom of frame (approaching)
    const approachSpeed = velocity.dy * 0.02; // pixels/frame to m/s (rough)
    if (approachSpeed <= 0) return Infinity;
    return distance / approachSpeed;
  }

  _classifyRisk(distance, ttc, velocity) {
    // Primary: distance-based
    if (distance < this.thresholds.medium) {
      // Close AND approaching fast = CRITICAL
      if (velocity.dy > 3 && ttc < 2) return 'CRITICAL';
      return 'HIGH';
    }
    if (distance < this.thresholds.safe) {
      if (velocity.dy > 2 && ttc < 5) return 'HIGH';
      return 'MEDIUM';
    }
    // Far but approaching very fast
    if (velocity.dy > 5 && ttc < 3) return 'HIGH';
    return 'SAFE';
  }

  _sceneRisk(results) {
    if (!results.length) return 'NONE';
    const risks = results.map(r => r.risk);
    if (risks.includes('CRITICAL')) return 'CRITICAL';
    if (risks.includes('HIGH')) return 'HIGH';
    if (risks.includes('MEDIUM')) return 'MEDIUM';
    return 'SAFE';
  }

  getSceneRisk() { return this.currentRisk; }

  getRiskColor(risk) {
    switch (risk) {
      case 'CRITICAL':
      case 'HIGH': return '#ff2244';
      case 'MEDIUM': return '#ffaa00';
      case 'SAFE': return '#00ff88';
      default: return '#4a5568';
    }
  }

  getRiskColorLight(risk) {
    switch (risk) {
      case 'CRITICAL':
      case 'HIGH': return 'rgba(255, 34, 68, 0.3)';
      case 'MEDIUM': return 'rgba(255, 170, 0, 0.25)';
      case 'SAFE': return 'rgba(0, 255, 136, 0.2)';
      default: return 'rgba(74, 85, 104, 0.2)';
    }
  }
}

window.CollisionPredictor = CollisionPredictor;
