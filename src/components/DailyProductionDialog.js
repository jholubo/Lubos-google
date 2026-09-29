import React, { useState, useMemo } from 'react';
import {
  ChefHat,
  Plus,
  Trash2,
  Package,
  Layers,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Clock,
  Info,
  Scale,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import api from '@/lib/api';

export default function DailyProductionDialog({
  isOpen,
  onClose,
  flavors = [],
  inventoryItems = [],
  formulas = [],
  onSuccess,
}) {
  // Preparaciones por sabor (kilos de queso)
  const [preparations, setPreparations] = useState([
    { flavor: 'Clásico', cheese_kg: '' },
    { flavor: 'Cacao denso', cheese_kg: '' },
  ]);

  // Porciones que salieron terminadas (flavor_id -> quantity)
  const [yieldMap, setYieldMap] = useState({});
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Group flavors by base flavor or size for cleaner display
  const stockFlavors = useMemo(() => {
    return (flavors || []).filter((f) => f.has_stock || (f.stock !== undefined && f.stock !== null));
  }, [flavors]);

  // Handle cheese kg change
  const handleCheeseKgChange = (index, val) => {
    setPreparations((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], cheese_kg: val };
      return next;
    });
  };

  const handleAddPrepRow = () => {
    setPreparations((prev) => [...prev, { flavor: '', cheese_kg: '' }]);
  };

  const handleRemovePrepRow = (index) => {
    setPreparations((prev) => prev.filter((_, i) => i !== index));
  };

  // Live calculation of raw materials needed
  const calculatedIngredients = useMemo(() => {
    const totalByIng = {};

    preparations.forEach((prep) => {
      const cheeseKg = parseFloat(prep.cheese_kg) || 0;
      if (cheeseKg <= 0 || !prep.flavor) return;

      const prepFlavor = prep.flavor.toLowerCase().trim();

      (formulas || []).forEach((formula) => {
        const formFlavors = Array.isArray(formula.flavors) ? formula.flavors : ['Todos'];
        const matches = formFlavors.some((ff) => {
          const fStr = String(ff).toLowerCase().trim();
          return fStr === 'todos' || prepFlavor.includes(fStr) || fStr.includes(prepFlavor);
        });

        if (!matches) return;

        const ings = Array.isArray(formula.ingredients) ? formula.ingredients : [];
        ings.forEach((ing) => {
          if (ing.is_text || Number(ing.amount_per_kg) <= 0) return;
          const key = ing.name.trim().toLowerCase();
          const needed = Number(ing.amount_per_kg) * cheeseKg;

          if (!totalByIng[key]) {
            totalByIng[key] = {
              name: ing.name,
              amount: 0,
              unit: ing.unit,
            };
          }
          totalByIng[key].amount += needed;
        });
      });
    });

    // Map each ingredient to available inventory item
    return Object.values(totalByIng).map((req) => {
      const key = req.name.toLowerCase();
      const matched = (inventoryItems || []).find((inv) => {
        const nom = inv.name.toLowerCase();
        const fl = (inv.formula_ingredient_name || '').toLowerCase();
        if (fl && fl === key) return true;
        if (nom === key) return true;
        if ((key.includes('queso') || key.includes('mascarpone')) && (nom.includes('queso') || nom.includes('mascarpone'))) return true;
        if (nom.includes('huevo') && (key.includes('yema') || key.includes('clara') || key.includes('huevo'))) return true;
        if (nom.includes('crema de leche') && key.includes('crema de leche')) return true;
        if (nom.includes('azúcar') && key.includes('azúcar')) return true;
        if (nom.includes('café') && key.includes('café')) return true;
        if (nom.includes('cacao') && key.includes('cacao')) return true;
        if ((nom.includes('gota') || nom.includes('chocolate')) && (key.includes('gota') || key.includes('chocolate'))) return true;
        if (nom.includes('harina') && key.includes('harina')) return true;
        if (nom.includes('ron') && key.includes('ron')) return true;
        return false;
      });

      let displayAmount = req.amount;
      let displayUnit = req.unit;

      // Normalize if in grams/ml
      if (req.unit === 'gr' && matched?.unit?.toLowerCase() === 'kg') {
        displayAmount = req.amount / 1000;
        displayUnit = 'kg';
      } else if (req.unit === 'ml' && (matched?.unit?.toLowerCase() === 'l' || matched?.unit?.toLowerCase() === 'litros')) {
        displayAmount = req.amount / 1000;
        displayUnit = 'L';
      }

      return {
        ...req,
        displayAmount: parseFloat(displayAmount.toFixed(2)),
        displayUnit,
        inventoryItem: matched,
        hasSufficient: matched ? matched.stock >= displayAmount : true,
      };
    });
  }, [preparations, formulas, inventoryItems]);

  const totalCheeseKg = useMemo(() => {
    return preparations.reduce((sum, p) => sum + (parseFloat(p.cheese_kg) || 0), 0);
  }, [preparations]);

  const totalPortionsYield = useMemo(() => {
    return Object.values(yieldMap).reduce((sum, v) => sum + (parseInt(v, 10) || 0), 0);
  }, [yieldMap]);

  const handleSubmit = async (e) => {
    e.preventDefault();

    const validPreps = preparations
      .map((p) => ({ flavor: p.flavor.trim(), cheese_kg: parseFloat(p.cheese_kg) || 0 }))
      .filter((p) => p.flavor && p.cheese_kg > 0);

    if (validPreps.length === 0) {
      toast.error('Indica al menos un sabor con kilos de queso producidos');
      return;
    }

    const productsYield = [];
    Object.entries(yieldMap).forEach(([flavorId, qtyStr]) => {
      const qty = parseInt(qtyStr, 10);
      if (qty > 0) {
        const fl = stockFlavors.find((f) => f.id === flavorId);
        productsYield.push({
          flavor_id: flavorId,
          flavor_name: fl ? fl.name : flavorId,
          quantity: qty,
        });
      }
    });

    if (productsYield.length === 0) {
      const confirmZero = window.confirm(
        'No has colocado productos terminados para sumar al stock. ¿Deseas registrar solo el descuento de materia prima por la preparación?'
      );
      if (!confirmZero) return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.post('/api/production/daily', {
        preparations: validPreps,
        products: productsYield,
        notes,
      });

      toast.success(
        `Producción del día registrada con éxito: +${totalPortionsYield} porciones al stock y descuento de insumos aplicado.`
      );

      if (onSuccess) {
        onSuccess(res.data);
      }
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error al registrar la producción');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-3xl max-h-[92vh] overflow-y-auto p-0 bg-[#FBF7F2] border-[#501122]/15 text-[#1F1517]">
        {/* Header */}
        <div className="bg-[#501122] p-6 text-white relative">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-400/20 border border-amber-400/30 flex items-center justify-center shrink-0">
              <ChefHat className="w-6 h-6 text-amber-300" />
            </div>
            <div>
              <DialogTitle className="text-xl font-heading font-bold text-white flex items-center gap-2">
                Producción del Día
              </DialogTitle>
              <p className="text-xs text-stone-300 mt-0.5">
                Registra los kilos de queso preparados para descontar insumos y suma las porciones terminadas al stock
              </p>
            </div>
          </div>

          <div className="absolute right-6 top-6 hidden sm:flex items-center gap-2 bg-white/10 px-3 py-1.5 rounded-full text-xs font-semibold text-amber-200">
            <Scale className="w-4 h-4 text-amber-300" />
            <span>Total Queso: {totalCheeseKg.toFixed(1)} kg</span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {/* SECCIÓN 1: KILOS DE QUESO PREPARADOS */}
          <div className="bg-white p-5 rounded-2xl border border-[#501122]/10 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-[#501122] flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#501122] text-white text-xs flex items-center justify-center">1</span>
                  Kilos de Queso Preparados por Sabor
                </h4>
                <p className="text-[11px] text-[#78686C]">
                  Coloca cuántos kilos de queso se hicieron en cada sabor (base de las fórmulas del recetario).
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={handleAddPrepRow}
                size="sm"
                className="rounded-full text-xs h-7 px-3 border-[#501122]/20 text-[#501122] hover:bg-[#FAF6F0] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> Agregar Sabor
              </Button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {preparations.map((prep, idx) => (
                <div
                  key={idx}
                  className="bg-[#FAF6F0]/60 p-3 rounded-xl border border-[#501122]/10 flex items-center gap-2"
                >
                  <div className="flex-1">
                    <Label className="text-[10px] font-bold text-[#78686C] uppercase">Sabor</Label>
                    <Input
                      placeholder="Ej: Clásico, Cacao denso, Coco"
                      value={prep.flavor}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPreparations((prev) => {
                          const next = [...prev];
                          next[idx] = { ...next[idx], flavor: val };
                          return next;
                        });
                      }}
                      className="bg-white border-[#501122]/15 text-xs h-8 rounded-lg mt-0.5 font-semibold text-[#501122]"
                    />
                  </div>

                  <div className="w-28">
                    <Label className="text-[10px] font-bold text-[#78686C] uppercase">Kg de Queso</Label>
                    <div className="relative mt-0.5">
                      <Input
                        type="number"
                        step="0.1"
                        min="0"
                        placeholder="Ej: 2.5"
                        value={prep.cheese_kg}
                        onChange={(e) => handleCheeseKgChange(idx, e.target.value)}
                        className="bg-white border-[#501122]/15 text-xs h-8 rounded-lg pr-7 font-bold text-[#501122]"
                      />
                      <span className="absolute right-2 top-2 text-[10px] font-bold text-[#78686C]">kg</span>
                    </div>
                  </div>

                  {preparations.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemovePrepRow(idx)}
                      className="mt-4 p-1 text-red-400 hover:text-red-600 cursor-pointer"
                      title="Quitar"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Insumos a descontar preview */}
            {calculatedIngredients.length > 0 && (
              <div className="mt-3 p-3 bg-amber-50/70 border border-amber-200/60 rounded-xl space-y-2">
                <div className="flex items-center justify-between text-xs text-amber-900 font-bold">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    Insumos a descontar de inventario ({calculatedIngredients.length}):
                  </span>
                  <span className="text-[10px] text-amber-700 font-normal">
                    Se descontarán en el momento de registrar
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {calculatedIngredients.map((ing, i) => (
                    <span
                      key={i}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border ${
                        ing.hasSufficient
                          ? 'bg-white border-amber-200 text-stone-800'
                          : 'bg-red-50 border-red-200 text-red-800 font-bold'
                      }`}
                    >
                      <span>{ing.name}:</span>
                      <strong className="text-[#501122]">
                        {ing.displayAmount} {ing.displayUnit}
                      </strong>
                      {ing.inventoryItem && (
                        <span className="text-[10px] text-[#78686C]">
                          (disp: {ing.inventoryItem.stock} {ing.inventoryItem.unit})
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* SECCIÓN 2: PRODUCTOS QUE SALIERON AL STOCK */}
          <div className="bg-white p-5 rounded-2xl border border-[#501122]/10 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-[#501122] flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#501122] text-white text-xs flex items-center justify-center">2</span>
                  Porciones Terminadas que Salieron al Stock
                </h4>
                <p className="text-[11px] text-[#78686C]">
                  Ingresa las cantidades de cada porción que salieron de esta preparación para sumarlas al stock:
                </p>
              </div>

              <span className="px-3 py-1 bg-[#501122] text-white text-xs font-bold rounded-full">
                +{totalPortionsYield} porciones
              </span>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto pr-1">
              {stockFlavors.map((fl) => {
                const entered = parseInt(yieldMap[fl.id] || 0, 10);
                const currentStock = fl.stock || 0;
                const projected = currentStock + entered;

                return (
                  <div
                    key={fl.id}
                    className={`p-3 rounded-xl border transition-all ${
                      entered > 0
                        ? 'bg-amber-50/50 border-amber-300 shadow-xs'
                        : 'bg-[#FAF6F0]/40 border-[#501122]/10'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-lg bg-[#F3EBE0] overflow-hidden shrink-0 border border-[#501122]/10 relative">
                        {fl.image ? (
                          <img
                            src={fl.image}
                            alt={fl.name}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center font-heading text-xs font-bold text-[#501122]/50">
                            {(fl.name || '?')[0]}
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-[#501122] truncate" title={fl.name}>
                          {fl.name}
                        </p>
                        <span className="text-[10px] text-[#78686C] font-mono">
                          Actual: <strong>{currentStock}</strong>
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 flex items-center gap-2">
                      <div className="relative flex-1">
                        <Input
                          type="number"
                          min="0"
                          placeholder="0"
                          value={yieldMap[fl.id] || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setYieldMap((prev) => ({ ...prev, [fl.id]: val }));
                          }}
                          className="bg-white border-[#501122]/15 text-xs h-8 rounded-lg font-bold text-[#501122] text-center"
                        />
                      </div>
                      {entered > 0 && (
                        <span className="text-[10px] font-bold text-emerald-700 shrink-0">
                          → {projected}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* SECCIÓN 3: NOTAS U OBSERVACIONES */}
          <div>
            <Label className="text-xs font-bold text-[#501122]">Notas u Observaciones del Lote (Opcional)</Label>
            <Input
              placeholder="Ej: Preparación de la mañana, bizcochos dobles, etc."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 bg-white border-[#501122]/15 text-xs h-9 rounded-xl text-[#501122]"
            />
          </div>

          {/* FOOTER */}
          <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-[#501122]/10">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-full text-xs cursor-pointer"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || totalCheeseKg <= 0}
              className="bg-[#501122] hover:bg-[#3D0C19] text-white font-bold rounded-full text-xs h-9 px-6 cursor-pointer gap-1.5 shadow-md"
            >
              {isSubmitting ? (
                <span>Guardando y Descontando...</span>
              ) : (
                <>
                  <ChefHat className="w-4 h-4 text-amber-300" />
                  Registrar Producción del Día (+{totalPortionsYield} porciones)
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
