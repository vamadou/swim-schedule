import { render } from 'preact';
import './styles.css';
import { App } from './ui/App';

render(<App />, document.getElementById('app')!);

// Embedded in another page (a preview frame), service workers are not available.
const embedded = window.self !== window.top;

if ('serviceWorker' in navigator && import.meta.env.PROD && !embedded) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Offline support is optional: the app works without it.
    });
  });
}
