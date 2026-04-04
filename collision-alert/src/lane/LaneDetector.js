// LaneDetector — Lightweight canvas-based lane line detection
// Uses grayscale + Sobel edge detection + Hough-like line accumulation
class LaneDetector {
  constructor() {
    this.canvas = document.getElementById('lane-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.offCanvas = document.createElement('canvas');
    this.offCtx = this.offCanvas.getContext('2d');
    this.frameSkip = 3; // Run every N frames (expensive)
    this.frameCount = 0;
    this.lastLines = [];
    this.smoothedLines = [];
    this.alpha = 0.2; // Lane line smoothing
    this.enabled = true;
  }

  setDimensions(w, h) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.offCanvas.width = Math.floor(w / 2); // Half res for speed
    this.offCanvas.height = Math.floor(h / 2);
  }

  process(video) {
    if (!this.enabled) return;
    this.frameCount++;
    if (this.frameCount % this.frameSkip !== 0) {
      this._drawLines(); // Re-draw last detected lines
      return;
    }

    const sw = this.offCanvas.width;
    const sh = this.offCanvas.height;

    // Draw scaled-down frame
    this.offCtx.drawImage(video, 0, 0, sw, sh);
    const imageData = this.offCtx.getImageData(0, 0, sw, sh);
    const data = imageData.data;

    // Convert to grayscale
    const gray = new Uint8ClampedArray(sw * sh);
    for (let i = 0; i < sw * sh; i++) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      gray[i] = (r * 0.299 + g * 0.587 + b * 0.114) | 0;
    }

    // Gaussian blur (3x3 kernel approximation)
    const blurred = this._gaussianBlur(gray, sw, sh);

    // Sobel edge detection
    const edges = this._sobelEdge(blurred, sw, sh);

    // ROI: bottom half of frame (road area)
    const roiTop = Math.floor(sh * 0.45);
    const lines = this._houghLines(edges, sw, sh, roiTop);

    // Separate left/right lanes and average
    const { left, right } = this._classifyLanes(lines, sw, sh, roiTop);

    // Smooth with previous frame
    this.smoothedLines = this._smoothLanes(
      this.smoothedLines,
      [left, right].filter(Boolean)
    );

    this._drawLines();
  }

  _gaussianBlur(gray, w, h) {
    const out = new Uint8ClampedArray(gray.length);
    const kernel = [1, 2, 1, 2, 4, 2, 1, 2, 1];
    const kSum = 16;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        let sum = 0;
        let ki = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            sum += gray[(y + dy) * w + (x + dx)] * kernel[ki++];
          }
        }
        out[y * w + x] = (sum / kSum) | 0;
      }
    }
    return out;
  }

  _sobelEdge(gray, w, h) {
    const edges = new Uint8ClampedArray(gray.length);
    const threshold = 40;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const gx = (
          -gray[idx - w - 1] + gray[idx - w + 1]
          - 2 * gray[idx - 1] + 2 * gray[idx + 1]
          - gray[idx + w - 1] + gray[idx + w + 1]
        );
        const gy = (
          -gray[idx - w - 1] - 2 * gray[idx - w] - gray[idx - w + 1]
          + gray[idx + w - 1] + 2 * gray[idx + w] + gray[idx + w + 1]
        );
        const mag = Math.sqrt(gx * gx + gy * gy);
        edges[idx] = mag > threshold ? 255 : 0;
      }
    }
    return edges;
  }

  _houghLines(edges, w, h, roiTop) {
    const lines = [];
    const angleRange = [-70, -10, 10, 70]; // degrees to check
    const stepSize = 4; // pixel step for performance

    // Simplified probabilistic Hough: scan for line segments
    for (let y = roiTop; y < h - stepSize; y += stepSize) {
      for (let x = 0; x < w; x += stepSize) {
        if (edges[y * w + x] < 128) continue;

        // Try each angle
        for (const angleDeg of angleRange) {
          const rad = angleDeg * Math.PI / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);

          // Trace line and count edge votes
          let votes = 0;
          let lastX = x, lastY = y;
          for (let t = 0; t < 40; t += 2) {
            const nx = Math.round(x + t * cos);
            const ny = Math.round(y + t * sin);
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) break;
            if (edges[ny * w + nx] > 128) votes++;
            lastX = nx; lastY = ny;
          }

          if (votes >= 6) {
            lines.push({ x1: x, y1: y, x2: lastX, y2: lastY, angle: angleDeg });
            break;
          }
        }
      }
    }
    return lines;
  }

  _classifyLanes(lines, w, h, roiTop) {
    const midX = w / 2;
    const leftLines = lines.filter(l => l.x1 < midX && l.angle < 0);
    const rightLines = lines.filter(l => l.x1 >= midX && l.angle > 0);

    const avg = (arr, key) => arr.length ? arr.reduce((s, l) => s + l[key], 0) / arr.length : null;

    let left = null, right = null;

    if (leftLines.length >= 2) {
      const x1 = avg(leftLines, 'x1');
      const y1 = avg(leftLines, 'y1');
      const x2 = avg(leftLines, 'x2');
      const y2 = avg(leftLines, 'y2');
      // Extend to full ROI height
      left = this._extendLine(x1, y1, x2, y2, roiTop, h, w);
    }

    if (rightLines.length >= 2) {
      const x1 = avg(rightLines, 'x1');
      const y1 = avg(rightLines, 'y1');
      const x2 = avg(rightLines, 'x2');
      const y2 = avg(rightLines, 'y2');
      right = this._extendLine(x1, y1, x2, y2, roiTop, h, w);
    }

    return { left, right };
  }

  _extendLine(x1, y1, x2, y2, roiTop, h, w) {
    if (x1 === x2) return { x1, y1: roiTop, x2, y2: h };
    const slope = (y2 - y1) / (x2 - x1);
    const intercept = y1 - slope * x1;
    const getX = y => (y - intercept) / slope;
    return {
      x1: getX(h),
      y1: h,
      x2: getX(roiTop),
      y2: roiTop
    };
  }

  _smoothLanes(prev, current) {
    if (!prev.length) return current;
    return current.map((line, i) => {
      if (!prev[i]) return line;
      return {
        x1: this.alpha * line.x1 + (1 - this.alpha) * prev[i].x1,
        y1: this.alpha * line.y1 + (1 - this.alpha) * prev[i].y1,
        x2: this.alpha * line.x2 + (1 - this.alpha) * prev[i].x2,
        y2: this.alpha * line.y2 + (1 - this.alpha) * prev[i].y2,
      };
    });
  }

  _drawLines() {
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const scaleX = cw / this.offCanvas.width;
    const scaleY = ch / this.offCanvas.height;

    this.ctx.clearRect(0, 0, cw, ch);

    if (!this.smoothedLines.length) return;

    // Draw lane fill polygon if both lines detected
    if (this.smoothedLines.length === 2) {
      const [l, r] = this.smoothedLines;
      this.ctx.beginPath();
      this.ctx.moveTo(l.x1 * scaleX, l.y1 * scaleY);
      this.ctx.lineTo(l.x2 * scaleX, l.y2 * scaleY);
      this.ctx.lineTo(r.x2 * scaleX, r.y2 * scaleY);
      this.ctx.lineTo(r.x1 * scaleX, r.y1 * scaleY);
      this.ctx.closePath();
      this.ctx.fillStyle = 'rgba(0, 255, 136, 0.08)';
      this.ctx.fill();
    }

    // Draw lines
    this.smoothedLines.forEach(line => {
      this.ctx.beginPath();
      this.ctx.moveTo(line.x1 * scaleX, line.y1 * scaleY);
      this.ctx.lineTo(line.x2 * scaleX, line.y2 * scaleY);
      this.ctx.strokeStyle = 'rgba(0, 255, 136, 0.75)';
      this.ctx.lineWidth = 3;
      this.ctx.lineCap = 'round';
      this.ctx.setLineDash([12, 6]);
      this.ctx.stroke();
      this.ctx.setLineDash([]);
    });
  }

  clear() {
    if (this.ctx) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  toggle(val) {
    this.enabled = val !== undefined ? val : !this.enabled;
    if (!this.enabled) this.clear();
  }
}

window.LaneDetector = LaneDetector;
