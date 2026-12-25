import '@fontsource-variable/anek-devanagari/wght.css';
import '@fontsource-variable/anek-latin/standard.css';
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/app.css';

createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Offline support is a bonus; some browsers refuse workers, and the atlas runs fine without one.
  window.addEventListener('load', () => void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined));
}
