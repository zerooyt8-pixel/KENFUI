import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const overlayParam = new URLSearchParams(window.location.search).get('overlay');
if (overlayParam === '1' || overlayParam === 'true') {
  document.documentElement.classList.add('kentok-overlay-bg');
}

createRoot(document.getElementById('root')!).render(<App />);
