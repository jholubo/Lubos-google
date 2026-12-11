import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { LogOut, Download, X, Share } from 'lucide-react';
import Avatar from '@/components/Avatar';
import RecordsBar from '@/components/RecordsBar';

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [deferredPrompt, setDeferredPrompt] = useState(() =>
    typeof window !== 'undefined' ? window.__deferredPwaPrompt || null : null
  );
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('lubos_pwa_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    setIsInstalled(standalone);

    const ua = (window.navigator.userAgent || '').toLowerCase();
    const iosDevice = /iphone|ipad|ipod/.test(ua) && !standalone;
    setIsIOS(iosDevice);

    // Ensure manifest and SW are active once inside the authenticated app
    if (!document.querySelector('link[rel="manifest"]')) {
      const link = document.createElement('link');
      link.rel = 'manifest';
      link.href = '/manifest.json';
      document.head.appendChild(link);
    }
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    const onInstallable = () => {
      if (window.__deferredPwaPrompt) {
        setDeferredPrompt(window.__deferredPwaPrompt);
      }
    };
    const onBeforeInstall = (e) => {
      e.preventDefault();
      window.__deferredPwaPrompt = e;
      setDeferredPrompt(e);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      window.__deferredPwaPrompt = null;
      setDeferredPrompt(null);
    };

    window.addEventListener('lubos:pwa-installable', onInstallable);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      window.removeEventListener('lubos:pwa-installable', onInstallable);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    const promptEvent = deferredPrompt || window.__deferredPwaPrompt;
    if (promptEvent && typeof promptEvent.prompt === 'function') {
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice?.outcome === 'accepted') {
          setIsInstalled(true);
        }
      } catch {
        // ignore
      }
      window.__deferredPwaPrompt = null;
      setDeferredPrompt(null);
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  const handleDismissBanner = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem('lubos_pwa_banner_dismissed', '1');
    } catch {
      // ignore
    }
  };

  const handleLogout = () => { logout(); navigate('/app'); };

  const isDelivery = user?.role === 'delivery';
  const showInstallBanner = !isInstalled && !dismissed && (Boolean(deferredPrompt) || isIOS);

  return (
    <div className="min-h-screen bg-[#FBF7F0]">
      {showInstallBanner && (
        <div
          className="md:hidden bg-[#501122] text-[#FBF7F0] px-3.5 py-2 flex items-center justify-between gap-2 shadow-sm border-b border-white/10"
          data-testid="pwa-install-banner"
        >
          <div className="flex items-center gap-2 min-w-0">
            <img src="/isotipo.svg" alt="Lubo's" className="w-6 h-6 rounded-lg shrink-0 bg-white/10 p-0.5" />
            <div className="min-w-0">
              <p className="text-xs font-bold leading-tight truncate">Instalar Lubo&apos;s en tu celular</p>
              <p className="text-[10px] text-[#FBF7F0]/75 leading-tight truncate">Acceso directo y notificaciones</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleInstallClick}
              data-testid="pwa-install-btn"
              className="px-3 py-1 rounded-full bg-[#C27A29] hover:bg-[#A96820] text-white text-[11px] font-bold flex items-center gap-1 shadow-xs transition-colors"
            >
              <Download className="h-3 w-3" />
              <span>Instalar</span>
            </button>
            <button
              type="button"
              onClick={handleDismissBanner}
              data-testid="pwa-dismiss-btn"
              className="p-1 rounded-full text-[#FBF7F0]/70 hover:text-white hover:bg-white/10 transition-colors"
              aria-label="Cerrar aviso"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" data-testid="pwa-ios-guide">
          <div className="w-full max-w-sm rounded-3xl bg-[#FBF7F0] border border-[#501122]/15 p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#501122]">Instalar en iPhone / iPad</h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1 rounded-full text-[#78686C] hover:text-[#501122]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="text-xs text-[#501122] space-y-2 bg-white p-3.5 rounded-2xl border border-[#501122]/10">
              <p className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-[#501122] text-white text-[10px] font-bold flex items-center justify-center shrink-0">1</span>
                <span>Toca el botón <strong>Compartir</strong> <Share className="inline h-3.5 w-3.5 text-[#C27A29]" /> en la barra de Safari.</span>
              </p>
              <p className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-[#501122] text-white text-[10px] font-bold flex items-center justify-center shrink-0">2</span>
                <span>Desliza hacia abajo y selecciona <strong>&ldquo;Agregar a la pantalla de inicio&rdquo;</strong>.</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2.5 rounded-2xl bg-[#501122] text-white text-xs font-bold"
            >
              Entendido
            </button>
          </div>
        </div>
      )}

      {/* Mobile-only top bar (desktop chrome lives in the sidebar of each dashboard; delivery has its own mobile header) */}
      {!isDelivery && (
        <header className="md:hidden sticky top-0 z-50 bg-[#FBF7F0]/90 backdrop-blur-xl border-b border-[#501122]/5 px-4 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <img src="/logo.svg" alt="Lubo's" className="h-6 w-auto" data-testid="header-logo" />
            <div className="flex items-center gap-2">
              <Avatar src={user?.photo_data_url} name={user?.name} size={28} testId="mobile-header-avatar" />
              <button onClick={handleLogout} data-testid="mobile-logout-btn" className="h-8 w-8 flex items-center justify-center rounded-full text-[#501122] hover:bg-[#501122]/5">
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>
      )}
      <main className={`${user?.role === 'admin' ? 'pb-28 md:pb-10' : 'pb-24 md:pb-4'} px-4 py-4 md:px-5 md:py-4`}>
        {children}
      </main>
      <RecordsBar />
    </div>
  );
}
