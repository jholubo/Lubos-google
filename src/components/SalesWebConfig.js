import React, { useState, useEffect, useRef } from 'react';
import {
  Globe,
  Plus,
  Trash2,
  Upload,
  Link as LinkIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  Save,
  ExternalLink,
  Loader2,
  Sparkles,
  Layers,
  MousePointerClick,
  IceCream2,
  Image as ImageIcon,
  ArrowRight,
  Eye,
  EyeOff,
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import api from '@/lib/api';
import { fileToAspect3x2DataUrl, fileToBannerDataUrl } from '@/lib/imageUtils';

const DEFAULT_FLAVOR_GALLERIES = {
  'Clásico': [
    'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=800&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1586040140372-024f2b9ca044?w=800&auto=format&fit=crop&q=80',
  ],
  'Cacao Denso': [
    'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?w=800&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=800&auto=format&fit=crop&q=80',
  ],
  'Pistacho Cream': [
    'https://images.unsplash.com/photo-1587314168485-3236d6710814?w=800&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1551024601-bec78aea704b?w=800&auto=format&fit=crop&q=80',
  ],
  'Nutella Crunch': [
    'https://images.unsplash.com/photo-1541781774459-bb2af2f05b55?w=800&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1559620192-032c4bc4674e?w=800&auto=format&fit=crop&q=80',
  ],
  'Frutos Rojos': [
    'https://images.unsplash.com/photo-1563729784474-d77dbb933a9e?w=800&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1488477181946-6428a0291777?w=800&auto=format&fit=crop&q=80',
  ],
};

const DEFAULT_DESCRIPTIONS = {
  'Clásico': 'El auténtico tiramisú italiano: bizcocho soletilla embebido en espresso recién extraído, crema mascarpone sedosa y cacao puro.',
  'Cacao Denso': 'Para los amantes del chocolate: ganache de cacao venezolano oscuro, mascarpone artesanal y café suave.',
  'Pistacho Cream': 'Auténtica pasta de pistacho tostado de Sicilia, suave crema de mascarpone y textura crocante inconfundible.',
  'Nutella Crunch': 'Capas irresistibles de Nutella cremosa con crocante de avellanas tostadas y mascarpone artesanal.',
  'Frutos Rojos': 'Contraste fresco y delicioso de coulis artesanal de fresas, moras y frambuesas con mascarpone italiano.',
};

const DEFAULT_SALES_BANNERS = [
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

export default function SalesWebConfig({ onSaved }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('banners'); // 'banners' | 'sabores'

  // Flavors state
  const [flavors, setFlavors] = useState([]);
  const [configMap, setConfigMap] = useState({});
  const [selectedFlavorId, setSelectedFlavorId] = useState(null);
  const [urlInput, setUrlInput] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [previewImgIdx, setPreviewImgIdx] = useState(0);
  const fileInputRef = useRef(null);

  // Banners state
  const [banners, setBanners] = useState([]);
  const [selectedBannerId, setSelectedBannerId] = useState(null);
  const [bannerUrlInput, setBannerUrlInput] = useState('');
  const [uploadingBannerImg, setUploadingBannerImg] = useState(false);
  const bannerFileInputRef = useRef(null);

  // Load flavors and sales web config (including banners)
  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const [flavorsRes, configRes] = await Promise.all([
          api.get('/flavors'),
          api.get('/sales-web/config'),
        ]);

        const rawFlavors = Array.isArray(flavorsRes.data) ? flavorsRes.data : [];
        const existingConfig = configRes.data?.config || {};
        const loadedBanners = configRes.data?.banners || existingConfig.__banners || existingConfig.banners || DEFAULT_SALES_BANNERS;

        setFlavors(rawFlavors);
        setBanners(Array.isArray(loadedBanners) && loadedBanners.length > 0 ? loadedBanners : DEFAULT_SALES_BANNERS);
        if (loadedBanners.length > 0) {
          setSelectedBannerId(loadedBanners[0].id);
        }

        // Build merged configMap for flavors
        const initialMap = {};
        rawFlavors.forEach((f) => {
          const saved = existingConfig[f.id] || existingConfig[f.name] || {};
          const fallbackGallery =
            DEFAULT_FLAVOR_GALLERIES[f.name] ||
            (f.image ? [f.image] : ['https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=800&auto=format&fit=crop&q=80']);

          initialMap[f.id] = {
            visible_on_web: saved.visible_on_web !== false,
            web_title: saved.web_title || f.name,
            web_highlight: saved.web_highlight || saved.highlight_text || '',
            highlight_text: saved.web_highlight || saved.highlight_text || '',
            web_description:
              saved.web_description ||
              f.description ||
              DEFAULT_DESCRIPTIONS[f.name] ||
              'Delicioso tiramisú artesanal elaborado con ingredientes de primera calidad.',
            web_images:
              Array.isArray(saved.web_images) && saved.web_images.length > 0
                ? saved.web_images
                : fallbackGallery,
          };
        });

        setConfigMap(initialMap);
        if (rawFlavors.length > 0 && !selectedFlavorId) {
          setSelectedFlavorId(rawFlavors[0].id);
        }
      } catch (err) {
        console.error('Error loading sales web config:', err);
        toast.error('Error al cargar la configuración de la web');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  // Current selected banner
  const currentBanner = banners.find((b) => b.id === selectedBannerId) || banners[0] || null;

  const updateCurrentBanner = (updates) => {
    if (!currentBanner) return;
    setBanners((prev) =>
      prev.map((b) => (b.id === currentBanner.id ? { ...b, ...updates } : b))
    );
  };

  const handleAddBanner = () => {
    const newId = `banner_${Date.now()}`;
    const newBanner = {
      id: newId,
      title: 'Nuevo Banner Promocional',
      description: 'Escribe aquí el texto descriptivo del banner para destacar tus productos o promociones.',
      image: 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=1200&auto=format&fit=crop&q=80',
      has_button: true,
      button_text: 'Pedir Ahora',
      button_url: '#porciones',
      active: true,
    };
    setBanners((prev) => [...prev, newBanner]);
    setSelectedBannerId(newId);
    toast.success('Nuevo banner añadido. Personalízalo y guarda cambios.');
  };

  const handleDeleteBanner = (bannerId) => {
    if (banners.length <= 1) {
      toast.error('Debe haber al menos 1 banner en la tienda');
      return;
    }
    const filtered = banners.filter((b) => b.id !== bannerId);
    setBanners(filtered);
    if (selectedBannerId === bannerId) {
      setSelectedBannerId(filtered[0]?.id || null);
    }
    toast.info('Banner eliminado');
  };

  const handleMoveBannerUp = (index) => {
    if (index <= 0) return;
    const newBanners = [...banners];
    const temp = newBanners[index - 1];
    newBanners[index - 1] = newBanners[index];
    newBanners[index] = temp;
    setBanners(newBanners);
  };

  const handleMoveBannerDown = (index) => {
    if (index >= banners.length - 1) return;
    const newBanners = [...banners];
    const temp = newBanners[index + 1];
    newBanners[index + 1] = newBanners[index];
    newBanners[index] = temp;
    setBanners(newBanners);
  };

  // Upload background image for current banner
  const handleBannerFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Por favor selecciona un archivo de imagen');
      return;
    }

    setUploadingBannerImg(true);
    try {
      const dataUrl = await fileToBannerDataUrl(file, 1200, 540, 0.84);
      if (!dataUrl) throw new Error('No se pudo procesar la imagen');

      updateCurrentBanner({ image: dataUrl });
      toast.success('Imagen de fondo del banner actualizada');
    } catch (err) {
      console.error('Error uploading banner image:', err);
      toast.error('Error al procesar la imagen del banner');
    } finally {
      setUploadingBannerImg(false);
      if (bannerFileInputRef.current) bannerFileInputRef.current.value = '';
    }
  };

  const handleAddBannerUrl = () => {
    const trimmed = bannerUrlInput.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('data:image')) {
      toast.error('Ingresa una URL válida que empiece por https://');
      return;
    }
    updateCurrentBanner({ image: trimmed });
    setBannerUrlInput('');
    toast.success('Imagen de fondo actualizada por URL');
  };

  // Flavors helpers
  const currentFlavor = flavors.find((f) => f.id === selectedFlavorId);
  const currentConfig = (selectedFlavorId && configMap[selectedFlavorId]) || {
    visible_on_web: true,
    web_title: '',
    web_highlight: '',
    highlight_text: '',
    web_description: '',
    web_images: [],
  };

  const updateCurrentConfig = (updates) => {
    if (!selectedFlavorId) return;
    setConfigMap((prev) => ({
      ...prev,
      [selectedFlavorId]: {
        ...prev[selectedFlavorId],
        ...updates,
      },
    }));
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Por favor selecciona un archivo de imagen');
      return;
    }

    setUploadingImage(true);
    try {
      const dataUrl = await fileToAspect3x2DataUrl(file, 840, 560, 0.88);
      if (!dataUrl) throw new Error('No se pudo procesar la imagen');

      const existingImages = currentConfig.web_images || [];
      updateCurrentConfig({
        web_images: [...existingImages, dataUrl],
      });
      toast.success('Imagen añadida a la galería');
    } catch (err) {
      console.error('Error processing image:', err);
      toast.error('Error al procesar la imagen');
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('data:image')) {
      toast.error('Ingresa una URL válida que empiece por https://');
      return;
    }

    const existingImages = currentConfig.web_images || [];
    updateCurrentConfig({
      web_images: [...existingImages, trimmed],
    });
    setUrlInput('');
    toast.success('Imagen añadida a la galería');
  };

  const handleMakeCover = (index) => {
    if (index === 0) return;
    const images = [...(currentConfig.web_images || [])];
    const [selected] = images.splice(index, 1);
    images.unshift(selected);
    updateCurrentConfig({ web_images: images });
    setPreviewImgIdx(0);
    toast.success('Imagen fijada como portada principal');
  };

  const handleMoveLeft = (index) => {
    if (index <= 0) return;
    const images = [...(currentConfig.web_images || [])];
    const temp = images[index - 1];
    images[index - 1] = images[index];
    images[index] = temp;
    updateCurrentConfig({ web_images: images });
  };

  const handleMoveRight = (index) => {
    const images = [...(currentConfig.web_images || [])];
    if (index >= images.length - 1) return;
    const temp = images[index + 1];
    images[index + 1] = images[index];
    images[index] = temp;
    updateCurrentConfig({ web_images: images });
  };

  const handleRemoveImage = (index) => {
    const images = [...(currentConfig.web_images || [])];
    images.splice(index, 1);
    updateCurrentConfig({ web_images: images });
    if (previewImgIdx >= images.length) {
      setPreviewImgIdx(Math.max(0, images.length - 1));
    }
    toast.info('Imagen eliminada de la galería');
  };

  // Save all config changes (flavors and banners) to backend
  const handleSave = async () => {
    setSaving(true);
    try {
      await Promise.all([
        api.put('/sales-web/config', { config: configMap, banners }),
        api.put('/sales-web/banners', { banners }),
      ]);
      toast.success('Configuración y banners guardados con éxito');
      if (onSaved) onSaved();
    } catch (err) {
      console.error('Error saving sales web config:', err);
      toast.error('Error al guardar la configuración');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-3xl p-10 border border-[#501122]/10 shadow-xs flex flex-col items-center justify-center gap-3 text-sm text-[#78686C]">
        <Loader2 className="w-8 h-8 animate-spin text-[#C27A29]" />
        <span>Cargando configuración de la web de ventas...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── HEADER BANNER ── */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#501122]/15 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[#501122]">
            <Globe className="h-5 w-5 text-[#C27A29]" />
            <h2 className="font-heading font-extrabold text-lg sm:text-xl text-[#501122]">
              Configuración Web de Ventas (/lubos)
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-[#78686C]">
            Configura los banners iniciales del slider, botón de acción y personaliza fotos y textos del menú de porciones.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <a
            href="/lubos"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#FAF7F2] hover:bg-[#F3EBE0] text-[#501122] border border-[#501122]/15 text-xs font-bold transition-all active:scale-95 shadow-2xs"
            title="Ver la página de ventas en vivo"
          >
            <ExternalLink className="h-3.5 w-3.5 text-[#C27A29]" />
            <span>Ver web /lubos</span>
          </a>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-white font-bold text-xs sm:text-sm transition-all shadow-md active:scale-95 disabled:opacity-70 cursor-pointer"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#C27A29]" />
            ) : (
              <Save className="h-4 w-4 text-[#C27A29]" />
            )}
            <span>{saving ? 'Guardando...' : 'Guardar Cambios'}</span>
          </button>
        </div>
      </div>

      {/* ── NAVEGACIÓN POR PESTAÑAS: BANNERS vs SABORES ── */}
      <div className="flex items-center gap-2 border-b border-[#501122]/10 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('banners')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'banners'
              ? 'bg-[#501122] text-white shadow-sm'
              : 'bg-white hover:bg-[#F5EDE4] text-[#501122] border border-[#501122]/15'
          }`}
        >
          <Sparkles className="w-4 h-4 text-amber-300" />
          <span>Apartado de Banners ({banners.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('sabores')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'sabores'
              ? 'bg-[#501122] text-white shadow-sm'
              : 'bg-white hover:bg-[#F5EDE4] text-[#501122] border border-[#501122]/15'
          }`}
        >
          <IceCream2 className="w-4 h-4 text-[#C27A29]" />
          <span>Catálogo de Sabores (Galería 3:2)</span>
        </button>
      </div>

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* ── APARTADO 1: BANNERS DEL SLIDER DE LA WEB DE VENTAS ── */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'banners' && (
        <div className="space-y-6">
          {/* Header de la sección de banners con botón de nuevo banner */}
          <div className="bg-[#FAF7F2] p-4 sm:p-5 rounded-3xl border border-[#501122]/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="font-heading font-extrabold text-base text-[#501122] flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#C27A29]" />
                Slider de Banners de /lubos
              </h3>
              <p className="text-xs text-[#78686C]">
                Aparecen al comienzo de la página con flechas de paso, puntos de navegación y animación de desvanecimiento con blur al pasar automáticamente.
              </p>
            </div>

            <button
              type="button"
              onClick={handleAddBanner}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-white text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4 text-amber-300" />
              <span>Nuevo Banner</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* ── COLUMNA IZQUIERDA: LISTA Y REORDENAMIENTO DE BANNERS (5 cols) ── */}
            <div className="lg:col-span-5 bg-white rounded-3xl p-4 sm:p-5 border border-[#501122]/15 shadow-sm space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-[#501122]/10">
                <span className="font-heading font-extrabold text-xs uppercase tracking-wider text-[#501122]">
                  Banners del Slider ({banners.length})
                </span>
                <span className="text-[11px] text-[#78686C]">
                  Selecciona uno para editarlo
                </span>
              </div>

              <div className="space-y-2.5">
                {banners.map((banner, index) => {
                  const isSelected = banner.id === selectedBannerId;
                  return (
                    <div
                      key={banner.id}
                      onClick={() => setSelectedBannerId(banner.id)}
                      className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center gap-3 ${
                        isSelected
                          ? 'bg-[#FFFEE8] border-[#501122] ring-2 ring-[#501122]/15 shadow-sm'
                          : 'bg-[#FAF7F2] hover:bg-[#F3EBE0] border-[#501122]/10'
                      }`}
                    >
                      {/* Miniatura del banner */}
                      <div className="relative w-16 h-12 rounded-xl overflow-hidden bg-neutral-200 shrink-0 border border-black/10">
                        <img
                          src={banner.image}
                          alt={banner.title}
                          className="w-full h-full object-cover object-center"
                        />
                        <span className="absolute bottom-0.5 right-0.5 px-1 py-0.2 bg-black/60 text-white text-[9px] font-mono rounded">
                          #{index + 1}
                        </span>
                      </div>

                      {/* Info resumida */}
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <h4 className="font-heading font-extrabold text-xs text-[#501122] truncate">
                            {banner.title || 'Sin título'}
                          </h4>
                          <span
                            className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                              banner.active !== false ? 'bg-emerald-500' : 'bg-neutral-300'
                            }`}
                            title={banner.active !== false ? 'Activo en web' : 'Pausado'}
                          />
                        </div>

                        <p className="text-[11px] text-[#78686C] line-clamp-1">
                          {banner.description || 'Sin descripción'}
                        </p>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {banner.has_button ? (
                            <span className="inline-flex items-center gap-1 text-[9.5px] font-bold text-[#501122] bg-[#F5EEB8] px-1.5 py-0.5 rounded border border-[#501122]/15">
                              <MousePointerClick className="w-2.5 h-2.5" />
                              {banner.button_text || 'Botón activo'}
                            </span>
                          ) : (
                            <span className="text-[9.5px] text-[#78686C] bg-neutral-100 px-1.5 py-0.5 rounded">
                              Sin botón
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Acciones de reordenar y eliminar */}
                      <div className="flex flex-col gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => handleMoveBannerUp(index)}
                          className="w-6 h-6 rounded-md bg-white hover:bg-neutral-100 text-[#501122] border border-[#501122]/15 flex items-center justify-center disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                          title="Mover arriba"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={index === banners.length - 1}
                          onClick={() => handleMoveBannerDown(index)}
                          className="w-6 h-6 rounded-md bg-white hover:bg-neutral-100 text-[#501122] border border-[#501122]/15 flex items-center justify-center disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                          title="Mover abajo"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteBanner(banner.id)}
                          className="w-6 h-6 rounded-md bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 flex items-center justify-center cursor-pointer"
                          title="Eliminar banner"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ── COLUMNA DERECHA: FORMULARIO DE EDICIÓN DEL BANNER SELECCIONADO (7 cols) ── */}
            {currentBanner && (
              <div className="lg:col-span-7 bg-white rounded-3xl p-5 sm:p-7 border border-[#501122]/15 shadow-sm space-y-6">
                <div className="flex items-center justify-between pb-4 border-b border-[#501122]/10">
                  <div className="space-y-0.5">
                    <h3 className="font-heading font-extrabold text-base sm:text-lg text-[#501122]">
                      Editar Banner: {currentBanner.title}
                    </h3>
                    <p className="text-[11px] text-[#78686C]">
                      ID: <span className="font-mono">{currentBanner.id}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className={`text-xs font-bold ${currentBanner.active !== false ? 'text-emerald-700' : 'text-[#78686C]'}`}>
                      {currentBanner.active !== false ? 'Banner Visible' : 'Banner Oculto'}
                    </span>
                    <Switch
                      checked={currentBanner.active !== false}
                      onCheckedChange={(checked) => updateCurrentBanner({ active: checked })}
                      className="data-[state=checked]:bg-[#2E7D32] cursor-pointer"
                    />
                  </div>
                </div>

                {/* 1. TÍTULO DEL BANNER */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#501122] block">
                    Título principal del Banner *
                  </label>
                  <input
                    type="text"
                    value={currentBanner.title}
                    onChange={(e) => updateCurrentBanner({ title: e.target.value })}
                    placeholder="Ej: Auténtico Tiramisú Italiano"
                    className="w-full bg-[#FAF7F2] border border-[#501122]/20 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                  />
                  <p className="text-[11px] text-[#78686C]">
                    Texto grande y llamativo que se lee sobre la imagen de fondo.
                  </p>
                </div>

                {/* 2. TEXTO DE DESCRIPCIÓN */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#501122] block">
                    Texto de descripción *
                  </label>
                  <textarea
                    rows={3}
                    value={currentBanner.description}
                    onChange={(e) => updateCurrentBanner({ description: e.target.value })}
                    placeholder="Describe la experiencia, ingredientes, o mensaje de la promoción..."
                    className="w-full bg-[#FAF7F2] border border-[#501122]/20 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/30 leading-relaxed shadow-2xs resize-none"
                  />
                </div>

                {/* 3. IMAGEN DE FONDO (SUBIDA + URL) */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <label className="text-xs font-extrabold text-[#501122] block">
                        Imagen de Fondo del Banner *
                      </label>
                      <p className="text-[11px] text-[#78686C]">
                        Recomendado: imagen panorámica horizontal (1200x540 o ~21:9).
                      </p>
                    </div>
                  </div>

                  {/* Vista previa miniatura de la imagen del banner */}
                  <div className="relative aspect-[21/9] min-h-[140px] max-h-[200px] w-full rounded-2xl overflow-hidden border border-[#501122]/20 bg-neutral-100">
                    <img
                      src={currentBanner.image}
                      alt={currentBanner.title}
                      className="w-full h-full object-cover object-center"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent pointer-events-none" />
                    <div className="absolute bottom-3 left-3 right-3 text-white">
                      <p className="font-heading font-extrabold text-sm drop-shadow-md truncate">
                        {currentBanner.title}
                      </p>
                      <p className="text-[11px] text-white/80 line-clamp-1">
                        {currentBanner.description}
                      </p>
                    </div>
                  </div>

                  {/* Botón de subida de archivo */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                    <input
                      ref={bannerFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/jpg"
                      onChange={handleBannerFileUpload}
                      className="hidden"
                    />

                    <button
                      type="button"
                      disabled={uploadingBannerImg}
                      onClick={() => bannerFileInputRef.current?.click()}
                      className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#FAF7F2] hover:bg-[#F3EBE0] border border-[#501122]/20 text-[#501122] font-bold text-xs transition-all shadow-2xs active:scale-95 cursor-pointer disabled:opacity-60"
                    >
                      {uploadingBannerImg ? (
                        <Loader2 className="h-4 w-4 animate-spin text-[#C27A29]" />
                      ) : (
                        <Upload className="h-4 w-4 text-[#C27A29]" />
                      )}
                      <span>{uploadingBannerImg ? 'Optimizando banner...' : 'Subir imagen de fondo desde tu dispositivo'}</span>
                    </button>
                  </div>

                  {/* Campo de URL directa */}
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#78686C]" />
                      <input
                        type="url"
                        value={bannerUrlInput}
                        onChange={(e) => setBannerUrlInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddBannerUrl();
                          }
                        }}
                        placeholder="O pega la URL de una foto (https://...)"
                        className="w-full bg-[#FAF7F2] border border-[#501122]/20 rounded-xl pl-9 pr-3 py-2 text-xs text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleAddBannerUrl}
                      disabled={!bannerUrlInput.trim()}
                      className="px-3.5 py-2 rounded-xl bg-[#501122] hover:bg-[#3F0D1B] text-white text-xs font-bold transition-all active:scale-95 disabled:opacity-50 cursor-pointer shrink-0 shadow-2xs"
                    >
                      Aplicar URL
                    </button>
                  </div>
                </div>

                {/* 4. CONFIGURACIÓN DEL BOTÓN DE ACCIÓN */}
                <div className="pt-4 border-t border-[#501122]/10 space-y-4">
                  <div className="flex items-center justify-between p-3.5 bg-[#FAF7F2] rounded-2xl border border-[#501122]/15">
                    <div className="space-y-0.5">
                      <label className="text-xs font-extrabold text-[#501122] flex items-center gap-1.5">
                        <MousePointerClick className="w-4 h-4 text-[#C27A29]" />
                        <span>Activar cuando lleva un botón</span>
                      </label>
                      <p className="text-[11px] text-[#78686C]">
                        Muestra un botón interactivo (Call To Action) sobre el banner.
                      </p>
                    </div>

                    <Switch
                      checked={Boolean(currentBanner.has_button)}
                      onCheckedChange={(checked) => updateCurrentBanner({ has_button: checked })}
                      className="data-[state=checked]:bg-[#501122] cursor-pointer"
                    />
                  </div>

                  {/* Campos visibles cuando se activa el botón */}
                  {currentBanner.has_button && (
                    <div className="p-4 bg-[#FFFEE8] rounded-2xl border border-[#501122]/20 space-y-4 animate-in fade-in duration-200">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {/* Texto del botón */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-[#501122] block">
                            Texto del Botón *
                          </label>
                          <input
                            type="text"
                            value={currentBanner.button_text || ''}
                            onChange={(e) => updateCurrentBanner({ button_text: e.target.value })}
                            placeholder="Ej: Pedir Ahora, Ver Menú..."
                            className="w-full bg-white border border-[#501122]/20 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                          />
                        </div>

                        {/* URL del botón */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-[#501122] block">
                            URL o enlace del Botón *
                          </label>
                          <input
                            type="text"
                            value={currentBanner.button_url || ''}
                            onChange={(e) => updateCurrentBanner({ button_url: e.target.value })}
                            placeholder="Ej: #porciones, /lubos#porciones, https://..."
                            className="w-full bg-white border border-[#501122]/20 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-[#78686C]">
                        <span className="font-semibold text-[#501122]">Tip:</span>
                        <span>
                          Usa <code className="bg-[#FAF7F2] px-1.5 py-0.5 rounded font-mono font-bold text-[#501122]">#porciones</code> para deslizar automáticamente hasta la carta de sabores de la tienda.
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* 5. VISTA PREVIA SIMULADA DEL BANNER */}
                <div className="pt-2 border-t border-[#501122]/10 space-y-2">
                  <span className="text-xs font-extrabold text-[#501122] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#C27A29]" />
                    Vista previa de cómo se verá en /lubos:
                  </span>

                  <div className="relative w-full aspect-[21/9] min-h-[170px] max-h-[220px] rounded-2xl overflow-hidden shadow-sm border border-[#501122]/20 bg-[#2E0B14]">
                    <img
                      src={currentBanner.image}
                      alt={currentBanner.title}
                      className="absolute inset-0 w-full h-full object-cover object-center"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/20 pointer-events-none" />
                    <div className="absolute inset-0 bg-gradient-to-r from-black/60 via-transparent to-transparent pointer-events-none" />

                    <div className="relative z-10 h-full flex flex-col justify-end p-4 sm:p-5 space-y-2 max-w-lg">
                      <h3 className="font-heading font-extrabold text-base sm:text-lg text-white drop-shadow-md leading-tight">
                        {currentBanner.title || 'Título del Banner'}
                      </h3>
                      <p className="text-[11px] sm:text-xs text-white/90 leading-relaxed line-clamp-2">
                        {currentBanner.description || 'Descripción del banner...'}
                      </p>

                      <div className="flex items-center justify-between gap-2 pt-1 w-full">
                        {currentBanner.has_button && currentBanner.button_text ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-[#2A050E] via-[#521122] to-[#8C1D3B] border border-[#FFFEE8]/35 text-[#FFFEE8] font-bold text-[11px] shadow-sm">
                            <span>{currentBanner.button_text}</span>
                            <ArrowRight className="w-3 h-3" />
                          </span>
                        ) : (
                          <div />
                        )}

                        {/* Flechas simuladas en la misma fila inferior derecha */}
                        <div className="flex items-center gap-1.5 shrink-0 pointer-events-none">
                          <div className="w-6 h-6 rounded-full bg-gradient-to-br from-[#2A050E] via-[#521122] to-[#8C1D3B] text-white flex items-center justify-center border border-white/20 shadow-xs">
                            <ChevronLeft className="w-3 h-3" />
                          </div>
                          <div className="w-6 h-6 rounded-full bg-gradient-to-br from-[#2A050E] via-[#521122] to-[#8C1D3B] text-white flex items-center justify-center border border-white/20 shadow-xs">
                            <ChevronRight className="w-3 h-3" />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Dots simulados en la parte superior izquierda */}
                    <div className="absolute top-3 left-3 z-10 flex items-center gap-1 bg-black/40 backdrop-blur-xs px-2 py-0.5 rounded-full pointer-events-none">
                      {banners.map((_, idx) => (
                        <div
                          key={idx}
                          className={`h-1 rounded-full transition-all ${
                            banners[idx]?.id === currentBanner.id ? 'w-3.5 bg-white' : 'w-1 bg-white/50'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* ── APARTADO 2: CATÁLOGO DE SABORES Y GALERÍA 3:2 ── */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'sabores' && (
        <div className="space-y-6">
          {/* SELECTOR DE SABORES (CHIPS / TABS) */}
          <div className="bg-[#FAF7F2] p-2 rounded-2xl border border-[#501122]/10">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
              {flavors.map((flavor) => {
                const cfg = configMap[flavor.id] || {};
                const isVisible = cfg.visible_on_web !== false;
                const isSelected = flavor.id === selectedFlavorId;

                return (
                  <button
                    key={flavor.id}
                    type="button"
                    onClick={() => {
                      setSelectedFlavorId(flavor.id);
                      setPreviewImgIdx(0);
                    }}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer select-none ${
                      isSelected
                        ? 'bg-[#501122] text-white shadow-sm'
                        : 'bg-white hover:bg-[#F5EDE4] text-[#501122] border border-[#501122]/10'
                    }`}
                  >
                    <span>{cfg.web_title || flavor.name}</span>
                    <span
                      className={`inline-block w-2 h-2 rounded-full ${
                        isVisible ? 'bg-emerald-400' : 'bg-neutral-300'
                      }`}
                      title={isVisible ? 'Visible en /lubos' : 'Oculto en /lubos'}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {currentFlavor && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* COLUMNA IZQUIERDA: FORMULARIO DE EDICIÓN DEL SABOR (7 cols) */}
              <div className="lg:col-span-7 bg-white rounded-3xl p-5 sm:p-7 border border-[#501122]/15 shadow-sm space-y-6">
                {/* Header del sabor & Switch de visibilidad */}
                <div className="flex items-center justify-between pb-4 border-b border-[#501122]/10">
                  <div>
                    <h3 className="font-heading font-extrabold text-base sm:text-lg text-[#501122]">
                      {currentConfig.web_title || currentFlavor.name}
                    </h3>
                    <span className="text-[11px] text-[#78686C]">
                      Sabor base en sistema: <strong>{currentFlavor.name}</strong> (${currentFlavor.price_usd} USD)
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className={`text-xs font-bold ${currentConfig.visible_on_web ? 'text-emerald-700' : 'text-[#78686C]'}`}>
                      {currentConfig.visible_on_web ? 'Visible en la Web' : 'Oculto'}
                    </span>
                    <Switch
                      checked={currentConfig.visible_on_web}
                      onCheckedChange={(checked) => updateCurrentConfig({ visible_on_web: checked })}
                      className="data-[state=checked]:bg-[#2E7D32] cursor-pointer"
                    />
                  </div>
                </div>

                {/* Campo: Título en la Web */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#501122] block">
                    Título mostrado en la web /lubos *
                  </label>
                  <input
                    type="text"
                    value={currentConfig.web_title}
                    onChange={(e) => updateCurrentConfig({ web_title: e.target.value })}
                    placeholder={currentFlavor.name}
                    className="w-full bg-[#FAF7F2] border border-[#501122]/20 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                  />
                  <p className="text-[11px] text-[#78686C]">
                    Puedes colocar un nombre comercial más llamativo para la tienda online.
                  </p>
                </div>

                {/* Campo: Texto destacado / Peso */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#501122] flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[#C27A29]" />
                      <span>Texto destacado / Peso (ej: 180g)</span>
                    </label>
                    <span className="text-[10px] text-[#78686C] font-semibold">Opcional</span>
                  </div>
                  <input
                    type="text"
                    value={currentConfig.web_highlight || ''}
                    onChange={(e) =>
                      updateCurrentConfig({
                        web_highlight: e.target.value,
                        highlight_text: e.target.value,
                      })
                    }
                    placeholder="Ej: 180g, 250g, ~200g, Edición Especial..."
                    className="w-full bg-[#FAF7F2] border border-[#501122]/20 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs placeholder:text-neutral-400"
                  />
                  <p className="text-[11px] text-[#78686C]">
                    Coloca el peso de la porción (ej: <strong>180g</strong>) o un texto especial para destacarlo en la tarjeta del producto.
                  </p>
                </div>

                {/* Campo: Descripción en la Web */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#501122] block">
                    Descripción del sabor en la web *
                  </label>
                  <textarea
                    rows={3}
                    value={currentConfig.web_description}
                    onChange={(e) => updateCurrentConfig({ web_description: e.target.value })}
                    placeholder="Describe la textura, ingredientes y experiencia de este sabor..."
                    className="w-full bg-[#FAF7F2] border border-[#501122]/20 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/30 leading-relaxed shadow-2xs resize-none"
                  />
                </div>

                {/* Galería de imágenes (Slider 3:2) */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <label className="text-xs font-extrabold text-[#501122] block">
                        Galería de imágenes (Proporción 3:2)
                      </label>
                      <p className="text-[11px] text-[#78686C]">
                        La primera imagen será la <strong>Portada</strong>. Las demás imágenes forman el slider.
                      </p>
                    </div>
                  </div>

                  {/* Lista de fotos en miniatura */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {(currentConfig.web_images || []).map((imgUrl, index) => {
                      const isCover = index === 0;
                      return (
                        <div
                          key={index}
                          className={`relative rounded-2xl overflow-hidden border ${
                            isCover ? 'border-[#501122] ring-2 ring-[#501122]/20' : 'border-[#501122]/15'
                          } bg-[#FAF7F2] group`}
                        >
                          <div className="aspect-[3/2] w-full overflow-hidden">
                            <img
                              src={imgUrl}
                              alt={`Foto ${index + 1}`}
                              className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform"
                            />
                          </div>

                          {isCover && (
                            <span className="absolute top-2 left-2 bg-[#501122] text-white text-[9.5px] font-bold px-2 py-0.5 rounded-full shadow-xs">
                              Portada
                            </span>
                          )}

                          <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button
                              type="button"
                              onClick={() => handleRemoveImage(index)}
                              className="w-6 h-6 rounded-full bg-red-600 text-white flex items-center justify-center hover:bg-red-700 shadow-xs cursor-pointer"
                              title="Eliminar foto"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>

                          {/* Controles de orden */}
                          <div className="p-1.5 bg-white flex items-center justify-between border-t border-[#501122]/10 text-xs">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={index === 0}
                                onClick={() => handleMoveLeft(index)}
                                className="w-6 h-6 rounded-lg bg-[#FAF7F2] hover:bg-neutral-200 text-[#501122] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                title="Mover a la izquierda"
                              >
                                <ChevronLeft className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={index === (currentConfig.web_images?.length || 1) - 1}
                                onClick={() => handleMoveRight(index)}
                                className="w-6 h-6 rounded-lg bg-[#FAF7F2] hover:bg-neutral-200 text-[#501122] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                title="Mover a la derecha"
                              >
                                <ChevronRight className="h-3 w-3" />
                              </button>
                            </div>

                            {!isCover && (
                              <button
                                type="button"
                                onClick={() => handleMakeCover(index)}
                                className="text-[10px] font-bold text-[#C27A29] hover:text-[#501122] cursor-pointer"
                              >
                                Hacer Portada
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Botones para agregar nuevas fotos */}
                  <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/jpg"
                      onChange={handleFileUpload}
                      className="hidden"
                    />

                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#FAF7F2] hover:bg-[#F3EBE0] border border-[#501122]/20 text-[#501122] font-bold text-xs transition-all shadow-2xs active:scale-95 cursor-pointer disabled:opacity-60"
                    >
                      {uploadingImage ? (
                        <Loader2 className="h-4 w-4 animate-spin text-[#C27A29]" />
                      ) : (
                        <Upload className="h-4 w-4 text-[#C27A29]" />
                      )}
                      <span>{uploadingImage ? 'Procesando en 3:2...' : 'Subir foto desde dispositivo (3:2)'}</span>
                    </button>
                  </div>

                  {/* Añadir imagen por enlace URL */}
                  <div className="flex items-center gap-2 pt-1">
                    <div className="relative flex-1">
                      <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#78686C]" />
                      <input
                        type="url"
                        value={urlInput}
                        onChange={(e) => setUrlInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddUrl();
                          }
                        }}
                        placeholder="O pega el enlace de una imagen (https://...)"
                        className="w-full bg-[#FAF7F2] border border-[#501122]/20 rounded-xl pl-9 pr-3 py-2 text-xs text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleAddUrl}
                      disabled={!urlInput.trim()}
                      className="px-3.5 py-2 rounded-xl bg-[#501122] hover:bg-[#3F0D1B] text-white text-xs font-bold transition-all active:scale-95 disabled:opacity-50 cursor-pointer shrink-0 shadow-2xs"
                    >
                      Añadir URL
                    </button>
                  </div>
                </div>
              </div>

              {/* COLUMNA DERECHA: VISTA PREVIA EN VIVO DE LA TARJETA DE SABOR (5 cols) */}
              <div className="lg:col-span-5 bg-white rounded-3xl p-5 sm:p-6 border border-[#501122]/15 shadow-sm space-y-4 sticky top-6">
                <div className="flex items-center justify-between pb-2 border-b border-[#501122]/10">
                  <span className="font-heading font-extrabold text-xs uppercase tracking-wider text-[#501122] flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[#C27A29]" />
                    <span>Vista Previa en /lubos</span>
                  </span>
                  <span className="text-[10px] text-[#78686C] font-semibold">
                    Proporción 3:2
                  </span>
                </div>

                {/* Tarjeta simulada exactamente como se verá en el slider de /lubos */}
                <div className="max-w-[320px] mx-auto bg-white rounded-3xl border border-[#501122]/15 shadow-md overflow-hidden flex flex-col justify-between">
                  <div className="relative aspect-[3/2] w-full overflow-hidden bg-[#FAF7F2] select-none group">
                    {currentConfig.web_images?.length > 0 ? (
                      <>
                        <img
                          src={currentConfig.web_images[previewImgIdx] || currentConfig.web_images[0]}
                          alt="Preview"
                          className="w-full h-full object-cover object-center transition-all duration-300"
                        />

                        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent pointer-events-none" />

                        <div className="absolute top-2 left-2 z-10 filter drop-shadow-sm pointer-events-none">
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#DCF8C6] text-[#111B21] text-[9.5px] font-bold border border-[#BDE5A7]">
                            <span>¡Disponible!</span>
                          </div>
                        </div>

                        {currentConfig.web_images.length > 1 && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewImgIdx((prev) =>
                                  prev <= 0 ? currentConfig.web_images.length - 1 : prev - 1
                                )
                              }
                              className="absolute left-2 top-1/2 -translate-y-1/2 z-10 w-6 h-6 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center transition-all cursor-pointer shadow-xs"
                              title="Foto anterior"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewImgIdx((prev) =>
                                  prev >= currentConfig.web_images.length - 1 ? 0 : prev + 1
                                )
                              }
                              className="absolute right-2 top-1/2 -translate-y-1/2 z-10 w-6 h-6 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center transition-all cursor-pointer shadow-xs"
                              title="Foto siguiente"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>

                            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 bg-black/40 backdrop-blur-xs px-2 py-0.5 rounded-full pointer-events-none">
                              {currentConfig.web_images.map((_, idx) => (
                                <div
                                  key={idx}
                                  className={`h-1.5 rounded-full transition-all ${
                                    idx === previewImgIdx ? 'w-3 bg-white' : 'w-1.5 bg-white/50'
                                  }`}
                                />
                              ))}
                            </div>
                          </>
                        )}
                      </>
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-neutral-400">
                        Sin imágenes agregadas
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <h4 className="font-heading font-extrabold text-sm sm:text-base text-[#501122] leading-snug line-clamp-1">
                        {currentConfig.web_title || currentFlavor.name}
                      </h4>

                      {(currentConfig.web_highlight || currentConfig.highlight_text) && (
                        <div className="flex items-center">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FAF7F2] text-[#501122] text-[10px] sm:text-[10.5px] font-black border border-[#501122]/15 shadow-2xs">
                            <span>{currentConfig.web_highlight || currentConfig.highlight_text}</span>
                          </span>
                        </div>
                      )}

                      <p className="text-[11px] text-[#6A5357] line-clamp-2 leading-relaxed">
                        {currentConfig.web_description || currentFlavor.description}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#501122]/10 mt-auto">
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-baseline gap-1">
                          <span className="font-heading font-black text-[#501122] text-base sm:text-lg tracking-tight leading-none">
                            ${Number(currentFlavor.price_usd).toFixed(0)}
                          </span>
                          <span className="text-[9px] font-extrabold uppercase text-[#78686C] tracking-wider leading-none">
                            bcv
                          </span>
                        </div>
                        <span className="text-[9.5px] text-[#78686C] font-semibold leading-tight mt-0.5">
                          ~ {Math.round(currentFlavor.price_usd * 36.5).toLocaleString('es-VE')} Bs
                        </span>
                      </div>

                      <div className="flex items-center gap-1 bg-[#FAF7F2] p-0.5 rounded-full border border-[#501122]/20 shadow-xs">
                        <button
                          type="button"
                          className="h-7 w-7 rounded-full bg-white text-[#501122] flex items-center justify-center shadow-2xs"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <span className="font-bold text-xs text-[#501122] px-1">1</span>
                        <button
                          type="button"
                          className="h-7 w-7 rounded-full bg-[#501122] text-white flex items-center justify-center shadow-2xs"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="p-3 bg-[#FAF7F2] rounded-2xl border border-[#501122]/10 text-center space-y-1">
                  <span className="text-xs font-bold text-[#501122] block">
                    {currentConfig.web_images?.length || 0} fotos en la galería
                  </span>
                  <p className="text-[11px] text-[#78686C]">
                    En el celular los clientes podrán deslizar la tarjeta con el dedo o usar las flechas.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
