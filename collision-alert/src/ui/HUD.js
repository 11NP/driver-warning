// HUD — Renders bounding boxes, labels, distances on the overlay canvas
class HUD {
  constructor() {
    this.canvas = document.getElementById('overlay-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.frameCount = 0;
    this.fpsTimer = performance.now();
    this.fps = 0;
    this.fpsHistory = [];
    this.frameTimestamps = [];

    // DOM refs
    this.fpsEl = document.getElementById('fps-display');
    this.nearestEl = document.getElementById('nearest-dist');
    this.countEl = document.getElementById('object-count');
    this.riskEl = document.getElementById('risk-level');
    this.statusDot = document.getElementById('status-dot');
    this.statusText = document.getElementById('status-text');
    this.alertBanner = document.getElementById('alert-banner');
    this.alertText = document.getElementById('alert-text');
    this.hudOverlay = document.getElementById('hud-overlay');
  }

  setDimensions(w, h) {
    this.canvas.width = w;
    this.canvas.height = h;
  }

  render(detections, predictor) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    ctx.clearRect(0, 0, w, h);

    // Update FPS
    this._updateFPS();

    if (!detections || detections.length === 0) {
      this._updateStats(null, predictor);
      return;
    }

    // Find nearest
    const sorted = [...detections].sort((a, b) => a.distance - b.distance);
    const nearest = sorted[0];

    // Draw each detection
    for (const det of detections) {
      this._drawDetection(ctx, det, predictor, w, h);
    }

    // Update stats
    this._updateStats(nearest, predictor);
  }

  _drawDetection(ctx, det, predictor, canvasW, canvasH) {
    const [bx, by, bw, bh] = det.bbox;

    // Scale from video coords to canvas coords (may differ)
    const scaleX = canvasW / (this.videoW || canvasW);
    const scaleY = canvasH / (this.videoH || canvasH);
    const x = bx * scaleX;
    const y = by * scaleY;
    const w = bw * scaleX;
    const h = bh * scaleY;

    const risk = det.risk || 'SAFE';
    const color = predictor.getRiskColor(risk);
    const fillColor = predictor.getRiskColorLight(risk);
    const dist = det.distance ? det.distance.toFixed(1) : '--';
    const label = det.class.toUpperCase();
    const conf = Math.round((det.score || 0) * 100);

    ctx.save();

    // Box fill
    ctx.fillStyle = fillColor;
    ctx.fillRect(x, y, w, h);

    // Box stroke — animated dash for active risk
    ctx.strokeStyle = color;
    ctx.lineWidth = risk === 'CRITICAL' ? 2.5 : 1.5;
    if (risk === 'CRITICAL' || risk === 'HIGH') {
      ctx.setLineDash([8, 4]);
      ctx.lineDashOffset = -(this.frameCount * 0.5 % 12);
    } else {
      ctx.setLineDash([]);
    }
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);

    // Corner brackets for HIGH/CRITICAL
    if (risk === 'HIGH' || risk === 'CRITICAL') {
      this._drawCornerBrackets(ctx, x, y, w, h, color);
    }

    // Label background
    const fontSize = Math.max(10, Math.min(14, w / 8));
    ctx.font = `700 ${fontSize}px 'Barlow Condensed', sans-serif`;
    const labelText = `${label}  ${dist}m`;
    const textW = ctx.measureText(labelText).width + 12;
    const labelH = fontSize + 8;

    const labelY = y - labelH > 0 ? y - labelH : y;
    ctx.fillStyle = color;
    ctx.fillRect(x, labelY, textW, labelH);

    // Label text
    ctx.fillStyle = '#000';
    ctx.fillText(labelText, x + 6, labelY + labelH - 4);

    // Confidence
    if (w > 60) {
      ctx.font = `400 ${Math.max(9, fontSize - 2)}px 'Share Tech Mono', monospace`;
      ctx.fillStyle = `${color}aa`;
      ctx.fillText(`${conf}%`, x + w - ctx.measureText(`${conf}%`).width - 4, y + h - 4);
    }

    // TTC indicator
    if (det.ttc && det.ttc < 10 && det.ttc !== Infinity) {
      const ttcText = `TTC:${det.ttc.toFixed(1)}s`;
      ctx.font = `600 ${fontSize - 1}px 'Share Tech Mono', monospace`;
      ctx.fillStyle = risk === 'CRITICAL' ? '#ff2244' : `${color}cc`;
      ctx.fillText(ttcText, x + 4, y + h - 4);
    }

    // Motion arrow
    if (det.velocity && det.velocity.speed > 1.5) {
      this._drawVelocityArrow(ctx, x + w / 2, y + h / 2, det.velocity, color);
    }

    ctx.restore();
  }

  _drawCornerBrackets(ctx, x, y, w, h, color) {
    const len = Math.min(16, w * 0.25, h * 0.25);
    const lw = 2;
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.9;

    const corners = [
      [x, y, len, 0, len, 0],      // top-left
      [x + w, y, -len, 0, -len, 0], // top-right
      [x, y + h, len, 0, len, 0],  // bottom-left
      [x + w, y + h, -len, 0, -len, 0] // bottom-right
    ];

    for (const [cx, cy, dx1, dy1, dx2, dy2] of [
      [x, y], [x + w, y], [x, y + h], [x + w, y + h]
    ]) {
      const sx = cx === x ? 1 : -1;
      const sy = cy === y ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(cx + sx * len, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * len);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  _drawVelocityArrow(ctx, cx, cy, vel, color) {
    const scale = 8;
    const dx = vel.dx * scale;
    const dy = vel.dy * scale;
    const len = Math.hypot(dx, dy);
    if (len < 5) return;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + dx, cy + dy);
    ctx.strokeStyle = `${color}88`;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Arrowhead
    const angle = Math.atan2(dy, dx);
    ctx.beginPath();
    ctx.moveTo(cx + dx, cy + dy);
    ctx.lineTo(cx + dx - 8 * Math.cos(angle - 0.4), cy + dy - 8 * Math.sin(angle - 0.4));
    ctx.lineTo(cx + dx - 8 * Math.cos(angle + 0.4), cy + dy - 8 * Math.sin(angle + 0.4));
    ctx.closePath();
    ctx.fillStyle = `${color}88`;
    ctx.fill();
  }

  _updateFPS() {
    const now = performance.now();
    this.frameTimestamps.push(now);
    // Keep only last 1 second of timestamps
    while (this.frameTimestamps.length > 0 && now - this.frameTimestamps[0] > 1000) {
      this.frameTimestamps.shift();
    }
    this.fps = this.frameTimestamps.length;
    this.frameCount++;

    if (this.fpsEl) this.fpsEl.textContent = `${this.fps} FPS`;
    window.perfMonitor?.recordFPS(this.fps);
  }

  _updateStats(nearest, predictor) {
    const risk = predictor ? predictor.getSceneRisk() : 'NONE';

    // Nearest distance
    if (this.nearestEl) {
      this.nearestEl.textContent = nearest ? `${nearest.distance.toFixed(1)}m` : '--.-m';
    }

    // Object count
    if (this.countEl) {
      this.countEl.textContent = nearest ? '...' : '0'; // updated externally
    }

    // Risk level
    if (this.riskEl) {
      this.riskEl.textContent = risk;
      this.riskEl.className = 'stat-value risk-value ' + risk.toLowerCase();
    }

    // Alert banner
    if (this.alertBanner) {
      if (risk === 'CRITICAL' || risk === 'HIGH') {
        this.alertBanner.classList.remove('hidden');
        this.alertText.textContent = risk === 'CRITICAL' ? '⚠ CRITICAL — BRAKE NOW' : '⚠ COLLISION RISK';
      } else {
        this.alertBanner.classList.add('hidden');
      }
    }

    // Status dot
    if (this.statusDot) {
      this.statusDot.className = 'badge-dot';
      if (risk === 'HIGH' || risk === 'CRITICAL') this.statusDot.classList.add('danger');
      else if (risk === 'MEDIUM') this.statusDot.classList.add('warning');
      else this.statusDot.classList.add('active');
    }
  }

  updateObjectCount(n) {
    if (this.countEl) this.countEl.textContent = n;
  }

  setVideoSize(w, h) {
    this.videoW = w;
    this.videoH = h;
  }

  setStatus(text, state) {
    if (this.statusText) this.statusText.textContent = text;
    if (this.statusDot) {
      this.statusDot.className = 'badge-dot ' + (state || '');
    }
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.alertBanner) this.alertBanner.classList.add('hidden');
    if (this.riskEl) { this.riskEl.textContent = 'NONE'; this.riskEl.className = 'stat-value risk-value'; }
    if (this.nearestEl) this.nearestEl.textContent = '--.-m';
    if (this.countEl) this.countEl.textContent = '0';
  }
}

window.HUD = HUD;
