import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/plus-jakarta-sans';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import './style.css';

registerSW({ immediate: true });
createRoot(document.getElementById('root')!).render(<App />);
