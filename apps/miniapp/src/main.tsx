import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import { App } from './App.tsx';
import { initTelegram, mountViewport } from './telegram/index.ts';

const launch = initTelegram();
void mountViewport();
createRoot(document.getElementById('root')!).render(<StrictMode><App launch={launch} /></StrictMode>);
