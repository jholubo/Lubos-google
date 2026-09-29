import React, { useState, useEffect } from 'react';
import {
  History,
  ChefHat,
  Moon,
  Calendar,
  CheckCircle2,
  Boxes,
  ArrowDownRight,
  ArrowUpRight,
  Clock,
  User,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import api from '@/lib/api';

export default function DailyProductionHistoryDialog({ isOpen, onClose }) {
  const [activeView, setActiveView] = useState('production'); // 'production' | 'sales_close'
  const [productions, setProductions] = useState([]);
  const [movements, setMovements] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setIsLoading(true);

    Promise.all([
      api.get('/api/production/daily').catch(() => ({ data: [] })),
      api.get('/api/inventory/movements').catch(() => ({ data: [] })),
    ])
      .then(([prodRes, movRes]) => {
        setProductions(prodRes.data || []);
        setMovements(movRes.data || []);
      })
      .finally(() => setIsLoading(false));
  }, [isOpen]);

  const salesCloseMovements = movements.filter((m) =>
    (m.reason || '').toLowerCase().includes('cierre de ventas')
  );

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto p-0 bg-[#FBF7F2] border-[#501122]/15 text-[#1F1517]">
        <div className="bg-[#501122] p-5 text-white">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <History className="w-5 h-5 text-amber-300" />
              <DialogTitle className="text-lg font-heading font-bold text-white">
                Historial de Producción y Cierres
              </DialogTitle>
            </div>
            <div className="flex bg-white/10 p-1 rounded-xl text-xs">
              <button
                type="button"
                onClick={() => setActiveView('production')}
                className={`px-3 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                  activeView === 'production' ? 'bg-white text-[#501122]' : 'text-stone-300 hover:text-white'
                }`}
              >
                Producción del Día ({productions.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveView('sales_close')}
                className={`px-3 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                  activeView === 'sales_close' ? 'bg-white text-[#501122]' : 'text-stone-300 hover:text-white'
                }`}
              >
                Cierres 10:00 PM ({salesCloseMovements.length})
              </button>
            </div>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {isLoading ? (
            <p className="text-center text-xs text-[#78686C] py-8">Cargando registros...</p>
          ) : activeView === 'production' ? (
            productions.length === 0 ? (
              <div className="text-center py-10 bg-white rounded-2xl border border-[#501122]/10 p-6 text-xs text-[#78686C]">
                <ChefHat className="w-8 h-8 text-[#501122]/30 mx-auto mb-2" />
                No se han registrado producciones del día todavía.
              </div>
            ) : (
              <div className="space-y-3">
                {productions.map((prod) => {
                  const preps = Array.isArray(prod.preparations) ? prod.preparations : [];
                  const yieldProds = Array.isArray(prod.products_yield) ? prod.products_yield : [];
                  const deductions = Array.isArray(prod.deductions_applied) ? prod.deductions_applied : [];
                  const timeFormatted = new Date(prod.created_at).toLocaleString('es-VE', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <div
                      key={prod.id}
                      className="bg-white p-4 rounded-2xl border border-[#501122]/10 shadow-xs space-y-2.5"
                    >
                      <div className="flex items-center justify-between border-b border-[#501122]/5 pb-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#501122] flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-amber-600" /> {prod.date}
                          </span>
                          <span className="text-[11px] text-[#78686C] flex items-center gap-1 font-mono">
                            <Clock className="w-3 h-3" /> {timeFormatted}
                          </span>
                        </div>
                        <span className="text-[11px] bg-[#FAF6F0] px-2.5 py-0.5 rounded-full text-[#501122] font-semibold flex items-center gap-1">
                          <User className="w-3 h-3" /> {prod.operator_name}
                        </span>
                      </div>

                      {/* Preparaciones */}
                      <div className="text-xs">
                        <span className="text-[10px] font-bold uppercase text-[#78686C]">Preparación: </span>
                        <span className="font-semibold text-[#501122]">
                          {preps.map((p) => `${p.cheese_kg}kg queso ${p.flavor}`).join(' • ')}
                        </span>
                      </div>

                      {/* Yield sumado a stock */}
                      {yieldProds.length > 0 && (
                        <div className="text-xs flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-bold uppercase text-emerald-800">
                            Sumado al stock:
                          </span>
                          {yieldProds.map((yp, i) => (
                            <span
                              key={i}
                              className="px-2 py-0.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold"
                            >
                              +{yp.quantity} {yp.flavor_name}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Insumos descontados */}
                      {deductions.length > 0 && (
                        <div className="text-[11px] bg-[#FAF6F0]/60 p-2 rounded-xl text-stone-700">
                          <p className="font-bold text-[#501122] text-[10px] uppercase mb-1">
                            Insumos descontados ({deductions.length}):
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {deductions.map((d, i) => (
                              <span
                                key={i}
                                className="bg-white border border-[#501122]/10 px-1.5 py-0.5 rounded text-[10px]"
                              >
                                {d.item_name}: -{d.quantity_deducted} {d.unit}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {prod.notes && (
                        <p className="text-[11px] text-[#78686C] italic">Nota: {prod.notes}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : salesCloseMovements.length === 0 ? (
            <div className="text-center py-10 bg-white rounded-2xl border border-[#501122]/10 p-6 text-xs text-[#78686C]">
              <Moon className="w-8 h-8 text-[#501122]/30 mx-auto mb-2" />
              No hay registros de cierre diario de ventas a las 10:00 PM aún.
            </div>
          ) : (
            <div className="space-y-2">
              {salesCloseMovements.map((m) => {
                const dateStr = new Date(m.created_at).toLocaleString('es-VE', {
                  day: '2-digit',
                  month: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                });
                return (
                  <div
                    key={m.id}
                    className="p-3 bg-white rounded-xl border border-[#501122]/10 flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-bold text-[#501122] flex items-center gap-1.5">
                        <Moon className="w-3.5 h-3.5 text-indigo-600" />
                        {m.inventory_item?.name || 'Insumo'}:{' '}
                        <span className="text-red-600">{m.quantity} {m.inventory_item?.unit}</span>
                      </p>
                      <p className="text-[10px] text-[#78686C]">{m.reason}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] text-[#78686C] font-mono">{dateStr}</p>
                      <p className="text-[10px] text-[#501122]">Stock: <strong>{m.new_stock}</strong></p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter className="p-4 bg-white border-t border-[#501122]/10">
          <Button onClick={onClose} variant="outline" className="rounded-full text-xs cursor-pointer">
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
