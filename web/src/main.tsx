import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { protectDeviceId } from './api';
void protectDeviceId().finally(() => createRoot(document.getElementById('root')!).render(<App />));
