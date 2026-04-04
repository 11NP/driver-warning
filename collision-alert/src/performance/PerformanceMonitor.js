// PerformanceMonitor — tracks FPS, latency, depth inference time
class PerformanceMonitor {
  constructor() {
    this.fpsHistory = [];
    this.latencyHistory = [];
    this.depthHistory = [];
    this.detectionsPerSec = [];
    this.maxHistory = 60;

    this.sessionStart = null;
    this.totalAlerts = 0;
    this.totalDetections = 0;
    this.detectionCountThisSec = 0;
    this.lastSecTimestamp = Date.now();

    // Chart refs
    this.charts = {};
    this.isOnline = navigator.onLine;

    window.addEventListener('online', () => {
      this.isOnline = true;
      this._updateOnlineBadge();
    });
    window.addEventListener('offline', () => {
      this.isOnline = false;
      this._updateOnlineBadge();
    });
  }

  startSession() {
    this.sessionStart = Date.now();
    this.totalAlerts = 0;
    this.totalDetections = 0;
    this._updateOnlineBadge();
    this._startSessionTimer();
  }

  stopSession() {
    if (this._sessionTimer) clearInterval(this._sessionTimer);
  }

  recordFPS(fps) {
    this._push(this.fpsHistory, fps);
    const el = document.getElementById('dash-fps');
    if (el) el.textContent = fps;
    this._drawChart('fps-chart', this.fpsHistory, '#00ff88', 0, 60);
    const avgEl = document.getElementById('avg-fps');
    if (avgEl && this.fpsHistory.length > 5) {
      const avg = (this.fpsHistory.reduce((a,b)=>a+b,0)/this.fpsHistory.length).toFixed(1);
      avgEl.textContent = avg;
      document.getElementById('dash-fps').textContent = fps;
    }
  }

  recordDetection(ms) {
    this._push(this.latencyHistory, ms);
    this.totalDetections++;
    this.detectionCountThisSec++;
    const el = document.getElementById('dash-latency');
    if (el) el.textContent = `${ms.toFixed(1)} ms`;
    this._drawChart('latency-chart', this.latencyHistory, '#00d4ff', 0, 300);
  }

  recordDepth(ms) {
    this._push(this.depthHistory, ms);
    const el = document.getElementById('dash-depth');
    if (el) el.textContent = `${ms.toFixed(2)} ms`;
    this._drawChart('depth-chart', this.depthHistory, '#ffaa00', 0, 50);
  }

  recordAlert() {
    this.totalAlerts++;
    const el = document.getElementById('total-alerts');
    if (el) el.textContent = this.totalAlerts;
  }

  _push(arr, val) {
    arr.push(val);
    if (arr.length > this.maxHistory) arr.shift();
  }

  _drawChart(canvasId, data, color, min, max) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.offsetWidth || 200;
    const h = canvas.offsetHeight || 50;
    canvas.width = w;
    canvas.height = h;

    ctx.clearRect(0, 0, w, h);

    if (data.length < 2) return;

    // Background
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(0, 0, w, h);

    // Gridlines
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      const y = (h / 3) * i;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    // Line
    const range = max - min || 1;
    const pts = data.slice(-Math.floor(w / 4));
    const step = w / (pts.length - 1);

    ctx.beginPath();
    pts.forEach((v, i) => {
      const x = i * step;
      const y = h - ((Math.max(min, Math.min(max, v)) - min) / range) * (h - 4) - 2;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Fill
    ctx.lineTo((pts.length - 1) * step, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = `${color}22`;
    ctx.fill();
  }

  _startSessionTimer() {
    this._sessionTimer = setInterval(() => {
      if (!this.sessionStart) return;
      const elapsed = Math.floor((Date.now() - this.sessionStart) / 1000);
      const m = Math.floor(elapsed / 60).toString().padStart(2, '0');
      const s = (elapsed % 60).toString().padStart(2, '0');
      const el = document.getElementById('session-time');
      if (el) el.textContent = `${m}:${s}`;

      // Detections/sec
      const dps = this.detectionCountThisSec;
      this._push(this.detectionsPerSec, dps);
      this.detectionCountThisSec = 0;
      const el2 = document.getElementById('dash-detections');
      if (el2) el2.textContent = dps;
      this._drawChart('detections-chart', this.detectionsPerSec, '#ff6644', 0, 30);

      // Send telemetry if online
      if (this.isOnline) this._sendTelemetry();
    }, 1000);
  }

  _updateOnlineBadge() {
    const badge = document.getElementById('online-badge');
    const netStatus = document.getElementById('network-status');
    if (badge) {
      badge.textContent = this.isOnline ? '⬤ ONLINE' : '⬤ OFFLINE';
      badge.className = `online-badge ${this.isOnline ? 'online' : ''}`;
    }
    if (netStatus) netStatus.textContent = this.isOnline ? 'Online' : 'Offline';
  }

  async _sendTelemetry() {
    if (!this.isOnline) return;
    const payload = {
      timestamp: Date.now(),
      fps: this.fpsHistory[this.fpsHistory.length - 1] || 0,
      latency: this.latencyHistory[this.latencyHistory.length - 1] || 0,
      depthMs: this.depthHistory[this.depthHistory.length - 1] || 0,
      detections: this.totalDetections,
      alerts: this.totalAlerts,
      sessionMs: this.sessionStart ? Date.now() - this.sessionStart : 0,
      ua: navigator.userAgent.substring(0, 80)
    };
    // Send to telemetry endpoint if available (non-blocking)
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/telemetry', JSON.stringify(payload));
      }
    } catch (e) {
      // Silently fail
    }
  }
}

window.perfMonitor = new PerformanceMonitor();
