// app.js — CollisionGuard Main Orchestrator (Final)
(async function CollisionGuardApp() {
  'use strict';

  // ===== STATE =====
  let isRunning = false;
  let animFrameId = null;
  let deferredInstallPrompt = null;

  // ===== MODULES =====
  const camera        = new CameraManager();
  const detector      = new ObjectDetector();
  const depthEstimator = new DepthEstimator();
  const laneDetector  = new LaneDetector();
  const predictor     = new CollisionPredictor();
  const alertSystem   = new AlertSystem();
  const hud           = new HUD();
  const dashboard     = new Dashboard();

  // ===== DOM REFS =====
  const splash        = document.getElementById('splash-screen');
  const mainApp       = document.getElementById('main-app');
  const loadingFill   = document.getElementById('loading-fill');
  const loadingStatus = document.getElementById('loading-status');
  const btnStart      = document.getElementById('btn-start');
  const btnStop       = document.getElementById('btn-stop');
  const btnSwitch     = document.getElementById('btn-switch-camera');
  const hudOverlay    = document.getElementById('hud-overlay');

  // ===== PROGRESS BAR =====
  function setProgress(pct, msg) {
    loadingFill.style.width = `${pct}%`;
    loadingStatus.textContent = msg;
  }

  // =========================================================================
  // INIT — runs on page load, splash stays visible the whole time
  // =========================================================================
  async function initApp() {
    // Keep main app fully hidden — nothing is tappable until we're done
    mainApp.classList.add('hidden');

    try {
      setProgress(8, 'Registering service worker...');
      await registerSW();

      setProgress(18, 'Loading TensorFlow.js...');
      await detector.load((progress, msg) => {
        setProgress(18 + progress * 62, msg);
      });

      setProgress(83, 'Warming up GPU shaders...');
      // Pre-compile WebGL shaders NOW so first real inference is instant
      await warmUpDetector();

      setProgress(93, 'Preparing audio engine...');
      alertSystem.init();

      setProgress(100, 'Ready — tap START to begin ✓');
      await new Promise(r => setTimeout(r, 700));

      // Fade out splash
      splash.style.transition = 'opacity 0.4s ease';
      splash.style.opacity = '0';
      await new Promise(r => setTimeout(r, 420));
      splash.classList.add('hidden');
      splash.style.opacity = '';

      // Reveal app — button is now active
      mainApp.classList.remove('hidden');
      btnStart.disabled = false;
      btnStart.querySelector('span').textContent = 'START MONITORING';

      setupControls();
      setupPWAInstall();

    } catch (err) {
      console.error('[App] Init failed:', err);
      setProgress(0, `Error: ${err.message}`);
      loadingFill.style.background = '#ff2244';
      // Still show the app after 2s so user can see something
      await new Promise(r => setTimeout(r, 2000));
      splash.classList.add('hidden');
      mainApp.classList.remove('hidden');
      hud.setStatus('ERROR', '');
    }
  }

  // Pre-warm: run one dummy inference to compile all WebGL shaders
  async function warmUpDetector() {
    try {
      const dummy = document.createElement('canvas');
      dummy.width = 128;
      dummy.height = 128;
      await detector.model.detect(dummy);
      // Set mobile-optimised frame interval after warmup
      detector.setFrameInterval('ontouchstart' in window ? 3 : 2);
      console.log('[App] GPU warmup complete');
    } catch (e) {
      console.warn('[App] Warmup skipped:', e.message);
    }
  }

  // =========================================================================
  // SERVICE WORKER
  // =========================================================================
  async function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    try {
      // Use relative path so it works on any GitHub Pages subdirectory
      const reg = await navigator.serviceWorker.register('./public/service-worker.js', { scope: './' });
      console.log('[SW] Registered:', reg.scope);
    } catch (e) {
      console.warn('[SW] Registration failed:', e.message);
    }
  }

  // =========================================================================
  // CONTROLS — set up after app is revealed
  // =========================================================================
  function setupControls() {
    // touchend for instant response on mobile (no 300ms click delay)
    function addTap(el, fn) {
      el.addEventListener('touchend', (e) => { e.preventDefault(); fn(); }, { passive: false });
      el.addEventListener('click', fn);
    }

    addTap(btnStart, startMonitoring);
    addTap(btnStop,  stopMonitoring);
    addTap(btnSwitch, switchCamera);
  }

  async function switchCamera() {
    if (isRunning) {
      stopLoop();
      await camera.switchCamera();
      resizeCanvases();
      startLoop();
    } else {
      await camera.switchCamera();
    }
  }

  // =========================================================================
  // START MONITORING
  // =========================================================================
  async function startMonitoring() {
    if (isRunning) return;

    try {
      btnStart.disabled = true;
      btnStart.querySelector('span').textContent = 'STARTING...';
      hud.setStatus('STARTING', '');

      // Open camera
      await camera.start();
      resizeCanvases();

      // Fullscreen + orientation lock
      await requestFullscreen();

      // Wait for orientation to fully settle before resizing canvases
      await new Promise(r => setTimeout(r, 350));
      resizeCanvases();

      isRunning = true;
      perfMonitor.startSession();

      btnStart.classList.add('hidden');
      btnStop.classList.remove('hidden');
      btnStart.querySelector('span').textContent = 'START MONITORING';
      hudOverlay.classList.add('active');
      hud.setStatus('MONITORING', 'active');

      startLoop();

    } catch (err) {
      console.error('[App] Start failed:', err);
      hud.setStatus('ERROR', '');
      btnStart.disabled = false;
      btnStart.querySelector('span').textContent = 'START MONITORING';
      alert(`Camera error: ${err.message}\n\nGrant camera permission and reload.`);
    }
  }

  // =========================================================================
  // STOP MONITORING
  // =========================================================================
  function stopMonitoring() {
    if (!isRunning) return;
    isRunning = false;

    // Stop the render loop immediately — UI feels instant
    stopLoop();

    // Clear visuals and audio immediately
    hud.clear();
    laneDetector.clear();
    alertSystem.stop();

    // Swap buttons right away
    btnStop.classList.add('hidden');
    btnStart.classList.remove('hidden');
    btnStart.disabled = false;
    hudOverlay.classList.remove('active');
    hud.setStatus('STANDBY', '');

    exitFullscreen();

    // Defer slow teardown so UI updates paint first
    setTimeout(() => {
      camera.stop();
      perfMonitor.stopSession();
    }, 50);
  }

  // =========================================================================
  // MAIN LOOP — detection is fire-and-forget so RAF is never blocked
  // =========================================================================
  function startLoop() {
    let lastDetectTime = 0;
    let lastLaneTime   = 0;
    let pendingDetect  = false;
    let latestDetections = [];

    const DETECT_MS = 120; // ms between detection calls (~8 detections/sec)
    const LANE_MS   = 180; // ms between lane processing

    function loop(timestamp) {
      if (!isRunning) return;
      animFrameId = requestAnimationFrame(loop);

      const video = camera.getVideoElement();
      if (!video || video.readyState < 2) return;

      // ── Object detection: async, never awaited in RAF ──────────────────
      if (!pendingDetect && timestamp - lastDetectTime > DETECT_MS) {
        lastDetectTime = timestamp;
        pendingDetect  = true;

        detector.detect(video)
          .then(raw => {
            const withDepth = depthEstimator.estimateAll(raw);
            latestDetections = predictor.process(withDepth);
            alertSystem.setRisk(predictor.getSceneRisk());
            hud.updateObjectCount(latestDetections.length);
            depthEstimator.pruneHistory(
              latestDetections.map((d, i) => `${d.class}_${i}`)
            );
          })
          .catch(e => console.warn('[Loop] Detection error:', e.message))
          .finally(() => { pendingDetect = false; });
      }

      // ── Lane detection: also non-blocking ──────────────────────────────
      if (timestamp - lastLaneTime > LANE_MS) {
        lastLaneTime = timestamp;
        laneDetector.process(video);
      }

      // ── HUD render: always runs every frame, always fast ───────────────
      hud.render(latestDetections, predictor);
    }

    animFrameId = requestAnimationFrame(loop);
  }

  function stopLoop() {
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
  }

  // =========================================================================
  // CANVAS RESIZE
  // =========================================================================
  function resizeCanvases() {
    const { width, height } = camera.getDimensions();
    if (!width || !height) return;
    hud.setDimensions(width, height);
    hud.setVideoSize(width, height);
    laneDetector.setDimensions(width, height);
    depthEstimator.setFrameWidth(width);
  }

  // =========================================================================
  // FULLSCREEN + ORIENTATION LOCK
  // =========================================================================
  async function requestFullscreen() {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen)            await el.requestFullscreen();
      else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    } catch (e) {
      console.warn('[App] Fullscreen failed:', e.message);
    }

    // Lock landscape — must come after fullscreen on most browsers
    try {
      if (screen.orientation && screen.orientation.lock) {
        await screen.orientation.lock('landscape');
        console.log('[App] Orientation locked: landscape');
      }
    } catch (e) {
      console.warn('[App] Orientation lock not supported:', e.message);
    }
  }

  function exitFullscreen() {
    try {
      if (screen.orientation && screen.orientation.unlock) {
        screen.orientation.unlock();
      }
    } catch (e) {}
    try {
      if (document.exitFullscreen)            document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (e) {}
  }

  // =========================================================================
  // PWA INSTALL PROMPT
  // =========================================================================
  function setupPWAInstall() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      const prompt   = document.getElementById('install-prompt');
      const btnInst  = document.getElementById('btn-install');
      const btnDism  = document.getElementById('btn-dismiss-install');
      if (!prompt) return;

      prompt.classList.remove('hidden');

      btnInst.addEventListener('click', async () => {
        prompt.classList.add('hidden');
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
      }, { once: true });

      btnDism.addEventListener('click', () => prompt.classList.add('hidden'), { once: true });
      setTimeout(() => prompt.classList.add('hidden'), 12000);
    });
  }

  // =========================================================================
  // VISIBILITY — pause loop when tab is hidden to save battery
  // =========================================================================
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && isRunning)  stopLoop();
    else if (!document.hidden && isRunning) startLoop();
  });

  // =========================================================================
  // RESIZE — re-fit canvases if window resizes
  // =========================================================================
  window.addEventListener('resize', () => {
    if (isRunning) resizeCanvases();
  });

  // =========================================================================
  // BOOT
  // =========================================================================
  initApp();

})();
