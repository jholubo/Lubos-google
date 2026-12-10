import React from "react";
import ReactDOM from "react-dom/client";
import "@/index.css";
import App from "@/App";

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const p = (window.location.pathname || '').toLowerCase();
    const isPublicStore =
      p === '/' ||
      p === '/lubos' ||
      p.startsWith('/lubos/') ||
      p === '/pedir' ||
      p.startsWith('/pedir/') ||
      p === '/ordenar' ||
      p.startsWith('/ordenar/');

    if (isPublicStore) {
      if (navigator.serviceWorker.getRegistrations) {
        navigator.serviceWorker.getRegistrations().then(regs => {
          regs.forEach(r => r.unregister().catch(() => {}));
        }).catch(() => {});
      }
      return;
    }

    navigator.serviceWorker.register('/sw.js').then(reg => {
      reg.update().catch(() => {});
    }).catch(err => {
      console.warn('Error al registrar SW:', err);
    });
  });
}

// Desbloquear orientación en tablets y móviles para permitir rotación libre
try {
  if (typeof window !== 'undefined' && window.screen && window.screen.orientation && typeof window.screen.orientation.unlock === 'function') {
    window.screen.orientation.unlock().catch(() => {});
  }
} catch (e) {}

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

