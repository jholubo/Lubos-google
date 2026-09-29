import React from "react";
import ReactDOM from "react-dom/client";
import "@/index.css";
import App from "@/App";

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then(reg => {
      console.log('SW registrado con éxito:', reg.scope);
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

