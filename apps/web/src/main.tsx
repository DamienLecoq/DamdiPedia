import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { ConfigErrorScreen } from './components/ConfigErrorScreen';
import { loadEnv } from './env';

const container = document.getElementById('root');
if (!container) throw new Error('Élément #root introuvable');

const envState = loadEnv();

createRoot(container).render(
  <StrictMode>
    {envState.ok ? <App env={envState.env} /> : <ConfigErrorScreen problems={envState.problems} />}
  </StrictMode>,
);
