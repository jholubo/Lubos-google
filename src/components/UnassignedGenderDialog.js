import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Users,
  Search,
  CheckCircle2,
  Loader2,
  X,
  Sparkles,
  Phone,
  HelpCircle,
  Save,
  CheckCheck
} from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';
import { notifyLocalChange } from '@/lib/dataSync';

export default function UnassignedGenderDialog({
  open,
  onOpenChange,
  onSaved,
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [customers, setCustomers] = useState([]);
  const [genderMap, setGenderMap] = useState({}); // { [customerId]: 'M' | 'F' | null }
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'unmarked' | 'marked'

  // Fetch customers with missing gender whenever dialog opens
  useEffect(() => {
    if (!open) return;

    let isMounted = true;
    setLoading(true);
    setSearch('');
    setFilterMode('all');

    api.get('/customers', { params: { missing_gender: 'true', limit: 500 } })
      .then(({ data }) => {
        if (!isMounted) return;
        const list = Array.isArray(data) ? data : [];
        setCustomers(list);

        // Initialize gender selections
        const initialMap = {};
        list.forEach(c => {
          initialMap[c.id] = c.gender || null;
        });
        setGenderMap(initialMap);
      })
      .catch((err) => {
        console.error('Error fetching unassigned gender customers:', err);
        toast.error('Error cargando clientes sin sexo asignado');
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [open]);

  const handleGenderToggle = (customerId, targetGender) => {
    setGenderMap(prev => ({
      ...prev,
      [customerId]: prev[customerId] === targetGender ? null : targetGender,
    }));
  };

  const markedCount = useMemo(() => {
    return Object.values(genderMap).filter(g => g === 'M' || g === 'F').length;
  }, [genderMap]);

  const filteredCustomers = useMemo(() => {
    let list = customers;

    if (filterMode === 'unmarked') {
      list = list.filter(c => !genderMap[c.id]);
    } else if (filterMode === 'marked') {
      list = list.filter(c => !!genderMap[c.id]);
    }

    if (search.trim()) {
      const q = search.toLowerCase().trim();
      list = list.filter(c => {
        const name = (c.name || '').toLowerCase();
        const phone = (c.phone || '').replace(/[^0-9]/g, '');
        return name.includes(q) || phone.includes(q.replace(/[^0-9]/g, ''));
      });
    }

    return list;
  }, [customers, genderMap, filterMode, search]);

  const handleSave = async () => {
    // Collect all customers that have a selected gender
    const payload = [];
    customers.forEach(c => {
      const g = genderMap[c.id];
      if (g === 'M' || g === 'F') {
        payload.push({ id: c.id, gender: g });
      }
    });

    if (payload.length === 0) {
      toast.info('No has marcado el sexo de ningún cliente aún.');
      return;
    }

    setSaving(true);
    try {
      await api.put('/customers/bulk-gender', { customers: payload });
      toast.success(`Se asignó el sexo a ${payload.length} ${payload.length === 1 ? 'cliente' : 'clientes'} correctamente.`);
      notifyLocalChange('customers_changed');
      notifyLocalChange('orders_changed');
      if (onSaved) onSaved();
      onOpenChange(false);
    } catch (err) {
      console.error('Error saving customer genders:', err);
      toast.error(err?.response?.data?.detail || 'Error al guardar géneros de clientes');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="bg-white border-[#501122]/10 rounded-[1.75rem] max-w-2xl max-h-[88vh] flex flex-col p-0 overflow-hidden shadow-2xl"
        data-testid="unassigned-gender-dialog"
      >
        {/* Header */}
        <div className="p-6 pb-4 border-b border-[#501122]/10 bg-[#F3EBE0]/30 shrink-0">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#501122] text-white flex items-center justify-center shadow-md shrink-0">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-[#501122] font-heading text-lg font-bold flex items-center gap-2">
                  Clientes sin Sexo Asignado
                </DialogTitle>
                <p className="text-xs text-[#78686C] mt-0.5">
                  Marca si cada cliente es Hombre o Mujer y haz clic en Guardar.
                </p>
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#501122]/10 text-[#501122] border border-[#501122]/15">
                <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                {customers.length} {customers.length === 1 ? 'pendiente' : 'pendientes'}
              </span>
            </div>
          </div>

          {/* Search & Sub-filters */}
          {customers.length > 0 && (
            <div className="mt-4 flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
              <div className="relative flex-1">
                <Search className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#78686C]" />
                <Input
                  placeholder="Buscar por nombre o teléfono..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="bg-white border-[#501122]/15 text-[#1F1517] h-9 pl-9 pr-3 text-xs rounded-full shadow-xs"
                  data-testid="unassigned-gender-search"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#78686C] hover:text-[#1F1517]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 bg-white/80 p-1 rounded-full border border-[#501122]/10 shrink-0">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors ${
                    filterMode === 'all'
                      ? 'bg-[#501122] text-white shadow-xs'
                      : 'text-[#78686C] hover:text-[#501122]'
                  }`}
                >
                  Todos ({customers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('unmarked')}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors ${
                    filterMode === 'unmarked'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-[#78686C] hover:text-amber-800'
                  }`}
                >
                  Sin marcar ({customers.length - markedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('marked')}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors ${
                    filterMode === 'marked'
                      ? 'bg-[#3F634A] text-white shadow-xs'
                      : 'text-[#78686C] hover:text-[#3F634A]'
                  }`}
                >
                  Marcados ({markedCount})
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-3 min-h-[220px]">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-[#78686C] gap-3">
              <Loader2 className="h-8 w-8 animate-spin text-[#501122]" />
              <p className="text-xs font-semibold">Cargando clientes pendientes...</p>
            </div>
          ) : customers.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="w-14 h-14 rounded-full bg-emerald-500/10 text-emerald-600 flex items-center justify-center mb-3">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h4 className="font-heading font-bold text-base text-[#501122]">
                ¡Excelente! No hay clientes pendientes
              </h4>
              <p className="text-xs text-[#78686C] max-w-sm mt-1">
                Todos tus clientes registrados ya tienen su sexo asignado (Hombre o Mujer).
              </p>
            </div>
          ) : filteredCustomers.length === 0 ? (
            <div className="py-12 text-center text-[#78686C] text-xs">
              No se encontraron clientes que coincidan con la búsqueda.
            </div>
          ) : (
            filteredCustomers.map((c) => {
              const currentGender = genderMap[c.id];
              const initial = (c.name || '?').trim().charAt(0).toUpperCase();

              return (
                <div
                  key={c.id}
                  className={`p-3.5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    currentGender === 'M'
                      ? 'bg-blue-500/5 border-blue-300/80 shadow-xs'
                      : currentGender === 'F'
                      ? 'bg-pink-500/5 border-pink-300/80 shadow-xs'
                      : 'bg-white border-[#501122]/10 hover:border-[#501122]/20 hover:bg-[#F3EBE0]/20'
                  }`}
                  data-testid={`unassigned-cust-row-${c.id}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 transition-colors ${
                        currentGender === 'M'
                          ? 'bg-blue-100 text-blue-700'
                          : currentGender === 'F'
                          ? 'bg-pink-100 text-pink-700'
                          : 'bg-[#501122]/10 text-[#501122]'
                      }`}
                    >
                      {initial}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-heading font-bold text-sm text-[#1F1517] truncate">
                          {c.name}
                        </p>
                        {c.order_count > 0 && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#F3EBE0] text-[#501122]">
                            {c.order_count} {c.order_count === 1 ? 'pedido' : 'pedidos'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#78686C] flex items-center gap-1 mt-0.5">
                        <Phone className="h-3 w-3 shrink-0" />
                        <span>{c.phone || 'Sin número'}</span>
                      </p>
                    </div>
                  </div>

                  {/* Gender Selector Buttons */}
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() => handleGenderToggle(c.id, 'M')}
                      className={`h-9 px-4 rounded-full text-xs font-bold border transition-all duration-200 flex items-center gap-1.5 active:scale-95 ${
                        currentGender === 'M'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-md ring-2 ring-blue-400/30'
                          : 'bg-white text-blue-600 border-blue-200 hover:border-blue-400 hover:bg-blue-50/50'
                      }`}
                      data-testid={`set-gender-m-${c.id}`}
                    >
                      <span>&#9794;</span>
                      <span>Hombre</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleGenderToggle(c.id, 'F')}
                      className={`h-9 px-4 rounded-full text-xs font-bold border transition-all duration-200 flex items-center gap-1.5 active:scale-95 ${
                        currentGender === 'F'
                          ? 'bg-pink-600 text-white border-pink-600 shadow-md ring-2 ring-pink-400/30'
                          : 'bg-white text-pink-600 border-pink-200 hover:border-pink-400 hover:bg-pink-50/50'
                      }`}
                      data-testid={`set-gender-f-${c.id}`}
                    >
                      <span>&#9792;</span>
                      <span>Mujer</span>
                    </button>

                    {currentGender && (
                      <button
                        type="button"
                        onClick={() => handleGenderToggle(c.id, currentGender)}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-[#78686C] hover:text-[#501122] hover:bg-black/5 transition-colors"
                        title="Desmarcar selección"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-4 px-6 border-t border-[#501122]/10 bg-[#F3EBE0]/40 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[#78686C]">
            {customers.length > 0 && (
              <span className="font-medium">
                <strong className="text-[#501122]">{markedCount}</strong> de {customers.length} marcados
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="border-[#501122]/15 text-[#501122] rounded-full h-10 px-5 font-semibold"
              disabled={saving}
            >
              Cancelar
            </Button>

            <Button
              type="button"
              onClick={handleSave}
              disabled={saving || markedCount === 0}
              className="bg-[#3F634A] hover:bg-[#2E4A37] text-white rounded-full h-10 px-6 font-semibold shadow-md flex items-center gap-2 transition-transform active:scale-95 disabled:opacity-50"
              data-testid="save-unassigned-genders-btn"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Guardando...</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  <span>Guardar ({markedCount})</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
