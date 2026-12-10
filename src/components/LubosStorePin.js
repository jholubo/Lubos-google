import React from 'react';

/**
 * Pin de ubicación de la tienda Lubo's Tiramisú
 * Muestra un pin de mapa en forma de gota con el logo oficial de la 'L' de Lubos en la parte superior.
 * Sin texto de "Tienda", apuntando exactamente con su punta inferior a las coordenadas de la tienda.
 */
export default function LubosStorePin({ className = '', size = 'md' }) {
  // Dimensiones según tamaño (default md: w=34, h=44)
  const isSm = size === 'sm';
  const width = isSm ? 28 : 34;
  const height = isSm ? 36 : 44;

  return (
    <div
      className={`flex flex-col items-center pointer-events-none select-none transition-transform ${className}`}
      data-testid="lubos-store-pin"
    >
      <svg
        width={width}
        height={height}
        viewBox="0 0 34 44"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="drop-shadow-[0_3px_8px_rgba(80,17,34,0.45)]"
      >
        {/* Cuerpo del pin de ubicación con degradado vino Lubos */}
        <path
          d="M17 1C8.163 1 1 8.163 1 17c0 11.5 16 26 16 26s16-14.5 16-26c0-8.837-7.163-16-16-16z"
          fill="url(#lubosStorePinGrad)"
          stroke="#FFFFFF"
          strokeWidth="2"
        />
        <defs>
          <linearGradient id="lubosStorePinGrad" x1="17" y1="1" x2="17" y2="43" gradientUnits="userSpaceOnUse">
            <stop stopColor="#7A1A33" />
            <stop offset="1" stopColor="#450A19" />
          </linearGradient>
        </defs>

        {/* Círculo blanco en la cabeza del pin */}
        <circle cx="17" cy="16.5" r="10.5" fill="#FFFFFF" />

        {/* Logo oficial de la 'L' de Lubos */}
        <g transform="translate(11.3, 9.4) scale(0.020)">
          <path
            d="M526.034 550.994C526.034 550.994 572.941 702.885 571.824 702.885C552.28 702.885 145.748 545.968 0 540.384V508.554C11.7269 507.437 26.8043 507.437 44.6738 507.437L164.176 124.918C187.071 50.089 251.848 19.3757 310.483 23.8431C488.061 36.6868 410.999 277.367 303.223 169.591C346.222 156.748 381.961 84.1527 345.663 69.0753C330.586 62.9327 306.574 79.1269 289.263 136.644C256.316 246.654 204.383 425.349 179.812 511.346C331.703 519.722 507.606 550.994 526.034 550.994Z"
            fill="#501122"
          />
        </g>
      </svg>
    </div>
  );
}
