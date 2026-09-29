import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Boxes,
  ScrollText,
  LayoutGrid,
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Trash2,
  Edit2,
  RefreshCw,
  Search,
  Filter,
  CheckCircle2,
  Plus,
  Pencil,
  ChevronUp,
  ChevronDown as ChevronDownIcon,
  History,
  ChefHat,
  Moon,
  Clock,
  Sparkles,
  ShoppingBag,
  Factory,
  Package,
  Cake,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import api, { formatUSD, formatVES } from '@/lib/api';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { notifyLocalChange } from '@/lib/dataSync';
import DailyProductionDialog from '@/components/DailyProductionDialog';
import DailyProductionHistoryDialog from '@/components/DailyProductionHistoryDialog';
import { DEFAULT_FORMULAS } from '@/components/FormulasCalculator';

const CATEGORIES = [
  { id: 'materia_prima', label: 'Materia Prima', color: 'bg-amber-100 text-amber-800' },
  { id: 'empaque', label: 'Empaque & Cajas', color: 'bg-blue-100 text-blue-800' },
  { id: 'utensilio', label: 'Utensilios & Cucharitas', color: 'bg-purple-100 text-purple-800' },
  { id: 'otro', label: 'Otro Insumo', color: 'bg-stone-100 text-stone-800' },
];

const DEDUCTION_TYPES = [
  { id: 'produccion', label: 'Por Producción', icon: Factory, desc: 'Se descuenta al preparar recetas' },
  { id: 'venta', label: 'Por Venta (10 PM)', icon: ShoppingBag, desc: 'Se descuenta al cierre diario de ventas' },
  { id: 'manual', label: 'Manual', icon: Boxes, desc: 'Ajuste manual o por compras' },
];

const FORMULA_INGREDIENTS = [
  'Queso mascarpone',
  'Crema de leche',
  'Yemas',
  'Claras',
  'Huevos',
  'Azúcar',
  'Café',
  'Cacao',
  'Chocolate en gotas',
  'Harina',
  'Maicena',
  'Ron',
  'Vainilla',
  'Leche líquida',
];

const UNITS = ['unidades', 'piezas', 'gr', 'kg', 'ml', 'litros', 'paquetes'];

export default function ProductionManager({
  flavors: propFlavors,
  rate = 1,
  openAddFlavor: propOpenAddFlavor,
  openEditFlavor: propOpenEditFlavor,
  deleteFlavor: propDeleteFlavor,
  openStockDialog: propOpenStockDialog,
  moveFlavor: propMoveFlavor,
  onRefresh,
}) {
  const { user } = useAuth() || {};
  const isAdmin = useMemo(() => {
    if (user?.role === 'admin') return true;
    try {
      const saved = JSON.parse(localStorage.getItem('user') || '{}');
      return saved?.role === 'admin';
    } catch {
      return false;
    }
  }, [user]);

  // Only 2 tabs: 'stock' (Stock de Porciones) and 'inventario' (Inventario de Insumos)
  const [activeTab, setActiveTab] = useState('stock');

  // Internal flavors state if not passed as prop
  const [internalFlavors, setInternalFlavors] = useState([]);
  const flavors = propFlavors || internalFlavors;

  const stockFlavors = useMemo(() => {
    return (flavors || []).filter((f) => !f.stock_unlimited);
  }, [flavors]);

  // Inventory & movements state
  const [inventoryItems, setInventoryItems] = useState([]);
  const [movements, setMovements] = useState([]);
  const [loading, setLoading] = useState(false);

  // Daily Sales Preview for 10 PM close
  const [salesPreview, setSalesPreview] = useState(null);
  const [isClosingSales, setIsClosingSales] = useState(false);

  // Modals
  const [showDailyProdModal, setShowDailyProdModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  // Filters & Search
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryCatFilter, setInventoryCatFilter] = useState('all');
  const [inventoryDeductFilter, setInventoryDeductFilter] = useState('all');

  // Item Create / Edit Modal
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [itemForm, setItemForm] = useState({
    name: '',
    category: 'materia_prima',
    unit: 'kg',
    stock: 0,
    min_stock: 0,
    cost_per_unit: 0,
    notes: '',
    deduction_type: 'produccion', // 'produccion' | 'venta' | 'manual'
    sale_trigger_type: 'per_portion', // 'per_portion' | 'per_order'
    sale_qty_deduct: 1,
    formula_ingredient_name: '',
    conversion_factor: 1,
  });

  // Adjust stock modal
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjustTargetItem, setAdjustTargetItem] = useState(null);
  const [adjustForm, setAdjustForm] = useState({
    type: 'entrada',
    quantity: '',
    reason: '',
  });

  // Load flavors
  const loadFlavors = useCallback(async () => {
    if (propFlavors) return;
    try {
      const res = await api.get('/flavors');
      setInternalFlavors(res.data || []);
    } catch (err) {
      console.error('Error cargando sabores:', err);
    }
  }, [propFlavors]);

  // Load inventory and daily sales preview
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [resItems, resMovements, resPreview] = await Promise.all([
        api.get('/inventory').catch(() => ({ data: [] })),
        api.get('/inventory/movements').catch(() => ({ data: [] })),
        api.get('/api/inventory/daily-sales-preview').catch(() => ({ data: null })),
      ]);
      setInventoryItems(Array.isArray(resItems?.data) ? resItems.data : []);
      setMovements(Array.isArray(resMovements?.data) ? resMovements.data : []);
      if (resPreview?.data) {
        setSalesPreview(resPreview.data);
      }
    } catch (err) {
      console.error('Error cargando datos de inventario:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    loadFlavors();

    const handleInventoryChanged = (e) => {
      if (e?.detail?.self) return;
      loadData();
    };

    const handleFlavorsChanged = (e) => {
      if (e?.detail?.self) return;
      loadFlavors();
    };

    window.addEventListener('lubos:inventory-changed', handleInventoryChanged);
    window.addEventListener('lubos:flavors-changed', handleFlavorsChanged);

    return () => {
      window.removeEventListener('lubos:inventory-changed', handleInventoryChanged);
      window.removeEventListener('lubos:flavors-changed', handleFlavorsChanged);
    };
  }, [loadData, loadFlavors]);

  const handleRefreshAll = () => {
    loadData();
    loadFlavors();
    if (onRefresh) onRefresh();
  };

  // Open item create / edit modal
  const handleOpenItemModal = (item = null) => {
    if (item) {
      setEditingItem(item);
      setItemForm({
        name: item.name,
        category: item.category || 'materia_prima',
        unit: item.unit || 'kg',
        stock: item.stock ?? 0,
        min_stock: item.min_stock ?? 0,
        cost_per_unit: item.cost_per_unit ?? 0,
        notes: item.notes || '',
        deduction_type: item.deduction_type || 'produccion',
        sale_trigger_type: item.sale_trigger_type || 'per_portion',
        sale_qty_deduct: item.sale_qty_deduct ?? 1,
        formula_ingredient_name: item.formula_ingredient_name || '',
        conversion_factor: item.conversion_factor ?? 1,
      });
    } else {
      setEditingItem(null);
      setItemForm({
        name: '',
        category: 'materia_prima',
        unit: 'kg',
        stock: 0,
        min_stock: 0,
        cost_per_unit: 0,
        notes: '',
        deduction_type: 'produccion',
        sale_trigger_type: 'per_portion',
        sale_qty_deduct: 1,
        formula_ingredient_name: '',
        conversion_factor: 1,
      });
    }
    setShowItemModal(true);
  };

  // Save Item
  const handleSaveItem = async (e) => {
    e.preventDefault();
    if (!itemForm.name.trim()) {
      toast.error('El nombre del insumo es obligatorio');
      return;
    }

    try {
      const payload = {
        name: itemForm.name.trim(),
        category: itemForm.category,
        unit: itemForm.unit,
        stock: parseFloat(itemForm.stock) || 0,
        min_stock: parseFloat(itemForm.min_stock) || 0,
        cost_per_unit: parseFloat(itemForm.cost_per_unit) || 0,
        notes: itemForm.notes.trim() || null,
        deduction_type: itemForm.deduction_type,
        sale_trigger_type: itemForm.sale_trigger_type,
        sale_qty_deduct: parseFloat(itemForm.sale_qty_deduct) || 1,
        formula_ingredient_name: itemForm.formula_ingredient_name || null,
        conversion_factor: parseFloat(itemForm.conversion_factor) || 1,
      };

      if (editingItem) {
        await api.put(`/inventory/${editingItem.id}`, payload);
        toast.success(`Insumo "${itemForm.name}" actualizado`);
      } else {
        await api.post('/inventory', payload);
        toast.success(`Insumo "${itemForm.name}" registrado`);
      }

      notifyLocalChange('inventory-changed');
      loadData();
      setShowItemModal(false);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error al guardar el insumo');
    }
  };

  // Delete Item
  const handleDeleteItem = async (id, name) => {
    if (!window.confirm(`¿Estás seguro de eliminar el insumo "${name}"?`)) return;
    try {
      await api.delete(`/inventory/${id}`);
      toast.success(`Insumo "${name}" eliminado`);
      notifyLocalChange('inventory-changed');
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error al eliminar el insumo');
    }
  };

  // Adjust stock
  const handleAdjustStock = async (e) => {
    e.preventDefault();
    if (!adjustTargetItem) return;
    const qty = parseFloat(adjustForm.quantity);
    if (isNaN(qty) || qty <= 0) {
      toast.error('Indica una cantidad válida mayor a 0');
      return;
    }

    try {
      await api.post(`/inventory/${adjustTargetItem.id}/adjust`, {
        type: adjustForm.type,
        quantity: qty,
        reason: adjustForm.reason.trim() || 'Ajuste manual de inventario',
      });

      toast.success(`Stock de "${adjustTargetItem.name}" actualizado`);
      notifyLocalChange('inventory-changed');
      loadData();
      setShowAdjustModal(false);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error al ajustar inventario');
    }
  };

  // Manual Trigger of Daily Sales Close (10:00 PM)
  const handleTriggerDailySalesClose = async () => {
    if (
      !window.confirm(
        '¿Deseas cerrar las ventas del día y descontar ahora todos los insumos de venta (cucharitas, bolsas, etc.)?'
      )
    ) {
      return;
    }

    setIsClosingSales(true);
    try {
      const res = await api.post('/api/inventory/daily-sales-close', {});
      toast.success(
        `Cierre de ventas ejecutado con éxito: ${res.data?.total_portions || 0} porciones procesadas.`
      );
      notifyLocalChange('inventory-changed');
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error al ejecutar el cierre de ventas');
    } finally {
      setIsClosingSales(false);
    }
  };

  // Filtered inventory items
  const filteredInventory = useMemo(() => {
    return inventoryItems.filter((item) => {
      const matchSearch =
        !inventorySearch.trim() ||
        item.name.toLowerCase().includes(inventorySearch.toLowerCase()) ||
        (item.notes && item.notes.toLowerCase().includes(inventorySearch.toLowerCase()));

      const matchCat = inventoryCatFilter === 'all' || item.category === inventoryCatFilter;
      const matchDeduct = inventoryDeductFilter === 'all' || item.deduction_type === inventoryDeductFilter;

      return matchSearch && matchCat && matchDeduct;
    });
  }, [inventoryItems, inventorySearch, inventoryCatFilter, inventoryDeductFilter]);

  const lowStockItems = useMemo(() => {
    return inventoryItems.filter((i) => i.stock <= i.min_stock);
  }, [inventoryItems]);

  return (
    <div className="space-y-6">
      {/* Top Banner & Title */}
      <div className="bg-[#FAF6F0] border border-[#501122]/10 rounded-[2rem] p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-[#501122]/10 text-[#501122]">
                Gestión Operativa
              </span>
              <span className="text-xs text-[#78686C]">• Lubo's Tiramisú</span>
            </div>
            <h2 className="font-heading text-2xl font-bold text-[#501122] mt-1">
              Producción & Inventario de Insumos
            </h2>
            <p className="text-xs text-[#78686C] max-w-2xl">
              Controla las porciones disponibles en stock, la producción diaria en base a fórmulas de queso y el descuento automático de materia prima y desechables.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefreshAll}
              disabled={loading}
              className="border-[#501122]/20 text-[#501122] hover:bg-[#FAF6F0] rounded-full text-xs cursor-pointer h-9 px-3 gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </Button>

            {activeTab === 'inventario' && (
              <Button
                onClick={() => handleOpenItemModal()}
                className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-full text-xs font-semibold shadow-md cursor-pointer h-9 px-4 gap-1.5"
              >
                <Plus className="h-4 w-4" /> Nuevo Insumo
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Tabs Navigation: ONLY 2 TABS (Stock e Inventario) */}
      <div className="flex items-center gap-2 border-b border-[#501122]/10 pb-2">
        <button
          onClick={() => setActiveTab('stock')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-heading text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'stock'
              ? 'bg-[#501122] text-white shadow-sm'
              : 'bg-white text-[#78686C] hover:text-[#501122] hover:bg-[#FAF6F0]'
          }`}
        >
          <LayoutGrid className="h-4 w-4" /> Stock de Porciones
        </button>

        <button
          onClick={() => setActiveTab('inventario')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-heading text-xs font-bold transition-all cursor-pointer relative ${
            activeTab === 'inventario'
              ? 'bg-[#501122] text-white shadow-sm'
              : 'bg-white text-[#78686C] hover:text-[#501122] hover:bg-[#FAF6F0]'
          }`}
        >
          <Boxes className="h-4 w-4" /> Inventario de Insumos
          {lowStockItems.length > 0 && (
            <span className="ml-1.5 px-2 py-0.5 bg-red-500 text-white text-[10px] font-bold rounded-full">
              {lowStockItems.length}
            </span>
          )}
        </button>
      </div>

      {/* ── PESTAÑA 1: STOCK DE PORCIONES ── */}
      {activeTab === 'stock' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          {/* Header Action Bar */}
          <div className="bg-white rounded-2xl border border-[#501122]/10 p-4 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
            <div>
              <h3 className="font-heading text-lg font-bold text-[#501122]">
                Porciones Disponibles por Sabor
              </h3>
              <p className="text-xs text-[#78686C]">
                {stockFlavors.length} sabores con control de stock activo • {flavors.length - stockFlavors.length} por pedido
              </p>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowHistoryModal(true)}
                className="border-[#501122]/20 text-[#501122] hover:bg-[#FAF6F0] rounded-full text-xs h-9 px-3 gap-1.5 cursor-pointer"
              >
                <History className="h-4 w-4 text-[#501122]" /> Historial
              </Button>

              <Button
                onClick={() => setShowDailyProdModal(true)}
                className="bg-amber-400 hover:bg-amber-500 text-[#501122] font-bold rounded-full h-9 px-4 text-xs gap-1.5 shadow-md cursor-pointer ml-auto sm:ml-0"
              >
                <ChefHat className="h-4 w-4 text-[#501122]" /> Producción del Día
              </Button>

              {propOpenAddFlavor && (
                <Button
                  onClick={propOpenAddFlavor}
                  variant="ghost"
                  size="sm"
                  className="text-[#501122] hover:bg-[#FAF6F0] rounded-full text-xs h-9 px-3 cursor-pointer"
                >
                  <Plus className="h-4 w-4 mr-1" /> Sabor
                </Button>
              )}
            </div>
          </div>

          {/* Grid de Sabores y Stock */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {flavors.map((f, idx) => {
              const price = f.price_usd ?? f.price ?? 0;
              const isCacao = (f.name || '').toLowerCase().includes('cacao');
              const bgColor = isCacao ? 'bg-[#7A4027]' : 'bg-[#5B1024]';

              return (
                <div
                  key={f.id}
                  className="bg-white rounded-[2rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] transition-all hover:-translate-y-0.5 flex flex-col justify-between"
                >
                  {/* Fila Superior: Reordenar + Imagen/Avatar + Nombre/Precio + Estado */}
                  <div>
                    <div className="flex items-start gap-3">
                      {/* Reorder handles */}
                      {propMoveFlavor && (
                        <div className="flex flex-col items-center justify-center border border-[#501122]/15 rounded-2xl py-1 px-1 bg-white shadow-2xs shrink-0 self-start">
                          <button
                            type="button"
                            onClick={() => propMoveFlavor(idx, -1)}
                            disabled={idx === 0}
                            className="w-7 h-6 flex items-center justify-center text-[#501122] hover:bg-[#FAF6F0] disabled:opacity-20 cursor-pointer"
                            title="Subir"
                          >
                            <ChevronUp className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => propMoveFlavor(idx, +1)}
                            disabled={idx === flavors.length - 1}
                            className="w-7 h-6 flex items-center justify-center text-[#501122] hover:bg-[#FAF6F0] disabled:opacity-20 cursor-pointer"
                            title="Bajar"
                          >
                            <ChevronDownIcon className="h-4 w-4" />
                          </button>
                        </div>
                      )}

                      {/* Squircle / Imagen del sabor */}
                      <div
                        className={`w-16 h-16 rounded-[1.25rem] overflow-hidden shrink-0 flex items-center justify-center relative shadow-xs ${
                          f.image ? 'bg-[#F3EBE0] border border-[#501122]/10' : bgColor
                        }`}
                      >
                        {f.image ? (
                          <img
                            src={f.image}
                            alt={f.name}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <div className="w-7 h-7 rounded-full border-[3.5px] border-[#FAF6F0] bg-transparent" />
                          </div>
                        )}
                      </div>

                      {/* Nombre y Precio */}
                      <div className="flex-1 min-w-0 pt-0.5">
                        <h4
                          className="font-heading font-bold text-lg text-[#501122] leading-tight truncate"
                          title={f.name}
                        >
                          {f.name}
                        </h4>
                        <div className="mt-1 flex items-baseline gap-1.5">
                          <span className="font-bold text-sm text-[#501122] font-mono">
                            ${price}
                          </span>
                          <span className="text-xs text-[#78686C] font-mono">
                            Bs. {Math.round(price * rate).toLocaleString('es-VE')}
                          </span>
                        </div>
                      </div>

                      {/* Badge Activo / Inactivo */}
                      <div className="shrink-0">
                        <span
                          className={`px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase ${
                            f.available !== false
                              ? 'bg-[#E2EFE7] text-[#2E6B48]'
                              : 'bg-stone-100 text-stone-500'
                          }`}
                        >
                          {f.available !== false ? 'ACTIVO' : 'INACTIVO'}
                        </span>
                      </div>
                    </div>

                    {/* Caja central: STOCK EN VITRINA */}
                    <div className="mt-4 bg-[#FAF6F0] rounded-2xl p-4 border border-[#501122]/5">
                      <p className="text-[10px] font-bold tracking-wider uppercase text-[#78686C]">
                        STOCK EN VITRINA
                      </p>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        {f.stock_unlimited ? (
                          <div className="flex items-center gap-1.5 text-xs text-stone-500 py-1">
                            <span className="w-2 h-2 rounded-full bg-stone-400"></span>
                            Bajo Pedido (Sin stock fijo)
                          </div>
                        ) : (
                          <>
                            <div className="flex items-baseline gap-1.5">
                              <span className="font-heading font-bold text-2xl text-[#501122] font-mono">
                                {f.stock || 0}
                              </span>
                              <span className="text-xs text-[#78686C] font-normal">
                                porciones
                              </span>
                            </div>

                            {propOpenStockDialog && (
                              <button
                                type="button"
                                onClick={() => propOpenStockDialog(f)}
                                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#501122]/15 text-[#501122] text-xs font-bold hover:bg-[#F3EBE0] transition-colors shadow-2xs cursor-pointer"
                              >
                                <History className="h-3.5 w-3.5" />
                                Ajustar Stock
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Fila Inferior: Editar Sabor + Eliminar */}
                  <div className="mt-4 flex items-center gap-2">
                    {propOpenEditFlavor && (
                      <button
                        type="button"
                        onClick={() => propOpenEditFlavor(f)}
                        className="flex-1 py-2.5 px-4 rounded-full border border-[#501122]/15 text-[#501122] text-xs font-semibold hover:bg-[#FAF6F0] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Editar Sabor
                      </button>
                    )}
                    {propDeleteFlavor && (
                      <button
                        type="button"
                        onClick={() => propDeleteFlavor(f.id)}
                        className="w-9 h-9 rounded-full flex items-center justify-center text-red-500 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer shrink-0"
                        title="Eliminar Sabor"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── PESTAÑA 2: INVENTARIO DE INSUMOS ── */}
      {activeTab === 'inventario' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          {/* BANNER CIERRE DIARIO DE VENTAS (10:00 PM) */}
          <div className="bg-gradient-to-r from-[#501122] to-[#3D0C19] text-white rounded-[1.8rem] p-5 shadow-md relative overflow-hidden">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-[#501122] text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                    <Moon className="h-3 w-3" /> Cierre 10:00 PM
                  </span>
                  <span className="text-xs text-amber-200">
                    Descuento Automático de Insumos de Venta
                  </span>
                </div>
                <h3 className="font-heading text-lg font-bold text-white">
                  Descuento Consolidado por Ventas del Día
                </h3>
                <p className="text-xs text-stone-300 max-w-xl">
                  Insumos como cucharitas plásticas, bolsas kraft y servilletas se acumulan durante el día y se descuentan de forma automática a las 10:00 PM (hora Caracas).
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 bg-white/10 p-3 rounded-2xl border border-white/10 shrink-0">
                <div className="text-left pr-3 border-r border-white/10">
                  <p className="text-[10px] uppercase font-bold text-amber-300">Ventas de Hoy</p>
                  <p className="text-sm font-bold text-white">
                    {salesPreview?.total_portions || 0} porciones • {salesPreview?.total_orders || 0} pedidos
                  </p>
                </div>

                {salesPreview?.is_closed ? (
                  <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/20 border border-emerald-400/30 rounded-xl text-emerald-300 text-xs font-bold">
                    <CheckCircle2 className="h-4 w-4" /> Ventas de hoy cerradas
                  </div>
                ) : (
                  <Button
                    onClick={handleTriggerDailySalesClose}
                    disabled={isClosingSales}
                    size="sm"
                    className="bg-amber-400 hover:bg-amber-500 text-[#501122] font-bold rounded-xl text-xs h-8 px-3 gap-1.5 cursor-pointer shadow-sm"
                  >
                    {isClosingSales ? (
                      'Cerrando...'
                    ) : (
                      <>
                        <Clock className="h-3.5 w-3.5" /> Cerrar Ventas y Descontar
                      </>
                    )}
                  </Button>
                )}
              </div>
            </div>

            {/* Projected deductions preview chips */}
            {salesPreview?.projected_deductions?.length > 0 && !salesPreview?.is_closed && (
              <div className="mt-3 pt-3 border-t border-white/10 flex items-center gap-2 flex-wrap text-xs">
                <span className="text-stone-300 text-[11px]">Se descontarán a las 10 PM:</span>
                {salesPreview.projected_deductions.map((p) => (
                  <span
                    key={p.item_id}
                    className="bg-white/15 px-2.5 py-0.5 rounded-lg text-amber-200 text-[11px] font-semibold flex items-center gap-1"
                  >
                    {p.item_name}: <strong>-{p.quantity_to_deduct} {p.unit}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Controls & Search */}
          <div className="flex flex-col lg:flex-row items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-[#501122]/10 shadow-xs">
            <div className="relative w-full lg:w-72">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#78686C]" />
              <Input
                placeholder="Buscar insumo o materia prima..."
                value={inventorySearch}
                onChange={(e) => setInventorySearch(e.target.value)}
                className="pl-9 bg-[#FAF6F0]/50 border-[#501122]/10 text-xs h-9 rounded-xl"
              />
            </div>

            <div className="flex items-center gap-2 w-full lg:w-auto overflow-x-auto">
              <Filter className="h-3.5 w-3.5 text-[#78686C] shrink-0" />
              <span className="text-[11px] font-bold text-[#78686C] uppercase shrink-0">Tipo:</span>
              <button
                onClick={() => setInventoryDeductFilter('all')}
                className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  inventoryDeductFilter === 'all'
                    ? 'bg-[#501122] text-white'
                    : 'bg-[#FAF6F0] text-[#78686C] hover:text-[#501122]'
                }`}
              >
                Todos ({inventoryItems.length})
              </button>
              {DEDUCTION_TYPES.map((dt) => {
                const count = inventoryItems.filter((i) => i.deduction_type === dt.id).length;
                return (
                  <button
                    key={dt.id}
                    onClick={() => setInventoryDeductFilter(dt.id)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      inventoryDeductFilter === dt.id
                        ? 'bg-[#501122] text-white'
                        : 'bg-[#FAF6F0] text-[#78686C] hover:text-[#501122]'
                    }`}
                  >
                    {dt.label} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Table of Insumos */}
          <div className="bg-white rounded-[1.6rem] border border-[#501122]/10 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAF6F0] text-[10px] uppercase tracking-wider font-bold text-[#78686C] border-b border-[#501122]/10">
                    <th className="py-3.5 px-4">Insumo</th>
                    <th className="py-3.5 px-3">Categoría</th>
                    <th className="py-3.5 px-3">Modo de Descuento</th>
                    <th className="py-3.5 px-3 text-right">Stock Actual</th>
                    <th className="py-3.5 px-3 text-right">Mínimo Alerta</th>
                    <th className="py-3.5 px-3">Estado</th>
                    <th className="py-3.5 px-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#501122]/5 text-xs text-[#1F1517]">
                  {filteredInventory.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center py-10 text-[#78686C]">
                        No se encontraron insumos con los filtros seleccionados.
                      </td>
                    </tr>
                  ) : (
                    filteredInventory.map((item) => {
                      const isLow = item.stock <= item.min_stock;
                      const catObj = CATEGORIES.find((c) => c.id === item.category);
                      const deductTypeObj = DEDUCTION_TYPES.find((d) => d.id === item.deduction_type);

                      return (
                        <tr key={item.id} className="hover:bg-[#FAF6F0]/50 transition-colors">
                          <td className="py-3 px-4">
                            <p className="font-bold text-[#501122]">{item.name}</p>
                            {item.notes && <p className="text-[10px] text-[#78686C]">{item.notes}</p>}
                          </td>

                          <td className="py-3 px-3">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                catObj?.color || 'bg-stone-100 text-stone-800'
                              }`}
                            >
                              {catObj?.label || item.category}
                            </span>
                          </td>

                          <td className="py-3 px-3">
                            {item.deduction_type === 'produccion' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold">
                                <Factory className="h-3 w-3 text-amber-700" />
                                Producción (Receta)
                              </span>
                            ) : item.deduction_type === 'venta' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-900 text-[10px] font-bold">
                                <ShoppingBag className="h-3 w-3 text-purple-700" />
                                Venta (10 PM): {item.sale_qty_deduct || 1} x{' '}
                                {item.sale_trigger_type === 'per_order' ? 'pedido' : 'porción'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-stone-100 text-stone-700 text-[10px] font-bold">
                                <Boxes className="h-3 w-3 text-stone-500" />
                                Manual
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3 text-right font-mono font-bold text-[#501122]">
                            {item.stock} <span className="text-[10px] text-[#78686C]">{item.unit}</span>
                          </td>

                          <td className="py-3 px-3 text-right font-mono text-[#78686C]">
                            {item.min_stock} {item.unit}
                          </td>

                          <td className="py-3 px-3">
                            {isLow ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-[10px] font-bold">
                                <AlertTriangle className="h-3 w-3 text-red-600" /> Poco Stock
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                <CheckCircle2 className="h-3 w-3 text-emerald-600" /> Óptimo
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                onClick={() => {
                                  setAdjustTargetItem(item);
                                  setAdjustForm({ type: 'entrada', quantity: '', reason: '' });
                                  setShowAdjustModal(true);
                                }}
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-[11px] rounded-lg border-[#501122]/20 text-[#501122] hover:bg-[#FAF6F0] cursor-pointer"
                              >
                                Ajustar
                              </Button>

                              <button
                                onClick={() => handleOpenItemModal(item)}
                                className="p-1.5 text-[#78686C] hover:text-[#501122] hover:bg-[#FAF6F0] rounded-lg transition-colors cursor-pointer"
                                title="Editar insumo"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>

                              {isAdmin && (
                                <button
                                  onClick={() => handleDeleteItem(item.id, item.name)}
                                  className="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                  title="Eliminar insumo"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Historial de Movimientos de Insumos */}
          <div className="bg-white rounded-[1.6rem] border border-[#501122]/10 p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between border-b border-[#501122]/10 pb-2">
              <h4 className="font-heading text-sm font-bold text-[#501122] flex items-center gap-2">
                <ScrollText className="h-4 w-4 text-amber-600" /> Registro Reciente de Movimientos de Insumos
              </h4>
              <span className="text-[10px] text-[#78686C]">Entradas, salidas de producción y cierres de ventas</span>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {movements.length === 0 ? (
                <p className="text-xs text-[#78686C] text-center py-4">No hay movimientos de insumos registrados aún.</p>
              ) : (
                movements.map((m) => {
                  const isNegative = m.quantity < 0;
                  const itemObj = m.inventory_item;
                  const dateStr = new Date(m.created_at).toLocaleString('es-VE', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <div
                      key={m.id}
                      className="p-2.5 rounded-xl bg-[#FAF6F0]/50 border border-[#501122]/5 flex items-center justify-between text-xs gap-2"
                    >
                      <div className="flex items-center gap-2">
                        {isNegative ? (
                          <ArrowDownCircle className="h-4 w-4 text-red-500 shrink-0" />
                        ) : (
                          <ArrowUpCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                        )}
                        <div>
                          <p className="font-bold text-[#501122]">
                            {itemObj ? itemObj.name : 'Insumo'}:{' '}
                            <span className={isNegative ? 'text-red-600' : 'text-emerald-700'}>
                              {m.quantity > 0 ? `+${m.quantity}` : m.quantity} {itemObj?.unit}
                            </span>
                          </p>
                          <p className="text-[10px] text-[#78686C]">{m.reason}</p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-[10px] text-[#78686C] font-mono">{dateStr}</p>
                        <p className="text-[10px] text-[#501122]">
                          Stock quedó: <strong>{m.new_stock}</strong>
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PRODUCCIÓN DEL DÍA */}
      <DailyProductionDialog
        isOpen={showDailyProdModal}
        onClose={() => setShowDailyProdModal(false)}
        flavors={flavors}
        inventoryItems={inventoryItems}
        formulas={DEFAULT_FORMULAS}
        onSuccess={() => {
          loadData();
          loadFlavors();
          if (onRefresh) onRefresh();
        }}
      />

      {/* MODAL: HISTORIAL DE PRODUCCIÓN & CIERRES */}
      <DailyProductionHistoryDialog
        isOpen={showHistoryModal}
        onClose={() => setShowHistoryModal(false)}
      />

      {/* MODAL: CREAR / EDITAR INSUMO */}
      <Dialog open={showItemModal} onOpenChange={setShowItemModal}>
        <DialogContent className="sm:max-w-lg bg-white border-[#501122]/15 text-[#1F1517] p-6 max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-heading text-lg font-bold text-[#501122] flex items-center gap-2">
              <Boxes className="h-5 w-5 text-amber-600" />
              {editingItem ? 'Editar Insumo' : 'Nuevo Insumo'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveItem} className="space-y-4">
            <div>
              <Label className="text-xs font-semibold text-[#501122]">Nombre del Insumo *</Label>
              <Input
                placeholder="Ej: Cucharitas plásticas, Queso crema, Bolsas kraft"
                value={itemForm.name}
                onChange={(e) => setItemForm((p) => ({ ...p, name: e.target.value }))}
                className="mt-1 bg-[#FAF6F0]/50 border-[#501122]/10 text-xs h-9 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-[#501122]">Categoría</Label>
                <select
                  value={itemForm.category}
                  onChange={(e) => setItemForm((p) => ({ ...p, category: e.target.value }))}
                  className="mt-1 w-full bg-[#FAF6F0]/50 border border-[#501122]/10 text-xs rounded-xl h-9 px-3 text-[#501122]"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label className="text-xs font-semibold text-[#501122]">Unidad de Medida</Label>
                <select
                  value={itemForm.unit}
                  onChange={(e) => setItemForm((p) => ({ ...p, unit: e.target.value }))}
                  className="mt-1 w-full bg-[#FAF6F0]/50 border border-[#501122]/10 text-xs rounded-xl h-9 px-3 text-[#501122]"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* SELECCIÓN MODO DE DESCUENTO */}
            <div className="p-3.5 bg-[#FAF6F0] rounded-2xl border border-[#501122]/10 space-y-2.5">
              <Label className="text-xs font-bold text-[#501122] block">
                ¿Cómo se descuenta este insumo? *
              </Label>
              <div className="grid grid-cols-3 gap-2">
                {DEDUCTION_TYPES.map((dt) => {
                  const Icon = dt.icon;
                  const isSelected = itemForm.deduction_type === dt.id;
                  return (
                    <button
                      key={dt.id}
                      type="button"
                      onClick={() => setItemForm((p) => ({ ...p, deduction_type: dt.id }))}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[#501122] text-white border-[#501122] shadow-xs'
                          : 'bg-white text-[#78686C] border-[#501122]/10 hover:border-[#501122]/30'
                      }`}
                    >
                      <Icon className={`h-4 w-4 mb-1 ${isSelected ? 'text-amber-300' : 'text-[#501122]'}`} />
                      <p className="text-[11px] font-bold leading-tight">{dt.label}</p>
                    </button>
                  );
                })}
              </div>

              {/* Sub-configuración según tipo */}
              {itemForm.deduction_type === 'produccion' && (
                <div className="pt-2 text-xs text-[#78686C] space-y-1">
                  <Label className="text-[11px] font-semibold text-[#501122]">
                    Ingrediente vinculado a fórmula de queso:
                  </Label>
                  <select
                    value={itemForm.formula_ingredient_name}
                    onChange={(e) => setItemForm((p) => ({ ...p, formula_ingredient_name: e.target.value }))}
                    className="w-full bg-white border border-[#501122]/10 text-xs rounded-xl h-8 px-2 text-[#501122]"
                  >
                    <option value="">Autodetectar por nombre</option>
                    {FORMULA_INGREDIENTS.map((fi) => (
                      <option key={fi} value={fi}>
                        {fi}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-amber-800">
                    Se descontará inmediatamente cuando el operador registre la Producción del Día.
                  </p>
                </div>
              )}

              {itemForm.deduction_type === 'venta' && (
                <div className="pt-2 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[10px] font-bold text-[#501122]">Cantidad a descontar</Label>
                      <Input
                        type="number"
                        step="1"
                        min="1"
                        value={itemForm.sale_qty_deduct}
                        onChange={(e) => setItemForm((p) => ({ ...p, sale_qty_deduct: e.target.value }))}
                        className="bg-white border-[#501122]/15 text-xs h-8 rounded-lg font-bold"
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] font-bold text-[#501122]">Frecuencia</Label>
                      <select
                        value={itemForm.sale_trigger_type}
                        onChange={(e) => setItemForm((p) => ({ ...p, sale_trigger_type: e.target.value }))}
                        className="w-full bg-white border border-[#501122]/10 text-xs rounded-lg h-8 px-2 text-[#501122]"
                      >
                        <option value="per_portion">Por cada porción vendida</option>
                        <option value="per_order">Por cada pedido entregado</option>
                      </select>
                    </div>
                  </div>
                  <p className="text-[10px] text-purple-800">
                    Se descontará de forma acumulada todos los días a las 10:00 PM (hora Caracas).
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-[#501122]">Stock Actual</Label>
                <Input
                  type="number"
                  step="any"
                  value={itemForm.stock}
                  onChange={(e) => setItemForm((p) => ({ ...p, stock: e.target.value }))}
                  className="mt-1 bg-[#FAF6F0]/50 border-[#501122]/10 text-xs h-9 rounded-xl font-mono"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-[#501122]">Mínimo Alerta</Label>
                <Input
                  type="number"
                  step="any"
                  value={itemForm.min_stock}
                  onChange={(e) => setItemForm((p) => ({ ...p, min_stock: e.target.value }))}
                  className="mt-1 bg-[#FAF6F0]/50 border-[#501122]/10 text-xs h-9 rounded-xl font-mono"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs font-semibold text-[#501122]">Notas u Observaciones (Opcional)</Label>
              <Input
                placeholder="Ej: Proveedor Lácteos del Centro, presentación de 5kg"
                value={itemForm.notes}
                onChange={(e) => setItemForm((p) => ({ ...p, notes: e.target.value }))}
                className="mt-1 bg-[#FAF6F0]/50 border-[#501122]/10 text-xs h-9 rounded-xl"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowItemModal(false)}
                className="rounded-full text-xs cursor-pointer"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs cursor-pointer"
              >
                {editingItem ? 'Guardar Cambios' : 'Registrar Insumo'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: AJUSTE RÁPIDO DE STOCK */}
      <Dialog open={showAdjustModal} onOpenChange={setShowAdjustModal}>
        <DialogContent className="sm:max-w-md bg-white border-[#501122]/15 text-[#1F1517] p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-lg font-bold text-[#501122]">
              Ajuste de Stock: {adjustTargetItem?.name}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleAdjustStock} className="space-y-4">
            <div className="bg-[#FAF6F0] p-3 rounded-xl border border-[#501122]/10 flex items-center justify-between text-xs">
              <span className="text-[#78686C]">Stock registrado actualmente:</span>
              <span className="font-bold text-[#501122] font-mono text-sm">
                {adjustTargetItem?.stock} {adjustTargetItem?.unit}
              </span>
            </div>

            <div>
              <Label className="text-xs font-semibold text-[#501122]">Tipo de Movimiento</Label>
              <select
                value={adjustForm.type}
                onChange={(e) => setAdjustForm((p) => ({ ...p, type: e.target.value }))}
                className="mt-1 w-full bg-[#FAF6F0]/50 border border-[#501122]/10 text-xs rounded-xl h-9 px-3 text-[#501122]"
              >
                <option value="entrada">Entrada / Compra recibida (+)</option>
                <option value="salida">Salida / Uso manual (-)</option>
                <option value="desperdicio">Desperdicio / Merma (-)</option>
                <option value="ajuste">Ajuste por conteo físico (+/-)</option>
              </select>
            </div>

            <div>
              <Label className="text-xs font-semibold text-[#501122]">
                {adjustForm.type === 'ajuste' ? 'Nuevo Stock Total' : 'Cantidad a mover'} ({adjustTargetItem?.unit})
              </Label>
              <Input
                type="number"
                step="any"
                min="0"
                placeholder="Ej: 5"
                value={adjustForm.quantity}
                onChange={(e) => setAdjustForm((p) => ({ ...p, quantity: e.target.value }))}
                className="mt-1 bg-[#FAF6F0]/50 border-[#501122]/10 text-xs h-9 rounded-xl font-mono"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-[#501122]">Motivo / Justificación</Label>
              <Input
                placeholder="Ej: Compra factura #1042, rotura, conteo de fin de semana"
                value={adjustForm.reason}
                onChange={(e) => setAdjustForm((p) => ({ ...p, reason: e.target.value }))}
                className="mt-1 bg-[#FAF6F0]/50 border-[#501122]/10 text-xs h-9 rounded-xl"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowAdjustModal(false)}
                className="rounded-full text-xs cursor-pointer"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs cursor-pointer"
              >
                Confirmar Ajuste
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
