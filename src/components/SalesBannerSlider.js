import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ChevronRight } from 'lucide-react';

export default function SalesBannerSlider({ banners: propBanners, loading = false }) {
  const banners = Array.isArray(propBanners)
    ? propBanners.filter((b) => b && b.active !== false)
    : [];

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [touchStartX, setTouchStartX] = useState(null);
  const timerRef = useRef(null);

  useEffect(() => {
    if (currentIndex >= banners.length) {
      setCurrentIndex(0);
    }
  }, [banners.length, currentIndex]);

  const handleNext = useCallback(() => {
    if (banners.length <= 1) return;
    setCurrentIndex((prev) => (prev >= banners.length - 1 ? 0 : prev + 1));
  }, [banners.length]);

  const BANNER_DURATION = 5500;

  const handlePrev = useCallback(() => {
    if (banners.length <= 1) return;
    setCurrentIndex((prev) => (prev <= 0 ? banners.length - 1 : prev - 1));
  }, [banners.length]);

  // Temporizador de respaldo sincronizado con la duración del banner
  useEffect(() => {
    if (banners.length <= 1 || isPaused) {
      if (timerRef.current) clearTimeout(timerRef.current);
      return;
    }

    timerRef.current = setTimeout(() => {
      handleNext();
    }, BANNER_DURATION + 120);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [banners.length, isPaused, currentIndex, handleNext]);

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

  const onTouchStart = (e) => {
    setIsPaused(true);
    setTouchStartX(e.touches?.[0]?.clientX ?? null);
  };

  const onTouchEnd = (e) => {
    setIsPaused(false);
    if (touchStartX === null) return;
    const endX = e.changedTouches?.[0]?.clientX ?? touchStartX;
    const diff = endX - touchStartX;
    if (Math.abs(diff) > 40) {
      if (diff < 0) handleNext();
      else handlePrev();
    }
    setTouchStartX(null);
  };

  if (loading && banners.length === 0) {
    return (
      <div className="relative w-full aspect-[1.35/1] xs:aspect-[1.42/1] sm:aspect-[1.75/1] md:aspect-[2.05/1] lg:aspect-[2.38/1] min-h-[245px] xs:min-h-[260px] sm:min-h-[360px] md:min-h-[390px] lg:min-h-[410px] rounded-[26px] sm:rounded-[38px] md:rounded-[44px] overflow-hidden bg-[#EFE8B8]/60 select-none" />
    );
  }

  if (!banners || banners.length === 0) return null;

  return (
    <div
      className="relative w-full aspect-[1.35/1] xs:aspect-[1.42/1] sm:aspect-[1.75/1] md:aspect-[2.05/1] lg:aspect-[2.38/1] min-h-[245px] xs:min-h-[260px] sm:min-h-[360px] md:min-h-[390px] lg:min-h-[410px] rounded-[26px] sm:rounded-[38px] md:rounded-[44px] overflow-hidden bg-[#83563E] select-none group"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {/* Puntos indicadores de los slides en la esquina superior izquierda (color vinotinto) */}
      {banners.length > 1 && (
        <div className="absolute top-4 xs:top-5 sm:top-7 md:top-8 lg:top-7 xl:top-8 left-4 xs:left-5 sm:left-8 md:left-9 lg:left-7 xl:left-8 z-30 flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
          {banners.map((b, idx) => {
            const isDotActive = idx === currentIndex;
            return (
              <button
                key={b.id || idx}
                type="button"
                onClick={() => setCurrentIndex(idx)}
                title={`Banner ${idx + 1}`}
                aria-label={`Ir al banner ${idx + 1}`}
                className={`rounded-full transition-all duration-300 cursor-pointer shadow-xs ${
                  isDotActive
                    ? 'w-5 sm:w-6 h-1.5 sm:h-2 bg-[#501122]'
                    : 'w-1.5 sm:w-2 h-1.5 sm:h-2 bg-[#501122]/40 hover:bg-[#501122]/75'
                }`}
              />
            );
          })}
        </div>
      )}

      {banners.map((banner, idx) => {
        const isActive = idx === currentIndex;
        const hasTextOrBtn = Boolean(
          banner.title || banner.description || (banner.has_button && banner.button_text)
        );

        const defaultImg =
          banner.image ||
          banner.image_desktop ||
          banner.image_tablet ||
          banner.image_mobile ||
          '';
        const mobileImg = banner.image_mobile || defaultImg;
        const tabletImg = banner.image_tablet || banner.image_desktop || defaultImg;
        const desktopImg = banner.image_desktop || defaultImg;

        return (
          <div
            key={banner.id || idx}
            className={`absolute inset-0 w-full h-full transition-opacity duration-500 ease-in-out ${
              isActive
                ? 'opacity-100 pointer-events-auto z-10'
                : 'opacity-0 pointer-events-none z-0'
            }`}
          >
            {/* Imagen de fondo en 3 versiones (Celular, Tablet, Ordenador) sin degradado */}
            <picture className="absolute inset-0 w-full h-full block pointer-events-none select-none">
              {desktopImg && (
                <source media="(min-width: 1024px)" srcSet={desktopImg} />
              )}
              {tabletImg && (
                <source media="(min-width: 640px)" srcSet={tabletImg} />
              )}
              <img
                src={mobileImg}
                alt={banner.title || 'Banner'}
                referrerPolicy="no-referrer"
                loading={isActive ? 'eager' : 'lazy'}
                decoding="async"
                className="w-full h-full object-cover object-center pointer-events-none select-none"
                style={{
                  imageRendering: '-webkit-optimize-contrast',
                  transform: 'translateZ(0)',
                  backfaceVisibility: 'hidden',
                }}
              />
            </picture>

            {/* Contenedor de textos y botón en la parte inferior izquierda */}
            {hasTextOrBtn && (
              <div className="relative z-10 h-full w-full flex flex-col justify-end p-4 xs:p-5 sm:p-8 md:p-9 lg:p-7 xl:p-8">
                <div className="w-full space-y-1 sm:space-y-1.5 max-w-[calc(100%-60px)] sm:max-w-[calc(100%-72px)] lg:max-w-[60%]">
                  {banner.title && (
                    <h2 className="font-sans italic font-semibold text-[20px] sm:text-[28px] md:text-[34px] lg:text-[38px] text-[#FCF6C6] !leading-[1.15] sm:!leading-[1.08] lg:!leading-[1.12] tracking-[-0.01em]">
                      {banner.title}
                    </h2>
                  )}

                  {banner.description && (
                    <p className="font-sans italic font-normal text-[14px] xs:text-[15.5px] sm:text-[20px] md:text-[24px] lg:text-[26px] sm:max-w-2xl lg:max-w-none text-[#FAF3E3]/95 leading-[1.2] sm:leading-[1.24] tracking-[-0.01em] line-clamp-3">
                      {banner.description}
                    </p>
                  )}

                  {banner.has_button && banner.button_text && (
                    <div className="pt-2 sm:pt-4 lg:hidden">
                      <a
                        href={banner.button_url || '#porciones'}
                        onClick={(e) => handleButtonClick(e, banner.button_url || '#porciones')}
                        className="inline-flex items-center justify-center px-5 sm:px-8 py-2 sm:py-3.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-sm border border-white/15 text-[#FAF3E3]/95 italic font-normal text-xs xs:text-sm sm:text-base md:text-[19px] transition-all active:scale-95 cursor-pointer"
                      >
                        <span>{banner.button_text}</span>
                      </a>
                    </div>
                  )}
                </div>

                {/* Botón en ordenador: a la izquierda del botón de flecha del slide */}
                {banner.has_button && banner.button_text && (
                  <div
                    className={`hidden lg:flex items-center absolute lg:bottom-7 xl:bottom-8 z-20 ${
                      banners.length > 1
                        ? 'lg:right-[88px] xl:right-[92px]'
                        : 'lg:right-7 xl:right-8'
                    }`}
                  >
                    <a
                      href={banner.button_url || '#porciones'}
                      onClick={(e) => handleButtonClick(e, banner.button_url || '#porciones')}
                      className="inline-flex items-center justify-center px-7 h-12 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-sm border border-white/15 text-[#FAF3E3]/95 italic font-normal text-[18px] transition-all active:scale-95 cursor-pointer whitespace-nowrap"
                    >
                      <span>{banner.button_text}</span>
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* Botón circular en la esquina inferior derecha para pasar al siguiente banner */}
      {banners.length > 1 && (
        <div className="absolute bottom-4 xs:bottom-5 sm:bottom-8 md:bottom-9 lg:bottom-7 xl:bottom-8 right-4 xs:right-5 sm:right-8 md:right-9 lg:right-7 xl:right-8 z-30 pointer-events-auto">
          <button
            type="button"
            onClick={handleNext}
            className="w-10 h-10 xs:w-11 xs:h-11 sm:w-12 sm:h-12 rounded-full bg-gradient-to-br from-[#2B0612] via-[#560D24] to-[#8C163B] hover:from-[#1F040C] hover:to-[#751130] text-white flex items-center justify-center transition-all active:scale-90 cursor-pointer shadow-lg border border-white/25"
            title="Siguiente banner"
            aria-label="Siguiente banner"
          >
            <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
          </button>
        </div>
      )}

      {/* ── FRANJA DE PROGRESO INFERIOR SUTIL (DE IZQUIERDA A DERECHA EN CADA BANNER) ── */}
      {banners.length > 1 && (
        <div
          className="absolute bottom-0 left-0 right-0 z-30 h-[4px] sm:h-[5px] bg-[#400C1A] overflow-hidden pointer-events-none select-none"
          aria-hidden="true"
        >
          <div
            className="absolute inset-0 w-full h-full bg-[#502211]"
            aria-hidden="true"
          />
          <div
            key={currentIndex}
            onAnimationEnd={handleNext}
            className="relative h-full w-full bg-gradient-to-r from-[#FBF6CA] via-[#FFFEE8] to-[#FFFFFF] shadow-[0_0_10px_rgba(251,246,202,0.8)] origin-left will-change-transform"
            style={{
              animation: `bannerProgressBar ${BANNER_DURATION}ms linear forwards`,
              animationPlayState: isPaused ? 'paused' : 'running',
            }}
          />
        </div>
      )}
    </div>
  );
}
