import { render } from 'preact';
import './styles.css';
import { APP_ROOT } from './brand';
import { App, UPDATE_EVENT } from './ui/App';

render(<App />, document.getElementById('app')!);

// Embedded in another page (a preview frame), service workers are not available.
const embedded = window.self !== window.top;

if ('serviceWorker' in navigator && import.meta.env.PROD && !embedded) {
  // A page already under a service worker's control that changes hands has just received an update.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) window.dispatchEvent(new Event(UPDATE_EVENT));
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(new URL('sw.js', APP_ROOT), { scope: APP_ROOT })
      .then((registration) => {
        // An installed app can stay open for days: look for a new version each time it comes back.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void registration.update().catch(() => {});
        });
      })
      .catch(() => {
        // Offline support is optional: the app works without it.
      });
  });
}
