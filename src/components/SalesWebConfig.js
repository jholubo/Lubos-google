import React, { useState, useEffect, useRef } from 'react';
import {
  Globe,
  Plus,
  Minus,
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
  Package,
  Search,
  RefreshCw,
  Smartphone,
  Tablet,
  Monitor,
  Share2,
  SlidersHorizontal,
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import api from '@/lib/api';
import {
  fileToAspect3x2DataUrl,
  fileToBannerDataUrl,
  fileToFullImageCompressedDataUrl,
  fileToOriginalOrHighResDataUrl,
} from '@/lib/imageUtils';

const DEFAULT_FLAVOR_GALLERIES = {
  'Clásico': [
    'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=800&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1586040140372-024f2b9ca044?w=800&auto=format&fit=crop&q=80',
  ],
  'Chocolate Denso': [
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
  'Chocolate Denso': 'Para los amantes del chocolate: ganache de cacao venezolano oscuro, mascarpone artesanal y café suave.',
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
  const [selectedBannerDevice, setSelectedBannerDevice] = useState('desktop'); // 'mobile' | 'tablet' | 'desktop'
  const [previewAllDevices, setPreviewAllDevices] = useState(false);
  const [previewSimulateButton, setPreviewSimulateButton] = useState(false);
  const [bannerUrlInput, setBannerUrlInput] = useState('');
  const [uploadingBannerImg, setUploadingBannerImg] = useState(false);
  const bannerFileInputRef = useRef(null);

  // Order Combinations state (for the 'pedidos' tab)
  const [combinations, setCombinations] = useState([]);
  const [selectedComboId, setSelectedComboId] = useState(null);
  const [comboUrlInput, setComboUrlInput] = useState('');
  const [uploadingComboImg, setUploadingComboImg] = useState(false);
  const [loadingHistoryCombos, setLoadingHistoryCombos] = useState(false);
  const [comboSearchQuery, setComboSearchQuery] = useState('');
  const comboFileInputRef = useRef(null);

  // Carruseles de Sabores state (para separar normales y grandes, ordenar y asignar sabores)
  const [carousels, setCarousels] = useState([]);
  const [savingCarousels, setSavingCarousels] = useState(false);

  // Social Share (OpenGraph / Redes Sociales) state
  const [socialShare, setSocialShare] = useState({
    title: "Lubo's Tiramisú | Auténtico Tiramisú Artesanal en Maracay",
    description: 'Pide tu tiramisú artesanal favorito en Maracay con delivery rápido en tiempo real o pickup.',
    image: 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=1200&auto=format&fit=crop&q=80',
  });
  const [socialUrlInput, setSocialUrlInput] = useState('');
  const [uploadingSocialImg, setUploadingSocialImg] = useState(false);
  const [savingSocial, setSavingSocial] = useState(false);
  const socialFileInputRef = useRef(null);

  // Load flavors, sales web config, banners, and combinations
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
        const loadedBanners = configRes.data?.banners || existingConfig.__banners || existingConfig.banners || [];
        const loadedCombos = existingConfig.order_combinations || existingConfig.combinations || [];
        const loadedSocial = configRes.data?.social_share || existingConfig.social_share;
        const loadedCarousels = configRes.data?.carousels || existingConfig.carousels || [];

        setCarousels(Array.isArray(loadedCarousels) ? loadedCarousels : []);

        if (loadedSocial && typeof loadedSocial === 'object') {
          setSocialShare({
            title: loadedSocial.title || "Lubo's Tiramisú | Auténtico Tiramisú Artesanal en Maracay",
            description:
              loadedSocial.description ||
              'Pide tu tiramisú artesanal favorito en Maracay con delivery rápido en tiempo real o pickup.',
            image:
              loadedSocial.image ??
              'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=1200&auto=format&fit=crop&q=80',
          });
        }

        setFlavors(rawFlavors);
        setBanners(Array.isArray(loadedBanners) ? loadedBanners : []);
        if (Array.isArray(loadedBanners) && loadedBanners.length > 0) {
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

        // Normalize loaded combinations so items map and sales-page titles are always in sync
        const normText = (s) =>
          (s || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\b(tiramisu|porcion)\b/g, ' ')
            .replace(/\bind\b/g, 'pequeno')
            .replace(/\bmed\b/g, 'mediano')
            .replace(/\b(grd|grn)\b/g, 'grande')
            .replace(/[^a-z0-9]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        const parseItemsForCombo = (combo) => {
          if (combo?.items && typeof combo.items === 'object' && !Array.isArray(combo.items)) {
            const clean = {};
            Object.entries(combo.items).forEach(([fId, q]) => {
              const num = Number(q);
              if (num > 0 && rawFlavors.some((f) => f.id === fId)) {
                clean[fId] = num;
              }
            });
            if (Object.keys(clean).length > 0) return clean;
          }
          const rawName = (combo?.name || '').trim();
          if (!rawName) return {};
          const parts = rawName.split('+').map((p) => p.trim()).filter(Boolean);
          const parsed = {};
          parts.forEach((p) => {
            const m = p.match(/^(\d+)\s+(.+)$/);
            const qty = m ? parseInt(m[1], 10) : 1;
            const label = m ? m[2].trim() : p;
            const targetNorm = normText(label);
            const matched = rawFlavors.find((f) => {
              const wTitle = (initialMap[f.id]?.web_title || f.name || '').trim();
              return (
                wTitle.toLowerCase() === label.toLowerCase() ||
                (f.name || '').toLowerCase() === label.toLowerCase() ||
                normText(wTitle) === targetNorm ||
                normText(f.name) === targetNorm
              );
            });
            if (matched && qty > 0) {
              parsed[matched.id] = (parsed[matched.id] || 0) + qty;
            }
          });
          return parsed;
        };

        const formatNameForItems = (itemsObj) => {
          const parts = [];
          rawFlavors.forEach((f) => {
            const q = Number(itemsObj?.[f.id]) || 0;
            if (q > 0) {
              const wTitle = (initialMap[f.id]?.web_title || f.name || 'Tiramisú').trim();
              parts.push(`${q} ${wTitle}`);
            }
          });
          return parts.join(' + ');
        };

        const normalizedCombos = (Array.isArray(loadedCombos) ? loadedCombos : []).map((c) => {
          const itemsObj = parseItemsForCombo(c);
          const computedName = formatNameForItems(itemsObj);
          return {
            ...c,
            items: itemsObj,
            name: computedName || c.name || '',
          };
        });

        setCombinations(normalizedCombos);
        if (normalizedCombos.length > 0) {
          setSelectedComboId(normalizedCombos[0].id);
        }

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

  // ── GESTIÓN DE CARRUSELES DE SABORES ──
  const handleAddCarousel = (defaultTitle = '') => {
    const newCarousel = {
      id: 'carousel-' + Date.now(),
      title: defaultTitle || `Carrusel ${carousels.length + 1}`,
      flavor_ids: [],
      active: true,
    };
    setCarousels((prev) => [...prev, newCarousel]);
    toast.success('Nuevo carrusel creado. Agrega su título y sabores.');
  };

  const handleDeleteCarousel = (carouselId) => {
    setCarousels((prev) => prev.filter((c) => c.id !== carouselId));
    toast.success('Carrusel eliminado');
  };

  const handleMoveCarousel = (index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= carousels.length) return;
    setCarousels((prev) => {
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[targetIndex];
      copy[targetIndex] = temp;
      return copy;
    });
  };

  const handleUpdateCarouselTitle = (carouselId, newTitle) => {
    setCarousels((prev) =>
      prev.map((c) => (c.id === carouselId ? { ...c, title: newTitle } : c))
    );
  };

  const handleAddFlavorToCarousel = (carouselId, flavorId) => {
    setCarousels((prev) =>
      prev.map((c) => {
        if (c.id === carouselId) {
          const currentIds = Array.isArray(c.flavor_ids) ? c.flavor_ids : [];
          if (currentIds.includes(flavorId)) return c;
          return { ...c, flavor_ids: [...currentIds, flavorId] };
        }
        return c;
      })
    );
  };

  const handleRemoveFlavorFromCarousel = (carouselId, flavorIndex) => {
    setCarousels((prev) =>
      prev.map((c) => {
        if (c.id === carouselId) {
          const currentIds = Array.isArray(c.flavor_ids) ? [...c.flavor_ids] : [];
          currentIds.splice(flavorIndex, 1);
          return { ...c, flavor_ids: currentIds };
        }
        return c;
      })
    );
  };

  const handleMoveFlavorInCarousel = (carouselId, flavorIndex, direction) => {
    setCarousels((prev) =>
      prev.map((c) => {
        if (c.id === carouselId) {
          const currentIds = Array.isArray(c.flavor_ids) ? [...c.flavor_ids] : [];
          const targetIndex = flavorIndex + direction;
          if (targetIndex < 0 || targetIndex >= currentIds.length) return c;
          const temp = currentIds[flavorIndex];
          currentIds[flavorIndex] = currentIds[targetIndex];
          currentIds[targetIndex] = temp;
          return { ...c, flavor_ids: currentIds };
        }
        return c;
      })
    );
  };

  const handleAutoPopulateCarousels = () => {
    const normalIds = [];
    const largeIds = [];

    flavors.forEach((f) => {
      const nameLower = (f.name || '').toLowerCase();
      if (
        nameLower.includes('grande') ||
        nameLower.includes('familiar') ||
        nameLower.includes('al mayor') ||
        nameLower.includes('grd') ||
        Number(f.price_usd) >= 20
      ) {
        largeIds.push(f.id);
      } else {
        normalIds.push(f.id);
      }
    });

    const newCarousels = [
      {
        id: 'carrusel-normales-' + Date.now(),
        title: 'Porciones Normales',
        flavor_ids: normalIds,
        active: true,
      },
      {
        id: 'carrusel-grandes-' + (Date.now() + 1),
        title: 'Porciones Grandes',
        flavor_ids: largeIds,
        active: true,
      },
    ];

    setCarousels(newCarousels);
    toast.success('¡Generados! "Porciones Normales" y "Porciones Grandes" listos con sus sabores.');
  };

  const handleSaveCarouselsDirect = async () => {
    setSavingCarousels(true);
    try {
      await api.put('/sales-web/carousels', { carousels });
      toast.success('¡Carruseles guardados con éxito en la web de ventas!');
      if (onSaved) onSaved();
    } catch (err) {
      toast.error('Error al guardar carruseles: ' + (err.response?.data?.detail || err.message));
    } finally {
      setSavingCarousels(false);
    }
  };

  // Current selected banner
  const currentBanner = banners.find((b) => b.id === selectedBannerId) || banners[0] || null;
  const rawBannerIdx = banners.findIndex((b) => b.id === (currentBanner?.id || selectedBannerId));
  const selectedBannerIdx = rawBannerIdx >= 0 ? rawBannerIdx : 0;

  const setSelectedBannerIdx = (idx) => {
    if (banners[idx]?.id) {
      setSelectedBannerId(banners[idx].id);
    }
  };

  const BANNER_DEVICE_OPTIONS = [
    {
      id: 'mobile',
      field: 'image_mobile',
      label: 'Celular',
      shortDesc: 'Horizontal compacto (~1.35:1)',
      recommendedSize: '1080 × 800 px',
      aspectClass: 'aspect-[1.35/1]',
      previewContainerClass: 'max-w-[360px] aspect-[1.35/1]',
      icon: Smartphone,
    },
    {
      id: 'tablet',
      field: 'image_tablet',
      label: 'Tablet',
      shortDesc: 'Panorámico medio (~1.75:1)',
      recommendedSize: '1400 × 800 px',
      aspectClass: 'aspect-[1.75/1]',
      previewContainerClass: 'max-w-[560px] aspect-[1.75/1]',
      icon: Tablet,
    },
    {
      id: 'desktop',
      field: 'image_desktop',
      label: 'Ordenador',
      shortDesc: 'Panorámico amplio (~2.38:1)',
      recommendedSize: '1920 × 810 px',
      aspectClass: 'aspect-[2.38/1]',
      previewContainerClass: 'w-full aspect-[2.38/1]',
      icon: Monitor,
    },
  ];

  const getBannerDeviceImage = (banner, deviceId) => {
    if (!banner) return '';
    const fallback =
      banner.image ||
      banner.image_desktop ||
      banner.image_tablet ||
      banner.image_mobile ||
      '';
    if (deviceId === 'mobile') {
      return banner.image_mobile || fallback;
    }
    if (deviceId === 'tablet') {
      return banner.image_tablet || banner.image_desktop || fallback;
    }
    return banner.image_desktop || fallback;
  };

  const updateCurrentBanner = (updates) => {
    if (!currentBanner) return;
    setBanners((prev) =>
      prev.map((b) => (b.id === currentBanner.id ? { ...b, ...updates } : b))
    );
  };

  const handleAddBanner = () => {
    const newId = `banner_${Date.now()}`;
    const defaultImg = 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=1200&auto=format&fit=crop&q=80';
    const newBanner = {
      id: newId,
      title: 'Nuevo Banner Promocional',
      description: 'Escribe aquí el texto descriptivo del banner para destacar tus productos o promociones.',
      image: defaultImg,
      image_mobile: defaultImg,
      image_tablet: defaultImg,
      image_desktop: defaultImg,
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

  const applyBannerImageForDevice = (bannerObj, deviceId, newImageUrl) => {
    const updated = { ...bannerObj };
    if (deviceId === 'mobile') {
      updated.image_mobile = newImageUrl;
      if (!updated.image) updated.image = newImageUrl;
    } else if (deviceId === 'tablet') {
      updated.image_tablet = newImageUrl;
      if (!updated.image) updated.image = newImageUrl;
    } else {
      updated.image_desktop = newImageUrl;
      updated.image = newImageUrl;
    }
    return updated;
  };

  // Upload background image for current banner & selected device with 100% native quality and resolution
  const handleBannerFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Por favor selecciona un archivo de imagen');
      return;
    }

    if (!currentBanner) {
      toast.error('Selecciona un banner primero');
      return;
    }

    const deviceMeta =
      BANNER_DEVICE_OPTIONS.find((d) => d.id === selectedBannerDevice) ||
      BANNER_DEVICE_OPTIONS[2];

    setUploadingBannerImg(true);
    const toastId = toast.loading(`Cargando diseño de ${deviceMeta.label} en resolución original...`);
    try {
      // Preserve exact native resolution and 100% original quality (no downsampling, no recompression)
      const dataUrl = await fileToOriginalOrHighResDataUrl(file);
      if (!dataUrl) throw new Error('No se pudo procesar la imagen');

      const updatedBanners = banners.map((b) =>
        b.id === currentBanner.id
          ? applyBannerImageForDevice(b, selectedBannerDevice, dataUrl)
          : b
      );
      setBanners(updatedBanners);

      // Auto-save immediately to database
      await api.put('/sales-web/banners', { banners: updatedBanners });
      toast.success(`✓ Banner de ${deviceMeta.label} guardado en calidad original`, { id: toastId });
    } catch (err) {
      console.error('Error uploading banner image:', err);
      toast.error('Error al procesar la imagen del banner: ' + (err.response?.data?.detail || err.message), { id: toastId });
    } finally {
      setUploadingBannerImg(false);
      if (bannerFileInputRef.current) bannerFileInputRef.current.value = '';
    }
  };

  const handleAddBannerUrl = async () => {
    const trimmed = bannerUrlInput.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('data:image')) {
      toast.error('Ingresa una URL válida que empiece por https://');
      return;
    }
    if (!currentBanner) return;

    const deviceMeta =
      BANNER_DEVICE_OPTIONS.find((d) => d.id === selectedBannerDevice) ||
      BANNER_DEVICE_OPTIONS[2];

    const toastId = toast.loading(`Guardando imagen para ${deviceMeta.label}...`);
    try {
      const updatedBanners = banners.map((b) =>
        b.id === currentBanner.id
          ? applyBannerImageForDevice(b, selectedBannerDevice, trimmed)
          : b
      );
      setBanners(updatedBanners);
      setBannerUrlInput('');

      await api.put('/sales-web/banners', { banners: updatedBanners });
      toast.success(`✓ Imagen de ${deviceMeta.label} actualizada y guardada`, { id: toastId });
    } catch (err) {
      toast.error('Error al guardar banner: ' + (err.response?.data?.detail || err.message), { id: toastId });
    }
  };

  const handleApplyCurrentDeviceImageToAll = async () => {
    if (!currentBanner) return;
    const currentDeviceImg = getBannerDeviceImage(currentBanner, selectedBannerDevice);
    if (!currentDeviceImg) {
      toast.error('No hay una imagen cargada en esta versión');
      return;
    }
    const toastId = toast.loading('Aplicando imagen a Celular, Tablet y Ordenador...');
    try {
      const updatedBanners = banners.map((b) =>
        b.id === currentBanner.id
          ? {
              ...b,
              image: currentDeviceImg,
              image_mobile: currentDeviceImg,
              image_tablet: currentDeviceImg,
              image_desktop: currentDeviceImg,
            }
          : b
      );
      setBanners(updatedBanners);
      await api.put('/sales-web/banners', { banners: updatedBanners });
      toast.success('✓ Imagen aplicada a las 3 versiones (Celular, Tablet y Ordenador)', { id: toastId });
    } catch (err) {
      toast.error('Error al guardar: ' + (err.response?.data?.detail || err.message), { id: toastId });
    }
  };

  const handleSaveCurrentBanner = async () => {
    if (!currentBanner) return;
    const toastId = toast.loading('Guardando banner...');
    try {
      await api.put('/sales-web/banners', { banners });
      toast.success('✓ Banner guardado exitosamente', { id: toastId });
    } catch (err) {
      toast.error('Error al guardar: ' + (err.response?.data?.detail || err.message), { id: toastId });
    }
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

  // Combinations helpers
  const currentCombo = combinations.find((c) => c.id === selectedComboId) || combinations[0] || null;

  const getFlavorWebTitle = (flavor, cfgMap = configMap) => {
    if (!flavor) return 'Tiramisú';
    return (cfgMap[flavor.id]?.web_title || flavor.name || 'Tiramisú').trim();
  };

  const normComboStr = (s) =>
    (s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\b(tiramisu|porcion)\b/g, ' ')
      .replace(/\bind\b/g, 'pequeno')
      .replace(/\bmed\b/g, 'mediano')
      .replace(/\b(grd|grn)\b/g, 'grande')
      .replace(/[^a-z0-9]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const extractComboItems = (combo, flavorsList = flavors, cfgMap = configMap) => {
    if (!combo) return {};
    if (combo.items && typeof combo.items === 'object' && !Array.isArray(combo.items)) {
      const clean = {};
      Object.entries(combo.items).forEach(([fId, q]) => {
        const num = Number(q);
        if (num > 0 && flavorsList.some((f) => f.id === fId)) {
          clean[fId] = num;
        }
      });
      if (Object.keys(clean).length > 0) return clean;
    }
    const rawName = (combo.name || '').trim();
    if (!rawName) return {};
    const parts = rawName.split('+').map((p) => p.trim()).filter(Boolean);
    const parsed = {};
    parts.forEach((p) => {
      const m = p.match(/^(\d+)\s+(.+)$/);
      const qty = m ? parseInt(m[1], 10) : 1;
      const label = m ? m[2].trim() : p;
      const targetNorm = normComboStr(label);
      const matched = flavorsList.find((f) => {
        const wTitle = getFlavorWebTitle(f, cfgMap);
        return (
          wTitle.toLowerCase() === label.toLowerCase() ||
          (f.name || '').toLowerCase() === label.toLowerCase() ||
          normComboStr(wTitle) === targetNorm ||
          normComboStr(f.name) === targetNorm
        );
      });
      if (matched && qty > 0) {
        parsed[matched.id] = (parsed[matched.id] || 0) + qty;
      }
    });
    return parsed;
  };

  const buildComboNameFromItems = (itemsMap, flavorsList = flavors, cfgMap = configMap) => {
    const parts = [];
    flavorsList.forEach((f) => {
      const qty = Number(itemsMap?.[f.id]) || 0;
      if (qty > 0) {
        parts.push(`${qty} ${getFlavorWebTitle(f, cfgMap)}`);
      }
    });
    return parts.join(' + ');
  };

  const currentComboItems = extractComboItems(currentCombo, flavors, configMap);
  const currentComboTotalPortions = Object.values(currentComboItems).reduce((acc, q) => acc + (Number(q) || 0), 0);

  // Flavors shown in the combination builder (exact titles from the sales web)
  const webFlavorsForCombos = flavors.filter(
    (f) => configMap[f.id]?.visible_on_web !== false || Number(currentComboItems[f.id]) > 0
  );

  // Helper to persist combinations immediately to backend
  const persistCombinationsToBackend = async (listToSave, successMsg = null) => {
    try {
      const res = await api.put('/sales-web/combinations', {
        combinations: listToSave,
        order_combinations: listToSave,
      });
      if (res.data?.success) {
        if (successMsg) toast.success(successMsg);
        return true;
      }
      return false;
    } catch (err) {
      console.error('Error persisting combinations to backend:', err);
      toast.error('Error al guardar en el servidor: ' + (err.response?.data?.detail || err.message));
      return false;
    }
  };

  const updateCurrentCombo = (updates) => {
    if (!currentCombo) return;
    setCombinations((prev) =>
      prev.map((c) => (c.id === currentCombo.id ? { ...c, ...updates } : c))
    );
  };

  const handleAdjustComboPortion = async (flavorId, delta) => {
    if (!currentCombo) return;
    const baseItems = extractComboItems(currentCombo, flavors, configMap);
    const currentQty = Number(baseItems[flavorId]) || 0;
    const nextQty = Math.max(0, currentQty + delta);
    const nextItems = { ...baseItems };
    if (nextQty > 0) {
      nextItems[flavorId] = nextQty;
    } else {
      delete nextItems[flavorId];
    }
    const nextName = buildComboNameFromItems(nextItems, flavors, configMap);

    const updatedList = combinations.map((c) =>
      c.id === currentCombo.id ? { ...c, items: nextItems, name: nextName } : c
    );
    setCombinations(updatedList);

    try {
      await api.put(`/sales-web/combinations/${currentCombo.id}`, {
        name: nextName,
        items: nextItems,
        active: currentCombo.active !== false,
        image: currentCombo.image || '',
      });
    } catch (err) {
      console.error('Error auto-saving combo portion:', err);
    }
  };

  const handleClearComboPortions = async () => {
    if (!currentCombo) return;
    const updatedList = combinations.map((c) =>
      c.id === currentCombo.id ? { ...c, items: {}, name: '' } : c
    );
    setCombinations(updatedList);
    try {
      await api.put(`/sales-web/combinations/${currentCombo.id}`, {
        name: '',
        items: {},
      });
    } catch (err) {
      console.error('Error clearing combo portions:', err);
    }
  };

  const handleSaveCurrentCombo = async () => {
    if (!currentCombo) return;
    const itemsObj = extractComboItems(currentCombo, flavors, configMap);
    const computedName = buildComboNameFromItems(itemsObj, flavors, configMap) || currentCombo.name || '';
    const toastId = toast.loading('Guardando combinación...');
    try {
      await api.put(`/sales-web/combinations/${currentCombo.id}`, {
        name: computedName,
        items: itemsObj,
        active: currentCombo.active !== false,
        image: currentCombo.image || '',
      });
      // Also sync full list in background
      await api.put('/sales-web/combinations', { combinations });
      toast.success(`✓ Combinación "${computedName || 'Sin porciones'}" guardada con éxito`, { id: toastId });
    } catch (err) {
      console.error('Error saving current combo:', err);
      toast.error('Error al guardar: ' + (err.response?.data?.detail || err.message), { id: toastId });
    }
  };

  const handleSaveAllCombinations = async () => {
    const toastId = toast.loading('Guardando todas las combinaciones...');
    try {
      const res = await api.put('/sales-web/combinations', {
        combinations,
        order_combinations: combinations,
      });
      if (res.data?.success) {
        toast.success(`✓ Se guardaron ${combinations.length} combinaciones y sus fotos`, { id: toastId });
      } else {
        throw new Error(res.data?.detail || 'Error al guardar');
      }
    } catch (err) {
      toast.error('Error al guardar combinaciones: ' + (err.response?.data?.detail || err.message), { id: toastId });
    }
  };

  const handleAddCombination = async () => {
    const newId = `combo_${Date.now()}`;
    const newCombo = {
      id: newId,
      name: '',
      items: {},
      image: '',
      order_count: 0,
      active: true,
    };
    const updated = [newCombo, ...combinations];
    setCombinations(updated);
    setSelectedComboId(newId);
    await persistCombinationsToBackend(updated, 'Nueva combinación creada. Suma las porciones a la derecha.');
  };

  const handleDeleteCombination = async (comboId) => {
    const filtered = combinations.filter((c) => c.id !== comboId);
    setCombinations(filtered);
    if (selectedComboId === comboId) {
      setSelectedComboId(filtered[0]?.id || null);
    }
    await persistCombinationsToBackend(filtered, 'Combinación eliminada');
  };

  const handleComboFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Por favor selecciona un archivo de imagen');
      return;
    }

    if (!currentCombo) {
      toast.error('Selecciona una combinación primero');
      return;
    }

    setUploadingComboImg(true);
    const toastId = toast.loading('Procesando y guardando foto del pedido...');
    try {
      const dataUrl = await fileToFullImageCompressedDataUrl(file, 1280, 0.88);
      if (!dataUrl) throw new Error('No se pudo procesar la imagen');

      // Update state immediately
      const updatedCombos = combinations.map((c) =>
        c.id === currentCombo.id ? { ...c, image: dataUrl } : c
      );
      setCombinations(updatedCombos);

      // Auto-save immediately to database
      const res = await api.post('/sales-web/upload-combination-photo', {
        combination_id: currentCombo.id,
        image: dataUrl,
        name: currentCombo.name,
        items: currentComboItems,
      });

      if (res.data?.success) {
        toast.success(`✓ Foto de "${currentCombo.name}" guardada y publicada`, { id: toastId });
      } else {
        await persistCombinationsToBackend(updatedCombos, `✓ Foto de "${currentCombo.name}" guardada con éxito`);
        toast.dismiss(toastId);
      }
    } catch (err) {
      console.error('Error uploading combo image:', err);
      toast.error('Error al guardar la foto: ' + (err.response?.data?.detail || err.message), { id: toastId });
    } finally {
      setUploadingComboImg(false);
      if (comboFileInputRef.current) comboFileInputRef.current.value = '';
    }
  };

  const handleAddComboUrl = async () => {
    const trimmed = comboUrlInput.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('data:image')) {
      toast.error('Ingresa una URL válida que empiece por https://');
      return;
    }
    if (!currentCombo) return;

    const toastId = toast.loading('Guardando imagen de la combinación...');
    try {
      const updatedCombos = combinations.map((c) =>
        c.id === currentCombo.id ? { ...c, image: trimmed } : c
      );
      setCombinations(updatedCombos);
      setComboUrlInput('');

      await api.put(`/sales-web/combinations/${currentCombo.id}`, { image: trimmed });
      toast.success('✓ Foto asignada y guardada con éxito', { id: toastId });
    } catch (err) {
      toast.error('Error al guardar imagen: ' + (err.response?.data?.detail || err.message), { id: toastId });
    }
  };

  const handleRemoveComboPhoto = async () => {
    if (!currentCombo) return;
    const toastId = toast.loading('Removiendo foto...');
    try {
      const updatedCombos = combinations.map((c) =>
        c.id === currentCombo.id ? { ...c, image: '' } : c
      );
      setCombinations(updatedCombos);
      await api.put(`/sales-web/combinations/${currentCombo.id}`, { image: '' });
      toast.success('✓ Foto removida', { id: toastId });
    } catch (err) {
      toast.error('Error al remover foto: ' + (err.response?.data?.detail || err.message), { id: toastId });
    }
  };

  const handleLoadHistoryCombinations = async () => {
    setLoadingHistoryCombos(true);
    try {
      const res = await api.get('/sales-web/history-combinations');
      if (res.data?.success && Array.isArray(res.data.combinations)) {
        const histCombos = res.data.combinations;
        // Merge with existing combinations without removing images already configured
        const existingByName = {};
        combinations.forEach((c) => {
          const itemsObj = extractComboItems(c, flavors, configMap);
          const computedName = buildComboNameFromItems(itemsObj, flavors, configMap) || c.name || '';
          const key = computedName.toLowerCase().trim();
          if (key) existingByName[key] = c;
        });

        const merged = [...combinations];
        let addedCount = 0;

        histCombos.forEach((h, index) => {
          const hItems = h.items && typeof h.items === 'object' ? h.items : extractComboItems(h, flavors, configMap);
          const hName = buildComboNameFromItems(hItems, flavors, configMap) || h.name || '';
          const key = hName.toLowerCase().trim();
          if (!key) return;
          if (existingByName[key]) {
            existingByName[key].order_count = h.count;
            if (!existingByName[key].items || Object.keys(existingByName[key].items).length === 0) {
              existingByName[key].items = hItems;
            }
            existingByName[key].name = hName;
          } else {
            merged.push({
              id: `combo_hist_${Date.now()}_${index}`,
              name: hName,
              items: hItems,
              image: '',
              order_count: h.count,
              active: true,
            });
            addedCount++;
          }
        });

        setCombinations(merged);
        if (merged.length > 0 && !selectedComboId) {
          setSelectedComboId(merged[0].id);
        }

        // Auto-save merged combinations to PostgreSQL
        await persistCombinationsToBackend(merged);
        toast.success(`Se sincronizaron y guardaron ${histCombos.length} combinaciones del historial (${addedCount} nuevas).`);
      }
    } catch (err) {
      console.error('Error loading history combinations:', err);
      toast.error('Error al cargar combinaciones del historial');
    } finally {
      setLoadingHistoryCombos(false);
    }
  };

  // Handlers for Social Share (Redes Sociales)
  const handleSaveSocialShare = async (overrideSocial = null) => {
    const payload = overrideSocial || socialShare;
    setSavingSocial(true);
    try {
      const res = await api.put('/sales-web/social-share', payload);
      if (res.data?.social_share) {
        setSocialShare({
          title: res.data.social_share.title || '',
          description: res.data.social_share.description || '',
          image: res.data.social_share.image || '',
        });
      }
      toast.success('Vista previa para redes sociales guardada con éxito');
      if (onSaved) onSaved();
    } catch (err) {
      console.error('Error saving social share:', err);
      toast.error('Error al guardar datos de redes sociales');
    } finally {
      setSavingSocial(false);
    }
  };

  const handleSocialFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingSocialImg(true);
    try {
      const dataUrl = await fileToBannerDataUrl(file);
      const nextSocial = { ...socialShare, image: dataUrl };
      setSocialShare(nextSocial);
      await handleSaveSocialShare(nextSocial);
    } catch (err) {
      console.error('Error processing social share image:', err);
      toast.error('No se pudo procesar la imagen');
    } finally {
      setUploadingSocialImg(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleApplySocialUrl = async () => {
    const trimmed = socialUrlInput.trim();
    if (!trimmed) return;
    const nextSocial = { ...socialShare, image: trimmed };
    setSocialShare(nextSocial);
    setSocialUrlInput('');
    await handleSaveSocialShare(nextSocial);
  };

  // Save all config changes (flavors, banners, carousels, order combinations, and social_share) sequentially without race conditions
  const handleSave = async () => {
    setSaving(true);
    try {
      // 1. Save configMap, banners, order_combinations, combinations, carousels, and social_share together
      await api.put('/sales-web/config', {
        config: configMap,
        banners,
        order_combinations: combinations,
        combinations,
        social_share: socialShare,
        carousels,
      });

      // 2. Save dedicated banners
      await api.put('/sales-web/banners', { banners });

      // 3. Save dedicated combinations
      await api.put('/sales-web/combinations', {
        combinations,
        order_combinations: combinations,
      });

      // 4. Save dedicated carousels
      await api.put('/sales-web/carousels', {
        carousels,
      });

      toast.success('Configuración, carruseles, banners y combinaciones guardados con éxito');
      if (onSaved) onSaved();
    } catch (err) {
      console.error('Error saving sales web config:', err);
      toast.error('Error al guardar la configuración: ' + (err.response?.data?.detail || err.message));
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
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#FAF7F2] hover:bg-[#F3EBE0] text-[#501122] border border-[#501122]/15 text-xs font-bold transition-all active:scale-95 shadow-2xs"
            title="Ver la página de ventas en vivo (/)"
          >
            <ExternalLink className="h-3.5 w-3.5 text-[#C27A29]" />
            <span>Ver web de ventas</span>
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

      {/* ── NAVEGACIÓN POR PESTAÑAS: BANNERS vs SABORES vs PEDIDOS vs REDES SOCIALES ── */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#501122]/10 pb-2">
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
          onClick={() => setActiveTab('carruseles')}
          data-testid="tab-sales-web-carruseles"
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'carruseles'
              ? 'bg-[#501122] text-white shadow-sm'
              : 'bg-white hover:bg-[#F5EDE4] text-[#501122] border border-[#501122]/15'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4 text-[#C27A29]" />
          <span>Carruseles de Sabores ({carousels.length})</span>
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

        <button
          type="button"
          onClick={() => setActiveTab('pedidos')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'pedidos'
              ? 'bg-[#501122] text-white shadow-sm'
              : 'bg-white hover:bg-[#F5EDE4] text-[#501122] border border-[#501122]/15'
          }`}
        >
          <Package className="w-4 h-4 text-emerald-600" />
          <span>Pedidos ({combinations.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('social')}
          data-testid="tab-sales-web-social"
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'social'
              ? 'bg-[#501122] text-white shadow-sm'
              : 'bg-white hover:bg-[#F5EDE4] text-[#501122] border border-[#501122]/15'
          }`}
        >
          <Share2 className="w-4 h-4 text-[#C27A29]" />
          <span>Compartir en Redes Sociales</span>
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

                {/* 3. IMÁGENES DE FONDO EN 3 VERSIONES (CELULAR, TABLET Y ORDENADOR) */}
                <div className="space-y-4 pt-2 border-t border-[#501122]/10">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <label className="text-xs font-extrabold text-[#501122] block">
                        Diseño del Banner en 3 Versiones (Celular, Tablet y Ordenador) *
                      </label>
                      <p className="text-[11px] text-[#78686C]">
                        Sin degradado automático: sube tu arte con contraste propio para cada pantalla.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleApplyCurrentDeviceImageToAll}
                      className="text-[11px] font-bold text-[#501122] bg-[#FAF7F2] hover:bg-[#F3EBE0] border border-[#501122]/20 px-3 py-1.5 rounded-xl transition-all cursor-pointer shrink-0 self-start sm:self-auto"
                      title="Usar la imagen de la versión seleccionada en Celular, Tablet y Ordenador"
                    >
                      Usar esta imagen en las 3 versiones
                    </button>
                  </div>

                  {/* Selector de las 3 versiones con miniaturas */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {BANNER_DEVICE_OPTIONS.map((dev) => {
                      const DevIcon = dev.icon;
                      const isDevSelected = selectedBannerDevice === dev.id;
                      const devImg = getBannerDeviceImage(currentBanner, dev.id);
                      const hasSpecificImg = Boolean(currentBanner[dev.field]);

                      return (
                        <button
                          key={dev.id}
                          type="button"
                          onClick={() => setSelectedBannerDevice(dev.id)}
                          className={`text-left p-3 rounded-2xl border transition-all cursor-pointer flex flex-col gap-2 ${
                            isDevSelected
                              ? 'bg-[#FFFEE8] border-[#501122] ring-2 ring-[#501122]/15 shadow-sm'
                              : 'bg-[#FAF7F2] hover:bg-[#F3EBE0] border-[#501122]/15'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5 w-full">
                            <span className="inline-flex items-center gap-1.5 font-heading font-extrabold text-xs text-[#501122]">
                              <DevIcon className="w-3.5 h-3.5 text-[#C27A29]" />
                              {dev.label}
                            </span>
                            <span
                              className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded ${
                                hasSpecificImg
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-neutral-200/70 text-[#78686C]'
                              }`}
                            >
                              {hasSpecificImg ? 'Propio' : 'Base'}
                            </span>
                          </div>

                          <div className="relative w-full h-20 rounded-xl overflow-hidden bg-[#83563E] border border-[#501122]/15">
                            {devImg && (
                              <img
                                src={devImg}
                                alt={`${currentBanner.title} - ${dev.label}`}
                                className="w-full h-full object-cover object-center"
                              />
                            )}
                          </div>

                          <div className="space-y-0.5">
                            <p className="text-[10px] font-bold text-[#501122]/85">
                              {dev.shortDesc}
                            </p>
                            <p className="text-[10px] text-[#78686C]">
                              Sugerido: {dev.recommendedSize}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Controles de subida / URL para la versión activa */}
                  {(() => {
                    const activeDev =
                      BANNER_DEVICE_OPTIONS.find((d) => d.id === selectedBannerDevice) ||
                      BANNER_DEVICE_OPTIONS[2];
                    const ActiveIcon = activeDev.icon;

                    return (
                      <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#501122]/15 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#501122]">
                            <ActiveIcon className="w-4 h-4 text-[#C27A29]" />
                            Subir o cambiar imagen para: {activeDev.label} ({activeDev.recommendedSize})
                          </span>
                        </div>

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
                          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white hover:bg-[#FFFEE8] border border-[#501122]/25 text-[#501122] font-bold text-xs transition-all shadow-2xs active:scale-95 cursor-pointer disabled:opacity-60"
                        >
                          {uploadingBannerImg ? (
                            <Loader2 className="h-4 w-4 animate-spin text-[#C27A29]" />
                          ) : (
                            <Upload className="h-4 w-4 text-[#C27A29]" />
                          )}
                          <span>
                            {uploadingBannerImg
                              ? `Subiendo imagen de ${activeDev.label}...`
                              : `Subir archivo para versión ${activeDev.label} (calidad 100% original)`}
                          </span>
                        </button>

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
                              placeholder={`O pega la URL de la imagen para ${activeDev.label} (https://...)`}
                              className="w-full bg-white border border-[#501122]/20 rounded-xl pl-9 pr-3 py-2 text-xs text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/30 shadow-2xs"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={handleAddBannerUrl}
                            disabled={!bannerUrlInput.trim()}
                            className="px-3.5 py-2 rounded-xl bg-[#501122] hover:bg-[#3F0D1B] text-white text-xs font-bold transition-all active:scale-95 disabled:opacity-50 cursor-pointer shrink-0 shadow-2xs"
                          >
                            Aplicar a {activeDev.label}
                          </button>
                        </div>
                      </div>
                    );
                  })()}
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
                            placeholder="Ej: Ver ubicación en Google maps, Hacer Pedido..."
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

                {/* 5. VISTA PREVIA EN VIVO DEL BANNER (CELULAR, TABLET Y ORDENADOR + SIMULACIÓN DE BOTÓN) */}
                <div className="pt-4 border-t border-[#501122]/10 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#501122] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#C27A29]" />
                      Vista previa en vivo en /lubos (sin degradado):
                    </span>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {/* Botón rápido para previsualizar cómo se ve con botón aunque esté apagado */}
                      {!currentBanner.has_button && (
                        <button
                          type="button"
                          onClick={() => setPreviewSimulateButton((prev) => !prev)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                            previewSimulateButton
                              ? 'bg-[#501122] text-white border-[#501122]'
                              : 'bg-[#FAF7F2] text-[#501122] border-[#501122]/20 hover:bg-[#F3EBE0]'
                          }`}
                        >
                          <MousePointerClick className="w-3 h-3" />
                          <span>{previewSimulateButton ? 'Simulando con botón' : 'Ver cómo luce con botón'}</span>
                        </button>
                      )}

                      {/* Selector de dispositivo en la vista previa */}
                      <div className="inline-flex items-center bg-[#FAF7F2] p-1 rounded-xl border border-[#501122]/15">
                        {BANNER_DEVICE_OPTIONS.map((dev) => {
                          const DevIcon = dev.icon;
                          const isCurrent = !previewAllDevices && selectedBannerDevice === dev.id;
                          return (
                            <button
                              key={dev.id}
                              type="button"
                              onClick={() => {
                                setPreviewAllDevices(false);
                                setSelectedBannerDevice(dev.id);
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                isCurrent
                                  ? 'bg-[#501122] text-white shadow-2xs'
                                  : 'text-[#501122]/75 hover:text-[#501122]'
                              }`}
                            >
                              <DevIcon className="w-3 h-3" />
                              <span>{dev.label}</span>
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => setPreviewAllDevices((prev) => !prev)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                            previewAllDevices
                              ? 'bg-[#501122] text-white shadow-2xs'
                              : 'text-[#501122]/75 hover:text-[#501122]'
                          }`}
                        >
                          <Eye className="w-3 h-3" />
                          <span>Las 3</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Renderizador de vista previa (1 versión o las 3 versiones a la vez) */}
                  <div className="space-y-4">
                    {(previewAllDevices
                      ? BANNER_DEVICE_OPTIONS
                      : BANNER_DEVICE_OPTIONS.filter((d) => d.id === selectedBannerDevice)
                    ).map((dev) => {
                      const DevIcon = dev.icon;
                      const previewImg = getBannerDeviceImage(currentBanner, dev.id);
                      const showBtnInPreview = Boolean(
                        currentBanner.has_button || previewSimulateButton
                      );
                      const btnLabel =
                        currentBanner.button_text?.trim() || 'Ver ubicación en Google maps';

                      return (
                        <div key={dev.id} className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] text-[#78686C] px-1">
                            <span className="font-bold text-[#501122] inline-flex items-center gap-1.5">
                              <DevIcon className="w-3.5 h-3.5 text-[#C27A29]" />
                              Versión {dev.label} ({dev.shortDesc})
                            </span>
                            <span>
                              {showBtnInPreview ? 'Vista con botón activo' : 'Vista sin botón'}
                            </span>
                          </div>

                          <div
                            className={`relative mx-auto ${dev.previewContainerClass} rounded-[26px] sm:rounded-[28px] overflow-hidden shadow-sm bg-[#83563E] select-none`}
                          >
                            {/* Puntos indicadores de los slides en la esquina superior izquierda (color vinotinto) */}
                            {banners.length > 1 && (
                              <div className="absolute top-3.5 left-4 sm:top-4 sm:left-5 z-20 flex items-center gap-1.5 pointer-events-auto">
                                {banners.map((b, idx) => {
                                  const isDotActive = idx === selectedBannerIdx;
                                  return (
                                    <button
                                      key={b.id || idx}
                                      type="button"
                                      onClick={() => setSelectedBannerIdx(idx)}
                                      title={`Ver Banner ${idx + 1}`}
                                      className={`rounded-full transition-all duration-300 cursor-pointer shadow-xs ${
                                        isDotActive
                                          ? 'w-4 sm:w-5 h-1.5 bg-[#501122]'
                                          : 'w-1.5 h-1.5 bg-[#501122]/40 hover:bg-[#501122]/75'
                                      }`}
                                    />
                                  );
                                })}
                              </div>
                            )}

                            {/* Imagen de fondo sin degradado */}
                            {previewImg && (
                              <img
                                src={previewImg}
                                alt={`${currentBanner.title || 'Banner'} - ${dev.label}`}
                                className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
                                style={{
                                  imageRendering: '-webkit-optimize-contrast',
                                  transform: 'translateZ(0)',
                                }}
                              />
                            )}

                            {/* Título, texto descriptivo y botón sobre el banner */}
                            {Boolean(
                              currentBanner.title ||
                                currentBanner.description ||
                                showBtnInPreview
                            ) && (
                              <div
                                className={`relative z-10 h-full w-full flex flex-col justify-end ${
                                  dev.id === 'mobile'
                                    ? 'p-4 sm:p-5'
                                    : dev.id === 'desktop'
                                    ? 'p-4 sm:p-5'
                                    : 'p-5 sm:p-6'
                                }`}
                              >
                                <div
                                  className={`w-full space-y-1 ${
                                    dev.id === 'desktop'
                                      ? 'max-w-[60%]'
                                      : 'max-w-[calc(100%-52px)]'
                                  }`}
                                >
                                  {currentBanner.title && (
                                    <h3
                                      className={`font-sans italic font-semibold text-[#FCF6C6] tracking-[-0.01em] ${
                                        dev.id === 'mobile'
                                          ? 'text-base sm:text-lg !leading-[1.15]'
                                          : dev.id === 'desktop'
                                          ? 'text-lg sm:text-2xl !leading-[1.12]'
                                          : 'text-lg sm:text-2xl !leading-[1.08]'
                                      }`}
                                    >
                                      {currentBanner.title}
                                    </h3>
                                  )}
                                  {currentBanner.description && (
                                    <p
                                      className={`font-sans italic font-normal text-[#FAF3E3]/95 tracking-[-0.01em] line-clamp-3 ${
                                        dev.id === 'mobile'
                                          ? 'text-xs sm:text-[13px] !leading-[1.2]'
                                          : dev.id === 'desktop'
                                          ? 'text-xs sm:text-base !leading-[1.24]'
                                          : 'text-xs sm:text-base !leading-[1.24]'
                                      }`}
                                    >
                                      {currentBanner.description}
                                    </p>
                                  )}

                                  {showBtnInPreview && dev.id !== 'desktop' && (
                                    <div className="pt-1.5 sm:pt-2">
                                      <span
                                        className={`inline-flex items-center justify-center rounded-full bg-white/15 backdrop-blur-sm border border-white/15 text-[#FAF3E3]/95 italic ${
                                          dev.id === 'mobile'
                                            ? 'px-4 py-1.5 text-[11px] sm:text-xs'
                                            : 'px-5 py-2 text-xs sm:text-sm'
                                        }`}
                                      >
                                        <span>{btnLabel}</span>
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                            {/* Botones en esquina inferior derecha (botón en ordenador + flecha de siguiente banner) */}
                            {(banners.length > 1 || (showBtnInPreview && dev.id === 'desktop')) && (
                              <div className="absolute bottom-3.5 right-3.5 sm:bottom-4 sm:right-4 z-10 pointer-events-none flex items-center gap-2">
                                {showBtnInPreview && dev.id === 'desktop' && (
                                  <span className="inline-flex items-center justify-center h-8 sm:h-9 px-5 rounded-full bg-white/15 backdrop-blur-sm border border-white/15 text-[#FAF3E3]/95 italic text-xs sm:text-sm whitespace-nowrap">
                                    <span>{btnLabel}</span>
                                  </span>
                                )}
                                {banners.length > 1 && (
                                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gradient-to-br from-[#2B0612] via-[#560D24] to-[#8C163B] text-white flex items-center justify-center border border-white/25 shadow-md">
                                    <ChevronRight className="w-4 h-4" />
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* ── APARTADO: CARRUSELES DE PORCIONES Y SABORES ── */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'carruseles' && (
        <div className="space-y-6" data-testid="sales-web-carousels-tab">
          {/* Header de la sección de carruseles */}
          <div className="bg-[#FAF7F2] p-4 sm:p-5 rounded-3xl border border-[#501122]/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div className="space-y-1 max-w-2xl">
              <h3 className="font-heading font-extrabold text-base text-[#501122] flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#C27A29]" />
                Carruseles de Sabores y Porciones ({carousels.length})
              </h3>
              <p className="text-xs text-[#78686C] leading-relaxed">
                Crea y ordena carruseles separados para organizar la web de ventas (por ejemplo: un carrusel para <strong className="text-[#501122]">Porciones Normales</strong> y otro para <strong className="text-[#501122]">Porciones Grandes</strong>). Puedes personalizar el título de cada carrusel, agregar los sabores que desees y definir el orden exacto en que se presentarán.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0">
              {carousels.length === 0 && (
                <button
                  type="button"
                  onClick={handleAutoPopulateCarousels}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full bg-[#FAF0E6] hover:bg-[#F3E2D3] border border-[#501122]/20 text-[#501122] text-xs font-bold transition-all shadow-2xs active:scale-95 cursor-pointer"
                  title="Crear automáticamente los 2 carruseles: Porciones Normales y Porciones Grandes"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#C27A29]" />
                  <span>Estructura Recomendada</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleAddCarousel()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[#501122] hover:bg-[#3D0C19] text-white text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer"
                data-testid="add-new-carousel-btn"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Nuevo Carrusel</span>
              </button>

              <button
                type="button"
                onClick={handleSaveCarouselsDirect}
                disabled={savingCarousels || saving}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer disabled:opacity-50"
                data-testid="save-carousels-direct-btn"
              >
                {savingCarousels ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{savingCarousels ? 'Guardando...' : 'Guardar Carruseles'}</span>
              </button>
            </div>
          </div>

          {/* Si no hay carruseles creados */}
          {carousels.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 sm:p-12 border border-[#501122]/15 text-center space-y-4 shadow-xs">
              <div className="w-14 h-14 mx-auto rounded-full bg-[#FAF7F2] border border-[#501122]/15 flex items-center justify-center text-[#501122]">
                <SlidersHorizontal className="w-7 h-7 text-[#C27A29]" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h4 className="font-heading font-extrabold text-base text-[#501122]">
                  No hay carruseles configurados
                </h4>
                <p className="text-xs text-[#78686C] leading-relaxed">
                  Actualmente la web de ventas muestra todas las porciones en un solo carrusel general. Crea carruseles para separar las porciones normales de las grandes o familiares.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleAutoPopulateCarousels}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-[#501122] hover:bg-[#3D0C19] text-white text-xs sm:text-sm font-bold transition-all shadow-md active:scale-95 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>Crear Porciones Normales y Grandes automáticamente</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddCarousel('Porciones')}
                  className="inline-flex items-center gap-2 px-4 py-3 rounded-full bg-white hover:bg-[#FAF7F2] text-[#501122] border border-[#501122]/20 text-xs sm:text-sm font-bold transition-all shadow-2xs active:scale-95 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Crear carrusel en blanco</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {carousels.map((carousel, cIdx) => {
                const carouselFlavorIds = Array.isArray(carousel.flavor_ids) ? carousel.flavor_ids : [];
                // Resolved flavor objects in order
                const currentCarouselFlavors = carouselFlavorIds
                  .map((id) => flavors.find((f) => f.id === id))
                  .filter(Boolean);

                // Flavors not yet in this carousel
                const availableToAdd = flavors.filter((f) => !carouselFlavorIds.includes(f.id));

                return (
                  <div
                    key={carousel.id || cIdx}
                    className="bg-white rounded-3xl p-5 sm:p-7 border border-[#501122]/15 shadow-sm space-y-6"
                    data-testid={`carousel-editor-${cIdx}`}
                  >
                    {/* Barra superior de control del carrusel: Posición, Subir, Bajar, Eliminar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#501122]/10">
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#501122] text-white text-xs font-black shadow-xs">
                          {cIdx + 1}
                        </span>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-heading font-extrabold text-base text-[#501122]">
                              {carousel.title || `Carrusel #${cIdx + 1}`}
                            </h4>
                            <span className="text-[11px] font-bold text-[#78686C] bg-[#FAF7F2] border border-[#501122]/10 px-2 py-0.5 rounded-full">
                              {carouselFlavorIds.length} {carouselFlavorIds.length === 1 ? 'sabor' : 'sabores'}
                            </span>
                          </div>
                          <span className="text-[11px] text-[#78686C]">
                            Aparece como el carrusel #{cIdx + 1} en la web de ventas
                          </span>
                        </div>
                      </div>

                      {/* Botones de acción del carrusel: Subir, Bajar, Eliminar */}
                      <div className="flex items-center gap-1.5 self-end sm:self-auto">
                        <button
                          type="button"
                          onClick={() => handleMoveCarousel(cIdx, -1)}
                          disabled={cIdx === 0}
                          className="p-2 rounded-xl border border-[#501122]/15 text-[#501122] hover:bg-[#FAF7F2] disabled:opacity-30 disabled:cursor-not-allowed transition-all cursor-pointer shadow-2xs"
                          title="Mover carrusel arriba en la web de ventas"
                          aria-label="Mover carrusel arriba"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveCarousel(cIdx, 1)}
                          disabled={cIdx === carousels.length - 1}
                          className="p-2 rounded-xl border border-[#501122]/15 text-[#501122] hover:bg-[#FAF7F2] disabled:opacity-30 disabled:cursor-not-allowed transition-all cursor-pointer shadow-2xs"
                          title="Mover carrusel abajo en la web de ventas"
                          aria-label="Mover carrusel abajo"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCarousel(carousel.id)}
                          className="p-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 hover:border-red-300 transition-all cursor-pointer shadow-2xs ml-1"
                          title="Eliminar este carrusel"
                          aria-label="Eliminar carrusel"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Campo de Título del Carrusel (el texto que va arriba del carrusel) */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#501122] flex items-center justify-between">
                        <span>Título del Carrusel (texto que va arriba del carrusel en la web):</span>
                        <span className="text-[10px] text-[#78686C] font-normal">Se muestra con la tipografía Pradis Retro</span>
                      </label>
                      <input
                        type="text"
                        value={carousel.title || ''}
                        onChange={(e) => handleUpdateCarouselTitle(carousel.id, e.target.value)}
                        placeholder="Ej. Porciones Normales, Porciones Grandes..."
                        className="w-full bg-[#FFFDF9] border border-[#501122]/20 rounded-2xl px-4 py-2.5 text-sm font-semibold text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/20 shadow-2xs placeholder:text-neutral-400"
                        data-testid={`carousel-title-input-${cIdx}`}
                      />
                    </div>

                    {/* Sabores agregados a este carrusel (con su orden) */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-[#501122] flex items-center gap-1.5">
                          <span>Sabores en este carrusel ({currentCarouselFlavors.length}):</span>
                        </label>
                        <span className="text-[10.5px] text-[#78686C]">
                          Usa las flechas ← → para definir el orden de aparición
                        </span>
                      </div>

                      {currentCarouselFlavors.length === 0 ? (
                        <div className="p-4 rounded-2xl bg-[#FFFDF5] border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                          <span>Este carrusel aún no tiene sabores agregados. Selecciona los sabores abajo para incluirlos.</span>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {currentCarouselFlavors.map((flavor, fIdx) => {
                            const cfg = configMap[flavor.id] || {};
                            const displayName = cfg.web_title || flavor.name;
                            const imgUrl = (Array.isArray(cfg.web_images) && cfg.web_images[0]) ||
                              flavor.image ||
                              DEFAULT_FLAVOR_GALLERIES[flavor.name]?.[0] ||
                              'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=300&auto=format&fit=crop&q=80';

                            return (
                              <div
                                key={flavor.id}
                                className="flex items-center justify-between gap-2.5 p-2.5 rounded-2xl border border-[#501122]/15 bg-[#FAF7F2] hover:bg-[#F5EDE4] transition-all shadow-2xs group"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {/* Chip de Orden */}
                                  <span className="w-6 h-6 rounded-full bg-[#501122] text-white text-[11px] font-black flex items-center justify-center shrink-0">
                                    {fIdx + 1}
                                  </span>

                                  {/* Foto miniatura */}
                                  <div className="w-10 h-10 rounded-xl overflow-hidden bg-neutral-200 border border-[#501122]/10 shrink-0">
                                    <img
                                      src={imgUrl}
                                      alt={displayName}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>

                                  {/* Nombre y Precio */}
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-[#501122] truncate" title={displayName}>
                                      {displayName}
                                    </p>
                                    <p className="text-[10px] text-[#78686C] font-semibold">
                                      ${Number(flavor.price_usd).toFixed(0) === Number(flavor.price_usd).toString()
                                        ? Number(flavor.price_usd).toFixed(0)
                                        : Number(flavor.price_usd).toFixed(1)} USD
                                    </p>
                                  </div>
                                </div>

                                {/* Acciones de orden y remover */}
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleMoveFlavorInCarousel(carousel.id, fIdx, -1)}
                                    disabled={fIdx === 0}
                                    className="w-7 h-7 rounded-lg border border-[#501122]/15 bg-white text-[#501122] hover:bg-[#FAF7F2] disabled:opacity-25 disabled:cursor-not-allowed flex items-center justify-center transition-all cursor-pointer shadow-2xs"
                                    title="Mover sabor a la izquierda (anterior)"
                                  >
                                    <ChevronLeft className="w-3.5 h-3.5 stroke-[2.5]" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleMoveFlavorInCarousel(carousel.id, fIdx, 1)}
                                    disabled={fIdx === currentCarouselFlavors.length - 1}
                                    className="w-7 h-7 rounded-lg border border-[#501122]/15 bg-white text-[#501122] hover:bg-[#FAF7F2] disabled:opacity-25 disabled:cursor-not-allowed flex items-center justify-center transition-all cursor-pointer shadow-2xs"
                                    title="Mover sabor a la derecha (siguiente)"
                                  >
                                    <ChevronRight className="w-3.5 h-3.5 stroke-[2.5]" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveFlavorFromCarousel(carousel.id, fIdx)}
                                    className="w-7 h-7 rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 flex items-center justify-center transition-all cursor-pointer shadow-2xs"
                                    title="Quitar de este carrusel"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Agregar sabores a este carrusel */}
                    <div className="space-y-2 pt-2 border-t border-[#501122]/10">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <label className="text-xs font-bold text-[#501122] flex items-center gap-1.5">
                          <Plus className="w-3.5 h-3.5 text-emerald-700 stroke-[2.5]" />
                          <span>Agregar sabores a este carrusel ({availableToAdd.length} disponibles):</span>
                        </label>
                        {availableToAdd.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              availableToAdd.forEach((f) => handleAddFlavorToCarousel(carousel.id, f.id));
                            }}
                            className="text-[11px] font-bold text-[#501122] hover:underline cursor-pointer"
                          >
                            + Agregar todos los disponibles
                          </button>
                        )}
                      </div>

                      {availableToAdd.length === 0 ? (
                        <p className="text-[11px] text-[#78686C] italic bg-[#FAF7F2] p-2.5 rounded-xl border border-[#501122]/10">
                          Todos los sabores del catálogo ya forman parte de este carrusel.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {availableToAdd.map((flavor) => {
                            const cfg = configMap[flavor.id] || {};
                            const displayName = cfg.web_title || flavor.name;
                            return (
                              <button
                                key={flavor.id}
                                type="button"
                                onClick={() => handleAddFlavorToCarousel(carousel.id, flavor.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#FAF7F2] border border-[#501122]/20 hover:border-[#501122]/40 text-[#501122] text-xs font-semibold transition-all shadow-2xs active:scale-95 cursor-pointer group"
                                title={`Agregar ${displayName} a este carrusel`}
                              >
                                <Plus className="w-3 h-3 text-emerald-600 group-hover:scale-125 transition-transform" />
                                <span>{displayName}</span>
                                <span className="text-[10px] text-[#78686C]">(${flavor.price_usd})</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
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

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* ── APARTADO 3: FOTOS DE COMBINACIONES DE PEDIDOS ── */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'pedidos' && (
        <div className="space-y-6">
          {/* Header de la sección de pedidos */}
          <div className="bg-[#FAF7F2] p-4 sm:p-5 rounded-3xl border border-[#501122]/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="font-heading font-extrabold text-base text-[#501122] flex items-center gap-2">
                <Package className="h-4 w-4 text-emerald-600" />
                Fotos de Combinaciones de Pedidos
              </h3>
              <p className="text-xs text-[#78686C]">
                Arma combinaciones sumando las porciones exactas y asígnales su fotografía. Cuando el cliente escoja ese pedido exacto en /lubos, aparecerá la imagen debajo del resumen; si no tiene imagen asignada, no aparecerá nada adicional.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleSaveAllCombinations}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer shrink-0"
                title="Guardar todas las combinaciones y fotos en la base de datos"
              >
                <Save className="w-3.5 h-3.5 text-emerald-200" />
                <span>Guardar Todo</span>
              </button>

              <button
                type="button"
                onClick={handleLoadHistoryCombinations}
                disabled={loadingHistoryCombos}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-white hover:bg-neutral-50 text-[#501122] border border-[#501122]/20 text-xs font-bold transition-all shadow-2xs active:scale-95 cursor-pointer disabled:opacity-50 shrink-0"
                title="Escanear las 4,000+ órdenes registradas para autodetectar todas las combinaciones que existen"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-emerald-600 ${loadingHistoryCombos ? 'animate-spin' : ''}`} />
                <span>{loadingHistoryCombos ? 'Detectando...' : 'Cargar del historial'}</span>
              </button>

              <button
                type="button"
                onClick={handleAddCombination}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-white text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4 text-amber-300" />
                <span>Nueva Combinación</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* COLUMNA IZQUIERDA (5 cols): LISTA Y BUSCADOR DE COMBINACIONES */}
            <div className="lg:col-span-5 bg-white rounded-3xl p-4 sm:p-5 border border-[#501122]/15 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-[#501122]/10">
                <span className="font-heading font-extrabold text-sm text-[#501122]">
                  Combinaciones ({combinations.length})
                </span>
                <span className="text-[11px] text-[#78686C]">
                  {combinations.filter((c) => c.image).length} con foto asignada
                </span>
              </div>

              {/* Buscador de combinaciones */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400" />
                <input
                  type="text"
                  value={comboSearchQuery}
                  onChange={(e) => setComboSearchQuery(e.target.value)}
                  placeholder="Buscar combinación (ej: clásico, 2 cacao...)"
                  className="w-full bg-[#FAF7F2] border border-[#501122]/15 rounded-xl pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#501122]/20"
                />
              </div>

              {/* Lista scrolleable de combinaciones */}
              <div className="space-y-2 max-h-[580px] overflow-y-auto pr-1">
                {combinations
                  .filter((c) =>
                    !comboSearchQuery.trim()
                      ? true
                      : (c.name || '').toLowerCase().includes(comboSearchQuery.toLowerCase().trim())
                  )
                  .map((combo) => {
                    const isSelected = selectedComboId === combo.id;
                    return (
                      <div
                        key={combo.id}
                        onClick={() => setSelectedComboId(combo.id)}
                        className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          isSelected
                            ? 'bg-[#F5EEB8]/60 border-[#501122] shadow-xs'
                            : 'bg-[#FAF7F2] hover:bg-[#F3EBE0] border-[#501122]/10'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {/* Miniatura o caja gris */}
                          <div className="w-12 h-10 rounded-xl overflow-hidden bg-neutral-200 border border-[#501122]/10 shrink-0 flex items-center justify-center">
                            {combo.image ? (
                              <img
                                src={combo.image}
                                alt={combo.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <ImageIcon className="w-4 h-4 text-neutral-400" />
                            )}
                          </div>

                          <div className="min-w-0">
                            <span className="font-heading font-bold text-xs text-[#501122] block truncate">
                              {combo.name || 'Sin porciones seleccionadas'}
                            </span>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              {combo.order_count ? (
                                <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-100/80 px-1.5 py-0.2 rounded-md">
                                  {combo.order_count.toLocaleString()} pedidos
                                </span>
                              ) : null}
                              {combo.image ? (
                                <span className="text-[9.5px] font-medium text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded-md">
                                  ✓ Con foto
                                </span>
                              ) : (
                                <span className="text-[9.5px] text-neutral-500">
                                  Sin foto asignada
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteCombination(combo.id);
                          }}
                          className="p-1.5 rounded-lg text-neutral-400 hover:text-red-600 hover:bg-red-50 transition shrink-0"
                          title="Eliminar combinación"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}

                {combinations.length === 0 && (
                  <div className="text-center py-10 space-y-2 text-neutral-400">
                    <Package className="w-8 h-8 mx-auto stroke-1" />
                    <p className="text-xs">No hay combinaciones agregadas aún.</p>
                    <p className="text-[11px] text-neutral-500">
                      Haz clic en &ldquo;Cargar del historial&rdquo; para sincronizar automáticamente todas las combinaciones que tus clientes han pedido.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* COLUMNA DERECHA (7 cols): EDITOR DE LA COMBINACIÓN SELECCIONADA Y PREVIEW */}
            <div className="lg:col-span-7 bg-white rounded-3xl p-5 sm:p-6 border border-[#501122]/15 shadow-xs space-y-5">
              {currentCombo ? (
                <>
                  <div className="flex items-center justify-between pb-3 border-b border-[#501122]/10 gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <span className="text-[10px] uppercase font-bold text-[#78686C] tracking-wider block">
                        Editando Combinación
                      </span>
                      <h4 className="font-heading font-extrabold text-sm sm:text-base text-[#501122] leading-snug">
                        {currentCombo.name || 'Selecciona las porciones abajo'}
                      </h4>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleSaveCurrentCombo}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-white text-xs font-bold transition shadow-xs active:scale-95 cursor-pointer"
                        title="Guardar combinación"
                      >
                        <Save className="w-3.5 h-3.5 text-amber-300" />
                        <span>Guardar</span>
                      </button>

                      <div className="flex items-center gap-2 bg-[#FAF7F2] px-3 py-1.5 rounded-full border border-[#501122]/10">
                        <span className="text-xs font-semibold text-[#501122]">Activo:</span>
                        <Switch
                          checked={currentCombo.active !== false}
                          onCheckedChange={async (checked) => {
                            updateCurrentCombo({ active: checked });
                            await api.put(`/sales-web/combinations/${currentCombo.id}`, { active: checked });
                          }}
                          className="data-[state=checked]:bg-[#2E7D32]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Armador interactivo de porciones con los títulos exactos de la página de ventas */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <label className="text-xs font-bold text-[#501122] block">
                          Porciones de la Combinación (Nombres exactos de /lubos) *
                        </label>
                        <p className="text-[11px] text-[#78686C]">
                          Suma o resta las porciones para armar la combinación exacta del pedido.
                        </p>
                      </div>
                      {currentComboTotalPortions > 0 && (
                        <button
                          type="button"
                          onClick={handleClearComboPortions}
                          className="text-[11px] font-bold text-red-700 hover:text-red-800 bg-red-50 hover:bg-red-100/80 px-2.5 py-1 rounded-full border border-red-200 transition cursor-pointer shrink-0"
                        >
                          Reiniciar ({currentComboTotalPortions})
                        </button>
                      )}
                    </div>

                    {/* Resumen de la combinación armada */}
                    <div
                      className={`p-3 rounded-2xl border text-xs flex items-center justify-between gap-2 ${
                        currentComboTotalPortions > 0
                          ? 'bg-[#F5EEB8]/65 border-[#501122]/25 text-[#501122]'
                          : 'bg-[#FAF7F2] border-dashed border-[#501122]/20 text-[#78686C]'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase font-bold tracking-wider block opacity-75">
                          Combinación resultante:
                        </span>
                        <span className="font-heading font-extrabold text-xs sm:text-sm block">
                          {currentCombo.name || 'Usa los botones + para agregar porciones a esta combinación'}
                        </span>
                      </div>
                      {currentComboTotalPortions > 0 && (
                        <span className="px-2.5 py-1 rounded-full bg-[#501122] text-[#FFFEE8] font-black text-[11px] shrink-0">
                          {currentComboTotalPortions} {currentComboTotalPortions === 1 ? 'porción' : 'porciones'}
                        </span>
                      )}
                    </div>

                    {/* Lista de porciones con sus títulos exactos de la web de ventas y botones - / + */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[300px] overflow-y-auto pr-1">
                      {webFlavorsForCombos.map((flavor) => {
                        const qty = Number(currentComboItems[flavor.id]) || 0;
                        const webTitle = getFlavorWebTitle(flavor);
                        const isSelected = qty > 0;
                        return (
                          <div
                            key={flavor.id}
                            className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl border transition-all ${
                              isSelected
                                ? 'bg-[#F5EEB8]/70 border-[#501122] shadow-2xs'
                                : 'bg-[#FAF7F2] border-[#501122]/12 hover:border-[#501122]/30'
                            }`}
                          >
                            <span
                              className={`text-xs leading-snug truncate ${
                                isSelected ? 'font-extrabold text-[#501122]' : 'font-semibold text-[#341F23]'
                              }`}
                              title={webTitle}
                            >
                              {webTitle}
                            </span>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleAdjustComboPortion(flavor.id, -1)}
                                disabled={qty <= 0}
                                className={`h-7 w-7 rounded-full flex items-center justify-center transition border ${
                                  qty > 0
                                    ? 'bg-white text-[#501122] border-[#501122]/25 hover:bg-neutral-100 active:scale-90 cursor-pointer shadow-2xs'
                                    : 'bg-black/5 text-neutral-300 border-transparent cursor-not-allowed'
                                }`}
                                aria-label={`Restar ${webTitle}`}
                              >
                                <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
                              </button>

                              <span
                                className={`min-w-[24px] text-center font-heading font-black text-xs ${
                                  isSelected ? 'text-[#501122]' : 'text-neutral-400'
                                }`}
                              >
                                {qty}
                              </span>

                              <button
                                type="button"
                                onClick={() => handleAdjustComboPortion(flavor.id, 1)}
                                className="h-7 w-7 rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-[#FFFEE8] flex items-center justify-center transition active:scale-90 cursor-pointer shadow-2xs"
                                aria-label={`Sumar ${webTitle}`}
                              >
                                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Imagen de la combinación */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-[#501122] block">
                        Fotografía del Pedido (Proporción 3:2 o 16:9 recomendada)
                      </label>
                      {currentCombo.image && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-100/90 px-2 py-0.5 rounded-full border border-emerald-300">
                          <Check className="w-3 h-3 text-emerald-700" />
                          Foto guardada en el sistema
                        </span>
                      )}
                    </div>

                    {currentCombo.image ? (
                      <div className="space-y-3">
                        <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-[#FAF7F2] border border-[#501122]/15 shadow-sm flex items-center justify-center">
                          <img
                            src={currentCombo.image}
                            alt=""
                            aria-hidden="true"
                            className="absolute inset-0 w-full h-full object-cover blur-md scale-110 opacity-25 select-none pointer-events-none"
                          />
                          <img
                            src={currentCombo.image}
                            alt={currentCombo.name}
                            referrerPolicy="no-referrer"
                            className="relative z-10 w-full h-full object-contain object-center"
                          />
                        </div>

                        <div className="flex items-center gap-2">
                          <input
                            type="file"
                            accept="image/*"
                            ref={comboFileInputRef}
                            onChange={handleComboFileUpload}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => comboFileInputRef.current?.click()}
                            disabled={uploadingComboImg}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-white text-xs font-bold transition shadow-xs active:scale-95 cursor-pointer disabled:opacity-50"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>{uploadingComboImg ? 'Subiendo y guardando...' : 'Cambiar foto'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleRemoveComboPhoto}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-neutral-100 text-neutral-600 border border-neutral-300 text-xs font-bold transition active:scale-95 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Quitar foto</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {/* Caja indicativa de sin foto */}
                        <div className="border-2 border-dashed border-[#C5BFB5] bg-[#FAF7F2] rounded-2xl p-6 flex flex-col items-center justify-center text-center space-y-2 text-[#8A8177]">
                          <ImageIcon className="w-8 h-8 text-neutral-400 stroke-1" />
                          <div className="space-y-0.5">
                            <span className="font-bold text-xs text-[#6C635A] block">
                              Sin foto asignada para esta combinación
                            </span>
                            <span className="text-[11px] text-[#958C82] block max-w-sm">
                              Mientras no tenga imagen, en el resumen del pedido en /lubos no aparecerá ningún recuadro de foto (el cuadro terminará en el monto en Bolívares).
                            </span>
                          </div>
                        </div>

                        {/* Opciones de carga */}
                        <div className="flex flex-col sm:flex-row items-center gap-2">
                          <input
                            type="file"
                            accept="image/*"
                            ref={comboFileInputRef}
                            onChange={handleComboFileUpload}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => comboFileInputRef.current?.click()}
                            disabled={uploadingComboImg}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-white text-xs font-bold transition shadow-sm active:scale-95 cursor-pointer disabled:opacity-50"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>{uploadingComboImg ? 'Procesando...' : 'Subir foto desde archivo'}</span>
                          </button>

                          <div className="w-full sm:flex-1 flex items-center gap-1.5">
                            <input
                              type="text"
                              value={comboUrlInput}
                              onChange={(e) => setComboUrlInput(e.target.value)}
                              placeholder="O pega una URL https://..."
                              className="flex-1 bg-[#FAF7F2] border border-[#501122]/15 rounded-full px-3 py-1.5 text-xs text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/20"
                            />
                            <button
                              type="button"
                              onClick={handleAddComboUrl}
                              className="px-3 py-1.5 rounded-full bg-white hover:bg-neutral-100 text-[#501122] border border-[#501122]/20 text-xs font-bold transition cursor-pointer"
                            >
                              Aplicar
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Vista previa en vivo del checkout */}
                  <div className="pt-4 border-t border-[#501122]/10 space-y-2">
                    <span className="text-[10px] uppercase font-bold text-[#78686C] tracking-wider block">
                      Vista previa en vivo (Cómo se verá en /lubos):
                    </span>
                    <div className="bg-[#FFFEE8] rounded-2xl border border-[#501122]/15 shadow-2xs overflow-hidden max-w-sm">
                      <div className={`p-3.5 ${currentCombo.image ? 'pb-0' : ''} space-y-2`}>
                        <div className="text-[10.5px] font-bold text-[#501122] truncate">
                          {currentCombo.name || 'Sin porciones seleccionadas'}
                        </div>
                        <div className="pt-2 border-t border-[#501122]/15 flex justify-between items-baseline text-[11px] text-[#78686C]">
                          <span>Total en Bolívares (BCV):</span>
                          <span className="font-bold text-[#501122] font-mono">~ Bs</span>
                        </div>
                      </div>
                      {currentCombo.image && (
                        <div className="mt-3 w-full block overflow-hidden leading-none">
                          <div className="relative aspect-video w-full overflow-hidden bg-[#FAF7F2] flex items-center justify-center">
                            <img
                              src={currentCombo.image}
                              alt=""
                              aria-hidden="true"
                              className="absolute inset-0 w-full h-full object-cover blur-md scale-110 opacity-25 select-none pointer-events-none"
                            />
                            <img
                              src={currentCombo.image}
                              alt={currentCombo.name}
                              referrerPolicy="no-referrer"
                              className="relative z-10 w-full h-full object-contain object-center"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-center py-12 text-neutral-400 space-y-2">
                  <Package className="w-10 h-10 mx-auto stroke-1" />
                  <p className="text-sm font-semibold text-neutral-600">Selecciona una combinación</p>
                  <p className="text-xs text-neutral-400">
                    Selecciona una combinación de la lista de la izquierda o haz clic en &ldquo;Nueva Combinación&rdquo;.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* ── APARTADO 4: COMPARTIR EN REDES SOCIALES (OPENGRAPH / WHATSAPP) ── */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      {activeTab === 'social' && (
        <div className="space-y-6" data-testid="sales-web-social-section">
          <div className="bg-[#FAF7F2] p-4 sm:p-5 rounded-3xl border border-[#501122]/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="font-heading font-extrabold text-base text-[#501122] flex items-center gap-2">
                <Share2 className="h-4 w-4 text-[#C27A29]" />
                Vista previa al compartir el link en Redes Sociales y WhatsApp
              </h3>
              <p className="text-xs text-[#78686C]">
                Define el título, la descripción y la imagen de portada que aparecen automáticamente cuando compartes el enlace de la tienda en WhatsApp, Instagram, Facebook, Telegram o X.
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleSaveSocialShare()}
              disabled={savingSocial}
              data-testid="btn-save-social-share"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-white text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer shrink-0 disabled:opacity-60"
            >
              {savingSocial ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#C27A29]" />
              ) : (
                <Save className="w-4 h-4 text-[#C27A29]" />
              )}
              <span>{savingSocial ? 'Guardando...' : 'Guardar textos e imagen'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Columna izquierda: Formulario de textos e imagen (7 cols) */}
            <div className="lg:col-span-7 bg-white rounded-3xl p-5 sm:p-6 border border-[#501122]/15 shadow-sm space-y-5">
              {/* Título */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#501122] block">
                  Título al compartir el link *
                </label>
                <input
                  type="text"
                  value={socialShare.title}
                  onChange={(e) => setSocialShare((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="Ej: Lubo's Tiramisú | Auténtico Tiramisú Artesanal en Maracay"
                  data-testid="input-social-share-title"
                  className="w-full bg-[#FAF7F2] border border-[#501122]/15 rounded-2xl px-4 py-2.5 text-sm font-semibold text-[#341F23] focus:outline-none focus:ring-2 focus:ring-[#501122]/20"
                />
                <p className="text-[11px] text-[#78686C]">
                  Aparece en negrita como encabezado principal de la tarjeta cuando pegas el enlace.
                </p>
              </div>

              {/* Descripción */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#501122] block">
                  Descripción al compartir el link *
                </label>
                <textarea
                  rows={3}
                  value={socialShare.description}
                  onChange={(e) => setSocialShare((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Ej: Pide tu tiramisú artesanal favorito en Maracay con delivery rápido en tiempo real o pickup."
                  data-testid="input-social-share-description"
                  className="w-full bg-[#FAF7F2] border border-[#501122]/15 rounded-2xl px-4 py-2.5 text-sm text-[#341F23] focus:outline-none focus:ring-2 focus:ring-[#501122]/20 resize-none"
                />
                <p className="text-[11px] text-[#78686C]">
                  Texto breve que acompaña al título debajo en la tarjeta de vista previa (recomendado entre 80 y 160 caracteres).
                </p>
              </div>

              {/* Imagen */}
              <div className="space-y-3 pt-2 border-t border-[#501122]/10">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-[#501122] block">
                    Imagen de portada al compartir
                  </label>
                  {socialShare.image && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-100/90 px-2 py-0.5 rounded-full border border-emerald-300">
                      <Check className="w-3 h-3 text-emerald-700" />
                      Imagen configurada
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-2.5">
                  <input
                    type="file"
                    accept="image/*"
                    ref={socialFileInputRef}
                    onChange={handleSocialFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => socialFileInputRef.current?.click()}
                    disabled={uploadingSocialImg}
                    data-testid="btn-upload-social-image"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[#501122] hover:bg-[#3F0D1B] text-white text-xs font-bold transition shadow-sm active:scale-95 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#C27A29]" />
                    <span>{uploadingSocialImg ? 'Subiendo imagen...' : 'Subir imagen desde dispositivo'}</span>
                  </button>

                  <div className="w-full sm:flex-1 flex items-center gap-1.5">
                    <input
                      type="text"
                      value={socialUrlInput}
                      onChange={(e) => setSocialUrlInput(e.target.value)}
                      placeholder="O pega una URL de imagen https://..."
                      data-testid="input-social-image-url"
                      className="flex-1 bg-[#FAF7F2] border border-[#501122]/15 rounded-full px-3.5 py-2 text-xs text-[#501122] focus:outline-none focus:ring-2 focus:ring-[#501122]/20"
                    />
                    <button
                      type="button"
                      onClick={handleApplySocialUrl}
                      className="px-3.5 py-2 rounded-full bg-white hover:bg-neutral-100 text-[#501122] border border-[#501122]/20 text-xs font-bold transition cursor-pointer shrink-0"
                    >
                      Aplicar URL
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Columna derecha: Vista previa en vivo estilo WhatsApp / Redes Sociales (5 cols) */}
            <div className="lg:col-span-5 bg-white rounded-3xl p-5 sm:p-6 border border-[#501122]/15 shadow-sm space-y-3">
              <span className="text-[11px] uppercase font-heading font-extrabold text-[#501122] tracking-wider block">
                Vista previa de tarjeta al compartir link
              </span>

              <div className="rounded-2xl overflow-hidden border border-black/15 bg-[#F7F5F0] shadow-xs">
                {/* Imagen de la tarjeta */}
                <div className="relative aspect-[1200/630] w-full bg-[#EFE7DD] overflow-hidden flex items-center justify-center">
                  {socialShare.image ? (
                    <img
                      src={socialShare.image}
                      alt={socialShare.title || "Lubo's Tiramisú"}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-center"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-[#78686C] gap-1.5">
                      <ImageIcon className="w-8 h-8 opacity-40" />
                      <span className="text-xs font-semibold">Sin imagen seleccionada</span>
                    </div>
                  )}
                </div>

                {/* Textos de la tarjeta */}
                <div className="p-3.5 space-y-1 text-left bg-[#F0EEE9] border-t border-black/5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 truncate">
                    {typeof window !== 'undefined' ? window.location.host : 'lubostiramisu.com'}
                  </p>
                  <h4 className="font-heading font-extrabold text-sm text-neutral-900 line-clamp-2 leading-snug">
                    {socialShare.title || "Lubo's Tiramisú"}
                  </h4>
                  <p className="text-xs text-neutral-600 line-clamp-2 leading-relaxed">
                    {socialShare.description || 'Sin descripción configurada.'}
                  </p>
                </div>
              </div>

              <p className="text-[11px] text-[#78686C] leading-relaxed">
                Al guardar, el servidor actualiza automáticamente las etiquetas OpenGraph (<code className="text-[#501122] font-bold">og:title</code>, <code className="text-[#501122] font-bold">og:description</code> y <code className="text-[#501122] font-bold">og:image</code>) para que WhatsApp y redes sociales muestren esta tarjeta.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
