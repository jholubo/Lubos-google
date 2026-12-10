import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  LayoutGrid,
  Trash2,
  RefreshCw,
  Plus,
  Pencil,
  ChevronUp,
  ChevronDown as ChevronDownIcon,
  History,
  ChefHat,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import api from '@/lib/api';
import DailyProductionDialog from '@/components/DailyProductionDialog';
import DailyProductionHistoryDialog from '@/components/DailyProductionHistoryDialog';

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
  // Internal flavors state if not passed as prop
  const [internalFlavors, setInternalFlavors] = useState([]);
  const [loading, setLoading] = useState(false);
  const flavors = propFlavors || internalFlavors;

  const stockFlavors = useMemo(() => {
    return (flavors || []).filter((f) => !f.stock_unlimited);
  }, [flavors]);

  // Modals
  const [showDailyProdModal, setShowDailyProdModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  // Load flavors only if not provided by parent
  const loadFlavors = useCallback(async () => {
    if (propFlavors) return;
    setLoading(true);
    try {
      const res = await api.get('/flavors');
      setInternalFlavors(res.data || []);
    } catch (err) {
      console.error('Error cargando sabores:', err);
    } finally {
      setLoading(false);
    }
  }, [propFlavors]);

  useEffect(() => {
    if (!propFlavors) {
      loadFlavors();
    }

    const handleFlavorsChanged = (e) => {
      if (e?.detail?.self) return;
      if (!propFlavors) loadFlavors();
    };

    window.addEventListener('lubos:flavors-changed', handleFlavorsChanged);
    return () => {
      window.removeEventListener('lubos:flavors-changed', handleFlavorsChanged);
    };
  }, [loadFlavors, propFlavors]);

  const handleRefreshAll = async () => {
    setLoading(true);
    try {
      if (onRefresh) {
        await onRefresh();
      } else {
        await loadFlavors();
      }
    } finally {
      setLoading(false);
    }
  };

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
              Producción & Stock de Porciones
            </h2>
            <p className="text-xs text-[#78686C] max-w-2xl">
              Controla las porciones disponibles en vitrina por sabor y registra la producción diaria de lotes.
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
          </div>
        </div>
      </div>

      {/* Tab Badge: Stock de Porciones */}
      <div className="flex items-center gap-2 border-b border-[#501122]/10 pb-2">
        <div className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-heading text-xs font-bold bg-[#501122] text-white shadow-sm">
          <LayoutGrid className="h-4 w-4" /> Stock de Porciones
        </div>
      </div>

      {/* ── STOCK DE PORCIONES ── */}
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
            const isCacao = (f.name || '').toLowerCase().includes('cacao') || (f.name || '').toLowerCase().includes('chocolate');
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

      {/* MODAL: PRODUCCIÓN DEL DÍA */}
      <DailyProductionDialog
        isOpen={showDailyProdModal}
        onClose={() => setShowDailyProdModal(false)}
        flavors={flavors}
        onSuccess={() => {
          loadFlavors();
          if (onRefresh) onRefresh();
        }}
      />

      {/* MODAL: HISTORIAL DE PRODUCCIÓN */}
      <DailyProductionHistoryDialog
        isOpen={showHistoryModal}
        onClose={() => setShowHistoryModal(false)}
      />
    </div>
  );
}
