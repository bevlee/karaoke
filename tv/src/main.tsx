import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import TVView from './TVView';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TVView />
  </StrictMode>,
);
