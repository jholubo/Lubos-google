import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react';

const FALLBACK_BANNERS = [
  {
    id: 'banner_1',
    title: 'Auténtico Tiramisú Italiano',
    description: 'Elaborado a diario en Maracay con mascarpone artesanal, espresso recién extraído y cacao venezolano puro.',
    image: 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=1200&auto=format&fit=crop&q=80',
    has_button: true,
    button_text: 'Ver Porciones',
    button_url: '#porciones',
    active: true,
  },
  {
    id: 'banner_2',
    title: 'Delivery Rápido en Maracay',
    description: 'Tu pedido llega fresco y listo para disfrutar, con cálculo de tarifa en vivo y seguimiento en tiempo real.',
    image: 'https://images.unsplash.com/photo-1587314168485-3236d6710814?w=1200&auto=format&fit=crop&q=80',
    has_button: true,
    button_text: 'Hacer Pedido',
    button_url: '#porciones',
    active: true,
  },
  {
    id: 'banner_3',
    title: 'Momentos Especiales & Cumpleaños',
    description: '¿Es para un regalo o cumpleaños? Incluimos velitas de cortesía y notas dedicatorias sin costo adicional.',
    image: 'https://images.unsplash.com/photo-1541781774459-bb2af2f05b55?w=1200&auto=format&fit=crop&q=80',
    has_button: true,
    button_text: 'Pedir Ahora',
    button_url: '#porciones',
    active: true,
  },
];

export default function SalesBannerSlider({ banners: propBanners }) {
  const banners = Array.isArray(propBanners) && propBanners.length > 0
    ? propBanners.filter((b) => b && b.active !== false)
    : FALLBACK_BANNERS;

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const timerRef = useRef(null);

  // If banners length changes, make sure currentIndex is in bounds
  useEffect(() => {
    if (currentIndex >= banners.length) {
      setCurrentIndex(0);
    }
  }, [banners.length, currentIndex]);

  const handleNext = useCallback(() => {
    if (banners.length <= 1) return;
    setCurrentIndex((prev) => (prev >= banners.length - 1 ? 0 : prev + 1));
  }, [banners.length]);

  const handlePrev = useCallback(() => {
    if (banners.length <= 1) return;
    setCurrentIndex((prev) => (prev <= 0 ? banners.length - 1 : prev - 1));
  }, [banners.length]);

  // Automatic slide interval with pause on hover/interaction
  useEffect(() => {
    if (banners.length <= 1 || isPaused) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    timerRef.current = setInterval(() => {
      handleNext();
    }, 5000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [banners.length, isPaused, handleNext]);

  const handleButtonClick = (e, url) => {
    if (!url) return;
    if (url.startsWith('#')) {
      e.preventDefault();
      const target = document.querySelector(url);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  if (!banners || banners.length === 0) return null;

  return (
    <div
      className="relative w-full aspect-[4/5] sm:aspect-[16/9] lg:aspect-[2.5/1] min-h-[420px] xs:min-h-[450px] sm:min-h-[320px] md:min-h-[380px] lg:min-h-[440px] max-h-[560px] rounded-2xl sm:rounded-3xl overflow-hidden shadow-sm border border-[#501122]/15 bg-[#2E0B14] select-none group"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchStart={() => setIsPaused(true)}
      onTouchEnd={() => setIsPaused(false)}
    >
      {/* ── BANNERS STACK WITH BLUR + FADE TRANSITION ── */}
      {banners.map((banner, idx) => {
        const isActive = idx === currentIndex;
        return (
          <div
            key={banner.id || idx}
            className={`absolute inset-0 w-full h-full transition-all duration-700 ease-in-out ${
              isActive
                ? 'opacity-100 filter-none scale-100 pointer-events-auto z-10'
                : 'opacity-0 filter blur-md scale-105 pointer-events-none z-0'
            }`}
          >
            {/* Background image */}
            <img
              src={banner.image}
              alt={banner.title || 'Banner'}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover object-center"
            />

            {/* Gradient overlays to ensure high contrast and readable typography */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/50 to-black/25 pointer-events-none" />
            <div className="absolute inset-0 bg-gradient-to-r from-black/65 via-black/20 to-transparent pointer-events-none" />

            {/* Content container in vertical flex flow: Title -> Description -> Bottom Row (Button + Arrows) */}
            <div className="relative z-10 h-full w-full flex flex-col justify-end p-5 sm:p-6 md:p-7 lg:p-8 space-y-3 sm:space-y-4">
              {/* Text: Title + Description (always sits cleanly above the button, never overlapped) */}
              <div className="space-y-1.5 sm:space-y-2 max-w-xl sm:max-w-2xl">
                {banner.title && (
                  <h2 className="font-heading font-extrabold text-2xl sm:text-3xl md:text-4xl text-white drop-shadow-md leading-tight">
                    {banner.title}
                  </h2>
                )}

                {banner.description && (
                  <p className="text-xs sm:text-sm md:text-base text-white/90 leading-relaxed drop-shadow-xs line-clamp-3 sm:line-clamp-4">
                    {banner.description}
                  </p>
                )}
              </div>

              {/* ── FILA INFERIOR: BOTÓN CTA A LA IZQUIERDA Y FLECHAS A LA DERECHA (ALINEADOS Y MISMO ESPACIADO A LAS ESQUINAS) ── */}
              <div className="flex items-center justify-between gap-3 pt-1 w-full">
                {/* Botón CTA debajo de la descripción */}
                {banner.has_button && banner.button_text ? (
                  <a
                    href={banner.button_url || '#porciones'}
                    onClick={(e) => handleButtonClick(e, banner.button_url || '#porciones')}
                    className="inline-flex items-center gap-2 h-10 sm:h-11 px-5 sm:px-6 rounded-full bg-gradient-to-r from-[#2A050E] via-[#521122] to-[#8C1D3B] hover:from-[#1F030A] hover:via-[#420C1B] hover:to-[#73152F] border border-[#FFFEE8]/35 text-[#FFFEE8] font-bold text-xs sm:text-sm shadow-lg hover:shadow-xl transition-all active:scale-95 cursor-pointer shrink-0"
                  >
                    <span>{banner.button_text}</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                ) : (
                  <div className="h-10 sm:h-11" />
                )}

                {/* Flechas de navegación (alineadas con el botón y con el mismo espaciado a la esquina derecha) */}
                {banners.length > 1 && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handlePrev}
                      className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-gradient-to-br from-[#2A050E] via-[#521122] to-[#8C1D3B] hover:from-[#1F030A] hover:to-[#73152F] text-white flex items-center justify-center transition-all active:scale-90 cursor-pointer shadow-lg border border-white/25 backdrop-blur-xs"
                      title="Banner anterior"
                      aria-label="Banner anterior"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleNext}
                      className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-gradient-to-br from-[#2A050E] via-[#521122] to-[#8C1D3B] hover:from-[#1F030A] hover:to-[#73152F] text-white flex items-center justify-center transition-all active:scale-90 cursor-pointer shadow-lg border border-white/25 backdrop-blur-xs"
                      title="Banner siguiente"
                      aria-label="Banner siguiente"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {/* ── PUNTOS INDICADORES (DOTS) EN LA PARTE SUPERIOR IZQUIERDA (MISMO ESPACIADO A LA ESQUINA) ── */}
      {banners.length > 1 && (
        <div className="absolute top-5 sm:top-6 md:top-7 lg:top-8 left-5 sm:left-6 md:left-7 lg:left-8 z-20 flex items-center gap-1.5 bg-black/45 backdrop-blur-md px-2.5 py-1.5 rounded-full pointer-events-auto border border-white/10 shadow-sm">
          {banners.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setCurrentIndex(idx)}
              className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                idx === currentIndex ? 'w-5 bg-white shadow-xs' : 'w-1.5 bg-white/50 hover:bg-white/80'
              }`}
              title={`Ir al banner ${idx + 1}`}
              aria-label={`Ir al banner ${idx + 1}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
