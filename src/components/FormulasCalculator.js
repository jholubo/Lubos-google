import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Plus,
  Trash2,
  Edit2,
  Copy,
  Check,
  Scale,
  Layers,
  Sparkles,
  Info,
  RotateCcw,
  Globe,
  Tag,
  X,
  RefreshCw,
  ShieldCheck,
  Cloud,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/lib/api';
import { notifyLocalChange } from '@/lib/dataSync';

const STORAGE_KEY = 'lubos_formulas_recipes_v3';

// Master default formulas (from Lubo's spreadsheet, scaled for 1 kg of cheese)
export const DEFAULT_FORMULAS = [
  {
    id: 'crema-mascarpone',
    name: 'Crema de mascarpone',
    flavors: ['Todos'],
    ingredients: [
      { id: '1', name: 'Yemas', amount_per_kg: 14.0, unit: 'uds', is_text: false },
      { id: '2', name: 'Queso mascarpone', amount_per_kg: 1.0, unit: 'kg', is_text: false },
      { id: '3', name: 'Azúcar', amount_per_kg: 215.0, unit: 'gr', is_text: false },
      { id: '4', name: 'Crema de leche', amount_per_kg: 500.0, unit: 'ml', is_text: false },
      { id: '5', name: 'Leche líquida', amount_per_kg: 120.0, unit: 'ml', is_text: false },
    ],
  },
  {
    id: 'soletillas',
    name: 'Soletillas',
    flavors: ['Todos'],
    ingredients: [
      { id: '1', name: 'Huevos', amount_per_kg: 2.0, unit: 'uds', is_text: false },
      { id: '2', name: 'Claras', amount_per_kg: 14.0, unit: 'uds', is_text: false },
      { id: '3', name: 'Azúcar', amount_per_kg: 290.0, unit: 'gr', is_text: false },
      { id: '4', name: 'Vainilla', amount_per_kg: 6.0, unit: 'ml', is_text: false },
      { id: '5', name: 'Azúcar glass', amount_per_kg: 0, unit: 'a medida', is_text: true, text_value: 'a medida' },
      { id: '6', name: 'Harina', amount_per_kg: 200.0, unit: 'gr', is_text: false },
      { id: '7', name: 'Maicena', amount_per_kg: 60.0, unit: 'gr', is_text: false },
      { id: '8', name: 'Crémor tártaro', amount_per_kg: 2.25, unit: 'gr', is_text: false },
    ],
  },
  {
    id: 'almibar-cafe',
    name: 'Almíbar de café',
    flavors: ['Clásico'],
    ingredients: [
      { id: '1', name: 'Café', amount_per_kg: 1120.0, unit: 'ml', is_text: false },
      { id: '2', name: 'Ron', amount_per_kg: 100.0, unit: 'ml', is_text: false },
      { id: '3', name: 'Azúcar', amount_per_kg: 150.0, unit: 'gr', is_text: false },
    ],
  },
  {
    id: 'almibar-chocolate',
    name: 'Almíbar de Chocolate',
    flavors: ['Cacao'],
    ingredients: [
      { id: '1', name: 'Agua', amount_per_kg: 1000.0, unit: 'ml', is_text: false },
      { id: '2', name: 'Cacao', amount_per_kg: 70.0, unit: 'gr', is_text: false },
      { id: '3', name: 'Azúcar', amount_per_kg: 80.0, unit: 'gr', is_text: false },
      { id: '4', name: 'Ron', amount_per_kg: 100.0, unit: 'ml', is_text: false },
      { id: '5', name: 'Sal', amount_per_kg: 0, unit: 'pizca', is_text: true, text_value: 'Pizca' },
    ],
  },
];

const PRESET_KG = [0.5, 1, 1.4, 2, 3, 4, 5, 6.5, 8, 10];
const UNITS_LIST = ['gr', 'kg', 'ml', 'L', 'uds', 'cdta', 'cda', 'a medida', 'pizca'];

// Helper to normalize flavors array from any formula representation
export function getFormulaFlavors(formula) {
  if (!formula) return ['Todos'];
  if (Array.isArray(formula.flavors) && formula.flavors.length > 0) {
    return formula.flavors.map(f => f.trim()).filter(Boolean);
  }
  if (typeof formula.flavor === 'string' && formula.flavor.trim()) {
    const raw = formula.flavor.trim();
    if (raw.toLowerCase() === 'base general' || raw.toLowerCase() === 'todos') {
      return ['Todos'];
    }
    return [raw];
  }
  return ['Todos'];
}

export default function FormulasCalculator() {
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

  // Amount of cheese in kg
  const [cheeseKg, setCheeseKg] = useState(1);
  const [rawInput, setRawInput] = useState('1');

  // Stored formulas (cached from server)
  const [formulas, setFormulas] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      // Check v2 fallback
      const savedV2 = localStorage.getItem('lubos_formulas_recipes_v2');
      if (savedV2) {
        const parsedV2 = JSON.parse(savedV2);
        if (Array.isArray(parsedV2) && parsedV2.length > 0) {
          return parsedV2.map(f => ({
            ...f,
            flavors: getFormulaFlavors(f),
          }));
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_FORMULAS;
  });

  const [syncing, setSyncing] = useState(false);
  const [savingFormula, setSavingFormula] = useState(false);

  // Fetch formulas from the centralized database
  const fetchFormulasFromServer = useCallback(async (silent = false) => {
    try {
      if (!silent) setSyncing(true);
      const res = await api.get('/formulas');
      if (Array.isArray(res.data) && res.data.length > 0) {
        setFormulas(res.data);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(res.data));
        } catch {
          // ignore
        }
      }
    } catch (err) {
      if (!silent) {
        console.error('Error al cargar fórmulas del servidor:', err);
      }
    } finally {
      if (!silent) setSyncing(false);
    }
  }, []);

  // Fetch once on mount, then ONLY update when a real-time signal arrives (zero periodic server polling)
  useEffect(() => {
    fetchFormulasFromServer(false);

    // Listen to real-time signal: when an admin creates/edits/deletes a formula on ANY screen
    const handleFormulasChanged = (e) => {
      // If triggered by self on this exact tab, state was already updated locally
      if (e?.detail?.self) return;
      fetchFormulasFromServer(true);
    };

    window.addEventListener('lubos:formulas-changed', handleFormulasChanged);

    return () => {
      window.removeEventListener('lubos:formulas-changed', handleFormulasChanged);
    };
  }, [fetchFormulasFromServer]);

  // Collect all known specific flavors across all formulas + defaults
  const allKnownFlavors = useMemo(() => {
    const set = new Set(['Clásico', 'Cacao']);
    formulas.forEach(f => {
      const fls = getFormulaFlavors(f);
      fls.forEach(flavorName => {
        if (flavorName && flavorName.toLowerCase() !== 'todos') {
          set.add(flavorName);
        }
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [formulas]);

  // Flavor tabs list for the left panel: "Todos" first, followed by all specific flavors
  const flavorTabs = useMemo(() => {
    return ['Todos', ...allKnownFlavors];
  }, [allKnownFlavors]);

  // Selected flavor tab (default to 'Todos' or 'Clásico')
  const [selectedFlavor, setSelectedFlavor] = useState('Todos');

  // Ensure selectedFlavor is valid
  useEffect(() => {
    if (flavorTabs.length > 0 && !flavorTabs.includes(selectedFlavor)) {
      setSelectedFlavor('Todos');
    }
  }, [flavorTabs, selectedFlavor]);

  // Elements matching the selected flavor tab
  // If 'Todos' is selected: shows all elements.
  // If a specific flavor is selected (e.g. 'Clásico'): shows elements with 'Todos' OR elements that include 'Clásico'.
  const elementsForFlavor = useMemo(() => {
    if (selectedFlavor === 'Todos') {
      return formulas;
    }
    const target = selectedFlavor.trim().toLowerCase();
    return formulas.filter(f => {
      const fls = getFormulaFlavors(f);
      return fls.some(fl => {
        const lower = fl.trim().toLowerCase();
        return lower === 'todos' || lower === target;
      });
    });
  }, [formulas, selectedFlavor]);

  // Selected active element ID (viewing 1 element at a time)
  const [selectedElementId, setSelectedElementId] = useState(() => {
    return DEFAULT_FORMULAS[0]?.id || '';
  });

  // When flavor or elements list changes, keep or select an active element
  useEffect(() => {
    if (elementsForFlavor.length > 0) {
      const exists = elementsForFlavor.some(e => e.id === selectedElementId);
      if (!exists) {
        setSelectedElementId(elementsForFlavor[0].id);
      }
    } else {
      setSelectedElementId('');
    }
  }, [elementsForFlavor, selectedElementId]);

  // Active element object
  const activeElement = useMemo(() => {
    return formulas.find(f => f.id === selectedElementId) || elementsForFlavor[0] || null;
  }, [formulas, selectedElementId, elementsForFlavor]);

  // Save to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(formulas));
    } catch {
      // ignore
    }
  }, [formulas]);

  // Handling cheese weight input
  const handleInputChange = (val) => {
    setRawInput(val);
    const sanitized = val.replace(',', '.');
    const num = parseFloat(sanitized);
    if (!isNaN(num) && num > 0) {
      setCheeseKg(num);
    }
  };

  const handleSetPresetKg = (kg) => {
    setCheeseKg(kg);
    setRawInput(String(kg).replace('.', ','));
  };

  const handleStepKg = (delta) => {
    const next = Math.max(0.1, Math.round((cheeseKg + delta) * 10) / 10);
    setCheeseKg(next);
    setRawInput(String(next).replace('.', ','));
  };

  // Format ingredient scaled amount
  const formatScaledAmount = useCallback((ingredient, kg) => {
    if (ingredient.is_text) {
      return ingredient.text_value || ingredient.unit || 'A medida';
    }
    const base = Number(ingredient.amount_per_kg) || 0;
    const total = base * kg;

    let formattedNum = '';
    if (Number.isInteger(total)) {
      formattedNum = total.toLocaleString('es-VE');
    } else {
      formattedNum = Number(total.toFixed(2)).toLocaleString('es-VE', { maximumFractionDigits: 2 });
    }

    let unitLabel = ingredient.unit || '';
    let extraConversion = '';

    if (ingredient.unit === 'gr' && total >= 1000) {
      const inKg = (total / 1000).toLocaleString('es-VE', { maximumFractionDigits: 3 });
      extraConversion = ` (${inKg} kg)`;
    } else if (ingredient.unit === 'ml' && total >= 1000) {
      const inL = (total / 1000).toLocaleString('es-VE', { maximumFractionDigits: 3 });
      extraConversion = ` (${inL} L)`;
    }

    return `${formattedNum} ${unitLabel}${extraConversion}`;
  }, []);

  // Copy active element recipe to clipboard
  const [copied, setCopied] = useState(false);
  const handleCopyRecipe = () => {
    if (!activeElement) return;
    const activeFlavors = getFormulaFlavors(activeElement);
    const flavorText = activeFlavors.includes('Todos') ? 'Todos los sabores' : activeFlavors.join(', ');

    let text = `📋 *${activeElement.name.toUpperCase()}*\n`;
    text += `🍨 *Sabor(es):* ${flavorText}\n`;
    text += `🧀 *Cantidad de queso:* ${cheeseKg} kg\n`;
    text += `━━━━━━━━━━━━━━━━━━━━━\n`;
    activeElement.ingredients.forEach(ing => {
      text += `• ${ing.name}: ${formatScaledAmount(ing, cheeseKg)}\n`;
    });
    navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success('Receta copiada al portapapeles');
    setTimeout(() => setCopied(false), 2000);
  };

  // ── MODAL CREATE / EDIT STATE ──
  const [modalOpen, setModalOpen] = useState(false);
  const [editingFormula, setEditingFormula] = useState(null);
  const [formName, setFormName] = useState('');
  const [isAllFlavors, setIsAllFlavors] = useState(true);
  const [formSelectedFlavors, setFormSelectedFlavors] = useState([]);
  const [newFlavorInput, setNewFlavorInput] = useState('');
  const [formIngredients, setFormIngredients] = useState([
    { id: '1', name: '', amount_per_kg: '', unit: 'gr', is_text: false, text_value: '' },
  ]);

  const handleOpenModal = (formula = null) => {
    if (!isAdmin) {
      toast.error('Solo los administradores pueden crear o editar elementos');
      return;
    }
    if (formula) {
      setEditingFormula(formula);
      setFormName(formula.name);
      const fls = getFormulaFlavors(formula);
      if (fls.includes('Todos')) {
        setIsAllFlavors(true);
        setFormSelectedFlavors([]);
      } else {
        setIsAllFlavors(false);
        setFormSelectedFlavors(fls);
      }
      setFormIngredients(formula.ingredients.map(i => ({ ...i })));
    } else {
      setEditingFormula(null);
      setFormName('');
      if (selectedFlavor === 'Todos') {
        setIsAllFlavors(true);
        setFormSelectedFlavors([]);
      } else {
        setIsAllFlavors(false);
        setFormSelectedFlavors([selectedFlavor]);
      }
      setFormIngredients([
        { id: `ing_${Date.now()}_1`, name: '', amount_per_kg: '', unit: 'gr', is_text: false, text_value: '' },
        { id: `ing_${Date.now()}_2`, name: '', amount_per_kg: '', unit: 'ml', is_text: false, text_value: '' },
      ]);
    }
    setNewFlavorInput('');
    setModalOpen(true);
  };

  const handleToggleFlavorChip = (flavorName) => {
    setFormSelectedFlavors(prev => {
      if (prev.includes(flavorName)) {
        const next = prev.filter(f => f !== flavorName);
        return next;
      } else {
        return [...prev, flavorName];
      }
    });
  };

  const handleAddNewFlavor = (e) => {
    e?.preventDefault();
    const trimmed = newFlavorInput.trim();
    if (!trimmed) return;
    if (trimmed.toLowerCase() === 'todos') {
      setIsAllFlavors(true);
      setFormSelectedFlavors([]);
      setNewFlavorInput('');
      return;
    }
    if (!formSelectedFlavors.includes(trimmed)) {
      setFormSelectedFlavors(prev => [...prev, trimmed]);
    }
    setNewFlavorInput('');
  };

  const handleAddIngredientRow = () => {
    setFormIngredients(prev => [
      ...prev,
      { id: `ing_${Date.now()}_${Math.random()}`, name: '', amount_per_kg: '', unit: 'gr', is_text: false, text_value: '' },
    ]);
  };

  const handleRemoveIngredientRow = (index) => {
    setFormIngredients(prev => prev.filter((_, idx) => idx !== index));
  };

  const handleUpdateIngredientRow = (index, field, value) => {
    setFormIngredients(prev => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      if (field === 'unit' && (value === 'a medida' || value === 'pizca')) {
        next[index].is_text = true;
        next[index].text_value = value === 'pizca' ? 'Pizca' : 'A medida';
      } else if (field === 'unit') {
        next[index].is_text = false;
      }
      return next;
    });
  };

  const handleSaveFormula = async () => {
    if (!isAdmin) {
      toast.error('Solo los administradores pueden crear o editar elementos');
      return;
    }

    if (!formName.trim()) {
      toast.error('Ingresa el nombre del elemento');
      return;
    }

    let finalFlavors = [];
    if (isAllFlavors) {
      finalFlavors = ['Todos'];
    } else {
      finalFlavors = formSelectedFlavors.filter(f => f.trim() !== '');
      if (finalFlavors.length === 0) {
        toast.error('Selecciona al menos un sabor o activa la opción "Todos los sabores"');
        return;
      }
    }

    const cleanIngredients = formIngredients
      .filter(i => i.name.trim() !== '')
      .map(i => ({
        id: i.id || `ing_${Date.now()}_${Math.random()}`,
        name: i.name.trim(),
        amount_per_kg: i.is_text ? 0 : parseFloat(String(i.amount_per_kg).replace(',', '.')) || 0,
        unit: i.unit || 'gr',
        is_text: !!i.is_text,
        text_value: i.text_value || i.unit,
      }));

    if (cleanIngredients.length === 0) {
      toast.error('Agrega al menos un ingrediente');
      return;
    }

    try {
      setSavingFormula(true);
      if (editingFormula) {
        const payload = {
          name: formName.trim(),
          flavors: finalFlavors,
          ingredients: cleanIngredients,
        };
        const res = await api.put(`/formulas/${editingFormula.id}`, payload);
        const updated = res.data;
        setFormulas(prev =>
          prev.map(f => (f.id === editingFormula.id ? updated : f))
        );
        try {
          const next = formulas.map(f => (f.id === editingFormula.id ? updated : f));
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {}
        notifyLocalChange('formulas_changed', { self: true, action: 'update', id: editingFormula.id });
        toast.success('Elemento actualizado y sincronizado en todos los dispositivos');
      } else {
        const payload = {
          id: `formula_${Date.now()}`,
          name: formName.trim(),
          flavors: finalFlavors,
          ingredients: cleanIngredients,
          sort_order: formulas.length + 1,
        };
        const res = await api.post('/formulas', payload);
        const created = res.data;
        setFormulas(prev => [...prev, created]);
        setSelectedElementId(created.id);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify([...formulas, created]));
        } catch {}
        notifyLocalChange('formulas_changed', { self: true, action: 'create', id: created.id });
        toast.success('Nuevo elemento creado y sincronizado en todos los dispositivos');
      }
      setModalOpen(false);
    } catch (err) {
      console.error('Error al guardar fórmula en el servidor:', err);
      toast.error(err.response?.data?.detail || 'Error al guardar elemento en el servidor');
    } finally {
      setSavingFormula(false);
    }
  };

  const handleDeleteFormula = async (id) => {
    if (!isAdmin) {
      toast.error('Solo los administradores pueden eliminar elementos');
      return;
    }
    if (window.confirm('¿Seguro que deseas eliminar este elemento de las fórmulas? Se actualizará en todos los dispositivos.')) {
      try {
        await api.delete(`/formulas/${id}`);
        setFormulas(prev => prev.filter(f => f.id !== id));
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(formulas.filter(f => f.id !== id)));
        } catch {}
        notifyLocalChange('formulas_changed', { self: true, action: 'delete', id });
        toast.success('Elemento eliminado en todos los dispositivos');
      } catch (err) {
        console.error('Error al eliminar elemento:', err);
        toast.error(err.response?.data?.detail || 'Error al eliminar elemento en el servidor');
      }
    }
  };

  const handleResetDefaults = async () => {
    if (!isAdmin) {
      toast.error('Solo los administradores pueden restaurar las recetas');
      return;
    }
    if (window.confirm('¿Deseas restaurar las recetas predeterminadas del recetario en todos los dispositivos?')) {
      try {
        setSyncing(true);
        const res = await api.post('/formulas/reset-defaults');
        if (Array.isArray(res.data)) {
          setFormulas(res.data);
          setSelectedFlavor('Todos');
          setSelectedElementId(res.data[0]?.id || 'crema-mascarpone');
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(res.data));
          } catch {}
          notifyLocalChange('formulas_changed', { self: true, action: 'reset' });
          toast.success('Recetas originales restauradas y sincronizadas');
        }
      } catch (err) {
        console.error('Error al restaurar recetas:', err);
        toast.error(err.response?.data?.detail || 'Error al restaurar recetas');
      } finally {
        setSyncing(false);
      }
    }
  };

  const handlePushLocalToServer = async () => {
    if (!isAdmin) return;
    if (window.confirm('¿Deseas enviar las recetas actuales de esta pantalla al servidor para que todos los demás dispositivos las tengan sincronizadas?')) {
      try {
        setSyncing(true);
        const res = await api.post('/formulas/bulk-sync', { formulas });
        if (Array.isArray(res.data)) {
          setFormulas(res.data);
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(res.data));
          } catch {}
          notifyLocalChange('formulas_changed', { self: true, action: 'bulk_sync' });
          toast.success('¡Recetas sincronizadas exitosamente en el servidor para todos los dispositivos!');
        }
      } catch (err) {
        toast.error(err.response?.data?.detail || 'Error al sincronizar recetas');
      } finally {
        setSyncing(false);
      }
    }
  };

  return (
    <div className="space-y-6" data-testid="formulas-calculator-panel">
      {/* Top Banner */}
      <div className="bg-[#501122] text-white rounded-3xl p-6 shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-amber-300 text-xs font-semibold uppercase tracking-wider">
              <Scale className="h-3.5 w-3.5" />
              Cálculo Matemático Instantáneo
            </div>
            {isAdmin ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-bold border border-emerald-400/30">
                <ShieldCheck className="h-3.5 w-3.5" /> Perfil Administrador
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-amber-200 text-[11px] font-medium border border-white/20">
                Solo Lectura y Cálculo
              </span>
            )}
            {syncing && (
              <span className="inline-flex items-center gap-1 text-[11px] text-white/70 animate-pulse">
                <RefreshCw className="h-3 w-3 animate-spin" /> Sincronizando...
              </span>
            )}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#FBF7F0]">
            Fórmulas y Recetario de Producción
          </h1>
          <p className="text-xs text-white/80 max-w-xl">
            Calcula la cantidad exacta de ingredientes para cada elemento según los kilos de queso a preparar.
            {!isAdmin && ' (La creación y edición de recetas está reservada para administradores).'}
          </p>
        </div>

        {isAdmin ? (
          <div className="flex items-center gap-2 shrink-0">
            <Button
              onClick={() => handleOpenModal()}
              className="bg-amber-400 hover:bg-amber-500 text-[#501122] font-bold rounded-2xl h-11 px-4 shadow-md flex items-center gap-2 shrink-0 cursor-pointer"
              data-testid="add-formula-btn"
            >
              <Plus className="h-4 w-4 stroke-[3]" />
              Crear Nuevo Elemento
            </Button>
          </div>
        ) : null}
      </div>

      {/* TWO-COLUMN LAYOUT: LEFT PANEL (CONTROLS & TABS) / RIGHT PANEL (RECIPE LIST) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* ── LEFT PANEL (5 COLS) ── */}
        <div className="lg:col-span-5 space-y-5 bg-white p-5 sm:p-6 rounded-3xl border border-[#501122]/10 shadow-sm">
          
          {/* 1. KILOS DE QUESO INPUT & STEPPERS */}
          <div className="space-y-3">
            <Label className="text-xs font-bold text-[#501122] uppercase tracking-wider flex items-center gap-1.5">
              <Scale className="h-4 w-4" /> Kilos de Queso por Hacer
            </Label>

            <div className="flex items-center gap-2 bg-[#FBF7F0] p-2 rounded-2xl border border-[#501122]/15 shadow-inner">
              <Button
                type="button"
                onClick={() => handleStepKg(-0.5)}
                className="h-12 w-12 rounded-xl bg-[#501122] hover:bg-[#3D0C19] text-white text-lg font-bold shrink-0 shadow-sm cursor-pointer"
                data-testid="step-down-kg"
              >
                -
              </Button>

              <div className="flex-1 text-center px-1">
                <div className="flex items-baseline justify-center gap-1">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={rawInput}
                    onChange={(e) => handleInputChange(e.target.value)}
                    className="w-24 text-center text-3xl font-extrabold text-[#501122] bg-transparent border-b-2 border-[#501122]/30 focus:border-[#501122] outline-none"
                    placeholder="1"
                    data-testid="cheese-kg-input"
                  />
                  <span className="text-base font-bold text-[#501122]/70 uppercase">kg</span>
                </div>
                <span className="text-[10px] text-[#78686C] font-medium">Queso mascarpone</span>
              </div>

              <Button
                type="button"
                onClick={() => handleStepKg(0.5)}
                className="h-12 w-12 rounded-xl bg-[#501122] hover:bg-[#3D0C19] text-white text-lg font-bold shrink-0 shadow-sm cursor-pointer"
                data-testid="step-up-kg"
              >
                +
              </Button>
            </div>

            {/* Quick Presets */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {PRESET_KG.map(kg => (
                <button
                  key={kg}
                  type="button"
                  onClick={() => handleSetPresetKg(kg)}
                  className={`px-2.5 py-1 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    cheeseKg === kg
                      ? 'bg-[#501122] text-white shadow-xs'
                      : 'bg-[#F3EBE0] hover:bg-[#EADBCC] text-[#501122]'
                  }`}
                  data-testid={`preset-kg-${kg}`}
                >
                  {kg} kg
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-[#501122]/10" />

          {/* 2. SELECTOR DE SABOR (PESTAÑAS CON 'TODOS' Y SABORES INDIVIDUALES) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold text-[#501122] uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-amber-600" /> Sabor
              </Label>
              <span className="text-[10px] text-[#78686C]">
                Filtrar elementos
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {flavorTabs.map(flavorName => {
                const isActive = selectedFlavor.toLowerCase() === flavorName.toLowerCase();
                
                // Count matching elements
                const count = formulas.filter(f => {
                  if (flavorName === 'Todos') return true;
                  const fls = getFormulaFlavors(f);
                  return fls.some(fl => fl.toLowerCase() === 'todos' || fl.toLowerCase() === flavorName.toLowerCase());
                }).length;

                const isAll = flavorName.toLowerCase() === 'todos';

                return (
                  <button
                    key={flavorName}
                    type="button"
                    onClick={() => setSelectedFlavor(flavorName)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                      isActive
                        ? 'bg-[#501122] text-white shadow-sm'
                        : 'bg-[#FAF5EE] hover:bg-[#F3EBE0] text-[#501122] border border-[#501122]/10'
                    }`}
                    data-testid={`flavor-tab-${flavorName}`}
                  >
                    {isAll ? <Globe className="h-3.5 w-3.5" /> : null}
                    <span>{flavorName}</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${isActive ? 'bg-white/20 text-white' : 'bg-[#501122]/10 text-[#501122]'}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[#501122]/10" />

          {/* 3. ELEMENTOS DE ESTE SABOR (BOTONES / PESTAÑAS PARA VER DE A 1) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold text-[#501122] uppercase tracking-wider flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-amber-600" /> Elementos ({selectedFlavor})
              </Label>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => handleOpenModal()}
                  className="text-[11px] font-bold text-[#501122] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="h-3 w-3" /> Agregar
                </button>
              )}
            </div>
            <p className="text-[11px] text-[#78686C]">
              Toca un elemento para activar su receta en la pantalla:
            </p>

            <div className="space-y-2">
              {elementsForFlavor.map((el) => {
                const isActive = activeElement?.id === el.id;
                const fls = getFormulaFlavors(el);
                const isUniversal = fls.includes('Todos');

                return (
                  <button
                    key={el.id}
                    type="button"
                    onClick={() => setSelectedElementId(el.id)}
                    className={`w-full text-left p-3 rounded-2xl transition-all cursor-pointer flex items-center justify-between gap-2.5 border ${
                      isActive
                        ? 'bg-[#501122] text-white border-[#501122] shadow-sm'
                        : 'bg-[#FAF5EE] hover:bg-[#F3EBE0] text-[#501122] border-[#501122]/10'
                    }`}
                    data-testid={`element-tab-${el.id}`}
                  >
                    <div className="min-w-0 flex-1 flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold truncate">{el.name}</span>

                      {/* Tag placed side-by-side with name, wraps only if needed */}
                      {isUniversal ? (
                        <span className={`text-[9px] px-2 py-0.5 rounded-md font-bold flex items-center gap-0.5 shrink-0 ${
                          isActive ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-900 border border-amber-200/60'
                        }`}>
                          <Globe className="h-2.5 w-2.5" /> Todos
                        </span>
                      ) : (
                        fls.map(f => (
                          <span
                            key={f}
                            className={`text-[9px] px-2 py-0.5 rounded-md font-bold shrink-0 ${
                              isActive ? 'bg-white/20 text-white' : 'bg-[#501122]/10 text-[#501122]'
                            }`}
                          >
                            {f}
                          </span>
                        ))
                      )}
                    </div>

                    <span className={`text-[10px] shrink-0 font-mono px-2 py-0.5 rounded-lg ${isActive ? 'bg-white/20 text-white' : 'bg-white/80 text-[#78686C]'}`}>
                      {el.ingredients.length} ing.
                    </span>
                  </button>
                );
              })}

              {elementsForFlavor.length === 0 && (
                <div className="text-center py-6 bg-[#FAF5EE] rounded-2xl border border-dashed border-[#501122]/20 p-4 space-y-2">
                  <p className="text-xs text-[#78686C]">No hay elementos asociados al sabor "{selectedFlavor}".</p>
                  {isAdmin && (
                    <Button
                      size="sm"
                      onClick={() => handleOpenModal()}
                      className="bg-[#501122] text-white text-xs rounded-xl h-8 px-3 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" /> Crear elemento aquí
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>

        </div>

        {/* ── RIGHT PANEL (7 COLS): RECIPE LIST DISPLAY (UNBOXED / OPEN LAYOUT) ── */}
        <div className="lg:col-span-7 space-y-4">
          {activeElement ? (
            <div className="space-y-6 pt-1" data-testid="active-formula-card">
              
              {/* Header of Active Recipe */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#501122]/15">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-2xl font-bold text-[#501122]">
                      {activeElement.name}
                    </h2>
                    
                    {/* Flavor chips placed side-by-side with title */}
                    {getFormulaFlavors(activeElement).includes('Todos') ? (
                      <span className="text-xs font-bold px-3 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-200 flex items-center gap-1">
                        <Globe className="h-3 w-3 text-amber-700" /> Todos los sabores
                      </span>
                    ) : (
                      getFormulaFlavors(activeElement).map(f => (
                        <span key={f} className="text-xs font-bold px-3 py-1 rounded-full bg-[#501122]/10 text-[#501122] border border-[#501122]/15">
                          {f}
                        </span>
                      ))
                    )}
                  </div>

                  <p className="text-xs text-[#78686C]">
                    Calculado para <strong className="text-[#501122] font-extrabold">{cheeseKg} kg de queso</strong>
                  </p>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleCopyRecipe}
                    className="h-9 px-3 rounded-xl border-[#501122]/20 text-[#501122] hover:bg-[#F3EBE0] bg-white text-xs font-semibold gap-1.5 cursor-pointer shadow-2xs"
                    title="Copiar lista de ingredientes"
                    data-testid="copy-active-recipe-btn"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copiado' : 'Copiar'}</span>
                  </Button>

                  {isAdmin && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleOpenModal(activeElement)}
                        className="h-9 px-3 rounded-xl border-[#501122]/20 text-[#501122] hover:bg-[#F3EBE0] bg-white text-xs font-semibold gap-1.5 cursor-pointer shadow-2xs"
                        title="Editar receta (Solo administradores)"
                        data-testid="edit-active-formula-btn"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                        <span>Editar</span>
                      </Button>

                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDeleteFormula(activeElement.id)}
                        className="h-9 w-9 p-0 rounded-xl text-red-500 hover:bg-red-50 cursor-pointer"
                        title="Eliminar elemento (Solo administradores)"
                        data-testid="delete-active-formula-btn"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {/* LISTA LIMPIA DE INGREDIENTES */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#78686C] px-3 pb-1">
                  <span>Ingrediente</span>
                  <div className="flex items-center gap-6 text-right">
                    <span className="hidden sm:inline text-[#78686C]/70">Base (1 kg)</span>
                    <span className="text-[#501122] min-w-[90px]">Para {cheeseKg} kg</span>
                  </div>
                </div>

                <div className="divide-y divide-[#501122]/10 bg-white rounded-2xl border border-[#501122]/10 shadow-2xs overflow-hidden">
                  {activeElement.ingredients.map((ing, idx) => (
                    <div
                      key={ing.id || idx}
                      className="p-3.5 sm:px-4 flex items-center justify-between gap-4 hover:bg-[#FAF6F0] transition-colors"
                      data-testid={`recipe-row-${idx}`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-[#1F1517] truncate">
                          {ing.name}
                        </p>
                      </div>

                      <div className="flex items-center gap-6 text-right shrink-0">
                        <span className="hidden sm:inline text-xs text-[#78686C] font-mono">
                          {ing.is_text ? ing.text_value : `${ing.amount_per_kg} ${ing.unit}`}
                        </span>

                        <span className="text-sm sm:text-base font-extrabold text-[#501122] font-mono min-w-[90px]">
                          {formatScaledAmount(ing, cheeseKg)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

            </div>
          ) : (
            <div className="p-12 text-center space-y-3">
              <p className="text-sm font-semibold text-[#78686C]">
                Selecciona un elemento en el panel de la izquierda para ver su receta.
              </p>
              {isAdmin && (
                <Button
                  onClick={() => handleOpenModal()}
                  className="bg-[#501122] text-white rounded-2xl font-bold text-xs h-10 px-4 cursor-pointer"
                >
                  <Plus className="h-4 w-4 mr-1" /> Crear Elemento
                </Button>
              )}
            </div>
          )}

          {/* Quick Footer Options */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#78686C] px-2 pt-2">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1 font-medium">
                <Cloud className="h-3.5 w-3.5 text-emerald-600" /> Sincronizado en la nube
              </span>
              {isAdmin && (
                <button
                  type="button"
                  onClick={handlePushLocalToServer}
                  disabled={syncing}
                  className="text-xs text-[#501122] font-bold hover:underline flex items-center gap-1 cursor-pointer"
                  title="Sincronizar cambios locales al servidor"
                >
                  <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} /> Sincronizar con servidor
                </button>
              )}
            </div>
            {isAdmin && (
              <button
                onClick={handleResetDefaults}
                className="text-[#78686C] hover:text-red-700 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" /> Restaurar recetas originales
              </button>
            )}
          </div>
        </div>

      </div>

      {/* ── MODAL: CREATE / EDIT FORMULA ── */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl p-6 bg-white">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#501122] flex items-center gap-2">
              <Layers className="h-5 w-5 text-amber-600" />
              {editingFormula ? 'Editar Elemento y Receta' : 'Nuevo Elemento y Receta'}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-5 pt-2">
            
            {/* Nombre del Elemento */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-[#501122] uppercase tracking-wider">
                Nombre del Elemento *
              </Label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="ej: Crema de mascarpone, Soletillas, Almíbar de café, Ganache..."
                className="h-11 rounded-xl bg-[#F3EBE0] border-[#501122]/20 text-xs font-semibold"
                data-testid="formula-name-input"
              />
            </div>

            {/* SELECCIÓN DE SABOR: "TODOS" O MÚLTIPLES SABORES */}
            <div className="space-y-3 bg-[#FAF5EE] p-4 rounded-2xl border border-[#501122]/10">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-[#501122] uppercase tracking-wider flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5 text-amber-600" /> ¿A qué sabores pertenece este elemento? *
                </Label>
              </div>

              {/* Botón rápido: "Todos los sabores" */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAllFlavors(true);
                  }}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                    isAllFlavors
                      ? 'bg-[#501122] text-white border-[#501122] shadow-sm'
                      : 'bg-white text-[#501122] border-[#501122]/15 hover:bg-[#F3EBE0]'
                  }`}
                  data-testid="toggle-all-flavors-btn"
                >
                  <div className={`p-2 rounded-xl ${isAllFlavors ? 'bg-white/20 text-white' : 'bg-[#501122]/10 text-[#501122]'}`}>
                    <Globe className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold">Todos los Sabores</p>
                    <p className={`text-[10px] ${isAllFlavors ? 'text-white/80' : 'text-[#78686C]'}`}>
                      Aparece en todos los tiramisus (ej: Base crema, Soletillas)
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsAllFlavors(false);
                    if (formSelectedFlavors.length === 0) {
                      setFormSelectedFlavors(['Clásico']);
                    }
                  }}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                    !isAllFlavors
                      ? 'bg-[#501122] text-white border-[#501122] shadow-sm'
                      : 'bg-white text-[#501122] border-[#501122]/15 hover:bg-[#F3EBE0]'
                  }`}
                  data-testid="toggle-specific-flavors-btn"
                >
                  <div className={`p-2 rounded-xl ${!isAllFlavors ? 'bg-white/20 text-white' : 'bg-[#501122]/10 text-[#501122]'}`}>
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold">Sabores Específicos</p>
                    <p className={`text-[10px] ${!isAllFlavors ? 'text-white/80' : 'text-[#78686C]'}`}>
                      Elegir uno o varios sabores
                    </p>
                  </div>
                </button>
              </div>

              {/* Si NO es "Todos", mostrar selector de múltiples sabores y creación de nuevo sabor */}
              {!isAllFlavors && (
                <div className="space-y-2.5 pt-2 border-t border-[#501122]/10 animate-in fade-in duration-150">
                  <p className="text-[11px] text-[#78686C]">
                    Marca los sabores donde se usa este elemento:
                  </p>

                  {/* Known flavors chips (toggleable) */}
                  <div className="flex flex-wrap gap-1.5">
                    {allKnownFlavors.map(flavorName => {
                      const isSelected = formSelectedFlavors.includes(flavorName);
                      return (
                        <button
                          key={flavorName}
                          type="button"
                          onClick={() => handleToggleFlavorChip(flavorName)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border ${
                            isSelected
                              ? 'bg-[#501122] text-white border-[#501122] shadow-xs'
                              : 'bg-white text-[#501122] border-[#501122]/15 hover:bg-[#F3EBE0]'
                          }`}
                          data-testid={`modal-flavor-chip-${flavorName}`}
                        >
                          {isSelected ? <Check className="h-3 w-3" /> : null}
                          <span>{flavorName}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Input to add a new flavor name directly */}
                  <div className="flex gap-2 pt-1">
                    <Input
                      value={newFlavorInput}
                      onChange={(e) => setNewFlavorInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddNewFlavor();
                        }
                      }}
                      placeholder="Escribir otro sabor (ej: Nutella, Pistacho...)"
                      className="h-10 rounded-xl bg-white border-[#501122]/20 text-xs font-semibold"
                      data-testid="add-new-flavor-input"
                    />
                    <Button
                      type="button"
                      onClick={handleAddNewFlavor}
                      className="h-10 px-3 bg-[#501122] hover:bg-[#3D0C19] text-white rounded-xl text-xs font-bold shrink-0 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" /> Añadir
                    </Button>
                  </div>

                  {/* Current Selected Flavors list */}
                  {formSelectedFlavors.length > 0 && (
                    <div className="flex items-center gap-1.5 flex-wrap pt-1">
                      <span className="text-[10px] text-[#78686C] font-semibold">Seleccionados:</span>
                      {formSelectedFlavors.map(f => (
                        <span
                          key={f}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#501122] text-white text-[11px] font-bold"
                        >
                          {f}
                          <button
                            type="button"
                            onClick={() => handleToggleFlavorChip(f)}
                            className="hover:bg-white/20 rounded-full p-0.5 cursor-pointer"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Ingredients table for 1 kg of cheese */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <Label className="text-xs font-bold text-[#501122] uppercase tracking-wider">
                    Ingredientes (Para 1 kg de Queso)
                  </Label>
                  <p className="text-[11px] text-[#78686C]">
                    Cantidad exacta para 1 kilo de queso mascarpone.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddIngredientRow}
                  className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-xl text-xs font-bold h-8 px-3 cursor-pointer"
                  data-testid="add-ingredient-row-btn"
                >
                  <Plus className="h-3.5 w-3.5 mr-1" /> Agregar
                </Button>
              </div>

              <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                {formIngredients.map((ing, idx) => (
                  <div key={idx} className="flex items-center gap-2 bg-[#F8F2EA] p-2 rounded-2xl border border-[#501122]/10">
                    <div className="flex-1">
                      <Input
                        value={ing.name}
                        onChange={(e) => handleUpdateIngredientRow(idx, 'name', e.target.value)}
                        placeholder="Ingrediente (ej: Café, Azúcar...)"
                        className="h-9 rounded-xl bg-white border-[#501122]/20 text-xs font-semibold"
                      />
                    </div>

                    <div className="w-24">
                      <Input
                        type="text"
                        value={ing.is_text ? ing.text_value : ing.amount_per_kg}
                        onChange={(e) => {
                          if (ing.is_text) {
                            handleUpdateIngredientRow(idx, 'text_value', e.target.value);
                          } else {
                            handleUpdateIngredientRow(idx, 'amount_per_kg', e.target.value);
                          }
                        }}
                        placeholder="Cantidad"
                        className="h-9 rounded-xl bg-white border-[#501122]/20 text-xs font-mono text-center font-bold"
                      />
                    </div>

                    <div className="w-24">
                      <select
                        value={ing.unit}
                        onChange={(e) => handleUpdateIngredientRow(idx, 'unit', e.target.value)}
                        className="w-full h-9 rounded-xl bg-white border border-[#501122]/20 px-2 text-xs font-semibold text-[#501122] outline-none"
                      >
                        {UNITS_LIST.map(u => (
                          <option key={u} value={u}>{u}</option>
                        ))}
                      </select>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => handleRemoveIngredientRow(idx)}
                      disabled={formIngredients.length <= 1}
                      className="h-9 w-9 p-0 text-red-500 hover:bg-red-50 rounded-xl shrink-0 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter className="pt-3 border-t border-[#501122]/10 gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)} disabled={savingFormula} className="rounded-2xl cursor-pointer">
              Cancelar
            </Button>
            <Button
              onClick={handleSaveFormula}
              disabled={savingFormula}
              className="bg-[#501122] hover:bg-[#3D0C19] text-white rounded-2xl font-bold px-6 cursor-pointer flex items-center gap-2"
              data-testid="save-formula-btn"
            >
              {savingFormula ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" /> Guardando...
                </>
              ) : (
                editingFormula ? 'Guardar Cambios' : 'Crear Elemento'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
