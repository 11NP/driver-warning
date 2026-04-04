// CollisionGuard Service Worker v2.0
const CACHE_NAME = 'collisionguard-v2';
const STATIC_CACHE = 'collisionguard-static-v2';
const MODEL_CACHE = 'collisionguard-models-v2';

// Core app assets to cache
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/styles/main.css',
  '/src/utils/EventBus.js',
  '/src/performance/PerformanceMonitor.js',
  '/src/camera/CameraManager.js',
  '/src/detection/ObjectDetector.js',
  '/src/depth/DepthEstimator.js',
  '/src/lane/LaneDetector.js',
  '/src/collision/CollisionPredictor.js',
  '/src/ui/AlertSystem.js',
  '/src/ui/HUD.js',
  '/src/ui/Dashboard.js',
  '/src/app.js',
  '/public/manifest.json'
];

// External CDN resources to cache
const CDN_ASSETS = [
  'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.17.0/dist/tf.min.js',
  'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js',
  'https://fonts.googleapis.com/css2?family=Share+Tech+Mono&family=Barlow+Condensed:wght@300;400;600;700;900&display=swap'
];

// Model URLs to cache aggressively
const MODEL_URL_PATTERNS = [
  'https://storage.googleapis.com/tfjs-models/',
  'https://cdn.jsdelivr.net/npm/@tensorflow-models/'
];

// ===== INSTALL =====
self.addEventListener('install', event => {
  console.log('[SW] Installing CollisionGuard Service Worker...');
  event.waitUntil(
    Promise.all([
      // Cache static assets
      caches.open(STATIC_CACHE).then(cache => {
        console.log('[SW] Caching static assets');
        return cache.addAll(STATIC_ASSETS).catch(err => {
          console.warn('[SW] Some static assets failed to cache:', err);
        });
      }),
      // Cache CDN assets
      caches.open(CACHE_NAME).then(cache => {
        console.log('[SW] Caching CDN assets');
        return Promise.allSettled(
          CDN_ASSETS.map(url => cache.add(url).catch(e => console.warn('[SW] CDN cache miss:', url)))
        );
      })
    ]).then(() => {
      console.log('[SW] Installation complete');
      return self.skipWaiting();
    })
  );
});

// ===== ACTIVATE =====
self.addEventListener('activate', event => {
  console.log('[SW] Activating...');
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames
          .filter(name => name !== CACHE_NAME && name !== STATIC_CACHE && name !== MODEL_CACHE)
          .map(name => {
            console.log('[SW] Deleting old cache:', name);
            return caches.delete(name);
          })
      );
    }).then(() => {
      console.log('[SW] Activation complete');
      return self.clients.claim();
    })
  );
});

// ===== FETCH STRATEGY =====
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Skip non-GET requests
  if (event.request.method !== 'GET') return;

  // Skip analytics/telemetry requests
  if (url.pathname.includes('/api/telemetry')) {
    event.respondWith(fetch(event.request).catch(() => new Response('{"ok":false}', {
      headers: { 'Content-Type': 'application/json' }
    })));
    return;
  }

  // Model files — Cache First (these are large, rarely change)
  if (MODEL_URL_PATTERNS.some(p => event.request.url.includes(p))) {
    event.respondWith(
      caches.open(MODEL_CACHE).then(cache =>
        cache.match(event.request).then(cached => {
          if (cached) return cached;
          return fetch(event.request).then(response => {
            if (response.ok) cache.put(event.request, response.clone());
            return response;
          });
        })
      )
    );
    return;
  }

  // Static app assets — Cache First
  if (STATIC_ASSETS.some(a => url.pathname === a || url.pathname.endsWith(a))) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(cache =>
        cache.match(event.request).then(cached => {
          if (cached) return cached;
          return fetch(event.request).then(response => {
            if (response.ok) cache.put(event.request, response.clone());
            return response;
          }).catch(() => new Response('Offline', { status: 503 }));
        })
      )
    );
    return;
  }

  // CDN assets — Stale While Revalidate
  if (url.hostname.includes('jsdelivr.net') || url.hostname.includes('fonts.googleapis.com') || url.hostname.includes('fonts.gstatic.com')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(cache =>
        cache.match(event.request).then(cached => {
          const fetchPromise = fetch(event.request).then(response => {
            if (response.ok) cache.put(event.request, response.clone());
            return response;
          }).catch(() => cached);
          return cached || fetchPromise;
        })
      )
    );
    return;
  }

  // Default — Network First with cache fallback
  event.respondWith(
    fetch(event.request).catch(() =>
      caches.match(event.request).then(cached => 
        cached || new Response('Offline', { status: 503 })
      )
    )
  );
});

// ===== BACKGROUND SYNC for telemetry =====
self.addEventListener('sync', event => {
  if (event.tag === 'telemetry-sync') {
    event.waitUntil(syncTelemetry());
  }
});

async function syncTelemetry() {
  try {
    const cache = await caches.open('telemetry-queue');
    const requests = await cache.keys();
    for (const req of requests) {
      try {
        await fetch(req);
        await cache.delete(req);
      } catch (e) {
        // Will retry next sync
      }
    }
  } catch (e) {
    console.warn('[SW] Telemetry sync failed:', e);
  }
}

// ===== MESSAGE HANDLING =====
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data && event.data.type === 'GET_VERSION') {
    event.ports[0].postMessage({ version: CACHE_NAME });
  }
});
