import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { AbuSamraPage } from './abu-samra/AbuSamraPage'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AbuSamraPage />
  </StrictMode>,
)
