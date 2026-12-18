import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { GoogleMap, Polygon, Marker, Polyline, InfoWindowF, Circle } from '@react-google-maps/api';
import { toast } from 'sonner';
import api, { formatUSD } from '@/lib/api';
import { SafeMapsLoader, DEFAULT_CENTER, DEFAULT_ZOOM, MAP_STYLES } from '@/lib/mapsLoader';
import {
  Layers,
  Plus,
  Trash2,
  Edit3,
  Check,
  X,
  Clock,
  Calendar,
  AlertTriangle,
  Ban,
  TrendingUp,
  DollarSign,
  PlusCircle,
  Play,
  RotateCcw,
  Sparkles,
  MapPin,
  Compass,
  Navigation,
  Eye,
  Info,
  Sliders,
  CheckCircle2,
  ChevronRight,
  HelpCircle,
  Maximize2,
  RefreshCw,
  Move,
  MousePointerClick
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

const PALETTE_COLORS = [
  { name: 'Borgoña Lubo\'s', hex: '#501122' },
  { name: 'Esmeralda', hex: '#15803d' },
  { name: 'Azul Real', hex: '#1d4ed8' },
  { name: 'Violeta', hex: '#7c3aed' },
  { name: 'Ámbar', hex: '#d97706' },
  { name: 'Carmesí', hex: '#e11d48' },
  { name: 'Verde Azulado', hex: '#0f766e' },
  { name: 'Pizarra', hex: '#475569' },
];

const DAYS_OPTIONS = [
  { id: 1, label: 'Lunes', short: 'Lun' },
  { id: 2, label: 'Martes', short: 'Mar' },
  { id: 3, label: 'Miércoles', short: 'Mié' },
  { id: 4, label: 'Jueves', short: 'Jue' },
  { id: 5, label: 'Viernes', short: 'Vie' },
  { id: 6, label: 'Sábado', short: 'Sáb' },
  { id: 0, label: 'Domingo', short: 'Dom' },
];

// Helper to compute polygon centroid for label placement
function computePolygonCenter(polygon) {
  if (!polygon || polygon.length === 0) return null;
  let latSum = 0;
  let lngSum = 0;
  for (const pt of polygon) {
    latSum += pt[0];
    lngSum += pt[1];
  }
  return { lat: latSum / polygon.length, lng: lngSum / polygon.length };
}

function DeliveryMapRulesInner({ isLoaded, loadError }) {
  const [zones, setZones] = useState([]);
  const [loading, setLoading] = useState(false);
  const [centralPoint, setCentralPoint] = useState(DEFAULT_CENTER);

  // Mode: 'view' | 'drawing' | 'simulating' | 'editing_polygon'
  const [activeMode, setActiveMode] = useState('view');

  // Drawing state
  const [drawingPoints, setDrawingPoints] = useState([]);
  const [selectedColor, setSelectedColor] = useState('#501122');

  // Polygon Editing / Vertex modification state
  const [editingZone, setEditingZone] = useState(null);
  const [editingPolygonPoints, setEditingPolygonPoints] = useState([]);

  // Selected Zone for inspection or editing
  const [selectedZone, setSelectedZone] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  // Deletion modal state
  const [zoneToDelete, setZoneToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Form state
  const [formData, setFormData] = useState({
    id: null,
    name: '',
    color: '#501122',
    rule_type: 'multiplier', // 'multiplier' | 'fixed' | 'surcharge' | 'blocked'
    multiplier: 1.3,
    fixed_cost_usd: 3.5,
    surcharge_usd: 1.5,
    is_active: true,
    has_time_restriction: false,
    start_time: '19:00',
    end_time: '22:00',
    days_of_week: '0,1,2,3,4,5,6',
    description: '',
    priority: 1,
    polygon: [],
  });

  // Simulator state
  const [simTestPoint, setSimTestPoint] = useState(null);
  const [simCustomTime, setSimCustomTime] = useState('20:00');
  const [simUseCustomTime, setSimUseCustomTime] = useState(false);
  const [simResult, setSimResult] = useState(null);
  const [simLoading, setSimLoading] = useState(false);

  // Map reference
  const mapRef = useRef(null);
  const drawingPolylineRef = useRef(null);
  const drawingPolygonRef = useRef(null);

  // Fetch zones and app settings
  const fetchZones = useCallback(async () => {
    setLoading(true);
    try {
      const [zonesRes, settingsRes] = await Promise.all([
        api.get('/zones'),
        api.get('/settings'),
      ]);
      setZones(Array.isArray(zonesRes.data) ? zonesRes.data : []);
      if (settingsRes.data?.central_point_lat && settingsRes.data?.central_point_lng) {
        setCentralPoint({
          lat: Number(settingsRes.data.central_point_lat),
          lng: Number(settingsRes.data.central_point_lng),
        });
      }
    } catch (err) {
      console.error(err);
      toast.error('Error al cargar zonas de entrega');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchZones();
  }, [fetchZones]);

  // Handle map click
  const handleMapClick = (e) => {
    if (!e || !e.latLng) return;
    const lat = typeof e.latLng.lat === 'function' ? e.latLng.lat() : e.latLng.lat;
    const lng = typeof e.latLng.lng === 'function' ? e.latLng.lng() : e.latLng.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number') return;

    if (activeMode === 'drawing') {
      setDrawingPoints((prev) => [...prev, [lat, lng]]);
    } else if (activeMode === 'editing_polygon') {
      // If editing or redrawing, append point
      setEditingPolygonPoints((prev) => [...prev, [lat, lng]]);
    } else if (activeMode === 'simulating') {
      runSimulation(lat, lng);
    }
  };

  // Run Simulation against backend algorithm
  const runSimulation = async (lat, lng, overrideTime, overrideUseCustomTime) => {
    setSimTestPoint({ lat, lng });
    setSimLoading(true);
    try {
      const useCustom = overrideUseCustomTime !== undefined ? overrideUseCustomTime : simUseCustomTime;
      const customTime = overrideTime !== undefined ? overrideTime : (simCustomTime || '20:00');

      const payload = {
        lat,
        lng,
        mode: 'route',
      };
      if (useCustom && customTime) {
        payload.target_time = customTime;
      }

      const res = await api.post('/zones/check', payload);
      setSimResult(res.data);
    } catch (err) {
      console.error(err);
      toast.error('Error al simular cotización');
    } finally {
      setSimLoading(false);
    }
  };

  // Start Drawing a new zone
  const startDrawing = () => {
    setActiveMode('drawing');
    setDrawingPoints([]);
    setSelectedZone(null);
    setEditingZone(null);
    setEditingPolygonPoints([]);
    setSimTestPoint(null);
    setSimResult(null);
    toast.info('Modo dibujo activo: Haz clic en el mapa para marcar los puntos del área.');
  };

  // Finish Drawing & Open Modal
  const finishDrawing = () => {
    if (drawingPoints.length < 3) {
      toast.error('Se requieren al menos 3 puntos para formar un polígono');
      return;
    }
    setFormData({
      id: null,
      name: `Zona ${zones.length + 1}`,
      color: selectedColor,
      rule_type: 'multiplier',
      multiplier: 1.3,
      fixed_cost_usd: 3.5,
      surcharge_usd: 1.5,
      is_active: true,
      has_time_restriction: false,
      start_time: '19:00',
      end_time: '22:00',
      days_of_week: '0,1,2,3,4,5,6',
      description: '',
      priority: zones.length + 1,
      polygon: drawingPoints,
    });
    setIsEditing(false);
    setDialogOpen(true);
  };

  // Cancel Drawing
  const cancelDrawing = () => {
    setActiveMode('view');
    setDrawingPoints([]);
  };

  // Undo Last Point in Drawing
  const undoLastPoint = () => {
    setDrawingPoints((prev) => prev.slice(0, -1));
  };

  const handleDrawingVertexDrag = (index, e) => {
    if (!e || !e.latLng) return;
    const lat = typeof e.latLng.lat === 'function' ? e.latLng.lat() : e.latLng.lat;
    const lng = typeof e.latLng.lng === 'function' ? e.latLng.lng() : e.latLng.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number') return;
    const livePath = drawingPoints.map(([pLat, pLng], i) =>
      i === index ? { lat, lng } : { lat: pLat, lng: pLng }
    );
    try { drawingPolylineRef.current?.setPath?.(livePath); } catch {}
    try { if (livePath.length >= 3) drawingPolygonRef.current?.setPath?.(livePath); } catch {}
  };

  const handleDrawingVertexDragEnd = (index, e) => {
    if (!e || !e.latLng) return;
    const lat = typeof e.latLng.lat === 'function' ? e.latLng.lat() : e.latLng.lat;
    const lng = typeof e.latLng.lng === 'function' ? e.latLng.lng() : e.latLng.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number') return;
    setDrawingPoints((prev) => {
      const next = [...prev];
      next[index] = [lat, lng];
      return next;
    });
  };

  const handleDeleteDrawingVertex = (index, e) => {
    e?.stopPropagation?.();
    setDrawingPoints((prev) => prev.filter((_, i) => i !== index));
    toast.info(`Punto ${index + 1} eliminado`);
  };

  // Start Editing Polygon Vertices on the map for an existing zone
  const startEditingPolygon = (zone) => {
    if (!zone) return;
    const pts = Array.isArray(zone.polygon) ? zone.polygon.map(([lat, lng]) => [lat, lng]) : [];
    setSelectedZone(zone);
    setEditingZone(zone);
    setEditingPolygonPoints(pts);
    setActiveMode('editing_polygon');
    setDialogOpen(false);
    setSimTestPoint(null);
    setSimResult(null);

    const center = computePolygonCenter(pts);
    if (center && mapRef.current) {
      mapRef.current.panTo(center);
      mapRef.current.setZoom(14);
    }
    toast.info(`Modo edición de vértices activo para "${zone.name}": Arrastra los puntos para moverlos o haz clic en el mapa para añadir.`);
  };

  // Start Redrawing an existing zone completely
  const startRedrawingZone = (zone) => {
    if (!zone) return;
    setSelectedZone(zone);
    setEditingZone(zone);
    setEditingPolygonPoints([]);
    setActiveMode('editing_polygon');
    setDialogOpen(false);
    setSimTestPoint(null);
    setSimResult(null);
    toast.info(`Haz clic en el mapa para trazar los nuevos límites para "${zone.name}".`);
  };

  // Drag a single vertex marker on the map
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

  // Delete a specific vertex (must keep at least 3)
  const handleDeleteVertex = (index, e) => {
    e?.stopPropagation?.();
    if (editingPolygonPoints.length <= 3) {
      toast.error('El polígono requiere un mínimo de 3 vértices');
      return;
    }
    setEditingPolygonPoints((prev) => prev.filter((_, i) => i !== index));
    toast.info(`Vértice ${index + 1} eliminado`);
  };

  // Save Modified Polygon Shape
  const saveEditedPolygon = async () => {
    if (!editingZone || !editingZone.id) return;
    if (editingPolygonPoints.length < 3) {
      toast.error('El polígono debe tener al menos 3 vértices');
      return;
    }

    try {
      const res = await api.put(`/zones/${editingZone.id}`, {
        polygon: editingPolygonPoints,
      });
      setZones((prev) => prev.map((z) => (z.id === editingZone.id ? res.data : z)));
      setSelectedZone(res.data);
      setEditingZone(null);
      setEditingPolygonPoints([]);
      setActiveMode('view');
      toast.success(`Forma y vértices de "${res.data.name}" actualizados con éxito`);
    } catch (err) {
      console.error(err);
      toast.error('Error al guardar la nueva forma del polígono');
    }
  };

  // Cancel Polygon Editing
  const cancelEditingPolygon = () => {
    setActiveMode('view');
    setEditingZone(null);
    setEditingPolygonPoints([]);
  };

  // Undo point in polygon editing
  const undoEditingPoint = () => {
    setEditingPolygonPoints((prev) => prev.slice(0, -1));
  };

  // Open Edit Modal for an existing zone
  const handleEditZone = (zone) => {
    setFormData({
      id: zone.id,
      name: zone.name || '',
      color: zone.color || '#501122',
      rule_type: zone.rule_type || 'multiplier',
      multiplier: zone.multiplier != null ? zone.multiplier : 1.0,
      fixed_cost_usd: zone.fixed_cost_usd != null ? zone.fixed_cost_usd : (zone.delivery_cost_usd || 3.0),
      surcharge_usd: zone.surcharge_usd != null ? zone.surcharge_usd : 1.0,
      is_active: zone.is_active !== false,
      has_time_restriction: Boolean(zone.has_time_restriction),
      start_time: zone.start_time || '19:00',
      end_time: zone.end_time || '22:00',
      days_of_week: zone.days_of_week || '0,1,2,3,4,5,6',
      description: zone.description || '',
      priority: zone.priority != null ? zone.priority : 0,
      polygon: zone.polygon || [],
    });
    setIsEditing(true);
    setDialogOpen(true);
  };

  // Toggle Zone Active status quickly
  const handleToggleActive = async (zone, e) => {
    e?.stopPropagation();
    try {
      const nextActive = !zone.is_active;
      await api.put(`/zones/${zone.id}`, { is_active: nextActive });
      setZones((prev) => prev.map((z) => (z.id === zone.id ? { ...z, is_active: nextActive } : z)));
      toast.success(nextActive ? `Zona "${zone.name}" activada` : `Zona "${zone.name}" pausada`);
    } catch (err) {
      console.error(err);
      toast.error('Error al actualizar estado de la zona');
    }
  };

  // Delete Zone (Open Confirmation Modal)
  const handleDeleteZone = (zone, e) => {
    e?.stopPropagation?.();
    setZoneToDelete(zone);
  };

  // Confirm and execute zone deletion
  const confirmDeleteZone = async () => {
    if (!zoneToDelete) return;
    setDeleting(true);
    try {
      await api.delete(`/zones/${zoneToDelete.id}`);
      setZones((prev) => prev.filter((z) => z.id !== zoneToDelete.id));
      if (selectedZone?.id === zoneToDelete.id) setSelectedZone(null);
      if (editingZone?.id === zoneToDelete.id) {
        setEditingZone(null);
        setActiveMode('view');
      }
      toast.success(`Regla "${zoneToDelete.name}" eliminada exitosamente`);
      setZoneToDelete(null);
    } catch (err) {
      console.error(err);
      const msg = err.response?.data?.detail || err.message || 'Error al eliminar zona';
      toast.error(msg);
    } finally {
      setDeleting(false);
    }
  };

  // Save Zone Form (Create or Update)
  const handleSaveForm = async () => {
    if (!formData.name.trim()) {
      toast.error('El nombre de la regla es obligatorio');
      return;
    }
    if (!Array.isArray(formData.polygon) || formData.polygon.length < 3) {
      toast.error('El polígono debe tener al menos 3 vértices');
      return;
    }

    try {
      const payload = {
        name: formData.name.trim(),
        polygon: formData.polygon,
        color: formData.color,
        rule_type: formData.rule_type,
        multiplier: parseFloat(formData.multiplier || 1),
        fixed_cost_usd: formData.fixed_cost_usd ? parseFloat(formData.fixed_cost_usd) : null,
        surcharge_usd: formData.surcharge_usd ? parseFloat(formData.surcharge_usd) : null,
        is_active: formData.is_active,
        has_time_restriction: formData.has_time_restriction,
        start_time: formData.has_time_restriction ? formData.start_time : null,
        end_time: formData.has_time_restriction ? formData.end_time : null,
        days_of_week: formData.has_time_restriction ? formData.days_of_week : null,
        description: formData.description?.trim() || null,
        priority: parseInt(formData.priority || 0, 10),
      };

      if (isEditing && formData.id) {
        const res = await api.put(`/zones/${formData.id}`, payload);
        setZones((prev) => prev.map((z) => (z.id === formData.id ? res.data : z)));
        toast.success('Regla actualizada con éxito');
      } else {
        const res = await api.post('/zones', payload);
        setZones((prev) => [...prev, res.data]);
        toast.success('Nueva regla y área guardada con éxito');
      }

      setDialogOpen(false);
      setActiveMode('view');
      setDrawingPoints([]);
    } catch (err) {
      console.error(err);
      toast.error('Error al guardar la regla');
    }
  };

  // Center map on a zone
  const centerOnZone = (zone) => {
    setSelectedZone(zone);
    const center = computePolygonCenter(zone.polygon);
    if (center && mapRef.current) {
      mapRef.current.panTo(center);
      mapRef.current.setZoom(14);
    }
  };

  // Helper for days toggle in form
  const toggleDay = (dayId) => {
    const currentDays = (formData.days_of_week || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const strId = String(dayId);
    let updated;
    if (currentDays.includes(strId)) {
      updated = currentDays.filter((d) => d !== strId);
    } else {
      updated = [...currentDays, strId];
    }
    setFormData((prev) => ({ ...prev, days_of_week: updated.join(',') }));
  };

  // Format schedule text for display
  const getScheduleSummary = (zone) => {
    if (!zone.has_time_restriction) return 'Siempre activa (24/7)';
    const timeStr = `${zone.start_time || '00:00'} - ${zone.end_time || '23:59'}`;
    const daysArr = (zone.days_of_week || '').split(',').map((s) => parseInt(s.trim(), 10));
    let daysStr = 'Todos los días';
    if (daysArr.length === 2 && daysArr.includes(6) && daysArr.includes(0)) {
      daysStr = 'Fines de semana';
    } else if (daysArr.length === 5 && !daysArr.includes(6) && !daysArr.includes(0)) {
      daysStr = 'Lunes a Viernes';
    } else if (daysArr.length > 0 && daysArr.length < 7) {
      daysStr = daysArr
        .map((d) => DAYS_OPTIONS.find((opt) => opt.id === d)?.short)
        .filter(Boolean)
        .join(', ');
    }
    return `⏰ ${timeStr} (${daysStr})`;
  };

  // Format rule badge
  const getRuleBadge = (zone) => {
    switch (zone.rule_type) {
      case 'blocked':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-800 border border-red-200">
            <Ban className="h-3 w-3 text-red-600" />
            Bloqueada (Sin servicio)
          </span>
        );
      case 'fixed':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
            <DollarSign className="h-3 w-3 text-amber-700" />
            Tarifa fija: ${zone.fixed_cost_usd != null ? zone.fixed_cost_usd.toFixed(2) : (zone.delivery_cost_usd || 0).toFixed(2)}
          </span>
        );
      case 'surcharge':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-100 text-purple-900 border border-purple-200">
            <PlusCircle className="h-3 w-3 text-purple-700" />
            Recargo: +${(zone.surcharge_usd || 0).toFixed(2)}
          </span>
        );
      case 'multiplier':
      default: {
        const mult = zone.multiplier != null ? zone.multiplier : 1.0;
        const isHigher = mult > 1;
        const isLower = mult < 1;
        return (
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
              isHigher
                ? 'bg-blue-100 text-blue-900 border-blue-200'
                : isLower
                ? 'bg-emerald-100 text-emerald-900 border-emerald-200'
                : 'bg-stone-100 text-stone-800 border-stone-200'
            }`}
          >
            <TrendingUp className="h-3 w-3" />
            Multiplicador: x{mult} ({isHigher ? `+${Math.round((mult - 1) * 100)}%` : isLower ? `-${Math.round((1 - mult) * 100)}%` : 'Base'})
          </span>
        );
      }
    }
  };

  if (loadError) {
    return <p className="text-center py-12 text-red-500 font-medium">Error al cargar Google Maps. Verifica la API key configurada.</p>;
  }

  if (!isLoaded) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3">
        <div className="w-8 h-8 border-4 border-[#501122] border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium text-[#78686C]">Cargando mapa y reglas de delivery...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner / Actions Bar */}
      <div className="bg-white rounded-3xl p-5 md:p-6 border border-[#501122]/10 shadow-[0_4px_20px_rgba(80,17,34,0.04)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[#501122] flex items-center justify-center text-white shadow-sm">
                <Layers className="h-4 w-4" />
              </div>
              <h2 className="text-lg md:text-xl font-bold text-[#1F1517]">
                Algoritmo y Reglas de Cobro por Zonas
              </h2>
            </div>
            <p className="text-xs md:text-sm text-[#78686C]">
              Dibuja áreas poligonales en el mapa para definir recargos (ej. <strong>x1.3</strong>), descuentos (ej. <strong>x0.8</strong>), tarifas fijas o zonas bloqueadas con horarios y días específicos.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {activeMode === 'view' && (
              <>
                <Button
                  onClick={startDrawing}
                  data-testid="btn-start-drawing"
                  className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-2xl text-xs md:text-sm font-semibold h-11 px-5 shadow-sm flex items-center gap-2"
                >
                  <Plus className="h-4 w-4" />
                  ✏️ Dibujar Nueva Área
                </Button>

                <Button
                  onClick={() => {
                    setActiveMode('simulating');
                    toast.info('Modo Simulador: Haz clic en cualquier parte del mapa para probar cómo calcula el algoritmo.');
                  }}
                  data-testid="btn-start-simulating"
                  variant="outline"
                  className="border-[#501122]/20 hover:bg-[#F0E4D8]/50 text-[#501122] rounded-2xl text-xs md:text-sm font-semibold h-11 px-4 flex items-center gap-2"
                >
                  <Play className="h-4 w-4 text-[#C27A29]" />
                  🧪 Probar Algoritmo
                </Button>
              </>
            )}

            {activeMode === 'drawing' && (
              <div className="flex items-center gap-2 bg-[#501122]/5 p-1.5 rounded-2xl border border-[#501122]/15">
                <span className="text-xs font-bold text-[#501122] px-2">
                  📍 {drawingPoints.length} {drawingPoints.length === 1 ? 'punto' : 'puntos'}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={undoLastPoint}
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
                  <Check className="h-3 w-3 mr-1" /> Guardar Área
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
                  Editando: <strong>{editingZone?.name}</strong> ({editingPolygonPoints.length} vértices)
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={undoEditingPoint}
                  disabled={editingPolygonPoints.length === 0}
                  className="h-8 rounded-xl text-xs border-[#501122]/20"
                >
                  <RotateCcw className="h-3 w-3 mr-1" /> Deshacer
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => startRedrawingZone(editingZone)}
                  className="h-8 rounded-xl text-xs border-[#501122]/20 hover:bg-[#501122]/10"
                >
                  <RefreshCw className="h-3 w-3 mr-1" /> Redibujar
                </Button>
                <Button
                  size="sm"
                  onClick={saveEditedPolygon}
                  disabled={editingPolygonPoints.length < 3}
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

            {activeMode === 'simulating' && (
              <div className="flex items-center gap-2 bg-amber-50 p-1.5 rounded-2xl border border-amber-200">
                <span className="text-xs font-bold text-amber-900 px-2 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-amber-600 animate-pulse" />
                  Modo Simulador
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setActiveMode('view');
                    setSimTestPoint(null);
                    setSimResult(null);
                  }}
                  className="h-8 rounded-xl text-xs border-amber-300 text-amber-900"
                >
                  <X className="h-3 w-3 mr-1" /> Salir del Simulador
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Interactive Grid: Map + Rule List / Simulator Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Map View Column (7 or 8 cols) */}
        <div className="lg:col-span-8 space-y-3">
          <div className="relative bg-white rounded-3xl border border-[#501122]/10 overflow-hidden shadow-[0_8px_30px_rgba(80,17,34,0.03)] h-[580px]">
            {/* Overlay instruction pill inside map */}
            {activeMode === 'drawing' && (
              <div className="absolute top-4 left-4 z-10 bg-white/95 backdrop-blur-sm border border-[#501122]/20 rounded-2xl px-4 py-2.5 shadow-lg text-xs flex items-center gap-2.5">
                <div className="w-2.5 h-2.5 rounded-full bg-red-600 animate-ping" />
                <span className="font-semibold text-[#501122]">
                  Haz clic en el mapa para marcar los vértices del área (mínimo 3)
                </span>
              </div>
            )}

            {activeMode === 'editing_polygon' && (
              <div className="absolute top-4 left-4 z-10 bg-white/95 backdrop-blur-sm border-2 border-[#501122]/30 rounded-2xl px-4 py-3 shadow-xl text-xs max-w-sm flex items-start gap-3">
                <div className="w-3 h-3 rounded-full bg-[#501122] shrink-0 mt-0.5 animate-pulse" />
                <div className="space-y-0.5 text-[#1F1517]">
                  <p className="font-bold text-[#501122]">
                    Editando Vértices de: {editingZone?.name || 'Zona'}
                  </p>
                  <p className="text-[11px] text-[#78686C] leading-snug">
                    • <strong>Arrastra</strong> los círculos numerados para ajustar los límites.
                    <br />
                    • <strong>Haz clic</strong> en el mapa para añadir nuevos vértices.
                    <br />
                    • <strong>Clic derecho</strong> en un vértice para eliminarlo.
                  </p>
                </div>
              </div>
            )}

            {activeMode === 'simulating' && (
              <div className="absolute top-4 left-4 z-10 bg-amber-50/95 backdrop-blur-sm border border-amber-300 rounded-2xl px-4 py-2.5 shadow-lg text-xs flex items-center gap-2.5">
                <Compass className="h-4 w-4 text-amber-700 animate-spin" />
                <span className="font-semibold text-amber-900">
                  Haz clic en cualquier punto del mapa para cotizar delivery con el algoritmo
                </span>
              </div>
            )}

            <GoogleMap
              onLoad={(map) => {
                mapRef.current = map;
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
                  activeMode === 'drawing'
                    ? 'crosshair'
                    : activeMode === 'editing_polygon'
                    ? 'crosshair'
                    : activeMode === 'simulating'
                    ? 'pointer'
                    : 'default',
              }}
            >
              {/* Central Dispatch Base Marker */}
              <Marker
                position={centralPoint}
                onClick={(e) => {
                  if (activeMode === 'simulating' || activeMode === 'drawing' || activeMode === 'editing_polygon') {
                    handleMapClick(e);
                  }
                }}
                icon={
                  window.google
                    ? {
                        path: window.google.maps.SymbolPath.BACKWARD_CLOSED_ARROW,
                        scale: 6,
                        fillColor: '#501122',
                        fillOpacity: 1,
                        strokeColor: '#ffffff',
                        strokeWeight: 2,
                      }
                    : undefined
                }
                title="Base de Operaciones (Centro de Despacho)"
              />

              {/* Render Saved Polygons */}
              {zones.map((zone) => {
                // If this zone is currently being vertex-edited, hide static version to show interactive one
                if (activeMode === 'editing_polygon' && editingZone?.id === zone.id) {
                  return null;
                }

                const paths = Array.isArray(zone.polygon) ? zone.polygon.map(([lat, lng]) => ({ lat, lng })) : [];
                if (paths.length < 3) return null;
                const isSelected = selectedZone?.id === zone.id;
                const isActive = zone.is_active;

                return (
                  <React.Fragment key={zone.id}>
                    <Polygon
                      paths={paths}
                      onClick={(e) => {
                        if (activeMode === 'simulating' || activeMode === 'drawing' || activeMode === 'editing_polygon') {
                          handleMapClick(e);
                        } else {
                          setSelectedZone(zone);
                        }
                      }}
                      options={{
                        fillColor: zone.color || '#501122',
                        fillOpacity: isSelected ? 0.35 : isActive ? 0.15 : 0.05,
                        strokeColor: zone.color || '#501122',
                        strokeWeight: isSelected ? 3 : 1.5,
                        strokeOpacity: isActive ? 0.9 : 0.4,
                        clickable: true,
                        zIndex: (zone.priority || 0) + 1,
                      }}
                    />

                    {/* Zone Centroid Label Marker */}
                    {computePolygonCenter(zone.polygon) && (
                      <Marker
                        position={computePolygonCenter(zone.polygon)}
                        clickable={activeMode === 'view' || activeMode === 'simulating'}
                        zIndex={50}
                        onClick={(e) => {
                          if (activeMode === 'simulating') {
                            handleMapClick(e);
                          } else {
                            setSelectedZone(zone);
                          }
                        }}
                        icon={
                          window.google
                            ? {
                                path: window.google.maps.SymbolPath.CIRCLE,
                                scale: 5,
                                fillColor: zone.color || '#501122',
                                fillOpacity: 0.9,
                                strokeColor: '#ffffff',
                                strokeWeight: 1.5,
                              }
                            : undefined
                        }
                        label={{
                          text: `${zone.name} ${zone.rule_type === 'multiplier' ? `(x${zone.multiplier})` : zone.rule_type === 'blocked' ? '(⛔)' : ''}`,
                          color: '#1F1517',
                          fontSize: '11px',
                          fontWeight: 'bold',
                          className: 'bg-white/90 px-1.5 py-0.5 rounded shadow-sm border border-stone-300',
                        }}
                      />
                    )}
                  </React.Fragment>
                );
              })}

              {/* Active Polygon Editing Mode (Interactive draggable vertices & polygon) */}
              {activeMode === 'editing_polygon' && editingZone && (
                <>
                  {editingPolygonPoints.length >= 2 && (
                    <Polyline
                      path={editingPolygonPoints.map(([lat, lng]) => ({ lat, lng }))}
                      options={{
                        strokeColor: editingZone.color || '#501122',
                        strokeWeight: 3,
                        strokeOpacity: 0.9,
                      }}
                    />
                  )}

                  {editingPolygonPoints.length >= 3 && (
                    <Polygon
                      paths={editingPolygonPoints.map(([lat, lng]) => ({ lat, lng }))}
                      options={{
                        fillColor: editingZone.color || '#501122',
                        fillOpacity: 0.35,
                        strokeColor: editingZone.color || '#501122',
                        strokeWeight: 2.5,
                        strokeOpacity: 0.9,
                        clickable: true,
                      }}
                      onClick={handleMapClick}
                    />
                  )}

                  {editingPolygonPoints.map(([lat, lng], idx) => (
                    <Marker
                      key={`edit-vertex-${idx}`}
                      position={{ lat, lng }}
                      draggable={true}
                      onDragEnd={(e) => handleVertexDragEnd(idx, e)}
                      onRightClick={(e) => handleDeleteVertex(idx, e)}
                      onClick={() => {
                        if (editingPolygonPoints.length > 3) {
                          toast.info(`Vértice ${idx + 1}: Arrastra para mover o clic derecho para borrar.`);
                        } else {
                          toast.info(`Vértice ${idx + 1}: Arrastra para mover.`);
                        }
                      }}
                      label={{
                        text: String(idx + 1),
                        color: '#ffffff',
                        fontSize: '11px',
                        fontWeight: 'bold',
                      }}
                      icon={
                        window.google
                          ? {
                              path: window.google.maps.SymbolPath.CIRCLE,
                              scale: 12,
                              fillColor: editingZone.color || '#501122',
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

              {/* Active Drawing Preview (Polyline & Points) */}
              {activeMode === 'drawing' && (
                <>
                  {drawingPoints.length >= 2 && (
                    <Polyline
                      onLoad={(inst) => { drawingPolylineRef.current = inst; }}
                      path={drawingPoints.map(([lat, lng]) => ({ lat, lng }))}
                      options={{
                        strokeColor: selectedColor,
                        strokeWeight: 2.5,
                        strokeOpacity: 0.9,
                        clickable: false,
                      }}
                    />
                  )}

                  {drawingPoints.length >= 3 && (
                    <Polygon
                      onLoad={(inst) => { drawingPolygonRef.current = inst; }}
                      paths={drawingPoints.map(([lat, lng]) => ({ lat, lng }))}
                      options={{
                        fillColor: selectedColor,
                        fillOpacity: 0.2,
                        strokeColor: selectedColor,
                        strokeWeight: 2,
                        strokeOpacity: 0.8,
                        clickable: true,
                      }}
                      onClick={handleMapClick}
                    />
                  )}

                  {drawingPoints.map(([lat, lng], idx) => (
                    <Marker
                      key={`pt-${idx}`}
                      position={{ lat, lng }}
                      draggable={true}
                      raiseOnDrag={true}
                      zIndex={1000 + idx}
                      cursor="grab"
                      onDrag={(e) => handleDrawingVertexDrag(idx, e)}
                      onDragEnd={(e) => handleDrawingVertexDragEnd(idx, e)}
                      onRightClick={(e) => handleDeleteDrawingVertex(idx, e)}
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
                              fillColor: selectedColor,
                              fillOpacity: 1,
                              strokeColor: '#ffffff',
                              strokeWeight: 2,
                            }
                          : undefined
                      }
                      title={`Punto ${idx + 1} (Mantén presionado para mover / Clic derecho para borrar)`}
                    />
                  ))}
                </>
              )}

              {/* Simulation Test Marker & Direct line from dispatch */}
              {activeMode === 'simulating' && simTestPoint && (
                <>
                  <Polyline
                    path={[centralPoint, simTestPoint]}
                    options={{
                      strokeColor: simResult?.blocked ? '#dc2626' : '#501122',
                      strokeWeight: 2,
                      strokeOpacity: 0.6,
                      geodesic: true,
                    }}
                  />
                  <Marker
                    position={simTestPoint}
                    animation={window.google?.maps?.Animation?.DROP}
                    icon={
                      window.google
                        ? {
                            path: window.google.maps.SymbolPath.CIRCLE,
                            scale: 10,
                            fillColor: simResult?.blocked ? '#dc2626' : '#15803d',
                            fillOpacity: 1,
                            strokeColor: '#ffffff',
                            strokeWeight: 2.5,
                          }
                        : undefined
                    }
                  />
                </>
              )}
            </GoogleMap>
          </div>

          {/* Map Legend and Status Footer */}
          <div className="bg-white rounded-2xl p-4 border border-[#501122]/10 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-4 flex-wrap">
              <span className="font-semibold text-[#78686C] uppercase tracking-wider text-[10px]">Leyenda:</span>
              <div className="flex items-center gap-1.5 text-[#1F1517]">
                <div className="w-3 h-3 rounded-full bg-[#501122]" /> Base de Despacho
              </div>
              <div className="flex items-center gap-1.5 text-[#1F1517]">
                <div className="w-3 h-3 rounded border border-blue-600 bg-blue-100" /> Multiplicador (+ / -)
              </div>
              <div className="flex items-center gap-1.5 text-[#1F1517]">
                <div className="w-3 h-3 rounded border border-amber-600 bg-amber-100" /> Tarifa Fija
              </div>
              <div className="flex items-center gap-1.5 text-[#1F1517]">
                <div className="w-3 h-3 rounded border border-red-600 bg-red-100" /> Bloqueada
              </div>
            </div>
            <div className="text-[#78686C]">
              Total: <strong className="text-[#501122]">{zones.length}</strong> reglas configuradas
            </div>
          </div>
        </div>

        {/* Right Column: Simulator Results OR Rules List (4 cols) */}
        <div className="lg:col-span-4 space-y-4">
          {/* Simulator Panel (when simulating) */}
          {activeMode === 'simulating' && (
            <div className="bg-white rounded-3xl p-5 border border-amber-200 shadow-md space-y-4 animate-in fade-in">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <h3 className="text-sm font-bold text-amber-950">Simulador de Cobro</h3>
                </div>
                <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  En Vivo
                </span>
              </div>

              <p className="text-xs text-[#78686C]">
                Prueba cualquier ubicación en el mapa para verificar qué regla aplica y cuánto se cobra según la hora configurada.
              </p>

              {/* Time Override Controls */}
              <div className="bg-amber-50/70 p-3 rounded-2xl border border-amber-200/80 space-y-2.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-amber-950">Simular Hora Específica</Label>
                  <Switch
                    checked={simUseCustomTime}
                    onCheckedChange={(checked) => {
                      setSimUseCustomTime(checked);
                      if (simTestPoint) runSimulation(simTestPoint.lat, simTestPoint.lng);
                    }}
                  />
                </div>
                {simUseCustomTime && (
                  <div className="flex items-center gap-2 pt-1">
                    <Clock className="h-4 w-4 text-amber-700 shrink-0" />
                    <Input
                      type="time"
                      value={simCustomTime || '20:00'}
                      onChange={(e) => {
                        setSimCustomTime(e.target.value);
                        if (simTestPoint) runSimulation(simTestPoint.lat, simTestPoint.lng, e.target.value);
                      }}
                      className="h-9 bg-white text-xs"
                    />
                    <div className="flex gap-1">
                      <button
                        onClick={() => {
                          setSimCustomTime('20:00');
                          if (simTestPoint) runSimulation(simTestPoint.lat, simTestPoint.lng, '20:00');
                        }}
                        className="text-[10px] px-2 py-1 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 text-amber-900 font-semibold"
                      >
                        8pm
                      </button>
                      <button
                        onClick={() => {
                          setSimCustomTime('14:00');
                          if (simTestPoint) runSimulation(simTestPoint.lat, simTestPoint.lng, '14:00');
                        }}
                        className="text-[10px] px-2 py-1 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 text-amber-900 font-semibold"
                      >
                        2pm
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Simulation Result Card */}
              {simLoading ? (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-[#78686C]">
                  <div className="w-6 h-6 border-2 border-amber-600 border-t-transparent rounded-full animate-spin" />
                  <span>Calculando ruta y evaluando polígonos...</span>
                </div>
              ) : simResult ? (
                <div className="space-y-3 pt-2">
                  <div
                    className={`p-4 rounded-2xl border ${
                      simResult.blocked
                        ? 'bg-amber-50/90 border-amber-300 text-amber-950'
                        : simResult.matched
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                        : 'bg-stone-50 border-stone-200 text-stone-900'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider">
                        {simResult.blocked
                          ? '⚠️ Zona con Restricción'
                          : simResult.matched
                          ? '✨ Regla de Zona Aplicada'
                          : '📍 Tarifa Base Normal'}
                      </span>
                      <span className="text-base font-extrabold">
                        ${simResult.delivery_cost_usd != null ? (Math.round(simResult.delivery_cost_usd * 10) / 10).toFixed(1) : ''}
                      </span>
                    </div>

                    <div className="text-xs space-y-1.5">
                      <div className="flex justify-between text-[#78686C]">
                        <span>Distancia calculada:</span>
                        <span className="font-semibold text-[#1F1517]">
                          {simResult.distance_km} km ({simResult.distance_source === 'linear' ? 'Línea recta' : 'Ruta Google'})
                        </span>
                      </div>

                      {simResult.base_cost_usd !== undefined && (
                        <div className="flex justify-between text-[#78686C]">
                          <span>Tarifa base por km:</span>
                          <span className="font-semibold text-[#1F1517]">${(Math.round(simResult.base_cost_usd * 10) / 10).toFixed(1)}</span>
                        </div>
                      )}

                      {simResult.zone && (
                        <div className="flex justify-between text-[#78686C]">
                          <span>Zona detectada:</span>
                          <span className="font-bold text-[#501122]">{simResult.zone.name}</span>
                        </div>
                      )}

                      {simResult.applied_rule?.explanation && (
                        <div className="p-2 bg-white/80 rounded-xl border border-current/10 text-[11px] font-medium mt-2">
                          {simResult.applied_rule.explanation}
                        </div>
                      )}

                      {simResult.blocked_reason && !simResult.applied_rule?.explanation && (
                        <div className="p-2 bg-amber-100/90 rounded-xl text-amber-900 text-[11px] font-semibold mt-2">
                          {simResult.blocked_reason}
                        </div>
                      )}

                      {simResult.zone_note && (
                        <div className="p-2 bg-amber-100/80 rounded-xl text-amber-900 text-[11px] mt-2">
                          Nota: {simResult.zone_note}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-[#78686C] bg-stone-50 rounded-2xl border border-dashed border-stone-300 p-4">
                  Haz clic sobre el mapa para ubicar un destino y calcular la tarifa resultante.
                </div>
              )}
            </div>
          )}

          {/* Rules List Container */}
          <div className="bg-white rounded-3xl p-5 border border-[#501122]/10 shadow-[0_4px_20px_rgba(80,17,34,0.03)] space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-[#501122]" />
                <h3 className="text-sm font-bold text-[#1F1517]">Reglas Activas</h3>
              </div>
              <span className="text-xs bg-[#501122]/10 text-[#501122] font-bold px-2.5 py-0.5 rounded-full">
                {zones.length}
              </span>
            </div>

            {/* List of Zone Cards */}
            <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
              {zones.length === 0 ? (
                <div className="text-center py-8 text-[#78686C] space-y-2">
                  <Layers className="h-8 w-8 mx-auto text-[#78686C]/40" />
                  <p className="text-xs">No hay reglas de zona creadas todavía.</p>
                  <Button
                    size="sm"
                    onClick={startDrawing}
                    className="bg-[#501122] text-white text-xs rounded-xl h-8"
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" /> Dibujar Primera Área
                  </Button>
                </div>
              ) : (
                zones.map((zone) => {
                  const isSelected = selectedZone?.id === zone.id;
                  return (
                    <div
                      key={zone.id}
                      onClick={() => centerOnZone(zone)}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#501122] bg-[#501122]/5 shadow-sm'
                          : 'border-[#501122]/10 bg-white hover:border-[#501122]/30 hover:bg-[#F0E4D8]/20'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className="w-3.5 h-3.5 rounded-full shrink-0 shadow-xs"
                            style={{ backgroundColor: zone.color || '#501122' }}
                          />
                          <h4 className="text-xs font-bold text-[#1F1517] truncate">{zone.name}</h4>
                        </div>

                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => startEditingPolygon(zone)}
                            title="Modificar vértices / forma en el mapa"
                            className="p-1.5 rounded-lg text-[#78686C] hover:text-[#501122] hover:bg-[#501122]/10 transition-colors"
                          >
                            <Maximize2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={(e) => handleToggleActive(zone, e)}
                            title={zone.is_active ? 'Pausar regla' : 'Activar regla'}
                            className={`p-1.5 rounded-lg text-xs transition-colors ${
                              zone.is_active
                                ? 'text-emerald-700 hover:bg-emerald-50'
                                : 'text-stone-400 hover:bg-stone-100'
                            }`}
                          >
                            <CheckCircle2 className={`h-3.5 w-3.5 ${zone.is_active ? 'fill-emerald-600 text-white' : ''}`} />
                          </button>
                          <button
                            onClick={() => handleEditZone(zone)}
                            title="Editar regla"
                            className="p-1.5 rounded-lg text-[#78686C] hover:text-[#501122] hover:bg-[#501122]/10 transition-colors"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={(e) => handleDeleteZone(zone, e)}
                            title="Eliminar regla"
                            className="p-1.5 rounded-lg text-[#78686C] hover:text-red-600 hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {getRuleBadge(zone)}
                      </div>

                      <div className="mt-2 text-[11px] text-[#78686C] flex items-center gap-1">
                        <span>{getScheduleSummary(zone)}</span>
                      </div>

                      {zone.description && (
                        <p className="mt-1 text-[10px] text-[#78686C]/90 italic line-clamp-1">
                          &ldquo;{zone.description}&rdquo;
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* CREATE / EDIT RULE MODAL */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-xl bg-white rounded-3xl p-6 border border-[#501122]/15 shadow-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#1F1517] flex items-center gap-2">
              <Sliders className="h-5 w-5 text-[#501122]" />
              {isEditing ? 'Editar Regla de Delivery' : 'Configurar Nueva Regla de Área'}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-5 py-2">
            {/* Name and Color */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1.5">
                <Label className="text-xs font-bold text-[#1F1517]">Nombre de la Zona / Regla</Label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="ej. Zona Norte Nocturna, Casco Central"
                  className="rounded-2xl border-[#501122]/20 h-10 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-[#1F1517]">Color en Mapa</Label>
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
            </div>

            {/* Rule Type Selector */}
            <div className="space-y-2">
              <Label className="text-xs font-bold text-[#1F1517]">Tipo de Regla (Algoritmo de Tarifa)</Label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'multiplier', label: 'Multiplicador', desc: 'ej. x1.3, x0.8', icon: TrendingUp },
                  { id: 'fixed', label: 'Tarifa Fija', desc: 'Monto exacto en $', icon: DollarSign },
                  { id: 'surcharge', label: 'Recargo Fijo', desc: 'Base + $extra', icon: PlusCircle },
                  { id: 'blocked', label: 'Bloqueada', desc: 'Sin cobertura', icon: Ban },
                ].map((type) => {
                  const isCur = formData.rule_type === type.id;
                  return (
                    <button
                      key={type.id}
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, rule_type: type.id }))}
                      className={`p-3 rounded-2xl border text-left transition-all ${
                        isCur
                          ? 'border-[#501122] bg-[#501122]/10 shadow-xs'
                          : 'border-stone-200 hover:border-stone-300 bg-stone-50/50'
                      }`}
                    >
                      <type.icon className={`h-4 w-4 mb-1 ${isCur ? 'text-[#501122]' : 'text-[#78686C]'}`} />
                      <p className="text-xs font-bold text-[#1F1517] leading-none">{type.label}</p>
                      <p className="text-[10px] text-[#78686C] mt-1">{type.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dynamic Value Input according to Rule Type */}
            {formData.rule_type === 'multiplier' && (
              <div className="bg-[#501122]/5 p-4 rounded-2xl border border-[#501122]/15 space-y-2.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-[#501122]">Factor Multiplicador de Tarifa</Label>
                  <span className="text-xs font-extrabold text-[#501122]">
                    x{formData.multiplier} ({formData.multiplier > 1 ? `+${Math.round((formData.multiplier - 1) * 100)}%` : formData.multiplier < 1 ? `-${Math.round((1 - formData.multiplier) * 100)}%` : 'Sin cambio'})
                  </span>
                </div>
                <Input
                  type="number"
                  step="0.05"
                  min="0.1"
                  max="10"
                  value={formData.multiplier}
                  onChange={(e) => setFormData((prev) => ({ ...prev, multiplier: parseFloat(e.target.value) || 1 }))}
                  className="bg-white rounded-xl border-[#501122]/20 h-10 text-xs font-bold text-center"
                />
                <div className="flex gap-1.5 flex-wrap">
                  {[0.8, 0.9, 1.2, 1.3, 1.5, 1.8, 2.0].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, multiplier: val }))}
                      className={`text-xs px-2.5 py-1 rounded-lg font-bold border transition-colors ${
                        formData.multiplier === val
                          ? 'bg-[#501122] text-white border-[#501122]'
                          : 'bg-white text-[#501122] border-[#501122]/20 hover:bg-[#501122]/10'
                      }`}
                    >
                      x{val}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {formData.rule_type === 'fixed' && (
              <div className="bg-amber-50 p-4 rounded-2xl border border-amber-200 space-y-2">
                <Label className="text-xs font-bold text-amber-950">Precio Fijo de Entrega (USD)</Label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-amber-800">$</span>
                  <Input
                    type="number"
                    step="0.25"
                    min="0"
                    value={formData.fixed_cost_usd}
                    onChange={(e) => setFormData((prev) => ({ ...prev, fixed_cost_usd: parseFloat(e.target.value) || 0 }))}
                    placeholder="3.00"
                    className="bg-white rounded-xl border-amber-300 pl-7 h-10 text-xs font-bold"
                  />
                </div>
                <p className="text-[11px] text-amber-800">
                  Cualquier pedido dentro de esta área pagará este monto fijo, sin importar la distancia en km.
                </p>
              </div>
            )}

            {formData.rule_type === 'surcharge' && (
              <div className="bg-purple-50 p-4 rounded-2xl border border-purple-200 space-y-2">
                <Label className="text-xs font-bold text-purple-950">Recargo Fijo Adicional (USD)</Label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-purple-800">+$</span>
                  <Input
                    type="number"
                    step="0.25"
                    min="0"
                    value={formData.surcharge_usd}
                    onChange={(e) => setFormData((prev) => ({ ...prev, surcharge_usd: parseFloat(e.target.value) || 0 }))}
                    placeholder="1.50"
                    className="bg-white rounded-xl border-purple-300 pl-8 h-10 text-xs font-bold"
                  />
                </div>
                <p className="text-[11px] text-purple-800">
                  Se sumará este monto al cálculo de tarifa base por distancia (ej. Base $2.00 + Recargo $1.50 = $3.50).
                </p>
              </div>
            )}

            {formData.rule_type === 'blocked' && (
              <div className="bg-red-50 p-4 rounded-2xl border border-red-200 space-y-2 text-red-950">
                <div className="flex items-center gap-2 font-bold text-xs">
                  <Ban className="h-4 w-4 text-red-600" />
                  Zona Bloqueada / Sin Despacho
                </div>
                <p className="text-[11px] text-red-800">
                  Si un cliente pide entrega en esta área, el sistema advertirá que la zona no tiene cobertura o está restringida.
                </p>
              </div>
            )}

            {/* Time & Schedule Restriction */}
            <div className="border border-stone-200 rounded-2xl p-4 space-y-3 bg-stone-50/40">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label className="text-xs font-bold text-[#1F1517] flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-[#501122]" />
                    Restricción de Horario y Días
                  </Label>
                  <p className="text-[10px] text-[#78686C]">
                    Aplica la regla solo en una ventana horaria (ej. 7:00 PM a 10:00 PM)
                  </p>
                </div>
                <Switch
                  checked={formData.has_time_restriction}
                  onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, has_time_restriction: checked }))}
                />
              </div>

              {formData.has_time_restriction && (
                <div className="pt-2 space-y-3 animate-in fade-in">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-[#78686C]">Hora Inicio</Label>
                      <Input
                        type="time"
                        value={formData.start_time}
                        onChange={(e) => setFormData((prev) => ({ ...prev, start_time: e.target.value }))}
                        className="bg-white rounded-xl h-9 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-[#78686C]">Hora Fin</Label>
                      <Input
                        type="time"
                        value={formData.end_time}
                        onChange={(e) => setFormData((prev) => ({ ...prev, end_time: e.target.value }))}
                        className="bg-white rounded-xl h-9 text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-[11px] text-[#78686C]">Días que aplica:</Label>
                    <div className="flex items-center gap-1 flex-wrap">
                      {DAYS_OPTIONS.map((day) => {
                        const isDaySelected = (formData.days_of_week || '').split(',').includes(String(day.id));
                        return (
                          <button
                            key={day.id}
                            type="button"
                            onClick={() => toggleDay(day.id)}
                            className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all ${
                              isDaySelected
                                ? 'bg-[#501122] text-white shadow-xs'
                                : 'bg-white text-stone-600 border border-stone-200 hover:border-stone-300'
                            }`}
                          >
                            {day.short}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Priority and Description */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold text-[#1F1517]">Prioridad (0-10)</Label>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  value={formData.priority}
                  onChange={(e) => setFormData((prev) => ({ ...prev, priority: parseInt(e.target.value, 10) || 0 }))}
                  className="rounded-xl h-9 text-xs"
                />
                <p className="text-[10px] text-[#78686C]">Si 2 áreas se cruzan, gana la mayor prioridad.</p>
              </div>

              <div className="sm:col-span-2 space-y-1">
                <Label className="text-xs font-bold text-[#1F1517]">Descripción / Motivo (Opcional)</Label>
                <Input
                  value={formData.description}
                  onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="ej. Recargo nocturno 7pm-10pm"
                  className="rounded-xl h-9 text-xs"
                />
              </div>
            </div>

            {/* Polygon Geometry and Vertex Adjustment */}
            <div className="bg-stone-50 p-4 rounded-2xl border border-stone-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label className="text-xs font-bold text-[#1F1517] flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-[#501122]" />
                    Geometría y Vértices del Polígono
                  </Label>
                  <p className="text-[10px] text-[#78686C]">
                    {Array.isArray(formData.polygon) ? `${formData.polygon.length} vértices trazados en el mapa` : '0 vértices'}
                  </p>
                </div>
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-stone-200 text-stone-800">
                  {Array.isArray(formData.polygon) && formData.polygon.length >= 3 ? 'Área Válida' : 'Incompleta'}
                </span>
              </div>

              {isEditing && formData.id && (
                <div className="flex items-center gap-2 pt-1 flex-wrap">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const z = { ...formData };
                      setDialogOpen(false);
                      startEditingPolygon(z);
                    }}
                    className="h-8 rounded-xl text-xs border-[#501122]/30 text-[#501122] hover:bg-[#501122]/10 flex items-center gap-1.5 font-bold"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    Modificar Vértices en el Mapa
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const z = { ...formData };
                      setDialogOpen(false);
                      startRedrawingZone(z);
                    }}
                    className="h-8 rounded-xl text-xs border-stone-300 text-[#78686C] hover:bg-stone-100 flex items-center gap-1.5"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Redibujar Área Completa
                  </Button>
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="flex items-center justify-between gap-2 pt-2 sm:justify-between">
            {isEditing && formData.id ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  const target = zones.find((z) => z.id === formData.id) || formData;
                  setDialogOpen(false);
                  setZoneToDelete(target);
                }}
                className="text-red-600 hover:text-red-700 hover:bg-red-50 rounded-2xl text-xs flex items-center gap-1.5 font-semibold"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Eliminar Regla
              </Button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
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
                className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-2xl text-xs font-bold px-6 shadow-sm"
              >
                {isEditing ? 'Guardar Cambios' : 'Crear Regla'}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONFIRM DELETE MODAL */}
      <Dialog open={Boolean(zoneToDelete)} onOpenChange={(open) => !open && setZoneToDelete(null)}>
        <DialogContent className="sm:max-w-md bg-white rounded-3xl p-6 border border-red-200 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-red-700 flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-red-600" />
              Eliminar Regla de Delivery
            </DialogTitle>
          </DialogHeader>

          <div className="py-3 text-xs sm:text-sm text-[#1F1517] space-y-2">
            <p>
              ¿Estás seguro de que deseas eliminar la zona/regla{' '}
              <strong className="text-[#501122]">"{zoneToDelete?.name}"</strong>?
            </p>
            <p className="text-xs text-[#78686C]">
              Esta acción eliminará el polígono dibujado y su regla de cobro configurada. Los pedidos futuros no aplicarán esta restricción.
            </p>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setZoneToDelete(null)}
              disabled={deleting}
              className="rounded-2xl text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={confirmDeleteZone}
              disabled={deleting}
              className="bg-red-600 hover:bg-red-700 text-white rounded-2xl text-xs font-bold px-5 shadow-sm"
            >
              {deleting ? 'Eliminando...' : 'Sí, Eliminar Regla'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function DeliveryMapRules(props) {
  return (
    <SafeMapsLoader>
      {({ isLoaded, loadError }) => (
        <DeliveryMapRulesInner isLoaded={isLoaded} loadError={loadError} {...props} />
      )}
    </SafeMapsLoader>
  );
}
