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
  Compass,
  CheckCircle2,
  Maximize2,
  RefreshCw,
  Search,
  Layers,
  ShieldCheck,
  Magnet,
  Link2,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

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

function coordsMatch(ptA, ptB, eps = 1e-5) {
  if (!ptA || !ptB) return false;
  return Math.abs(ptA[0] - ptB[0]) < eps && Math.abs(ptA[1] - ptB[1]) < eps;
}

function approxMetersBetween(lat1, lng1, lat2, lng2) {
  const dLat = (lat1 - lat2) * 111320;
  const dLng = (lng1 - lng2) * 111320 * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  return Math.hypot(dLat, dLng);
}

function computeSharedBorderBridge(pts, sectors, excludeSectorId = null) {
  if (!Array.isArray(pts) || pts.length < 2 || !Array.isArray(sectors) || sectors.length === 0) {
    return null;
  }
  const prevPt = pts[pts.length - 2];
  const lastPt = pts[pts.length - 1];
  if (coordsMatch(prevPt, lastPt)) return null;

  let best = null;

  for (const sector of sectors) {
    if (!sector || sector.id === excludeSectorId || !Array.isArray(sector.polygon) || sector.polygon.length < 3) {
      continue;
    }
    const poly = sector.polygon;
    const len = poly.length;

    const idxA = poly.findIndex((p) => coordsMatch(p, prevPt));
    const idxB = poly.findIndex((p) => coordsMatch(p, lastPt));
    if (idxA === -1 || idxB === -1 || idxA === idxB) continue;

    // Forward arc: idxA -> ... -> idxB (excluding endpoints)
    const forward = [];
    for (let step = 1; step < len; step++) {
      const i = (idxA + step) % len;
      if (i === idxB) break;
      forward.push([poly[i][0], poly[i][1]]);
    }

    // Backward arc: idxA -> ... -> idxB (excluding endpoints)
    const backward = [];
    for (let step = 1; step < len; step++) {
      const i = (idxA - step + len) % len;
      if (i === idxB) break;
      backward.push([poly[i][0], poly[i][1]]);
    }

    const arcLengthMeters = (arc) => {
      const chain = [prevPt, ...arc, lastPt];
      let total = 0;
      for (let i = 0; i < chain.length - 1; i++) {
        total += approxMetersBetween(chain[i][0], chain[i][1], chain[i + 1][0], chain[i + 1][1]);
      }
      return total;
    };

    const chosen =
      forward.length === 0 && backward.length === 0
        ? []
        : arcLengthMeters(forward) <= arcLengthMeters(backward)
        ? forward
        : backward;

    if (chosen.length === 0) continue;

    const dist = arcLengthMeters(chosen);
    if (!best || dist < best.dist) {
      best = {
        sectorId: sector.id,
        sectorName: sector.name,
        color: sector.color,
        intermediatePoints: chosen,
        dist,
      };
    }
  }

  return best;
}

function AddressSectorsMapInner({ isLoaded, loadError }) {
  const [sectors, setSectors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [centralPoint, setCentralPoint] = useState(DEFAULT_CENTER);
  const [searchTerm, setSearchTerm] = useState('');

  // Mode: 'view' | 'drawing' | 'editing_polygon' | 'testing'
  const [activeMode, setActiveMode] = useState('view');

  // Drawing state
  const [drawingPoints, setDrawingPoints] = useState([]);
  const [selectedColor, setSelectedColor] = useState('#15803d');

  // Editing vertices state
  const [editingSector, setEditingSector] = useState(null);
  const [editingPolygonPoints, setEditingPolygonPoints] = useState([]);

  // Selection & Create/Edit modal state
  const [selectedSector, setSelectedSector] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Delete confirmation modal
  const [sectorToDelete, setSectorToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Reapply to stored orders
  const [reapplying, setReapplying] = useState(false);

  // Test point mode state
  const [testPoint, setTestPoint] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [testLoading, setTestLoading] = useState(false);

  // Form state
  const [formData, setFormData] = useState({
    id: null,
    name: '',
    color: '#15803d',
    is_active: true,
    priority: 1,
    description: '',
    polygon: [],
  });

  // Snap to neighboring polygon vertices
  const [snapToNeighbors, setSnapToNeighbors] = useState(true);
  const [hoveredNeighborKey, setHoveredNeighborKey] = useState(null);

  const mapRef = useRef(null);
  const drawingPolylineRef = useRef(null);
  const drawingPolygonRef = useRef(null);
  const editingPolylineRef = useRef(null);
  const editingPolygonRef = useRef(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [sectorsRes, settingsRes] = await Promise.all([
        api.get('/address-sectors'),
        api.get('/settings'),
      ]);
      setSectors(Array.isArray(sectorsRes.data) ? sectorsRes.data : []);
      if (settingsRes.data?.central_point_lat && settingsRes.data?.central_point_lng) {
        setCentralPoint({
          lat: Number(settingsRes.data.central_point_lat),
          lng: Number(settingsRes.data.central_point_lng),
        });
      }
    } catch (err) {
      console.error(err);
      toast.error('Error al cargar áreas de direcciones');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredSectors = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return sectors;
    return sectors.filter(
      (s) =>
        (s.name || '').toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q)
    );
  }, [sectors, searchTerm]);

  // Unique vertices of neighboring polygons for snapping / reusing shared limits
  const neighborVertices = useMemo(() => {
    if (activeMode !== 'drawing' && activeMode !== 'editing_polygon') return [];
    const excludeId = activeMode === 'editing_polygon' ? editingSector?.id : null;
    const mapByCoord = new Map();

    for (const sector of sectors) {
      if (!sector || sector.id === excludeId || !Array.isArray(sector.polygon)) continue;
      for (const pt of sector.polygon) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const lat = Number(pt[0]);
        const lng = Number(pt[1]);
        if (isNaN(lat) || isNaN(lng)) continue;
        const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
        const existing = mapByCoord.get(key);
        if (existing) {
          if (!existing.sectorNames.includes(sector.name)) {
            existing.sectorNames.push(sector.name);
          }
        } else {
          mapByCoord.set(key, {
            key,
            lat,
            lng,
            color: sector.color || '#15803d',
            sectorNames: [sector.name],
          });
        }
      }
    }

    return Array.from(mapByCoord.values());
  }, [sectors, activeMode, editingSector]);

  // Suggest copying intermediate boundary points when last 2 points sit on the same neighbor polygon
  const sharedBorderSuggestion = useMemo(() => {
    if (activeMode === 'drawing') {
      return computeSharedBorderBridge(drawingPoints, sectors, null);
    }
    if (activeMode === 'editing_polygon') {
      return computeSharedBorderBridge(editingPolygonPoints, sectors, editingSector?.id || null);
    }
    return null;
  }, [activeMode, drawingPoints, editingPolygonPoints, sectors, editingSector]);

  const applySharedBorderBridge = () => {
    if (!sharedBorderSuggestion || sharedBorderSuggestion.intermediatePoints.length === 0) return;
    const insertPts = sharedBorderSuggestion.intermediatePoints;
    const setter = activeMode === 'editing_polygon' ? setEditingPolygonPoints : setDrawingPoints;
    setter((prev) => {
      if (prev.length < 2) return prev;
      return [...prev.slice(0, -1), ...insertPts, prev[prev.length - 1]];
    });
    toast.success(
      `Se copiaron ${insertPts.length} puntos del límite compartido con "${sharedBorderSuggestion.sectorName}"`
    );
  };

  const findNearestNeighborVertex = useCallback(
    (lat, lng) => {
      if (!snapToNeighbors || neighborVertices.length === 0) return null;
      const zoom = mapRef.current?.getZoom?.() ?? 14;
      const metersPerPx =
        (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
      const snapRadiusMeters = Math.max(8, Math.min(200, metersPerPx * 18));

      let closest = null;
      let minDist = Infinity;
      for (const v of neighborVertices) {
        const d = approxMetersBetween(lat, lng, v.lat, v.lng);
        if (d <= snapRadiusMeters && d < minDist) {
          minDist = d;
          closest = v;
        }
      }
      return closest;
    },
    [snapToNeighbors, neighborVertices]
  );

  const appendVertexPoint = useCallback(
    (lat, lng, matchedNeighbor = null) => {
      const targetSetter = activeMode === 'editing_polygon' ? setEditingPolygonPoints : setDrawingPoints;
      targetSetter((prev) => {
        const last = prev[prev.length - 1];
        if (last && coordsMatch(last, [lat, lng])) {
          return prev;
        }
        return [...prev, [lat, lng]];
      });
      if (matchedNeighbor) {
        toast.success(`🧲 Punto conectado al límite de ${matchedNeighbor.sectorNames.join(' / ')}`, {
          duration: 1800,
        });
      }
    },
    [activeMode]
  );

  const handleNeighborVertexClick = (neighborVertex, e) => {
    e?.stop?.();
    if (activeMode !== 'drawing' && activeMode !== 'editing_polygon') return;
    appendVertexPoint(neighborVertex.lat, neighborVertex.lng, neighborVertex);
  };

  const runLocationTest = async (lat, lng) => {
    setTestPoint({ lat, lng });
    setTestLoading(true);
    try {
      const res = await api.post('/address-sectors/test', { lat, lng });
      setTestResult(res.data);
    } catch (err) {
      console.error(err);
      toast.error('Error al probar la ubicación');
    } finally {
      setTestLoading(false);
    }
  };

  const handleMapClick = (e) => {
    if (!e || !e.latLng) return;
    const lat = typeof e.latLng.lat === 'function' ? e.latLng.lat() : e.latLng.lat;
    const lng = typeof e.latLng.lng === 'function' ? e.latLng.lng() : e.latLng.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number') return;

    if (activeMode === 'drawing' || activeMode === 'editing_polygon') {
      const snapped = findNearestNeighborVertex(lat, lng);
      if (snapped) {
        appendVertexPoint(snapped.lat, snapped.lng, snapped);
      } else {
        appendVertexPoint(lat, lng, null);
      }
    } else if (activeMode === 'testing') {
      runLocationTest(lat, lng);
    }
  };

  const startDrawing = () => {
    const nextColor = PALETTE_COLORS[sectors.length % PALETTE_COLORS.length]?.hex || '#15803d';
    setSelectedColor(nextColor);
    setActiveMode('drawing');
    setDrawingPoints([]);
    setSelectedSector(null);
    setEditingSector(null);
    setEditingPolygonPoints([]);
    setTestPoint(null);
    setTestResult(null);
    toast.info('Modo dibujo activo: Haz clic en el mapa para trazar los límites del sector.');
  };

  const undoLastPoint = () => {
    setDrawingPoints((prev) => prev.slice(0, -1));
  };

  const cancelDrawing = () => {
    setActiveMode('view');
    setDrawingPoints([]);
  };

  const finishDrawing = () => {
    if (drawingPoints.length < 3) {
      toast.error('Se requieren al menos 3 puntos para formar un área');
      return;
    }
    setFormData({
      id: null,
      name: '',
      color: selectedColor,
      is_active: true,
      priority: sectors.length + 1,
      description: '',
      polygon: drawingPoints,
    });
    setIsEditing(false);
    setDialogOpen(true);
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
      mapRef.current.setZoom(14);
    }
    toast.info(`Editando vértices de "${sector.name}". Arrastra los puntos o haz clic para agregar.`);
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
    toast.info(`Haz clic en el mapa para redibujar "${sector.name}".`);
  };

  const updateImperativeShapes = (points, index, lat, lng, polyLineRef, polyRef) => {
    const livePath = points.map(([pLat, pLng], i) =>
      i === index ? { lat, lng } : { lat: pLat, lng: pLng }
    );
    try {
      polyLineRef.current?.setPath?.(livePath);
    } catch {}
    try {
      if (livePath.length >= 3) {
        polyRef.current?.setPath?.(livePath);
      }
    } catch {}
  };

  const handleDrawingVertexDrag = (index, e) => {
    if (!e || !e.latLng) return;
    const lat = typeof e.latLng.lat === 'function' ? e.latLng.lat() : e.latLng.lat;
    const lng = typeof e.latLng.lng === 'function' ? e.latLng.lng() : e.latLng.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number') return;
    updateImperativeShapes(drawingPoints, index, lat, lng, drawingPolylineRef, drawingPolygonRef);
  };

  const handleDrawingVertexDragEnd = (index, e) => {
    if (!e || !e.latLng) return;
    const rawLat = typeof e.latLng.lat === 'function' ? e.latLng.lat() : e.latLng.lat;
    const rawLng = typeof e.latLng.lng === 'function' ? e.latLng.lng() : e.latLng.lng;
    if (typeof rawLat !== 'number' || typeof rawLng !== 'number') return;

    const snapped = findNearestNeighborVertex(rawLat, rawLng);
    const finalLat = snapped ? snapped.lat : rawLat;
    const finalLng = snapped ? snapped.lng : rawLng;

    setDrawingPoints((prev) => {
      const next = [...prev];
      next[index] = [finalLat, finalLng];
      updateImperativeShapes(next, index, finalLat, finalLng, drawingPolylineRef, drawingPolygonRef);
      return next;
    });

    if (snapped) {
      toast.success(`🧲 Punto ${index + 1} enganchado a ${snapped.sectorNames.join(' / ')}`, {
        duration: 1800,
      });
    }
  };

  const handleDeleteDrawingVertex = (index, e) => {
    e?.stopPropagation?.();
    setDrawingPoints((prev) => prev.filter((_, i) => i !== index));
    toast.info(`Punto ${index + 1} eliminado`);
  };

  const handleVertexDrag = (index, e) => {
    if (!e || !e.latLng) return;
    const lat = typeof e.latLng.lat === 'function' ? e.latLng.lat() : e.latLng.lat;
    const lng = typeof e.latLng.lng === 'function' ? e.latLng.lng() : e.latLng.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number') return;
    updateImperativeShapes(editingPolygonPoints, index, lat, lng, editingPolylineRef, editingPolygonRef);
  };

  const handleVertexDragEnd = (index, e) => {
    if (!e || !e.latLng) return;
    const rawLat = typeof e.latLng.lat === 'function' ? e.latLng.lat() : e.latLng.lat;
    const rawLng = typeof e.latLng.lng === 'function' ? e.latLng.lng() : e.latLng.lng;
    if (typeof rawLat !== 'number' || typeof rawLng !== 'number') return;

    const snapped = findNearestNeighborVertex(rawLat, rawLng);
    const finalLat = snapped ? snapped.lat : rawLat;
    const finalLng = snapped ? snapped.lng : rawLng;

    setEditingPolygonPoints((prev) => {
      const next = [...prev];
      next[index] = [finalLat, finalLng];
      updateImperativeShapes(next, index, finalLat, finalLng, editingPolylineRef, editingPolygonRef);
      return next;
    });

    if (snapped) {
      toast.success(`🧲 Vértice ${index + 1} enganchado a ${snapped.sectorNames.join(' / ')}`, {
        duration: 1800,
      });
    }
  };

  const handleDeleteVertex = (index, e) => {
    e?.stopPropagation?.();
    if (editingPolygonPoints.length <= 3) {
      toast.error('El polígono requiere un mínimo de 3 vértices');
      return;
    }
    setEditingPolygonPoints((prev) => prev.filter((_, i) => i !== index));
    toast.info(`Vértice ${index + 1} eliminado`);
  };

  const undoEditingPoint = () => {
    setEditingPolygonPoints((prev) => prev.slice(0, -1));
  };

  const saveEditedPolygon = async () => {
    if (!editingSector?.id) return;
    if (editingPolygonPoints.length < 3) {
      toast.error('El polígono debe tener al menos 3 vértices');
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
      toast.success(`Polígono de "${res.data.name}" actualizado`);
    } catch (err) {
      console.error(err);
      toast.error('Error al guardar los vértices del área');
    }
  };

  const cancelEditingPolygon = () => {
    setActiveMode('view');
    setEditingSector(null);
    setEditingPolygonPoints([]);
  };

  const handleEditSector = (sector) => {
    setFormData({
      id: sector.id,
      name: sector.name || '',
      color: sector.color || '#15803d',
      is_active: sector.is_active !== false,
      priority: sector.priority != null ? sector.priority : 1,
      description: sector.description || '',
      polygon: sector.polygon || [],
    });
    setIsEditing(true);
    setDialogOpen(true);
  };

  const handleToggleActive = async (sector, e) => {
    e?.stopPropagation();
    try {
      const nextActive = !sector.is_active;
      const res = await api.put(`/address-sectors/${sector.id}`, { is_active: nextActive });
      setSectors((prev) => prev.map((s) => (s.id === sector.id ? res.data : s)));
      toast.success(nextActive ? `Área "${sector.name}" activada` : `Área "${sector.name}" pausada`);
    } catch (err) {
      console.error(err);
      toast.error('Error al cambiar estado del área');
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
      toast.success(`Área "${sectorToDelete.name}" eliminada`);
      setSectorToDelete(null);
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.detail || 'Error al eliminar área');
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveForm = async () => {
    const cleanName = (formData.name || '').trim();
    if (!cleanName) {
      toast.error('Escribe el nombre que se asignará a las ubicaciones dentro de esta área');
      return;
    }
    if (!Array.isArray(formData.polygon) || formData.polygon.length < 3) {
      toast.error('El polígono debe tener al menos 3 vértices');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: cleanName,
        color: formData.color,
        is_active: formData.is_active,
        priority: parseInt(formData.priority || 1, 10),
        description: formData.description?.trim() || null,
        polygon: formData.polygon,
      };

      if (isEditing && formData.id) {
        const res = await api.put(`/address-sectors/${formData.id}`, payload);
        setSectors((prev) => prev.map((s) => (s.id === formData.id ? res.data : s)));
        setSelectedSector(res.data);
        toast.success(`Área "${res.data.name}" actualizada`);
      } else {
        const res = await api.post('/address-sectors', payload);
        setSectors((prev) => [...prev, res.data]);
        setSelectedSector(res.data);
        toast.success(`Área "${res.data.name}" guardada. Las ubicaciones dentro ya no consultarán Google.`);
      }

      setDialogOpen(false);
      setActiveMode('view');
      setDrawingPoints([]);
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.detail || 'Error al guardar el área');
    } finally {
      setSaving(false);
    }
  };

  const handleReapplyToStored = async () => {
    setReapplying(true);
    try {
      const res = await api.post('/address-sectors/reapply-orders');
      const { updatedOrders = 0, updatedCustomers = 0 } = res.data || {};
      if (updatedOrders === 0 && updatedCustomers === 0) {
        toast.info('Todos los pedidos y ubicaciones dentro de tus áreas ya tienen el nombre correcto.');
      } else {
        toast.success(
          `Actualizados ${updatedOrders} pedidos y ${updatedCustomers} clientes con los nombres de tus polígonos (0 consultas Google).`
        );
      }
    } catch (err) {
      console.error(err);
      toast.error('Error al aplicar nombres a pedidos existentes');
    } finally {
      setReapplying(false);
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
    return (
      <p className="text-center py-12 text-red-500 font-medium">
        Error al cargar Google Maps. Verifica la API key configurada.
      </p>
    );
  }

  if (!isLoaded) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3">
        <div className="w-8 h-8 border-4 border-[#501122] border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium text-[#78686C]">Cargando mapa de direcciones...</p>
      </div>
    );
  }

  const activeCount = sectors.filter((s) => s.is_active !== false).length;

  return (
    <div className="space-y-6">
      {/* Top Banner / Actions Bar */}
      <div className="bg-white rounded-3xl p-5 md:p-6 border border-[#501122]/10 shadow-[0_4px_20px_rgba(80,17,34,0.04)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[#3F634A] flex items-center justify-center text-white shadow-sm">
                <MapPin className="h-4 w-4" />
              </div>
              <h2 className="text-lg md:text-xl font-bold text-[#1F1517]">
                Polígonos de Direcciones (Ahorro de Consultas Google)
              </h2>
            </div>
            <p className="text-xs md:text-sm text-[#78686C]">
              Toda ubicación dentro de tus áreas toma el nombre del polígono sin consultar a Google Maps, respetando automáticamente <strong>organismos públicos</strong> (como Palacio de Justicia o SAIME). Solo consulta a Google si cae fuera de tus áreas.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {activeMode === 'view' && (
              <>
                <Button
                  onClick={startDrawing}
                  data-testid="btn-start-drawing-sector"
                  className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-2xl text-xs md:text-sm font-semibold h-11 px-5 shadow-sm flex items-center gap-2"
                >
                  <Plus className="h-4 w-4" />
                  ✏️ Dibujar Área
                </Button>

                <Button
                  onClick={() => {
                    setActiveMode('testing');
                    toast.info('Haz clic en cualquier punto del mapa para comprobar qué nombre devolverá el sistema.');
                  }}
                  data-testid="btn-start-testing-sector"
                  variant="outline"
                  className="border-[#501122]/20 hover:bg-[#F0E4D8]/50 text-[#501122] rounded-2xl text-xs md:text-sm font-semibold h-11 px-4 flex items-center gap-2"
                >
                  <Compass className="h-4 w-4 text-[#C27A29]" />
                  🧪 Probar Ubicación
                </Button>

                {sectors.length > 0 && (
                  <Button
                    onClick={handleReapplyToStored}
                    disabled={reapplying}
                    data-testid="btn-reapply-sectors"
                    variant="outline"
                    className="border-emerald-700/25 hover:bg-emerald-50 text-emerald-800 rounded-2xl text-xs md:text-sm font-semibold h-11 px-4 flex items-center gap-2"
                    title="Actualiza pedidos y clientes existentes cuyas coordenadas caen dentro de tus polígonos (0 consultas Google)"
                  >
                    <RefreshCw className={`h-4 w-4 ${reapplying ? 'animate-spin' : ''}`} />
                    {reapplying ? 'Aplicando...' : 'Aplicar a Guardados'}
                  </Button>
                )}
              </>
            )}

            {activeMode === 'drawing' && (
              <div className="flex items-center gap-2 bg-[#501122]/5 p-1.5 rounded-2xl border border-[#501122]/15 flex-wrap">
                <span className="text-xs font-bold text-[#501122] px-2">
                  📍 {drawingPoints.length} {drawingPoints.length === 1 ? 'punto' : 'puntos'}
                </span>
                <Button
                  size="sm"
                  variant={snapToNeighbors ? 'default' : 'outline'}
                  onClick={() => setSnapToNeighbors((v) => !v)}
                  data-testid="btn-toggle-snap-drawing"
                  className={`h-8 rounded-xl text-xs font-semibold ${
                    snapToNeighbors
                      ? 'bg-blue-600 hover:bg-blue-700 text-white'
                      : 'border-[#501122]/20 text-[#78686C]'
                  }`}
                  title="Permite hacer clic o acercarte a los vértices de polígonos vecinos para compartir exactamente el mismo límite"
                >
                  <Magnet className="h-3 w-3 mr-1" />
                  Vecinos: {snapToNeighbors ? 'ON' : 'OFF'}
                </Button>
                {sharedBorderSuggestion && (
                  <Button
                    size="sm"
                    onClick={applySharedBorderBridge}
                    data-testid="btn-follow-shared-border"
                    className="bg-emerald-700 hover:bg-emerald-800 text-white h-8 rounded-xl text-xs font-bold shadow-sm"
                  >
                    <Link2 className="h-3 w-3 mr-1" />
                    Seguir borde {sharedBorderSuggestion.sectorName} (+{sharedBorderSuggestion.intermediatePoints.length})
                  </Button>
                )}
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
                  data-testid="btn-finish-drawing-sector"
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
                  Editando: <strong>{editingSector?.name}</strong> ({editingPolygonPoints.length} vértices)
                </span>
                <Button
                  size="sm"
                  variant={snapToNeighbors ? 'default' : 'outline'}
                  onClick={() => setSnapToNeighbors((v) => !v)}
                  data-testid="btn-toggle-snap-editing"
                  className={`h-8 rounded-xl text-xs font-semibold ${
                    snapToNeighbors
                      ? 'bg-blue-600 hover:bg-blue-700 text-white'
                      : 'border-[#501122]/20 text-[#78686C]'
                  }`}
                >
                  <Magnet className="h-3 w-3 mr-1" />
                  Vecinos: {snapToNeighbors ? 'ON' : 'OFF'}
                </Button>
                {sharedBorderSuggestion && (
                  <Button
                    size="sm"
                    onClick={applySharedBorderBridge}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white h-8 rounded-xl text-xs font-bold shadow-sm"
                  >
                    <Link2 className="h-3 w-3 mr-1" />
                    Seguir borde {sharedBorderSuggestion.sectorName} (+{sharedBorderSuggestion.intermediatePoints.length})
                  </Button>
                )}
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
                  onClick={() => startRedrawingSector(editingSector)}
                  className="h-8 rounded-xl text-xs border-[#501122]/20 hover:bg-[#501122]/10"
                >
                  <RefreshCw className="h-3 w-3 mr-1" /> Redibujar
                </Button>
                <Button
                  size="sm"
                  onClick={saveEditedPolygon}
                  disabled={editingPolygonPoints.length < 3}
                  data-testid="btn-save-edited-sector"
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
                  Modo Prueba de Nombre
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
                  <X className="h-3 w-3 mr-1" /> Salir de Prueba
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Grid: Map + Sectors Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Map Column (8 cols) */}
        <div className="lg:col-span-8 space-y-3">
          <div className="relative bg-white rounded-3xl border border-[#501122]/10 overflow-hidden shadow-[0_8px_30px_rgba(80,17,34,0.03)] h-[580px]">
            {activeMode === 'drawing' && (
              <div className="absolute top-4 left-4 z-10 bg-white/95 backdrop-blur-sm border border-[#501122]/20 rounded-2xl px-4 py-3 shadow-lg text-xs max-w-md space-y-1.5">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-red-600 animate-ping shrink-0" />
                  <span className="font-bold text-[#501122]">
                    Dibujando nueva área (mínimo 3 puntos)
                  </span>
                </div>
                <p className="text-[11px] text-[#78686C] leading-snug">
                  • <strong>Clic en el mapa</strong> para colocar puntos · <strong>Mantén presionado y arrastra</strong> un punto para moverlo · <strong>Clic derecho</strong> para borrarlo.
                  {neighborVertices.length > 0 && (
                    <>
                      <br />• Haz clic en los <strong>puntos blancos</strong> de áreas vecinas para reutilizar exactamente el mismo límite.
                    </>
                  )}
                </p>
                {sharedBorderSuggestion && (
                  <button
                    type="button"
                    onClick={applySharedBorderBridge}
                    className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold shadow-sm transition-colors"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Copiar borde compartido con {sharedBorderSuggestion.sectorName} (+{sharedBorderSuggestion.intermediatePoints.length} puntos)
                  </button>
                )}
              </div>
            )}

            {activeMode === 'editing_polygon' && (
              <div className="absolute top-4 left-4 z-10 bg-white/95 backdrop-blur-sm border-2 border-[#501122]/30 rounded-2xl px-4 py-3 shadow-xl text-xs max-w-md flex items-start gap-3">
                <div className="w-3 h-3 rounded-full bg-[#501122] shrink-0 mt-0.5 animate-pulse" />
                <div className="space-y-1 text-[#1F1517]">
                  <p className="font-bold text-[#501122]">
                    Editando Vértices de: {editingSector?.name || 'Área'}
                  </p>
                  <p className="text-[11px] text-[#78686C] leading-snug">
                    • <strong>Arrastra</strong> los círculos numerados para mover los límites.
                    <br />
                    • <strong>Haz clic</strong> en el mapa (o en puntos blancos de áreas vecinas) para añadir vértices.
                    <br />
                    • <strong>Clic derecho</strong> en un vértice para eliminarlo.
                  </p>
                  {sharedBorderSuggestion && (
                    <button
                      type="button"
                      onClick={applySharedBorderBridge}
                      className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold shadow-sm transition-colors"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      Copiar borde con {sharedBorderSuggestion.sectorName} (+{sharedBorderSuggestion.intermediatePoints.length} puntos)
                    </button>
                  )}
                </div>
              </div>
            )}

            {activeMode === 'testing' && (
              <div className="absolute top-4 left-4 z-10 bg-amber-50/95 backdrop-blur-sm border border-amber-300 rounded-2xl px-4 py-2.5 shadow-lg text-xs flex items-center gap-2.5">
                <Compass className="h-4 w-4 text-amber-700 animate-spin" />
                <span className="font-semibold text-amber-900">
                  Haz clic en cualquier ubicación del mapa para verificar si coincide con tus polígonos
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
                  activeMode === 'drawing' || activeMode === 'editing_polygon'
                    ? 'crosshair'
                    : activeMode === 'testing'
                    ? 'pointer'
                    : 'default',
              }}
            >
              {/* Central Dispatch Base Marker */}
              <Marker
                position={centralPoint}
                onClick={(e) => {
                  if (activeMode === 'testing' || activeMode === 'drawing' || activeMode === 'editing_polygon') {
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

              {/* Saved Address Polygons */}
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
                        fillColor: sector.color || '#15803d',
                        fillOpacity: isSelected ? 0.35 : isActive ? 0.18 : 0.05,
                        strokeColor: sector.color || '#15803d',
                        strokeWeight: isSelected ? 3 : 1.75,
                        strokeOpacity: isActive ? 0.95 : 0.4,
                        clickable: true,
                        zIndex: (sector.priority || 1) + 1,
                      }}
                    />

                    {center && (
                      <Marker
                        position={center}
                        clickable={activeMode === 'view' || activeMode === 'testing'}
                        zIndex={50}
                        onClick={(e) => {
                          if (activeMode === 'testing') {
                            handleMapClick(e);
                          } else {
                            setSelectedSector(sector);
                          }
                        }}
                        icon={
                          window.google
                            ? {
                                path: window.google.maps.SymbolPath.CIRCLE,
                                scale: 5,
                                fillColor: sector.color || '#15803d',
                                fillOpacity: isActive ? 0.95 : 0.4,
                                strokeColor: '#ffffff',
                                strokeWeight: 1.5,
                              }
                            : undefined
                        }
                        label={{
                          text: isActive ? sector.name : `${sector.name} (Pausada)`,
                          color: '#1F1517',
                          fontSize: '11px',
                          fontWeight: 'bold',
                          className: 'bg-white/95 px-1.5 py-0.5 rounded shadow-sm border border-stone-300',
                        }}
                      />
                    )}
                  </React.Fragment>
                );
              })}

              {/* Clickable Neighbor Vertices for Snapping & Border Sharing */}
              {(activeMode === 'drawing' || activeMode === 'editing_polygon') &&
                snapToNeighbors &&
                neighborVertices.map((nv) => {
                  const isHovered = hoveredNeighborKey === nv.key;
                  const activeList = activeMode === 'editing_polygon' ? editingPolygonPoints : drawingPoints;
                  const isAlreadyUsed = activeList.some((pt) => coordsMatch(pt, [nv.lat, nv.lng]));
                  return (
                    <Marker
                      key={`nv-${nv.key}`}
                      position={{ lat: nv.lat, lng: nv.lng }}
                      zIndex={isHovered ? 900 : 600}
                      cursor="pointer"
                      onMouseOver={() => setHoveredNeighborKey(nv.key)}
                      onMouseOut={() => setHoveredNeighborKey((prev) => (prev === nv.key ? null : prev))}
                      onClick={(e) => handleNeighborVertexClick(nv, e)}
                      title={`Clic para usar este punto de: ${nv.sectorNames.join(', ')}`}
                      icon={
                        window.google
                          ? {
                              path: window.google.maps.SymbolPath.CIRCLE,
                              scale: isHovered ? 9.5 : 7,
                              fillColor: isAlreadyUsed ? '#2563eb' : '#ffffff',
                              fillOpacity: 1,
                              strokeColor: isHovered ? '#2563eb' : nv.color || '#15803d',
                              strokeWeight: isHovered ? 3 : 2.5,
                            }
                          : undefined
                      }
                    />
                  );
                })}

              {/* Vertex Editing Overlay */}
              {activeMode === 'editing_polygon' && editingSector && (
                <>
                  {editingPolygonPoints.length >= 2 && (
                    <Polyline
                      onLoad={(inst) => {
                        editingPolylineRef.current = inst;
                      }}
                      path={editingPolygonPoints.map(([lat, lng]) => ({ lat, lng }))}
                      options={{
                        strokeColor: editingSector.color || '#15803d',
                        strokeWeight: 3,
                        strokeOpacity: 0.9,
                        clickable: false,
                      }}
                    />
                  )}

                  {editingPolygonPoints.length >= 3 && (
                    <Polygon
                      onLoad={(inst) => {
                        editingPolygonRef.current = inst;
                      }}
                      paths={editingPolygonPoints.map(([lat, lng]) => ({ lat, lng }))}
                      options={{
                        fillColor: editingSector.color || '#15803d',
                        fillOpacity: 0.32,
                        strokeColor: editingSector.color || '#15803d',
                        strokeWeight: 2.5,
                        strokeOpacity: 0.95,
                        clickable: true,
                      }}
                      onClick={handleMapClick}
                    />
                  )}

                  {editingPolygonPoints.map(([lat, lng], idx) => (
                    <Marker
                      key={`sector-edit-v-${idx}`}
                      position={{ lat, lng }}
                      draggable={true}
                      raiseOnDrag={true}
                      zIndex={1000 + idx}
                      cursor="grab"
                      onDrag={(e) => handleVertexDrag(idx, e)}
                      onDragEnd={(e) => handleVertexDragEnd(idx, e)}
                      onRightClick={(e) => handleDeleteVertex(idx, e)}
                      onClick={() => {
                        if (editingPolygonPoints.length > 3) {
                          toast.info(`Vértice ${idx + 1}: Mantén presionado para mover o clic derecho para borrar.`);
                        } else {
                          toast.info(`Vértice ${idx + 1}: Mantén presionado para mover.`);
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
                              fillColor: editingSector.color || '#15803d',
                              fillOpacity: 1,
                              strokeColor: '#ffffff',
                              strokeWeight: 2.5,
                            }
                          : undefined
                      }
                      title={`Vértice ${idx + 1} (Mantén presionado y arrastra para mover / Clic derecho para borrar)`}
                    />
                  ))}
                </>
              )}

              {/* Active Drawing Preview (Draggable vertices + live rubber-band) */}
              {activeMode === 'drawing' && (
                <>
                  {drawingPoints.length >= 2 && (
                    <Polyline
                      onLoad={(inst) => {
                        drawingPolylineRef.current = inst;
                      }}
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
                      onLoad={(inst) => {
                        drawingPolygonRef.current = inst;
                      }}
                      paths={drawingPoints.map(([lat, lng]) => ({ lat, lng }))}
                      options={{
                        fillColor: selectedColor,
                        fillOpacity: 0.22,
                        strokeColor: selectedColor,
                        strokeWeight: 2,
                        strokeOpacity: 0.85,
                        clickable: true,
                      }}
                      onClick={handleMapClick}
                    />
                  )}

                  {drawingPoints.map(([lat, lng], idx) => (
                    <Marker
                      key={`sector-draw-pt-${idx}`}
                      position={{ lat, lng }}
                      draggable={true}
                      raiseOnDrag={true}
                      zIndex={1000 + idx}
                      cursor="grab"
                      onDrag={(e) => handleDrawingVertexDrag(idx, e)}
                      onDragEnd={(e) => handleDrawingVertexDragEnd(idx, e)}
                      onRightClick={(e) => handleDeleteDrawingVertex(idx, e)}
                      onClick={() => {
                        toast.info(`Punto ${idx + 1}: Mantén presionado y arrastra para mover, o clic derecho para borrar.`);
                      }}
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
                              strokeWeight: 2.5,
                            }
                          : undefined
                      }
                      title={`Punto ${idx + 1} (Mantén presionado para mover / Clic derecho para borrar)`}
                    />
                  ))}
                </>
              )}

              {/* Test Pin */}
              {activeMode === 'testing' && testPoint && (
                <Marker
                  position={testPoint}
                  animation={window.google?.maps?.Animation?.DROP}
                  icon={
                    window.google
                      ? {
                          path: window.google.maps.SymbolPath.CIRCLE,
                          scale: 10,
                          fillColor: testResult?.matched ? '#15803d' : '#d97706',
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

          {/* Map Legend Bar */}
          <div className="bg-white rounded-2xl p-4 border border-[#501122]/10 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-4 flex-wrap">
              <span className="font-semibold text-[#78686C] uppercase tracking-wider text-[10px]">Leyenda:</span>
              <div className="flex items-center gap-1.5 text-[#1F1517]">
                <div className="w-3 h-3 rounded-full bg-[#501122]" /> Base de Despacho
              </div>
              <div className="flex items-center gap-1.5 text-[#1F1517]">
                <div className="w-3 h-3 rounded border border-emerald-700 bg-emerald-100" /> Área activa (0 consultas Google)
              </div>
              <div className="flex items-center gap-1.5 text-[#1F1517]">
                <div className="w-3 h-3 rounded border border-stone-400 bg-stone-100" /> Área pausada
              </div>
            </div>
            <div className="text-[#78686C]">
              Activas: <strong className="text-[#3F634A]">{activeCount}</strong> / {sectors.length}
            </div>
          </div>
        </div>

        {/* Right Column: Test Card & Polygons List (4 cols) */}
        <div className="lg:col-span-4 space-y-4">
          {activeMode === 'testing' && (
            <div className="bg-white rounded-3xl p-5 border border-amber-200 shadow-md space-y-3 animate-in fade-in">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center">
                    <Compass className="h-4 w-4" />
                  </div>
                  <h3 className="text-sm font-bold text-amber-950">Resultado de Prueba</h3>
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
                    testResult.matched
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-stone-50 border-stone-200 text-stone-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1">
                      {testResult.source === 'public_institution' ? (
                        <>
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                          Organismo Público
                        </>
                      ) : testResult.matched ? (
                        <>
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                          Polígono Propio
                        </>
                      ) : (
                        <>
                          <MapPin className="h-3.5 w-3.5 text-amber-700" />
                          Fuera de tus Áreas
                        </>
                      )}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        testResult.google_api_saved
                          ? 'bg-emerald-200/80 text-emerald-900'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {testResult.google_api_saved ? '0 consultas Google' : 'Consultó a Google'}
                    </span>
                  </div>

                  <div>
                    <p className="text-[11px] text-[#78686C]">Nombre asignado:</p>
                    <p className="text-sm font-bold text-[#1F1517]">{testResult.formatted_address}</p>
                  </div>

                  <div className="text-[11px] text-[#78686C] flex justify-between pt-1 border-t border-black/5">
                    <span>Coordenadas:</span>
                    <span className="font-mono">
                      {Number(testResult.lat).toFixed(5)}, {Number(testResult.lng).toFixed(5)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-[#78686C] bg-stone-50 rounded-2xl border border-dashed border-stone-300 p-4">
                  Haz clic sobre el mapa para ver si la ubicación cae dentro de tus polígonos o consulta a Google.
                </div>
              )}
            </div>
          )}

          {/* List of Address Polygons */}
          <div className="bg-white rounded-3xl p-5 border border-[#501122]/10 shadow-[0_4px_20px_rgba(80,17,34,0.03)] space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#501122]" />
                <h3 className="text-sm font-bold text-[#1F1517]">Áreas Configuradas</h3>
              </div>
              <span className="text-xs bg-[#501122]/10 text-[#501122] font-bold px-2.5 py-0.5 rounded-full">
                {sectors.length}
              </span>
            </div>

            {sectors.length > 0 && (
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[#78686C] absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar área por nombre..."
                  className="pl-8 h-9 rounded-xl text-xs border-[#501122]/15"
                />
              </div>
            )}

            <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1">
              {loading ? (
                <div className="py-10 text-center text-xs text-[#78686C]">Cargando áreas...</div>
              ) : filteredSectors.length === 0 ? (
                <div className="text-center py-8 text-[#78686C] space-y-2.5">
                  <MapPin className="h-8 w-8 mx-auto text-[#78686C]/40" />
                  <p className="text-xs px-2">
                    {sectors.length === 0
                      ? 'Aún no has creado polígonos de direcciones. Dibuja un área en el mapa y ponle nombre para evitar consultas a Google.'
                      : 'No hay áreas que coincidan con tu búsqueda.'}
                  </p>
                  {sectors.length === 0 && (
                    <Button
                      size="sm"
                      onClick={startDrawing}
                      className="bg-[#501122] text-white text-xs rounded-xl h-8"
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" /> Dibujar Primera Área
                    </Button>
                  )}
                </div>
              ) : (
                filteredSectors.map((sector) => {
                  const isSelected = selectedSector?.id === sector.id;
                  const isActive = sector.is_active !== false;
                  const vertexCount = Array.isArray(sector.polygon) ? sector.polygon.length : 0;
                  return (
                    <div
                      key={sector.id}
                      onClick={() => centerOnSector(sector)}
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
                            style={{ backgroundColor: sector.color || '#15803d' }}
                          />
                          <h4 className="text-xs font-bold text-[#1F1517] truncate">{sector.name}</h4>
                        </div>

                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => startEditingPolygon(sector)}
                            title="Modificar vértices en el mapa"
                            className="p-1.5 rounded-lg text-[#78686C] hover:text-[#501122] hover:bg-[#501122]/10 transition-colors"
                          >
                            <Maximize2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={(e) => handleToggleActive(sector, e)}
                            title={isActive ? 'Pausar área' : 'Activar área'}
                            className={`p-1.5 rounded-lg text-xs transition-colors ${
                              isActive
                                ? 'text-emerald-700 hover:bg-emerald-50'
                                : 'text-stone-400 hover:bg-stone-100'
                            }`}
                          >
                            <CheckCircle2 className={`h-3.5 w-3.5 ${isActive ? 'fill-emerald-600 text-white' : ''}`} />
                          </button>
                          <button
                            onClick={() => handleEditSector(sector)}
                            title="Editar nombre o color"
                            className="p-1.5 rounded-lg text-[#78686C] hover:text-[#501122] hover:bg-[#501122]/10 transition-colors"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSectorToDelete(sector);
                            }}
                            title="Eliminar área"
                            className="p-1.5 rounded-lg text-[#78686C] hover:text-red-600 hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold border ${
                            isActive
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-stone-100 text-stone-600 border-stone-200'
                          }`}
                        >
                          {isActive ? 'Activa' : 'Pausada'}
                        </span>
                        <span className="px-2 py-0.5 rounded-full font-semibold bg-stone-100 text-stone-700 border border-stone-200">
                          {vertexCount} vértices
                        </span>
                        <span className="px-2 py-0.5 rounded-full font-semibold bg-[#F0E4D8]/60 text-[#501122]">
                          Prioridad {sector.priority ?? 1}
                        </span>
                      </div>

                      {sector.description && (
                        <p className="mt-1.5 text-[10px] text-[#78686C]/90 italic line-clamp-1">
                          &ldquo;{sector.description}&rdquo;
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

      {/* CREATE / EDIT SECTOR MODAL */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg bg-white rounded-3xl p-6 border border-[#501122]/15 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#1F1517] flex items-center gap-2">
              <MapPin className="h-5 w-5 text-[#3F634A]" />
              {isEditing ? 'Editar Área de Dirección' : 'Nombrar Nueva Área en el Mapa'}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-[#1F1517]">
                Nombre de la Ubicación / Sector
              </Label>
              <Input
                value={formData.name}
                onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="ej. Base Aragua, Los Samanes, CC Las Américas"
                data-testid="input-sector-name"
                className="rounded-2xl border-[#501122]/20 h-10 text-sm font-medium"
                autoFocus
              />
              <p className="text-[11px] text-[#78686C]">
                Este nombre exacto se colocará automáticamente a toda consulta que caiga dentro de este polígono (en Gestión, Web y Lubos Chats) sin consultar a Google Maps.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-[#1F1517]">Color en el Mapa</Label>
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

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-[#1F1517]">Prioridad (si se cruzan)</Label>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  value={formData.priority}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, priority: parseInt(e.target.value, 10) || 0 }))
                  }
                  className="rounded-xl h-9 text-xs"
                />
                <p className="text-[10px] text-[#78686C]">A igual prioridad, el área más pequeña gana automáticamente.</p>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-[#1F1517]">Nota interna (Opcional)</Label>
              <Input
                value={formData.description}
                onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="ej. Incluye etapas 1 y 2"
                className="rounded-xl h-9 text-xs"
              />
            </div>

            <div className="flex items-center justify-between bg-stone-50 p-3 rounded-2xl border border-stone-200">
              <div>
                <Label className="text-xs font-bold text-[#1F1517]">Área Activa</Label>
                <p className="text-[10px] text-[#78686C]">Solo las áreas activas responden automáticamente</p>
              </div>
              <Switch
                checked={formData.is_active}
                onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, is_active: checked }))}
              />
            </div>

            {isEditing && formData.id && (
              <div className="flex items-center gap-2 pt-1 flex-wrap">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const s = { ...formData };
                    setDialogOpen(false);
                    startEditingPolygon(s);
                  }}
                  className="h-8 rounded-xl text-xs border-[#501122]/30 text-[#501122] hover:bg-[#501122]/10 flex items-center gap-1.5 font-bold"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  Modificar Vértices
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const s = { ...formData };
                    setDialogOpen(false);
                    startRedrawingSector(s);
                  }}
                  className="h-8 rounded-xl text-xs border-stone-300 text-[#78686C] hover:bg-stone-100 flex items-center gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Redibujar Área
                </Button>
              </div>
            )}
          </div>

          <DialogFooter className="flex items-center justify-between gap-2 pt-2 sm:justify-between">
            {isEditing && formData.id ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  const target = sectors.find((s) => s.id === formData.id) || formData;
                  setDialogOpen(false);
                  setSectorToDelete(target);
                }}
                className="text-red-600 hover:text-red-700 hover:bg-red-50 rounded-2xl text-xs flex items-center gap-1.5 font-semibold"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Eliminar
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
                disabled={saving}
                data-testid="btn-save-sector-form"
                className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-2xl text-xs font-bold px-6 shadow-sm"
              >
                {saving ? 'Guardando...' : isEditing ? 'Guardar Cambios' : 'Crear Área'}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONFIRM DELETE MODAL */}
      <Dialog open={Boolean(sectorToDelete)} onOpenChange={(open) => !open && setSectorToDelete(null)}>
        <DialogContent className="sm:max-w-md bg-white rounded-3xl p-6 border border-red-200 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-red-700 flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-red-600" />
              Eliminar Área de Dirección
            </DialogTitle>
          </DialogHeader>

          <div className="py-3 text-xs sm:text-sm text-[#1F1517] space-y-2">
            <p>
              ¿Estás seguro de eliminar el polígono{' '}
              <strong className="text-[#501122]">&ldquo;{sectorToDelete?.name}&rdquo;</strong>?
            </p>
            <p className="text-xs text-[#78686C]">
              Las futuras consultas dentro de esta área volverán a consultar el nombre en Google Maps.
            </p>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-3">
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
              className="bg-red-600 hover:bg-red-700 text-white rounded-2xl text-xs font-bold px-5 shadow-sm"
            >
              {deleting ? 'Eliminando...' : 'Sí, Eliminar'}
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
