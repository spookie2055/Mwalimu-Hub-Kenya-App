import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/nunito';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator && !import.meta.env.PROD) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      regs.forEach((reg) => {
        void reg.unregister();
      });
    })
    .catch(() => {});
}

createRoot(document.getElementById('root')!).render(<App />);
