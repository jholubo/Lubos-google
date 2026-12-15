import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { GoogleMap, Polygon, Marker, Polyline } from '@react-google-maps/api';
import { toast } from 'sonner';
import api from '@/lib/api';
import { SafeMapsLoader, DEFAULT_CENTER, DEFAULT_ZOOM, MAP_STYLES } from '@/lib/mapsLoader';
import {
  MapPin,
  Plus,
  Trash2,
  Edit3,
  Check,
  X,
  RotateCcw,
  Sparkles,
  Search,
  RefreshCw,
  Maximize2,
  CheckCircle2,
  Play,
  Compass,
  Building2,
  Map as MapIcon,
  Eye,
  EyeOff,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const PALETTE_COLORS = [
  { name: 'Borgoña Lubos', hex: '#501122' },
  { name: 'Esmeralda', hex: '#15803d' },
  { name: 'Azul Real', hex: '#1d4ed8' },
  { name: 'Violeta', hex: '#7c3aed' },
  { name: 'Ámbar', hex: '#d97706' },
  { name: 'Carmesí', hex: '#e11d48' },
  { name: 'Verde Azulado', hex: '#0f766e' },
  { name: 'Cielo', hex: '#0284c7' },
];

const TIER_OPTIONS = [
  { id: 'urbanizacion', label: 'Urbanización', defaultPriority: 30 },
  { id: 'sector', label: 'Sector / Corredor', defaultPriority: 20 },
  { id: 'ciudad', label: 'Ciudad / Localidad', defaultPriority: 10 },
];

function computePolygonCenter(polygon) {
  if (!Array.isArray(polygon) || polygon.length === 0) return null;
  let latSum = 0;
  let lngSum = 0;
  for (const pt of polygon) {
    latSum += pt[0];
    lngSum += pt[1];
  }
  return { lat: latSum / polygon.length, lng: lngSum / polygon.length };
}

function getTierBadge(tier) {
  switch (tier) {
    case 'ciudad':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
          Ciudad
        </span>
      );
    case 'sector':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-900 border border-blue-200">
          Sector
        </span>
      );
    case 'urbanizacion':
    default:
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#501122]/10 text-[#501122] border border-[#501122]/20">
          Urbanización
        </span>
      );
  }
}

function AddressSectorsMapInner({ isLoaded, loadError }) {
  const [sectors, setSectors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [centralPoint, setCentralPoint] = useState(DEFAULT_CENTER);
  const [mapZoom, setMapZoom] = useState(DEFAULT_ZOOM);
  const [showAllLabels, setShowAllLabels] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState('todos'); // 'todos' | 'urbanizacion' | 'sector' | 'ciudad'

  // Mode: 'view' | 'drawing' | 'editing_polygon' | 'testing'
  const [activeMode, setActiveMode] = useState('view');

  // Drawing new sector state
  const [drawingPoints, setDrawingPoints] = useState([]);
  const [selectedColor, setSelectedColor] = useState('#501122');

  // Polygon editing state
  const [editingSector, setEditingSector] = useState(null);
  const [editingPolygonPoints, setEditingPolygonPoints] = useState([]);

  // Selected sector & modal state
  const [selectedSector, setSelectedSector] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isEditingMeta, setIsEditingMeta] = useState(false);

  // Delete / Reset / Reapply state
  const [sectorToDelete, setSectorToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [reapplying, setReapplying] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmClearDefaultsOpen, setConfirmClearDefaultsOpen] = useState(false);
  const [clearingDefaults, setClearingDefaults] = useState(false);

  // Form state
  const [formData, setFormData] = useState({
    id: null,
    name: '',
    city: 'Maracay',
    tier: 'urbanizacion',
    color: '#501122',
    priority: 30,
    is_active: true,
    polygon: [],
  });

  // Live address tester state
  const [testPoint, setTestPoint] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [testLoading, setTestLoading] = useState(false);

  const mapRef = useRef(null);

  const fetchSectors = useCallback(async () => {
    setLoading(true);
    try {
      const [secRes, settingsRes] = await Promise.all([
        api.get('/address-sectors'),
        api.get('/settings'),
      ]);
      setSectors(Array.isArray(secRes.data) ? secRes.data : []);
      if (settingsRes.data?.central_point_lat && settingsRes.data?.central_point_lng) {
        setCentralPoint({
          lat: Number(settingsRes.data.central_point_lat),
          lng: Number(settingsRes.data.central_point_lng),
        });
      }
    } catch (err) {
      console.error(err);
      toast.error('Error al cargar los sectores de direcciones');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSectors();
  }, [fetchSectors]);

  const filteredSectors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sectors.filter((s) => {
      if (tierFilter !== 'todos' && s.tier !== tierFilter) return false;
      if (!q) return true;
      return (
        String(s.name || '').toLowerCase().includes(q) ||
        String(s.city || '').toLowerCase().includes(q)
      );
    });
  }, [sectors, searchQuery, tierFilter]);

  const runAddressTest = async (lat, lng) => {
    setTestPoint({ lat, lng });
    setTestLoading(true);
    try {
      const { data } = await api.post('/address-sectors/test', { lat, lng });
      setTestResult(data);
    } catch (err) {
      console.error(err);
      toast.error('Error al verificar dirección en el mapa');
    } finally {
      setTestLoading(false);
    }
  };

  const handleMapClick = (e) => {
    if (!e || !e.latLng) return;
    const lat = typeof e.latLng.lat === 'function' ? e.latLng.lat() : e.latLng.lat;
    const lng = typeof e.latLng.lng === 'function' ? e.latLng.lng() : e.latLng.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number') return;

    if (activeMode === 'drawing') {
      setDrawingPoints((prev) => [...prev, [lat, lng]]);
    } else if (activeMode === 'editing_polygon') {
      setEditingPolygonPoints((prev) => [...prev, [lat, lng]]);
    } else if (activeMode === 'testing') {
      runAddressTest(lat, lng);
    }
  };

  const startDrawing = () => {
    setActiveMode('drawing');
    setDrawingPoints([]);
    setSelectedSector(null);
    setEditingSector(null);
    setEditingPolygonPoints([]);
    setTestPoint(null);
    setTestResult(null);
    toast.info('Haz clic en el mapa para marcar los límites de la nueva urbanización o sector.');
  };

  const finishDrawing = () => {
    if (drawingPoints.length < 3) {
      toast.error('Se requieren al menos 3 puntos para formar un polígono');
      return;
    }
    setFormData({
      id: null,
      name: '',
      city: 'Maracay',
      tier: 'urbanizacion',
      color: selectedColor,
      priority: 30,
      is_active: true,
      polygon: drawingPoints,
    });
    setIsEditingMeta(false);
    setDialogOpen(true);
  };

  const cancelDrawing = () => {
    setActiveMode('view');
    setDrawingPoints([]);
  };

  const startEditingPolygon = (sector) => {
    if (!sector) return;
    const pts = Array.isArray(sector.polygon) ? sector.polygon.map(([lat, lng]) => [lat, lng]) : [];
    setSelectedSector(sector);
    setEditingSector(sector);
    setEditingPolygonPoints(pts);
    setActiveMode('editing_polygon');
    setDialogOpen(false);
    setTestPoint(null);
    setTestResult(null);

    const center = computePolygonCenter(pts);
    if (center && mapRef.current) {
      mapRef.current.panTo(center);
      mapRef.current.setZoom(15);
    }
    toast.info(`Editando "${sector.name}": arrastra los círculos para mover límites o haz clic para agregar puntos.`);
  };

  const startRedrawingSector = (sector) => {
    if (!sector) return;
    setSelectedSector(sector);
    setEditingSector(sector);
    setEditingPolygonPoints([]);
    setActiveMode('editing_polygon');
    setDialogOpen(false);
    setTestPoint(null);
    setTestResult(null);
    toast.info(`Haz clic en el mapa para trazar nuevamente "${sector.name}".`);
  };

  const handleVertexDragEnd = (index, e) => {
    if (!e || !e.latLng) return;
    const lat = typeof e.latLng.lat === 'function' ? e.latLng.lat() : e.latLng.lat;
    const lng = typeof e.latLng.lng === 'function' ? e.latLng.lng() : e.latLng.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number') return;
    setEditingPolygonPoints((prev) => {
      const next = [...prev];
      next[index] = [lat, lng];
      return next;
    });
  };

  const handleDeleteVertex = (index, e) => {
    e?.stopPropagation?.();
    if (editingPolygonPoints.length <= 3) {
      toast.error('El área requiere un mínimo de 3 vértices');
      return;
    }
    setEditingPolygonPoints((prev) => prev.filter((_, i) => i !== index));
    toast.info(`Vértice ${index + 1} eliminado`);
  };

  const saveEditedPolygon = async () => {
    if (!editingSector?.id) return;
    if (editingPolygonPoints.length < 3) {
      toast.error('El área debe tener al menos 3 vértices');
      return;
    }
    try {
      const res = await api.put(`/address-sectors/${editingSector.id}`, {
        polygon: editingPolygonPoints,
      });
      setSectors((prev) => prev.map((s) => (s.id === editingSector.id ? res.data : s)));
      setSelectedSector(res.data);
      setEditingSector(null);
      setEditingPolygonPoints([]);
      setActiveMode('view');
      toast.success(`Límites de "${res.data.name}" guardados`);
    } catch (err) {
      console.error(err);
      toast.error('Error al guardar los límites del sector');
    }
  };

  const cancelEditingPolygon = () => {
    setActiveMode('view');
    setEditingSector(null);
    setEditingPolygonPoints([]);
  };

  const handleEditMeta = (sector) => {
    setFormData({
      id: sector.id,
      name: sector.name || '',
      city: sector.city || 'Maracay',
      tier: sector.tier || 'urbanizacion',
      color: sector.color || '#501122',
      priority: sector.priority != null ? sector.priority : 30,
      is_active: sector.is_active !== false,
      polygon: sector.polygon || [],
    });
    setIsEditingMeta(true);
    setDialogOpen(true);
  };

  const handleToggleActive = async (sector, e) => {
    e?.stopPropagation?.();
    try {
      const nextActive = !sector.is_active;
      const res = await api.put(`/address-sectors/${sector.id}`, { is_active: nextActive });
      setSectors((prev) => prev.map((s) => (s.id === sector.id ? res.data : s)));
      toast.success(nextActive ? `Sector "${sector.name}" activado` : `Sector "${sector.name}" pausado`);
    } catch (err) {
      console.error(err);
      toast.error('Error al cambiar estado del sector');
    }
  };

  const handleSaveForm = async () => {
    if (!formData.name.trim()) {
      toast.error('El nombre de la urbanización o sector es obligatorio');
      return;
    }
    if (!Array.isArray(formData.polygon) || formData.polygon.length < 3) {
      toast.error('El polígono debe tener al menos 3 vértices');
      return;
    }

    try {
      const payload = {
        name: formData.name.trim(),
        city: formData.city.trim() || 'Maracay',
        tier: formData.tier,
        color: formData.color,
        priority: parseInt(formData.priority || 30, 10),
        is_active: formData.is_active,
        polygon: formData.polygon,
      };

      if (isEditingMeta && formData.id) {
        const res = await api.put(`/address-sectors/${formData.id}`, payload);
        setSectors((prev) => prev.map((s) => (s.id === formData.id ? res.data : s)));
        setSelectedSector(res.data);
        toast.success(`"${res.data.name}" actualizado`);
      } else {
        const res = await api.post('/address-sectors', payload);
        setSectors((prev) => [...prev, res.data]);
        setSelectedSector(res.data);
        toast.success(`"${res.data.name}" creado en el mapa`);
      }
      setDialogOpen(false);
      setActiveMode('view');
      setDrawingPoints([]);
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.detail || 'Error al guardar sector');
    }
  };

  const confirmDeleteSector = async () => {
    if (!sectorToDelete) return;
    setDeleting(true);
    try {
      await api.delete(`/address-sectors/${sectorToDelete.id}`);
      setSectors((prev) => prev.filter((s) => s.id !== sectorToDelete.id));
      if (selectedSector?.id === sectorToDelete.id) setSelectedSector(null);
      if (editingSector?.id === sectorToDelete.id) {
        setEditingSector(null);
        setActiveMode('view');
      }
      toast.success(`"${sectorToDelete.name}" eliminado`);
      setSectorToDelete(null);
    } catch (err) {
      console.error(err);
      toast.error('Error al eliminar sector');
    } finally {
      setDeleting(false);
    }
  };

  const handleReapplyToOrders = async () => {
    setReapplying(true);
    try {
      const { data } = await api.post('/address-sectors/reapply-orders');
      toast.success(
        `Direcciones sincronizadas: ${data.updated_orders || 0} pedido(s) y ${data.updated_customers || 0} cliente(s) actualizados.`
      );
    } catch (err) {
      console.error(err);
      toast.error('Error al actualizar pedidos existentes');
    } finally {
      setReapplying(false);
    }
  };

  const handleResetDefaults = async () => {
    setResetting(true);
    try {
      const { data } = await api.post('/address-sectors/reset-defaults');
      setSectors(Array.isArray(data) ? data : []);
      setSelectedSector(null);
      setActiveMode('view');
      setConfirmResetOpen(false);
      toast.success('Sectores restablecidos a los valores base');
    } catch (err) {
      console.error(err);
      toast.error('Error al restablecer sectores');
    } finally {
      setResetting(false);
    }
  };

  const handleClearDefaults = async () => {
    setClearingDefaults(true);
    try {
      const { data } = await api.post('/address-sectors/clear-defaults');
      setSectors(Array.isArray(data) ? data : []);
      setSelectedSector(null);
      setActiveMode('view');
      setConfirmClearDefaultsOpen(false);
      toast.success('Sectores automáticos eliminados (tus polígonos propios se conservan)');
    } catch (err) {
      console.error(err);
      toast.error('Error al limpiar sectores automáticos');
    } finally {
      setClearingDefaults(false);
    }
  };

  const centerOnSector = (sector) => {
    setSelectedSector(sector);
    const center = computePolygonCenter(sector.polygon);
    if (center && mapRef.current) {
      mapRef.current.panTo(center);
      mapRef.current.setZoom(15);
    }
  };

  if (loadError) {
    return <p className="text-center py-12 text-red-500 font-medium">Error al cargar Google Maps. Verifica la API key configurada.</p>;
  }

  if (!isLoaded) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3">
        <div className="w-8 h-8 border-4 border-[#501122] border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium text-[#78686C]">Cargando mapa de direcciones y sectores...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Toolbar */}
      <div className="bg-white rounded-3xl p-5 md:p-6 border border-[#501122]/10 shadow-[0_4px_20px_rgba(80,17,34,0.04)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[#501122] flex items-center justify-center text-white shadow-sm">
                <MapPin className="h-4 w-4" />
              </div>
              <h2 className="text-lg md:text-xl font-bold text-[#1F1517]">
                Sectores y Urbanizaciones para Direcciones
              </h2>
            </div>
            <p className="text-xs md:text-sm text-[#78686C]">
              Ajusta las áreas dibujadas de cada urbanización o sector. Cualquier pin dentro de un área usará ese nombre exacto (sin afectar tarifas ni reglas de cobro).
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {activeMode === 'view' && (
              <>
                <Button
                  onClick={startDrawing}
                  data-testid="btn-add-address-sector"
                  className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-2xl text-xs md:text-sm font-semibold h-10 px-4 shadow-sm flex items-center gap-1.5"
                >
                  <Plus className="h-4 w-4" />
                  Nuevo Sector
                </Button>

                <Button
                  onClick={() => {
                    setActiveMode('testing');
                    toast.info('Haz clic en cualquier punto del mapa para ver qué dirección arroja.');
                  }}
                  data-testid="btn-test-address-sector"
                  variant="outline"
                  className="border-[#501122]/20 hover:bg-[#F0E4D8]/50 text-[#501122] rounded-2xl text-xs md:text-sm font-semibold h-10 px-4 flex items-center gap-1.5"
                >
                  <Play className="h-3.5 w-3.5 text-[#C27A29]" />
                  Probar Dirección
                </Button>

                <Button
                  onClick={handleReapplyToOrders}
                  disabled={reapplying}
                  data-testid="btn-reapply-address-sectors"
                  variant="outline"
                  className="border-[#3F634A]/30 text-[#3F634A] hover:bg-[#3F634A]/10 rounded-2xl text-xs font-semibold h-10 px-3.5 flex items-center gap-1.5"
                  title="Re-evaluar las direcciones de pedidos recientes y ubicaciones guardadas con los límites actuales"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${reapplying ? 'animate-spin' : ''}`} />
                  {reapplying ? 'Actualizando...' : 'Actualizar pedidos'}
                </Button>
              </>
            )}

            {activeMode === 'drawing' && (
              <div className="flex items-center gap-2 bg-[#501122]/5 p-1.5 rounded-2xl border border-[#501122]/15 flex-wrap">
                <span className="text-xs font-bold text-[#501122] px-2">
                  {drawingPoints.length} {drawingPoints.length === 1 ? 'punto' : 'puntos'}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDrawingPoints((prev) => prev.slice(0, -1))}
                  disabled={drawingPoints.length === 0}
                  className="h-8 rounded-xl text-xs"
                >
                  <RotateCcw className="h-3 w-3 mr-1" /> Deshacer
                </Button>
                <Button
                  size="sm"
                  onClick={finishDrawing}
                  disabled={drawingPoints.length < 3}
                  className="bg-[#3F634A] hover:bg-[#2F4D38] text-white h-8 rounded-xl text-xs font-bold shadow-sm"
                >
                  <Check className="h-3 w-3 mr-1" /> Guardar Sector
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={cancelDrawing}
                  className="text-[#78686C] hover:text-red-600 h-8 rounded-xl text-xs"
                >
                  <X className="h-3 w-3 mr-1" /> Cancelar
                </Button>
              </div>
            )}

            {activeMode === 'editing_polygon' && (
              <div className="flex items-center gap-2 bg-[#501122]/10 p-1.5 rounded-2xl border border-[#501122]/30 flex-wrap">
                <span className="text-xs font-bold text-[#501122] px-2 flex items-center gap-1.5">
                  <Maximize2 className="h-3.5 w-3.5" />
                  Editando: <strong>{editingSector?.name}</strong> ({editingPolygonPoints.length} vértices)
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setEditingPolygonPoints((prev) => prev.slice(0, -1))}
                  disabled={editingPolygonPoints.length <= 3}
                  className="h-8 rounded-xl text-xs border-[#501122]/20"
                >
                  <RotateCcw className="h-3 w-3 mr-1" /> Deshacer
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => startRedrawingSector(editingSector)}
                  className="h-8 rounded-xl text-xs border-[#501122]/20 hover:bg-[#501122]/10"
                >
                  <RefreshCw className="h-3 w-3 mr-1" /> Redibujar
                </Button>
                <Button
                  size="sm"
                  onClick={saveEditedPolygon}
                  disabled={editingPolygonPoints.length < 3}
                  data-testid="btn-save-address-vertices"
                  className="bg-[#3F634A] hover:bg-[#2F4D38] text-white h-8 rounded-xl text-xs font-bold shadow-sm"
                >
                  <Check className="h-3 w-3 mr-1" /> Guardar Vértices
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={cancelEditingPolygon}
                  className="text-[#78686C] hover:text-red-600 h-8 rounded-xl text-xs"
                >
                  <X className="h-3 w-3 mr-1" /> Cancelar
                </Button>
              </div>
            )}

            {activeMode === 'testing' && (
              <div className="flex items-center gap-2 bg-amber-50 p-1.5 rounded-2xl border border-amber-200">
                <span className="text-xs font-bold text-amber-900 px-2 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-amber-600 animate-pulse" />
                  Modo Probador
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setActiveMode('view');
                    setTestPoint(null);
                    setTestResult(null);
                  }}
                  className="h-8 rounded-xl text-xs border-amber-300 text-amber-900"
                >
                  <X className="h-3 w-3 mr-1" /> Salir del Probador
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Map Column */}
        <div className="lg:col-span-8 space-y-3">
          <div className="relative bg-white rounded-3xl border border-[#501122]/10 overflow-hidden shadow-[0_8px_30px_rgba(80,17,34,0.03)] h-[600px]">
            {activeMode === 'drawing' && (
              <div className="absolute top-4 left-4 z-10 bg-white/95 backdrop-blur-sm border border-[#501122]/20 rounded-2xl px-4 py-2.5 shadow-lg text-xs flex items-center gap-2.5">
                <div className="w-2.5 h-2.5 rounded-full bg-red-600 animate-ping" />
                <span className="font-semibold text-[#501122]">
                  Haz clic en el mapa para trazar los límites del sector (mínimo 3 puntos)
                </span>
              </div>
            )}

            {activeMode === 'editing_polygon' && (
              <div className="absolute top-4 left-4 z-10 bg-white/95 backdrop-blur-sm border-2 border-[#501122]/30 rounded-2xl px-4 py-3 shadow-xl text-xs max-w-sm flex items-start gap-3">
                <div className="w-3 h-3 rounded-full bg-[#501122] shrink-0 mt-0.5 animate-pulse" />
                <div className="space-y-0.5 text-[#1F1517]">
                  <p className="font-bold text-[#501122]">
                    Ajustando límites: {editingSector?.name}
                  </p>
                  <p className="text-[11px] text-[#78686C] leading-snug">
                    • <strong>Arrastra</strong> los círculos numerados por las avenidas reales.
                    <br />
                    • <strong>Haz clic</strong> en el mapa para añadir esquinas.
                    <br />
                    • <strong>Clic derecho</strong> en un círculo para quitarlo.
                  </p>
                </div>
              </div>
            )}

            {activeMode === 'testing' && (
              <div className="absolute top-4 left-4 z-10 bg-amber-50/95 backdrop-blur-sm border border-amber-300 rounded-2xl px-4 py-2.5 shadow-lg text-xs flex items-center gap-2.5">
                <Compass className="h-4 w-4 text-amber-700 animate-spin" />
                <span className="font-semibold text-amber-900">
                  Haz clic en cualquier punto del mapa para ver qué sector asigna
                </span>
              </div>
            )}

            <GoogleMap
              onLoad={(map) => {
                mapRef.current = map;
              }}
              onZoomChanged={() => {
                if (mapRef.current) {
                  setMapZoom(mapRef.current.getZoom() || DEFAULT_ZOOM);
                }
              }}
              mapContainerStyle={{ width: '100%', height: '100%' }}
              center={centralPoint}
              zoom={DEFAULT_ZOOM}
              onClick={handleMapClick}
              options={{
                styles: MAP_STYLES,
                streetViewControl: false,
                mapTypeControl: false,
                fullscreenControl: true,
                draggableCursor:
                  activeMode === 'drawing' || activeMode === 'editing_polygon'
                    ? 'crosshair'
                    : activeMode === 'testing'
                      ? 'pointer'
                      : 'default',
              }}
            >
              {/* Store Central Point */}
              <Marker
                position={centralPoint}
                icon={
                  window.google
                    ? {
                        path: window.google.maps.SymbolPath.BACKWARD_CLOSED_ARROW,
                        scale: 5.5,
                        fillColor: '#501122',
                        fillOpacity: 1,
                        strokeColor: '#ffffff',
                        strokeWeight: 2,
                      }
                    : undefined
                }
                title="Tienda Lubos"
              />

              {/* Render All Address Sectors */}
              {sectors.map((sector) => {
                if (activeMode === 'editing_polygon' && editingSector?.id === sector.id) {
                  return null;
                }
                const paths = Array.isArray(sector.polygon)
                  ? sector.polygon.map(([lat, lng]) => ({ lat, lng }))
                  : [];
                if (paths.length < 3) return null;

                const isSelected = selectedSector?.id === sector.id;
                const isActive = sector.is_active !== false;
                const matchesSearch =
                  searchQuery.trim().length > 0 &&
                  String(sector.name || '').toLowerCase().includes(searchQuery.trim().toLowerCase());
                const showLabel = isSelected || matchesSearch || showAllLabels || mapZoom >= 14;
                const center = computePolygonCenter(sector.polygon);

                return (
                  <React.Fragment key={sector.id}>
                    <Polygon
                      paths={paths}
                      onClick={(e) => {
                        if (activeMode === 'testing' || activeMode === 'drawing' || activeMode === 'editing_polygon') {
                          handleMapClick(e);
                        } else {
                          setSelectedSector(sector);
                        }
                      }}
                      options={{
                        fillColor: sector.color || '#501122',
                        fillOpacity: isSelected ? 0.36 : matchesSearch ? 0.28 : isActive ? 0.14 : 0.04,
                        strokeColor: sector.color || '#501122',
                        strokeWeight: isSelected ? 3 : matchesSearch ? 2.5 : 1.5,
                        strokeOpacity: isActive ? 0.85 : 0.35,
                        clickable: true,
                        zIndex: isSelected ? 200 : (sector.priority || 10) + 1,
                      }}
                    />

                    {center && showLabel && (
                      <Marker
                        position={center}
                        onClick={(e) => {
                          if (activeMode === 'testing' || activeMode === 'drawing' || activeMode === 'editing_polygon') {
                            handleMapClick(e);
                          } else {
                            setSelectedSector(sector);
                          }
                        }}
                        icon={
                          window.google
                            ? {
                                path: window.google.maps.SymbolPath.CIRCLE,
                                scale: isSelected ? 5 : 3.5,
                                fillColor: sector.color || '#501122',
                                fillOpacity: 0.9,
                                strokeColor: '#ffffff',
                                strokeWeight: 1.5,
                              }
                            : undefined
                        }
                        label={{
                          text: sector.name,
                          color: '#1F1517',
                          fontSize: isSelected ? '11px' : '10px',
                          fontWeight: 'bold',
                          className:
                            'bg-white/90 px-1.5 py-0.5 rounded shadow-sm border border-stone-300',
                        }}
                      />
                    )}
                  </React.Fragment>
                );
              })}

              {/* Editing Vertices */}
              {activeMode === 'editing_polygon' && editingSector && (
                <>
                  {editingPolygonPoints.length >= 2 && (
                    <Polyline
                      path={[
                        ...editingPolygonPoints.map(([lat, lng]) => ({ lat, lng })),
                        { lat: editingPolygonPoints[0][0], lng: editingPolygonPoints[0][1] },
                      ]}
                      options={{
                        strokeColor: editingSector.color || '#501122',
                        strokeWeight: 3,
                        strokeOpacity: 0.95,
                      }}
                    />
                  )}
                  {editingPolygonPoints.length >= 3 && (
                    <Polygon
                      paths={editingPolygonPoints.map(([lat, lng]) => ({ lat, lng }))}
                      options={{
                        fillColor: editingSector.color || '#501122',
                        fillOpacity: 0.35,
                        strokeColor: editingSector.color || '#501122',
                        strokeWeight: 2,
                        strokeOpacity: 0.9,
                        clickable: true,
                      }}
                      onClick={handleMapClick}
                    />
                  )}
                  {editingPolygonPoints.map(([lat, lng], idx) => (
                    <Marker
                      key={`sec-vertex-${idx}`}
                      position={{ lat, lng }}
                      draggable={true}
                      onDragEnd={(e) => handleVertexDragEnd(idx, e)}
                      onRightClick={(e) => handleDeleteVertex(idx, e)}
                      label={{
                        text: String(idx + 1),
                        color: '#ffffff',
                        fontSize: '10px',
                        fontWeight: 'bold',
                      }}
                      icon={
                        window.google
                          ? {
                              path: window.google.maps.SymbolPath.CIRCLE,
                              scale: 11,
                              fillColor: editingSector.color || '#501122',
                              fillOpacity: 1,
                              strokeColor: '#ffffff',
                              strokeWeight: 2.5,
                            }
                          : undefined
                      }
                      title={`Vértice ${idx + 1} (Arrastra para mover / Clic derecho para borrar)`}
                    />
                  ))}
                </>
              )}

              {/* Drawing New Polygon */}
              {activeMode === 'drawing' && (
                <>
                  {drawingPoints.length >= 2 && (
                    <Polyline
                      path={drawingPoints.map(([lat, lng]) => ({ lat, lng }))}
                      options={{
                        strokeColor: selectedColor,
                        strokeWeight: 2.5,
                        strokeOpacity: 0.9,
                      }}
                    />
                  )}
                  {drawingPoints.length >= 3 && (
                    <Polygon
                      paths={drawingPoints.map(([lat, lng]) => ({ lat, lng }))}
                      options={{
                        fillColor: selectedColor,
                        fillOpacity: 0.22,
                        strokeColor: selectedColor,
                        strokeWeight: 2,
                        strokeOpacity: 0.85,
                      }}
                    />
                  )}
                  {drawingPoints.map(([lat, lng], idx) => (
                    <Marker
                      key={`sec-draw-${idx}`}
                      position={{ lat, lng }}
                      label={{
                        text: String(idx + 1),
                        color: '#ffffff',
                        fontSize: '10px',
                        fontWeight: 'bold',
                      }}
                      icon={
                        window.google
                          ? {
                              path: window.google.maps.SymbolPath.CIRCLE,
                              scale: 10,
                              fillColor: selectedColor,
                              fillOpacity: 1,
                              strokeColor: '#ffffff',
                              strokeWeight: 2,
                            }
                          : undefined
                      }
                    />
                  ))}
                </>
              )}

              {/* Address Test Marker */}
              {activeMode === 'testing' && testPoint && (
                <Marker
                  position={testPoint}
                  icon={
                    window.google
                      ? {
                          path: window.google.maps.SymbolPath.CIRCLE,
                          scale: 10,
                          fillColor: testResult?.matched_sector ? '#15803d' : '#d97706',
                          fillOpacity: 1,
                          strokeColor: '#ffffff',
                          strokeWeight: 2.5,
                        }
                      : undefined
                  }
                />
              )}
            </GoogleMap>
          </div>

          {/* Map Footer Bar */}
          <div className="bg-white rounded-2xl p-3.5 border border-[#501122]/10 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => setShowAllLabels((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold border transition-colors ${
                  showAllLabels
                    ? 'bg-[#501122] text-white border-[#501122]'
                    : 'bg-[#F3EBE0]/70 text-[#501122] border-[#501122]/15 hover:bg-[#F3EBE0]'
                }`}
              >
                {showAllLabels ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                {showAllLabels ? 'Ocultar nombres al alejar' : 'Mostrar todos los nombres'}
              </button>

              <button
                type="button"
                onClick={() => setConfirmClearDefaultsOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold text-red-700 hover:bg-red-50 transition-colors"
                title="Elimina los octágonos automáticos iniciales y deja solo los polígonos creados o editados por ti"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Limpiar automáticos
              </button>

              <button
                type="button"
                onClick={() => setConfirmResetOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold text-[#78686C] hover:text-[#501122] hover:bg-stone-100 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restablecer base
              </button>
            </div>

            <div className="text-[#78686C]">
              Total: <strong className="text-[#501122]">{sectors.length}</strong> sectores configurados
            </div>
          </div>
        </div>

        {/* Right Sidebar: Tester Result + Sectors List */}
        <div className="lg:col-span-4 space-y-4">
          {activeMode === 'testing' && (
            <div className="bg-white rounded-3xl p-5 border border-amber-200 shadow-md space-y-3 animate-in fade-in">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <h3 className="text-sm font-bold text-amber-950">Resultado de Dirección</h3>
                </div>
                <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  En Vivo
                </span>
              </div>

              {testLoading ? (
                <div className="py-6 flex flex-col items-center justify-center gap-2 text-xs text-[#78686C]">
                  <div className="w-5 h-5 border-2 border-amber-600 border-t-transparent rounded-full animate-spin" />
                  <span>Verificando coordenadas...</span>
                </div>
              ) : testResult ? (
                <div
                  className={`p-4 rounded-2xl border space-y-2 ${
                    testResult.matched_sector
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-stone-50 border-stone-200 text-stone-900'
                  }`}
                >
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#78686C]">
                      Dirección detectada
                    </p>
                    <p className="text-base font-extrabold text-[#501122] mt-0.5">
                      {testResult.formatted_address}
                    </p>
                  </div>

                  <div className="text-xs space-y-1 pt-1 border-t border-black/5">
                    <div className="flex justify-between">
                      <span className="text-[#78686C]">Origen:</span>
                      <span className="font-bold">
                        {testResult.source === 'sector_polygon'
                          ? 'Polígono configurado'
                          : 'Mapa general (automático)'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#78686C]">Coordenadas:</span>
                      <span className="font-mono text-[11px]">
                        {Number(testResult.lat).toFixed(5)}, {Number(testResult.lng).toFixed(5)}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-[#78686C] bg-stone-50 rounded-2xl border border-dashed border-stone-300 p-4">
                  Haz clic en cualquier punto del mapa para probar qué dirección mostrará un pedido ahí.
                </div>
              )}
            </div>
          )}

          {/* Selected sector quick actions card */}
          {selectedSector && activeMode === 'view' && (
            <div className="bg-[#F3EBE0]/60 rounded-3xl p-4 border border-[#501122]/15 space-y-3 animate-in fade-in">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className="w-3.5 h-3.5 rounded-full shrink-0"
                    style={{ backgroundColor: selectedSector.color || '#501122' }}
                  />
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-[#501122] truncate">{selectedSector.name}</h4>
                    <p className="text-[11px] text-[#78686C]">{selectedSector.city}</p>
                  </div>
                </div>
                {getTierBadge(selectedSector.tier)}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  size="sm"
                  onClick={() => startEditingPolygon(selectedSector)}
                  data-testid={`btn-edit-vertices-${selectedSector.id}`}
                  className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-xl text-xs font-semibold h-8 px-3 flex items-center gap-1.5"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  Ajustar límites en mapa
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleEditMeta(selectedSector)}
                  className="border-[#501122]/20 text-[#501122] rounded-xl text-xs h-8 px-3 flex items-center gap-1"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Editar datos
                </Button>
              </div>
            </div>
          )}

          {/* Sectors Directory */}
          <div className="bg-white rounded-3xl p-5 border border-[#501122]/10 shadow-[0_4px_20px_rgba(80,17,34,0.03)] space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-[#501122]" />
                <h3 className="text-sm font-bold text-[#1F1517]">Urbanizaciones y Sectores</h3>
              </div>
              <span className="text-xs bg-[#501122]/10 text-[#501122] font-bold px-2.5 py-0.5 rounded-full">
                {filteredSectors.length}
              </span>
            </div>

            <div className="relative">
              <Search className="h-3.5 w-3.5 text-[#78686C] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar sector o urbanización..."
                className="pl-8 pr-8 h-9 rounded-xl border-[#501122]/15 text-xs"
                data-testid="search-address-sectors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#78686C] hover:text-[#501122]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              {[
                { id: 'todos', label: 'Todos' },
                { id: 'urbanizacion', label: 'Urbs' },
                { id: 'sector', label: 'Sectores' },
                { id: 'ciudad', label: 'Ciudades' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTierFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-colors ${
                    tierFilter === tab.id
                      ? 'bg-[#501122] text-white'
                      : 'bg-stone-100 text-[#78686C] hover:bg-stone-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {loading ? (
                <div className="py-10 text-center text-xs text-[#78686C]">Cargando sectores...</div>
              ) : filteredSectors.length === 0 ? (
                <div className="text-center py-8 text-[#78686C] space-y-2">
                  <MapIcon className="h-7 w-7 mx-auto text-[#78686C]/40" />
                  <p className="text-xs">No se encontraron sectores con ese filtro.</p>
                </div>
              ) : (
                filteredSectors.map((sector) => {
                  const isSelected = selectedSector?.id === sector.id;
                  const isActive = sector.is_active !== false;
                  return (
                    <div
                      key={sector.id}
                      onClick={() => centerOnSector(sector)}
                      className={`p-3 rounded-2xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#501122] bg-[#501122]/5 shadow-sm'
                          : 'border-[#501122]/10 bg-white hover:border-[#501122]/30 hover:bg-[#F0E4D8]/20'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: sector.color || '#501122' }}
                          />
                          <div className="min-w-0">
                            <h4 className="text-xs font-bold text-[#1F1517] truncate">{sector.name}</h4>
                            <p className="text-[10px] text-[#78686C] truncate">
                              {sector.city} · {Array.isArray(sector.polygon) ? sector.polygon.length : 0} vértices · P{sector.priority ?? 30}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => startEditingPolygon(sector)}
                            title="Ajustar límites en el mapa"
                            className="p-1.5 rounded-lg text-[#78686C] hover:text-[#501122] hover:bg-[#501122]/10 transition-colors"
                          >
                            <Maximize2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={(e) => handleToggleActive(sector, e)}
                            title={isActive ? 'Pausar sector' : 'Activar sector'}
                            className={`p-1.5 rounded-lg transition-colors ${
                              isActive ? 'text-emerald-700 hover:bg-emerald-50' : 'text-stone-400 hover:bg-stone-100'
                            }`}
                          >
                            <CheckCircle2 className={`h-3.5 w-3.5 ${isActive ? 'fill-emerald-600 text-white' : ''}`} />
                          </button>
                          <button
                            onClick={() => handleEditMeta(sector)}
                            title="Editar nombre o prioridad"
                            className="p-1.5 rounded-lg text-[#78686C] hover:text-[#501122] hover:bg-[#501122]/10 transition-colors"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSectorToDelete(sector);
                            }}
                            title="Eliminar sector"
                            className="p-1.5 rounded-lg text-[#78686C] hover:text-red-600 hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* CREATE / EDIT SECTOR MODAL */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg bg-white rounded-3xl p-6 border border-[#501122]/15 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#1F1517] flex items-center gap-2">
              <MapPin className="h-5 w-5 text-[#501122]" />
              {isEditingMeta ? 'Editar Sector / Urbanización' : 'Nuevo Sector / Urbanización'}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-[#1F1517]">Nombre en el pedido</Label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="ej. Montaña Fresca, San Jacinto"
                  className="rounded-2xl border-[#501122]/20 h-10 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-[#1F1517]">Ciudad / Municipio</Label>
                <Input
                  value={formData.city}
                  onChange={(e) => setFormData((prev) => ({ ...prev, city: e.target.value }))}
                  placeholder="Maracay"
                  className="rounded-2xl border-[#501122]/20 h-10 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-[#1F1517]">Tipo de zona</Label>
              <div className="grid grid-cols-3 gap-2">
                {TIER_OPTIONS.map((opt) => {
                  const active = formData.tier === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setFormData((prev) => ({
                          ...prev,
                          tier: opt.id,
                          priority: isEditingMeta ? prev.priority : opt.defaultPriority,
                        }))
                      }
                      className={`p-2.5 rounded-2xl border text-left transition-all ${
                        active
                          ? 'border-[#501122] bg-[#501122]/10'
                          : 'border-stone-200 hover:border-stone-300 bg-stone-50/50'
                      }`}
                    >
                      <p className="text-xs font-bold text-[#1F1517]">{opt.label}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-[#1F1517]">Color en el mapa</Label>
                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  {PALETTE_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, color: c.hex }))}
                      className={`w-6 h-6 rounded-full transition-transform ${
                        formData.color === c.hex ? 'ring-2 ring-offset-2 ring-[#501122] scale-110' : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: c.hex }}
                      title={c.name}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-bold text-[#1F1517]">Prioridad si se cruzan</Label>
                <Input
                  type="number"
                  min="1"
                  max="100"
                  value={formData.priority}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, priority: parseInt(e.target.value, 10) || 10 }))
                  }
                  className="rounded-xl h-9 text-xs"
                />
                <p className="text-[10px] text-[#78686C]">Mayor número gana si dos áreas se solapan.</p>
              </div>
            </div>

            {isEditingMeta && formData.id && (
              <div className="bg-stone-50 p-3.5 rounded-2xl border border-stone-200 flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs text-[#78686C]">
                  {Array.isArray(formData.polygon) ? `${formData.polygon.length} vértices trazados` : ''}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const s = { ...formData };
                    setDialogOpen(false);
                    startEditingPolygon(s);
                  }}
                  className="h-8 rounded-xl text-xs border-[#501122]/30 text-[#501122]"
                >
                  <Maximize2 className="h-3.5 w-3.5 mr-1" />
                  Ajustar vértices en mapa
                </Button>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
              className="rounded-2xl text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleSaveForm}
              className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-2xl text-xs font-bold px-5"
            >
              {isEditingMeta ? 'Guardar Cambios' : 'Crear Sector'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONFIRM DELETE MODAL */}
      <Dialog open={Boolean(sectorToDelete)} onOpenChange={(open) => !open && setSectorToDelete(null)}>
        <DialogContent className="sm:max-w-md bg-white rounded-3xl p-6 border border-red-200 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-red-700 flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-red-600" />
              Eliminar Sector de Dirección
            </DialogTitle>
          </DialogHeader>

          <div className="py-2 text-xs sm:text-sm text-[#1F1517] space-y-2">
            <p>
              ¿Eliminar <strong className="text-[#501122]">"{sectorToDelete?.name}"</strong> del mapa de direcciones?
            </p>
            <p className="text-xs text-[#78686C]">
              Los puntos dentro de esta zona pasarán a usar el sector vecino o el mapa general.
            </p>
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSectorToDelete(null)}
              disabled={deleting}
              className="rounded-2xl text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={confirmDeleteSector}
              disabled={deleting}
              className="bg-red-600 hover:bg-red-700 text-white rounded-2xl text-xs font-bold px-5"
            >
              {deleting ? 'Eliminando...' : 'Sí, Eliminar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONFIRM CLEAR DEFAULTS MODAL */}
      <Dialog open={confirmClearDefaultsOpen} onOpenChange={setConfirmClearDefaultsOpen}>
        <DialogContent className="sm:max-w-md bg-white rounded-3xl p-6 border border-red-200 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-red-700 flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-red-600" />
              Limpiar Sectores Automáticos
            </DialogTitle>
          </DialogHeader>

          <p className="py-2 text-xs sm:text-sm text-[#1F1517]">
            Esto eliminará los sectores automáticos iniciales que venían precargados para dejar el mapa limpio, conservando cualquier polígono que tú hayas creado o modificado manualmente.
          </p>

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmClearDefaultsOpen(false)}
              disabled={clearingDefaults}
              className="rounded-2xl text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleClearDefaults}
              disabled={clearingDefaults}
              className="bg-red-600 hover:bg-red-700 text-white rounded-2xl text-xs font-bold px-5"
            >
              {clearingDefaults ? 'Limpiando...' : 'Sí, Limpiar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONFIRM RESET MODAL */}
      <Dialog open={confirmResetOpen} onOpenChange={setConfirmResetOpen}>
        <DialogContent className="sm:max-w-md bg-white rounded-3xl p-6 border border-[#501122]/15 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-[#501122] flex items-center gap-2">
              <RotateCcw className="h-5 w-5" />
              Restablecer Sectores Base
            </DialogTitle>
          </DialogHeader>

          <p className="py-2 text-xs sm:text-sm text-[#1F1517]">
            Esto volverá todos los sectores y polígonos a la configuración inicial de fábrica, descartando los cambios manuales que hayas hecho.
          </p>

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmResetOpen(false)}
              disabled={resetting}
              className="rounded-2xl text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleResetDefaults}
              disabled={resetting}
              className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-2xl text-xs font-bold px-5"
            >
              {resetting ? 'Restableciendo...' : 'Sí, Restablecer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function AddressSectorsMap(props) {
  return (
    <SafeMapsLoader>
      {({ isLoaded, loadError }) => (
        <AddressSectorsMapInner isLoaded={isLoaded} loadError={loadError} {...props} />
      )}
    </SafeMapsLoader>
  );
}
