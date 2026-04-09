import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import TVView from './views/TVView.tsx'
import RemoteView from './views/RemoteView.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<App />} />
        <Route path="/tv" element={<TVView />} />
        <Route path="/remote" element={<RemoteView />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
