import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import { App } from './App.tsx';
import { reloadForChunk } from './lazyChunk.ts';
import { initTelegram, mountViewport } from './telegram/index.ts';
import { applyTextSize } from './ui/textSize.ts';

// Vite's own preload of a vanished chunk: the same one reload as a lazy screen (owner decision 96)
window.addEventListener('vite:preloadError', (event) => { if (reloadForChunk()) event.preventDefault(); });
applyTextSize();   // idea 53: before the first paint, so a large text setting never flashes small
const launch = initTelegram();
void mountViewport();
createRoot(document.getElementById('root')!).render(<StrictMode><App launch={launch} /></StrictMode>);
