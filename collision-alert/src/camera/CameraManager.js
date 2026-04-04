// CameraManager — handles device camera access and switching
class CameraManager {
  constructor() {
    this.video = document.getElementById('video');
    this.stream = null;
    this.facingMode = 'environment'; // rear camera by default
    this.isActive = false;
    this.width = 0;
    this.height = 0;
  }

  async start() {
    await this._openStream(this.facingMode);
  }

  async stop() {
    if (this.stream) {
      this.stream.getTracks().forEach(t => t.stop());
      this.stream = null;
    }
    this.video.srcObject = null;
    this.isActive = false;
    bus.emit('camera:stopped');
  }

  async switchCamera() {
    const wasActive = this.isActive;
    await this.stop();
    this.facingMode = this.facingMode === 'environment' ? 'user' : 'environment';
    if (wasActive) await this.start();
  }

  async _openStream(facingMode) {
    try {
      // Try ideal resolution first, fallback gracefully
      const constraints = {
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 640, max: 1280 },
          height: { ideal: 480, max: 720 },
          frameRate: { ideal: 30, max: 60 }
        },
        audio: false
      };

      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
      this.video.srcObject = this.stream;

      await new Promise((resolve, reject) => {
        this.video.onloadedmetadata = () => {
          this.video.play().then(resolve).catch(reject);
        };
        this.video.onerror = reject;
        setTimeout(reject, 8000); // 8s timeout
      });

      this.width = this.video.videoWidth;
      this.height = this.video.videoHeight;
      this.isActive = true;
      console.log(`[Camera] Started: ${this.width}x${this.height} facing=${facingMode}`);
      bus.emit('camera:started', { width: this.width, height: this.height });

    } catch (err) {
      console.error('[Camera] Failed to start:', err);

      // Fallback: try any camera
      if (err.name === 'OverconstrainedError' || err.name === 'NotFoundError') {
        try {
          this.stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          this.video.srcObject = this.stream;
          await this.video.play();
          this.width = this.video.videoWidth;
          this.height = this.video.videoHeight;
          this.isActive = true;
          bus.emit('camera:started', { width: this.width, height: this.height });
        } catch (fallbackErr) {
          bus.emit('camera:error', { message: 'Camera access denied or unavailable', error: fallbackErr });
          throw fallbackErr;
        }
      } else {
        bus.emit('camera:error', { message: err.message, error: err });
        throw err;
      }
    }
  }

  getVideoElement() { return this.video; }
  getDimensions() { return { width: this.width, height: this.height }; }
}

window.CameraManager = CameraManager;
