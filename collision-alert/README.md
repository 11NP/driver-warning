# CollisionGuard — Vision-Based Collision Alert System

A fully client-side Progressive Web App (PWA) that performs real-time collision detection using your device camera. No backend required. Works offline after first load.

![CollisionGuard Screenshot](docs/screenshot.png)

## Features

- **Real-time Object Detection** — COCO-SSD via TensorFlow.js (20+ object classes)
- **Lane Detection** — Sobel edge detection + Hough line transform overlay
- **Depth Estimation** — Bounding-box heuristic with EMA smoothing (no heavy ML model needed)
- **Collision Prediction** — Motion tracking + risk classification (SAFE / MEDIUM / HIGH / CRITICAL)
- **Audio Alerts** — Web Audio API (slow beep → rapid beep → continuous alarm)
- **Performance Dashboard** — FPS, latency, detection count, session stats
- **PWA** — Installable, offline-capable via Service Worker
- **WebGL Accelerated** — TensorFlow.js + WebGL backend

## Quick Start

### GitHub Pages (Recommended)

1. Fork this repository
2. Go to **Settings → Pages → Source → GitHub Actions**
3. Push to `main` branch — auto-deploys via GitHub Actions
4. Access at `https://YOUR_USERNAME.github.io/collision-alert/`

### Local Development

```bash
# No build tools needed — pure HTML/CSS/JS
# Serve with any HTTPS-capable server (camera requires HTTPS)

# Option 1: Python
python3 -m http.server 8080
# Then visit https://localhost:8080 (note: camera may not work on plain http)

# Option 2: npx serve (HTTPS)
npx serve . -p 8080

# Option 3: VS Code Live Server extension
# Right-click index.html → Open with Live Server
```

**Important:** Camera access requires HTTPS or `localhost`. GitHub Pages provides HTTPS automatically.

## Usage

1. Open the app in a mobile browser (Chrome on Android / Safari on iOS)
2. Tap **START MONITORING**
3. Grant camera permission
4. Point at traffic / road
5. Tap **DASH** to see performance graphs
6. Tap **SWITCH** to toggle front/rear camera
7. Tap **STOP** to end session

## Architecture

```
/
├── index.html                    # App shell
├── styles/main.css               # Industrial HUD CSS
├── public/
│   ├── manifest.json             # PWA manifest
│   ├── service-worker.js         # Offline caching
│   └── icons/                    # App icons
└── src/
    ├── utils/EventBus.js         # Pub/sub messaging
    ├── camera/CameraManager.js   # MediaDevices API
    ├── detection/ObjectDetector.js # COCO-SSD + TF.js
    ├── depth/DepthEstimator.js   # Distance heuristics + EMA
    ├── lane/LaneDetector.js      # Edge detection + line overlay
    ├── collision/CollisionPredictor.js # Motion + risk classification
    ├── ui/
    │   ├── HUD.js                # Canvas bounding boxes
    │   ├── AlertSystem.js        # Web Audio API alerts
    │   └── Dashboard.js          # Performance panel
    ├── performance/PerformanceMonitor.js # FPS/latency tracking
    └── app.js                    # Main orchestrator
```

## Detection Classes

Vehicles: `car, truck, bus, motorcycle, bicycle, boat`  
People: `person`  
Objects: `traffic light, stop sign, fire hydrant, parking meter`  
Animals: `cat, dog, horse, cow, elephant, bear`

## Risk Levels

| Level | Distance | Color | Alert |
|-------|----------|-------|-------|
| SAFE | > 5m | 🟢 Green | None |
| MEDIUM | 2–5m | 🟠 Orange | Slow beep (1.5s) |
| HIGH | < 2m | 🔴 Red | Rapid beep (0.4s) |
| CRITICAL | < 2m + approaching | 🔴 Red | Continuous alarm |

## Performance

Tested on mid-range Android (Snapdragon 665):
- Detection: ~80–150ms per inference
- FPS: 15–25 fps (with WebGL)
- Depth estimation: < 1ms (heuristic)
- Lane detection: < 5ms (every 3rd frame)

## PWA Caching Strategy

| Asset Type | Strategy |
|-----------|----------|
| App shell (HTML/CSS/JS) | Cache First |
| TF.js / COCO-SSD CDN | Stale While Revalidate |
| Model weights | Cache First (model cache) |
| Fonts | Stale While Revalidate |
| Telemetry API | Network First, fail silently |

## Browser Support

| Browser | Support |
|---------|---------|
| Chrome Android | ✅ Full |
| Firefox Android | ✅ Full |
| Safari iOS 14.3+ | ✅ (partial PWA) |
| Chrome Desktop | ✅ Full |
| Firefox Desktop | ✅ Full |

## License

MIT — Free to use, modify, and deploy.
