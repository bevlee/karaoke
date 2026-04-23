import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import RemoteView from './RemoteView';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RemoteView />
  </StrictMode>,
);
