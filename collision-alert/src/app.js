// app.js — Main application orchestrator
(async function CollisionGuardApp() {
  'use strict';

  // ===== STATE =====
  let isRunning = false;
  let animFrameId = null;
  let deferredInstallPrompt = null;

  // ===== INIT MODULES =====
  const camera = new CameraManager();
  const detector = new ObjectDetector();
  const depthEstimator = new DepthEstimator();
  const laneDetector = new LaneDetector();
  const predictor = new CollisionPredictor();
  const alertSystem = new AlertSystem();
  const hud = new HUD();
  const dashboard = new Dashboard();

  // ===== DOM REFS =====
  const splash = document.getElementById('splash-screen');
  const mainApp = document.getElementById('main-app');
  const loadingFill = document.getElementById('loading-fill');
  const loadingStatus = document.getElementById('loading-status');
  const btnStart = document.getElementById('btn-start');
  const btnStop = document.getElementById('btn-stop');
  const btnSwitch = document.getElementById('btn-switch-camera');
  const hudOverlay = document.getElementById('hud-overlay');

  // ===== SPLASH LOADING =====
  function setProgress(pct, msg) {
    loadingFill.style.width = `${pct}%`;
    loadingStatus.textContent = msg;
  }

  async function initApp() {
    try {
      setProgress(10, 'Registering service worker...');
      await registerSW();

      setProgress(20, 'Setting up TensorFlow.js...');
      // Model load with progress callback
      await detector.load((progress, msg) => {
        setProgress(20 + progress * 60, msg);
      });

      setProgress(85, 'Preparing audio system...');
      alertSystem.init();

      setProgress(95, 'Loading interface...');
      await new Promise(r => setTimeout(r, 400));

      setProgress(100, 'System ready ✓');
      await new Promise(r => setTimeout(r, 600));

      // Show main app
      splash.classList.add('hidden');
      mainApp.classList.remove('hidden');
      setupControls();
      setupPWAInstall();

    } catch (err) {
      console.error('[App] Initialization failed:', err);
      setProgress(0, `Error: ${err.message}. Check camera permissions.`);
      loadingFill.style.background = 'var(--c-danger)';
    }
  }

  // ===== SERVICE WORKER =====
  async function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.register('/public/service-worker.js', { scope: '/' });
      console.log('[SW] Registered:', reg.scope);
    } catch (e) {
      console.warn('[SW] Registration failed:', e.message);
    }
  }

  // ===== CONTROLS =====
  function setupControls() {
    btnStart.addEventListener('click', startMonitoring);
    btnStop.addEventListener('click', stopMonitoring);
    btnSwitch.addEventListener('click', async () => {
      if (isRunning) {
        stopLoop();
        await camera.switchCamera();
        startLoop();
      } else {
        await camera.switchCamera();
      }
    });

    // Prevent double-tap zoom on buttons
    document.querySelectorAll('.ctrl-btn').forEach(btn => {
      btn.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
    });
  }

  // ===== MONITORING LIFECYCLE =====
  async function startMonitoring() {
    if (isRunning) return;

    try {
      hud.setStatus('STARTING', '');
      btnStart.disabled = true;

      // Request audio context (requires user gesture)
      alertSystem.init();

      await camera.start();
      const { width, height } = camera.getDimensions();

      // Set up canvas sizes
      hud.setDimensions(width, height);
      hud.setVideoSize(width, height);
      laneDetector.setDimensions(width, height);
      depthEstimator.setFrameWidth(width);

      // Fullscreen
      await requestFullscreen();

      isRunning = true;
      perfMonitor.startSession();

      // UI swap
      btnStart.classList.add('hidden');
      btnStop.classList.remove('hidden');
      hudOverlay.classList.add('active');
      hud.setStatus('MONITORING', 'active');

      startLoop();

    } catch (err) {
      console.error('[App] Start failed:', err);
      hud.setStatus('ERROR', '');
      btnStart.disabled = false;
      alert(`Cannot start camera: ${err.message}\n\nPlease grant camera permissions and reload.`);
    }
  }

  function stopMonitoring() {
    if (!isRunning) return;
    isRunning = false;

    stopLoop();
    camera.stop();
    alertSystem.stop();
    hud.clear();
    laneDetector.clear();
    perfMonitor.stopSession();

    btnStop.classList.add('hidden');
    btnStart.classList.remove('hidden');
    btnStart.disabled = false;
    hudOverlay.classList.remove('active');
    hud.setStatus('STANDBY', '');

    exitFullscreen();
  }

  // ===== MAIN LOOP =====
  function startLoop() {
    let lastTime = 0;
    const targetInterval = 1000 / 30; // Cap at 30fps for processing

    async function loop(timestamp) {
      if (!isRunning) return;

      animFrameId = requestAnimationFrame(loop);

      const delta = timestamp - lastTime;
      if (delta < targetInterval * 0.9) return; // Frame skip
      lastTime = timestamp;

      const video = camera.getVideoElement();
      if (!video || video.readyState < 2) return;

      // 1. Object detection (frame-skipped internally)
      const rawDetections = await detector.detect(video);

      // 2. Depth estimation
      const withDepth = depthEstimator.estimateAll(rawDetections);

      // 3. Collision prediction
      const withRisk = predictor.process(withDepth);

      // 4. Lane detection (runs on its own skip schedule)
      laneDetector.process(video);

      // 5. Render HUD
      hud.render(withRisk, predictor);
      hud.updateObjectCount(withRisk.length);

      // 6. Audio alerts
      const sceneRisk = predictor.getSceneRisk();
      alertSystem.setRisk(sceneRisk);

      // 7. Prune depth smoother
      const activeIds = withRisk.map((d, i) => `${d.class}_${i}`);
      depthEstimator.pruneHistory(activeIds);
    }

    animFrameId = requestAnimationFrame(loop);
  }

  function stopLoop() {
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
  }

  // ===== FULLSCREEN =====
  async function requestFullscreen() {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen) await el.requestFullscreen();
      else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    } catch (e) {
      console.warn('[App] Fullscreen request failed:', e.message);
    }
  }

  function exitFullscreen() {
    try {
      if (document.exitFullscreen) document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (e) {}
  }

  // ===== PWA INSTALL =====
  function setupPWAInstall() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      const prompt = document.getElementById('install-prompt');
      if (prompt) {
        prompt.classList.remove('hidden');
        document.getElementById('btn-install').addEventListener('click', async () => {
          prompt.classList.add('hidden');
          deferredInstallPrompt.prompt();
          const { outcome } = await deferredInstallPrompt.userChoice;
          console.log('[PWA] Install outcome:', outcome);
          deferredInstallPrompt = null;
        });
        document.getElementById('btn-dismiss-install').addEventListener('click', () => {
          prompt.classList.add('hidden');
        });
        // Auto-dismiss after 10s
        setTimeout(() => prompt.classList.add('hidden'), 10000);
      }
    });
  }

  // ===== VISIBILITY HANDLING =====
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && isRunning) {
      stopLoop(); // Pause when tab hidden
    } else if (!document.hidden && isRunning) {
      startLoop(); // Resume when visible
    }
  });

  // ===== RESIZE HANDLING =====
  window.addEventListener('resize', () => {
    if (!isRunning) return;
    const { width, height } = camera.getDimensions();
    hud.setDimensions(width, height);
    laneDetector.setDimensions(width, height);
  });

  // ===== START =====
  initApp();

})();
