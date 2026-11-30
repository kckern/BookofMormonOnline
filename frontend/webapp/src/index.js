import './polyfills/randomUUID'; // must be first — secure-context polyfill
// import 'babel-polyfill';

import { createRoot } from 'react-dom/client';
import App from './App';
import { analytics } from './models/analytics/index.js';
import "./views/_Common/Header.css";
import "./views/_Common/Main.css";

analytics.init();
window.addEventListener('bom:analytics-pageview', (event) => {
  const { path, title, initial } = event.detail || {};
  if (path) analytics.pageview(path, title, { initial });
});

// Clear old Sendbird localStorage data (CDN is dead, service discontinued)
try {
  Object.keys(localStorage)
    .filter(k => k.toLowerCase().includes('sendbird') || k.startsWith('sb_') || k.startsWith('SB_'))
    .forEach(k => localStorage.removeItem(k));
} catch (e) {
  console.warn('Failed to clear Sendbird storage:', e);
}

// Sentry.init({
//     dsn: "https://714feecb8d8146cfa52a9b494c3fbfb9@o1153664.ingest.sentry.io/6233207",
//     integrations: [new BrowserTracing()],
  
//     // Set tracesSampleRate to 1.0 to capture 100%
//     // of transactions for performance monitoring.
//     // We recommend adjusting this value in production
//     tracesSampleRate: 1.0,
//   });

// Register service worker for PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then((registration) => {
        console.log('SW registered: ', registration);
        
        // Listen for messages from service worker
        navigator.serviceWorker.addEventListener('message', (event) => {
          if (event.data && event.data.type === 'CACHE_CLEARED' && event.data.reload) {
            console.log('Cache cleared by service worker, reloading...');
            window.location.reload();
          }
        });
        
        // Check for updates to the service worker
        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (newWorker) {
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                // New service worker available, ask it to skip waiting
                console.log('New service worker available, activating...');
                newWorker.postMessage({ type: 'SKIP_WAITING' });
                // Reload the page to get fresh content
                setTimeout(() => window.location.reload(), 1000);
              }
            });
          }
        });

        // Add global function to manually clear cache (for debugging)
        window.clearServiceWorkerCache = () => {
          if (navigator.serviceWorker.controller) {
            navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHE' });
          }
        };
      })
      .catch((registrationError) => {
        console.log('SW registration failed: ', registrationError);
      });
  });
}
  
// React 18 root API. The lightbox provider that used to wrap the app is gone:
// yet-another-react-lightbox is rendered where it is used (views/Page/Narration.js)
// and needs no provider. StrictMode is deliberately NOT introduced here — see
// docs/specs/2026-09-24-react-18-upgrade.md.
// A lazy route chunk that 404s after a deploy (stale tab, renamed hash): reload ONCE to pick up the new
// build. The sessionStorage flag stops a reload loop; a second failure falls through to the route error
// boundary's message.
window.addEventListener('vite:preloadError', (event) => {
  try {
    if (sessionStorage.getItem('chunk-reload')) return;
    sessionStorage.setItem('chunk-reload', String(Date.now()));
  } catch (e) { return; }
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById('root')).render(<App />);
