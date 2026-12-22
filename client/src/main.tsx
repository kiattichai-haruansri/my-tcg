import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'   // <-- Tailwind v4 ทำงานที่นี่
import './index.scss'  // <-- Sass ทำงานที่นี่
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)