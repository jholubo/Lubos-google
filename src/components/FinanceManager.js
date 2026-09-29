import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import api, { formatUSD, formatVES } from '@/lib/api';
import {
  Wallet,
  TrendingUp,
  TrendingDown,
  ArrowRightLeft,
  PiggyBank,
  PlusCircle,
  RefreshCw,
  Loader2,
  Calendar,
  Building2,
  Users,
  Package,
  Truck,
  Sparkles,
  Search,
  Trash2,
  Edit2,
  CheckCircle2,
  DollarSign,
  Coins,
  ChevronDown,
  ChevronUp,
  Hourglass,
  IceCream2,
  Layers,
  ArrowUpRight,
  ArrowDownLeft,
  CreditCard,
  Phone,
  FileText,
  UserCheck,
  Receipt,
  Check,
  AlertTriangle,
  ExternalLink,
  Plus,
  Copy,
  Star,
  ShieldCheck,
  Store,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { getCaracasTodayStr, getCaracasMonthStr } from '@/lib/scheduleUtils';

// Default Expense Categories
export const DEFAULT_EXPENSE_CATEGORIES = [
  { id: 'materia_prima', label: 'Materia Prima e Insumos', iconName: 'Package', color: '#3F634A' },
  { id: 'nomina', label: 'Nómina y Sueldos', iconName: 'Users', color: '#4285F4' },
  { id: 'gastos_empresa', label: 'Gastos de Empresa', iconName: 'Building2', color: '#C27A29' },
  { id: 'delivery_empresa', label: 'Delivery y Logística', iconName: 'Truck', color: '#E3742F' },
  { id: 'servicios', label: 'Servicios y Alquiler', iconName: 'Sparkles', color: '#9C27B0' },
  { id: 'empaques', label: 'Empaques y Cajas', iconName: 'Layers', color: '#501122' },
  { id: 'otros', label: 'Otros Gastos', iconName: 'Layers', color: '#78686C' },
];

export const EXPENSE_CATEGORIES = DEFAULT_EXPENSE_CATEGORIES;

export const getCategoryIcon = (iconName) => {
  switch (iconName) {
    case 'Package': return Package;
    case 'Users': return Users;
    case 'Building2': return Building2;
    case 'Truck': return Truck;
    case 'Sparkles': return Sparkles;
    case 'CreditCard': return CreditCard;
    case 'DollarSign': return DollarSign;
    case 'ShieldCheck': return ShieldCheck;
    default: return Layers;
  }
};

export const ACCOUNT_TYPES = [
  { id: 'banco_ves', label: 'Banco Nacional (Bs / Pago Móvil)', currency: 'VES', icon: Building2 },
  { id: 'binance_usdt', label: 'Binance (USDT / Cripto)', currency: 'USDT', icon: Coins },
  { id: 'efectivo_usd', label: 'Efectivo Dólares (USD)', currency: 'USD', icon: DollarSign },
  { id: 'efectivo_ves', label: 'Efectivo Bolívares (VES)', currency: 'VES', icon: Wallet },
  { id: 'zelle_usd', label: 'Zelle / Dólares Exterior', currency: 'USD', icon: CreditCard },
  { id: 'otro', label: 'Otra Cuenta / Billetera', currency: 'USD', icon: Wallet },
];

export const VENEZUELA_BANKS = [
  '0134 - Banesco',
  '0102 - Banco de Venezuela',
  '0105 - Banco Mercantil',
  '0108 - Banco Provincial (BBVA)',
  '0172 - Bancamiga',
  '0191 - BNC (Banco Nacional de Crédito)',
  '0114 - Bancaribe',
  '0115 - Banco Exterior',
  '0138 - Banco Plaza',
  '0174 - Banplus',
  '0151 - BFC Banco Fondo Común',
  '0175 - Banco Bicentenario',
  '0163 - Banco del Tesoro',
  '0104 - Venezolano de Crédito',
  '0156 - 100% Banco',
  '0168 - Bancrecer',
  '0171 - Banco Activo',
  '0128 - Banco Caroní',
  '0177 - BANFANB',
  '0137 - Banco Sofitasa',
  '0157 - DelSur',
  '0169 - Mi Banco',
];

export default function FinanceManager({ rate = 36.5, onRateChange }) {
  // Tabs: 'cierre' | 'control' | 'proveedores' | 'movimientos' | 'cuentas'
  const [activeTab, setActiveTab] = useState('control');

  // ── 1. CIERRE DE CAJA STATE ──
  const [cierrePreset, setCierrePreset] = useState('today');
  const [cierreStartDate, setCierreStartDate] = useState(() => getCaracasTodayStr());
  const [cierreEndDate, setCierreEndDate] = useState(() => getCaracasTodayStr());
  const [financeDate, setFinanceDate] = useState(() => getCaracasTodayStr());
  const [cierreData, setCierreData] = useState(null);
  const [loadingCierre, setLoadingCierre] = useState(false);
  const [expandedDelivery, setExpandedDelivery] = useState(null);
  const [excludedDriverIds, setExcludedDriverIds] = useState([]);

  // ── EXPENSE CATEGORIES STATE ──
  const [expenseCategoriesList, setExpenseCategoriesList] = useState(() => {
    try {
      const saved = localStorage.getItem('lubos_expense_categories');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.error('Error loading expense categories from localStorage', e);
    }
    return DEFAULT_EXPENSE_CATEGORIES;
  });

  const [deletedCategoryIds, setDeletedCategoryIds] = useState(() => {
    try {
      const saved = localStorage.getItem('lubos_deleted_category_ids');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error('Error loading deleted categories', e);
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('lubos_expense_categories', JSON.stringify(expenseCategoriesList));
    } catch (e) {
      console.error('Error saving expense categories to localStorage', e);
    }
  }, [expenseCategoriesList]);

  useEffect(() => {
    try {
      localStorage.setItem('lubos_deleted_category_ids', JSON.stringify(deletedCategoryIds));
    } catch (e) {
      console.error('Error saving deleted categories to localStorage', e);
    }
  }, [deletedCategoryIds]);

  const activeExpenseCategories = useMemo(() => {
    return expenseCategoriesList.filter((c) => !deletedCategoryIds.includes(c.id));
  }, [expenseCategoriesList, deletedCategoryIds]);

  // ── CUENTAS & BILLETERAS STATE ──
  const [accounts, setAccounts] = useState([]);

  const totalDineroActualUsd = useMemo(() => {
    if (!accounts || accounts.length === 0) return 0;
    return accounts.reduce((sum, a) => {
      const bal = Number(a.current_balance !== undefined ? a.current_balance : a.balance) || 0;
      if (a.currency === 'VES') {
        return sum + (rate > 0 ? bal / rate : bal / 36.5);
      }
      return sum + bal;
    }, 0);
  }, [accounts, rate]);

  const totalDineroActualVes = useMemo(() => {
    return totalDineroActualUsd * (rate || 36.5);
  }, [totalDineroActualUsd, rate]);

  // Modal states
  const [openAddCategoryModal, setOpenAddCategoryModal] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#501122');
  const [newCatIcon, setNewCatIcon] = useState('Package');

  // Edit Modal state
  const [editingCategory, setEditingCategory] = useState(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatColor, setEditCatColor] = useState('#501122');
  const [editCatIcon, setEditCatIcon] = useState('Package');
  const [openEditCategoryModal, setOpenEditCategoryModal] = useState(false);

  // Delete Confirm Modal state
  const [categoryToDelete, setCategoryToDelete] = useState(null);

  const handleAddCategory = (e) => {
    e.preventDefault();
    const trimmed = newCatName.trim();
    if (!trimmed) {
      toast.error('Ingresa el nombre de la categoría');
      return;
    }

    const catId = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_') || `cat_${Date.now()}`;

    if (activeExpenseCategories.some((c) => c.id === catId)) {
      toast.error('Ya existe una categoría activa con ese nombre');
      return;
    }

    const newCat = {
      id: catId,
      label: trimmed,
      color: newCatColor,
      iconName: newCatIcon,
    };

    if (deletedCategoryIds.includes(catId)) {
      setDeletedCategoryIds((prev) => prev.filter((id) => id !== catId));
    }

    setExpenseCategoriesList((prev) => {
      const existsIdx = prev.findIndex((c) => c.id === catId);
      if (existsIdx >= 0) {
        const copy = [...prev];
        copy[existsIdx] = newCat;
        return copy;
      }
      return [...prev, newCat];
    });

    toast.success(`Categoría "${trimmed}" agregada`);
    setNewCatName('');
    setNewCatColor('#501122');
    setNewCatIcon('Package');
    setOpenAddCategoryModal(false);
  };

  const handleOpenEditCategory = (cat) => {
    setEditingCategory(cat);
    setEditCatName(cat.label);
    setEditCatColor(cat.color || '#501122');
    setEditCatIcon(cat.iconName || 'Package');
    setOpenEditCategoryModal(true);
  };

  const handleSaveEditCategory = (e) => {
    e.preventDefault();
    if (!editingCategory) return;

    const trimmed = editCatName.trim();
    if (!trimmed) {
      toast.error('Ingresa el nombre de la categoría');
      return;
    }

    setExpenseCategoriesList((prev) =>
      prev.map((c) => (c.id === editingCategory.id ? { ...c, label: trimmed, color: editCatColor, iconName: editCatIcon } : c))
    );

    toast.success(`Categoría "${trimmed}" actualizada`);
    setOpenEditCategoryModal(false);
    setEditingCategory(null);
  };

  const confirmDeleteCategory = () => {
    if (!categoryToDelete) return;
    const { id, label } = categoryToDelete;

    setExpenseCategoriesList((prev) => prev.filter((c) => c.id !== id));
    setDeletedCategoryIds((prev) => (prev.includes(id) ? prev : [...prev, id]));

    toast.success(`Categoría "${label}" eliminada`);
    setCategoryToDelete(null);
  };

  // ── 2. CONTROL FINANCIERO OVERVIEW ──
  const [overviewRange, setOverviewRange] = useState('this_month');
  const [customStartDate, setCustomStartDate] = useState(() => `${getCaracasMonthStr()}-01`);
  const [customEndDate, setCustomEndDate] = useState(() => getCaracasTodayStr());
  const [overviewData, setOverviewData] = useState(null);
  const [loadingOverview, setLoadingOverview] = useState(false);

  // ── 3. PROVEEDORES STATE ──
  const [suppliers, setSuppliers] = useState([]);
  const [loadingSuppliers, setLoadingSuppliers] = useState(false);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [supplierDateRange, setSupplierDateRange] = useState('all');
  const [supplierCustomStartDate, setSupplierCustomStartDate] = useState(() => `${getCaracasMonthStr()}-01`);
  const [supplierCustomEndDate, setSupplierCustomEndDate] = useState(() => getCaracasTodayStr());
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [viewingSupplierHistory, setViewingSupplierHistory] = useState(null);
  const [copiedFieldKey, setCopiedFieldKey] = useState(null);
  const [supplierForm, setSupplierForm] = useState({
    name: '',
    pm_bank: '',
    pm_id: '',
    pm_phone: '',
    notes: '',
  });

  // ── 3.1 EQUIPO & NÓMINA STATE ──
  const [teamMembers, setTeamMembers] = useState([]);
  const [loadingTeam, setLoadingTeam] = useState(false);
  const [teamSearch, setTeamSearch] = useState('');
  const [teamDateRange, setTeamDateRange] = useState('all');
  const [teamCustomStartDate, setTeamCustomStartDate] = useState(() => `${getCaracasMonthStr()}-01`);
  const [teamCustomEndDate, setTeamCustomEndDate] = useState(() => getCaracasTodayStr());
  const [viewingTeamHistory, setViewingTeamHistory] = useState(null);
  const [showTeamMemberPmModal, setShowTeamMemberPmModal] = useState(false);
  const [editingTeamMember, setEditingTeamMember] = useState(null);
  const [teamMemberPmForm, setTeamMemberPmForm] = useState({
    pm_bank: '',
    pm_id: '',
    pm_phone: '',
  });
  const [savingTeamMemberPm, setSavingTeamMemberPm] = useState(false);

  // ── 4. MOVIMIENTOS STATE ──
  const [movements, setMovements] = useState([]);
  const [loadingMovements, setLoadingMovements] = useState(false);
  const [movementFilterType, setMovementFilterType] = useState('all');
  const [movementFilterCat, setMovementFilterCat] = useState('all');
  const [movementFilterAccount, setMovementFilterAccount] = useState('all');
  const [movementFilterSupplier, setMovementFilterSupplier] = useState('all');
  const [movementFilterRegister, setMovementFilterRegister] = useState('all');
  const [movementSearch, setMovementSearch] = useState('');

  // ── 5. CUENTAS STATE ──
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState(null);
  const [accountForm, setAccountForm] = useState({
    name: '',
    type: 'banco_ves',
    currency: 'VES',
    initial_balance: '0',
    bank_name: '',
    account_number: '',
    holder_name: '',
    holder_id: '',
    color: '#004F9F',
    is_revenue_destination: false,
  });

  // ── MODALS & CONFIRMATIONS ──
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [showTransformModal, setShowTransformModal] = useState(false);

  // Confirmation Delete States (Avoid window.confirm in iframe)
  const [accountToDelete, setAccountToDelete] = useState(null);
  const [supplierToDelete, setSupplierToDelete] = useState(null);
  const [movementToDelete, setMovementToDelete] = useState(null);

  // Expense Form (Simplified & Optimized)
  const [expenseForm, setExpenseForm] = useState({
    category: 'materia_prima',
    supplier_id: '',
    recipient_name: '',
    concept: '', // Optional
    origin_account_id: '',
    amount_currency: 'USD',
    amount: '',
    exchange_rate: rate || 36.5,
    rate_type: 'bcv',
    movement_date: financeDate,
    money_register: 'negocio', // 'negocio' | 'delivery' | 'repartidores'
  });

  // Transform Form
  const [transformForm, setTransformForm] = useState({
    transform_type: 'ves_to_usdt',
    origin_account_id: '',
    dest_account_id: '',
    amount_origin: '',
    amount_dest: '',
    exchange_rate: rate || 36.5,
    concept: '',
    movement_date: financeDate,
  });

  // ── LOADERS ──
  const getCierreDates = useCallback((preset, customStart, customEnd) => {
    const todayStr = getCaracasTodayStr();
    const [y, m, d] = todayStr.split('-').map(Number);
    const baseUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));

    const fmt = (dt) => {
      const cy = dt.getUTCFullYear();
      const cm = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const cd = String(dt.getUTCDate()).padStart(2, '0');
      return `${cy}-${cm}-${cd}`;
    };

    if (preset === 'today' || preset === 'hoy') {
      return { startDate: todayStr, endDate: todayStr, label: 'Hoy' };
    }
    if (preset === 'yesterday' || preset === 'ayer') {
      const yest = new Date(baseUtc.getTime() - 24 * 60 * 60 * 1000);
      return { startDate: fmt(yest), endDate: fmt(yest), label: 'Ayer' };
    }
    if (preset === 'this_week' || preset === 'semana') {
      const dayOfWeek = baseUtc.getUTCDay() || 7;
      const monday = new Date(baseUtc.getTime() - (dayOfWeek - 1) * 24 * 60 * 60 * 1000);
      return { startDate: fmt(monday), endDate: todayStr, label: 'Esta Semana' };
    }
    if (preset === 'last_week' || preset === 'semana_pasada') {
      const dayOfWeek = baseUtc.getUTCDay() || 7;
      const lastMon = new Date(baseUtc.getTime() - (dayOfWeek - 1 + 7) * 24 * 60 * 60 * 1000);
      const lastSun = new Date(baseUtc.getTime() - (dayOfWeek) * 24 * 60 * 60 * 1000);
      return { startDate: fmt(lastMon), endDate: fmt(lastSun), label: 'Semana Pasada' };
    }
    if (preset === 'this_month' || preset === 'mes_actual') {
      const startStr = `${y}-${String(m).padStart(2, '0')}-01`;
      return { startDate: startStr, endDate: todayStr, label: 'Mes Actual' };
    }
    if (preset === 'last_month' || preset === 'mes_pasado') {
      const prevDate = new Date(Date.UTC(y, m - 2, 1, 12, 0, 0));
      const py = prevDate.getUTCFullYear();
      const pm = String(prevDate.getUTCMonth() + 1).padStart(2, '0');
      const lastDayOfPrevMonth = new Date(Date.UTC(y, m - 1, 0, 12, 0, 0)).getUTCDate();
      return {
        startDate: `${py}-${pm}-01`,
        endDate: `${py}-${pm}-${String(lastDayOfPrevMonth).padStart(2, '0')}`,
        label: 'Mes Pasado',
      };
    }
    return {
      startDate: customStart || todayStr,
      endDate: customEnd || todayStr,
      label: 'Personalizado',
    };
  }, []);

  const loadCierre = useCallback(async () => {
    setLoadingCierre(true);
    try {
      const { startDate, endDate } = getCierreDates(cierrePreset, cierreStartDate, cierreEndDate);
      const res = await api.get('/finance/daily', { params: { startDate, endDate } });
      setCierreData(res.data);
    } catch {
      toast.error('Error al cargar cierre de caja');
    } finally {
      setLoadingCierre(false);
    }
  }, [cierrePreset, cierreStartDate, cierreEndDate, getCierreDates]);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      let start = customStartDate;
      let end = customEndDate;
      const todayStr = getCaracasTodayStr();
      const [y, m, d] = todayStr.split('-').map(Number);
      const baseUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));

      const fmt = (dt) => {
        const cy = dt.getUTCFullYear();
        const cm = String(dt.getUTCMonth() + 1).padStart(2, '0');
        const cd = String(dt.getUTCDate()).padStart(2, '0');
        return `${cy}-${cm}-${cd}`;
      };

      if (overviewRange === 'today') {
        start = todayStr;
        end = todayStr;
      } else if (overviewRange === 'this_week') {
        const dayOfWeek = baseUtc.getUTCDay() || 7;
        const monday = new Date(baseUtc.getTime() - (dayOfWeek - 1) * 24 * 60 * 60 * 1000);
        start = fmt(monday);
        end = todayStr;
      } else if (overviewRange === 'this_month') {
        start = `${y}-${String(m).padStart(2, '0')}-01`;
        end = todayStr;
      } else if (overviewRange === 'last_month') {
        const prevDate = new Date(Date.UTC(y, m - 2, 1, 12, 0, 0));
        const py = prevDate.getUTCFullYear();
        const pm = String(prevDate.getUTCMonth() + 1).padStart(2, '0');
        const lastDayOfPrevMonth = new Date(Date.UTC(y, m - 1, 0, 12, 0, 0)).getUTCDate();
        start = `${py}-${pm}-01`;
        end = `${py}-${pm}-${String(lastDayOfPrevMonth).padStart(2, '0')}`;
      }

      const res = await api.get('/finance/overview', { params: { startDate: start, endDate: end } });
      setOverviewData(res.data);
    } catch {
      toast.error('Error al cargar balance general');
    } finally {
      setLoadingOverview(false);
    }
  }, [overviewRange, customStartDate, customEndDate]);

  const loadSuppliers = useCallback(async () => {
    setLoadingSuppliers(true);
    try {
      let start = undefined;
      let end = undefined;
      const todayStr = getCaracasTodayStr();
      const [y, m, d] = todayStr.split('-').map(Number);
      const baseUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));

      const fmt = (dt) => {
        const cy = dt.getUTCFullYear();
        const cm = String(dt.getUTCMonth() + 1).padStart(2, '0');
        const cd = String(dt.getUTCDate()).padStart(2, '0');
        return `${cy}-${cm}-${cd}`;
      };

      if (supplierDateRange === 'today') {
        start = todayStr;
        end = todayStr;
      } else if (supplierDateRange === 'this_week') {
        const dayOfWeek = baseUtc.getUTCDay() || 7;
        const monday = new Date(baseUtc.getTime() - (dayOfWeek - 1) * 24 * 60 * 60 * 1000);
        start = fmt(monday);
        end = todayStr;
      } else if (supplierDateRange === 'this_month') {
        start = `${y}-${String(m).padStart(2, '0')}-01`;
        end = todayStr;
      } else if (supplierDateRange === 'last_month') {
        const prevDate = new Date(Date.UTC(y, m - 2, 1, 12, 0, 0));
        const py = prevDate.getUTCFullYear();
        const pm = String(prevDate.getUTCMonth() + 1).padStart(2, '0');
        const lastDayOfPrevMonth = new Date(Date.UTC(y, m - 1, 0, 12, 0, 0)).getUTCDate();
        start = `${py}-${pm}-01`;
        end = `${py}-${pm}-${String(lastDayOfPrevMonth).padStart(2, '0')}`;
      } else if (supplierDateRange === 'custom') {
        start = supplierCustomStartDate;
        end = supplierCustomEndDate;
      }

      const params = {};
      if (start) params.startDate = start;
      if (end) params.endDate = end;

      const res = await api.get('/finance/suppliers', { params });
      setSuppliers(Array.isArray(res.data) ? res.data : []);
    } catch {
      toast.error('Error al cargar proveedores');
    } finally {
      setLoadingSuppliers(false);
    }
  }, [supplierDateRange, supplierCustomStartDate, supplierCustomEndDate]);

  const loadTeamMembers = useCallback(async () => {
    setLoadingTeam(true);
    try {
      let start = undefined;
      let end = undefined;
      const todayStr = getCaracasTodayStr();
      const [y, m, d] = todayStr.split('-').map(Number);
      const baseUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));

      const fmt = (dt) => {
        const cy = dt.getUTCFullYear();
        const cm = String(dt.getUTCMonth() + 1).padStart(2, '0');
        const cd = String(dt.getUTCDate()).padStart(2, '0');
        return `${cy}-${cm}-${cd}`;
      };

      if (teamDateRange === 'today') {
        start = todayStr;
        end = todayStr;
      } else if (teamDateRange === 'this_week') {
        const dayOfWeek = baseUtc.getUTCDay() || 7;
        const monday = new Date(baseUtc.getTime() - (dayOfWeek - 1) * 24 * 60 * 60 * 1000);
        start = fmt(monday);
        end = todayStr;
      } else if (teamDateRange === 'this_month') {
        start = `${y}-${String(m).padStart(2, '0')}-01`;
        end = todayStr;
      } else if (teamDateRange === 'last_month') {
        const prevDate = new Date(Date.UTC(y, m - 2, 1, 12, 0, 0));
        const py = prevDate.getUTCFullYear();
        const pm = String(prevDate.getUTCMonth() + 1).padStart(2, '0');
        const lastDayOfPrevMonth = new Date(Date.UTC(y, m - 1, 0, 12, 0, 0)).getUTCDate();
        start = `${py}-${pm}-01`;
        end = `${py}-${pm}-${String(lastDayOfPrevMonth).padStart(2, '0')}`;
      } else if (teamDateRange === 'custom') {
        start = teamCustomStartDate;
        end = teamCustomEndDate;
      }

      const params = {};
      if (start) params.startDate = start;
      if (end) params.endDate = end;

      const res = await api.get('/finance/team-payroll', { params });
      setTeamMembers(Array.isArray(res.data) ? res.data : []);
    } catch {
      toast.error('Error al cargar miembros del equipo');
    } finally {
      setLoadingTeam(false);
    }
  }, [teamDateRange, teamCustomStartDate, teamCustomEndDate]);

  const loadAccounts = useCallback(async () => {
    setLoadingAccounts(true);
    try {
      const res = await api.get('/finance/accounts');
      setAccounts(Array.isArray(res.data) ? res.data : []);
    } catch {
      toast.error('Error al cargar cuentas');
    } finally {
      setLoadingAccounts(false);
    }
  }, []);

  const loadMovements = useCallback(async () => {
    setLoadingMovements(true);
    try {
      const params = {};
      if (movementFilterType !== 'all') params.type = movementFilterType;
      if (movementFilterCat !== 'all') params.category = movementFilterCat;
      if (movementFilterAccount !== 'all') params.accountId = movementFilterAccount;
      if (movementFilterSupplier !== 'all') params.supplierId = movementFilterSupplier;
      if (movementFilterRegister !== 'all') params.moneyRegister = movementFilterRegister;
      if (movementSearch.trim()) params.q = movementSearch.trim();

      const res = await api.get('/finance/movements', { params });
      setMovements(Array.isArray(res.data) ? res.data : []);
    } catch {
      toast.error('Error al cargar movimientos');
    } finally {
      setLoadingMovements(false);
    }
  }, [movementFilterType, movementFilterCat, movementFilterAccount, movementFilterSupplier, movementFilterRegister, movementSearch]);

  useEffect(() => {
    loadCierre();
    loadOverview();
    loadSuppliers();
    loadTeamMembers();
    loadAccounts();
    loadMovements();
  }, [loadCierre, loadOverview, loadSuppliers, loadTeamMembers, loadAccounts, loadMovements]);

  // Open simplified expense modal
  const openNewExpense = (prefill = {}) => {
    const defaultAcc = accounts.find((a) => a.currency === 'USD') || accounts[0];
    setExpenseForm({
      category: prefill.category || 'materia_prima',
      supplier_id: prefill.supplier_id || '',
      recipient_name: prefill.recipient_name || '',
      concept: prefill.concept || '',
      origin_account_id: prefill.origin_account_id || defaultAcc?.id || '',
      amount_currency: defaultAcc?.currency === 'VES' ? 'VES' : 'USD',
      amount: prefill.amount || '',
      exchange_rate: rate || 36.5,
      rate_type: 'bcv',
      movement_date: financeDate,
      money_register: prefill.money_register || (prefill.category === 'delivery_empresa' ? 'delivery' : 'negocio'),
    });
    setShowExpenseModal(true);
  };

  // Open transform modal
  const openNewTransform = () => {
    const bcvAcc = accounts.find((a) => a.currency === 'VES') || accounts[0];
    const usdtAcc = accounts.find((a) => a.currency === 'USDT' || a.type === 'binance_usdt') || accounts[1];
    setTransformForm({
      transform_type: 'ves_to_usdt',
      origin_account_id: bcvAcc?.id || '',
      dest_account_id: usdtAcc?.id || '',
      amount_origin: '',
      amount_dest: '',
      exchange_rate: rate ? Number((rate * 1.02).toFixed(2)) : 37.5,
      concept: 'Cambio de Bolívares a USDT (Binance P2P)',
      movement_date: financeDate,
    });
    setShowTransformModal(true);
  };

  // Save Expense
  const handleSaveExpense = async (e) => {
    e?.preventDefault();
    const amt = parseFloat(expenseForm.amount);
    if (isNaN(amt) || amt <= 0) {
      toast.error('Ingresa un monto válido');
      return;
    }

    const exRate = parseFloat(expenseForm.exchange_rate) || rate || 36.5;
    let amtUsd = 0;
    let amtVes = 0;

    if (expenseForm.amount_currency === 'VES') {
      amtVes = amt;
      amtUsd = Math.round((amt / exRate) * 100) / 100;
    } else {
      amtUsd = amt;
      amtVes = Math.round(amt * exRate * 100) / 100;
    }

    // Auto resolve recipient if supplier selected
    let recName = expenseForm.recipient_name;
    if (expenseForm.supplier_id) {
      const sup = suppliers.find((s) => s.id === expenseForm.supplier_id);
      if (sup && !recName) recName = sup.name;
    }

    try {
      await api.post('/finance/movements', {
        type: 'gasto',
        category: expenseForm.category,
        supplier_id: expenseForm.supplier_id || null,
        recipient_name: recName,
        concept: expenseForm.concept,
        amount_usd: amtUsd,
        amount_ves: amtVes,
        exchange_rate: exRate,
        rate_type: expenseForm.rate_type,
        origin_account_id: expenseForm.origin_account_id || null,
        movement_date: expenseForm.movement_date,
        money_register: expenseForm.money_register || 'negocio',
      });

      toast.success('Gasto registrado con éxito');
      setShowExpenseModal(false);
      loadOverview();
      loadMovements();
      loadAccounts();
      loadSuppliers();
      loadTeamMembers();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error al guardar gasto');
    }
  };

  // Save Transform (Exchange)
  const handleSaveTransform = async (e) => {
    e?.preventDefault();
    if (!transformForm.origin_account_id || !transformForm.dest_account_id) {
      toast.error('Selecciona la cuenta de origen y destino');
      return;
    }
    if (transformForm.origin_account_id === transformForm.dest_account_id) {
      toast.error('La cuenta origen y destino deben ser distintas');
      return;
    }

    const amtOrigin = parseFloat(transformForm.amount_origin);
    const amtDest = parseFloat(transformForm.amount_dest);
    const exRate = parseFloat(transformForm.exchange_rate);

    if (isNaN(amtOrigin) || amtOrigin <= 0) {
      toast.error('Ingresa el monto que sale');
      return;
    }

    const originAcc = accounts.find((a) => a.id === transformForm.origin_account_id);
    const destAcc = accounts.find((a) => a.id === transformForm.dest_account_id);

    let amtUsd = 0;
    let amtVes = 0;

    if (originAcc?.currency === 'VES') {
      amtVes = amtOrigin;
      amtUsd = !isNaN(amtDest) && amtDest > 0 ? amtDest : Math.round((amtOrigin / (exRate || 1)) * 100) / 100;
    } else {
      amtUsd = amtOrigin;
      amtVes = !isNaN(amtDest) && amtDest > 0 ? amtDest : Math.round(amtOrigin * (exRate || 1) * 100) / 100;
    }

    try {
      await api.post('/finance/movements', {
        type: 'transformar',
        category: 'cambio_divisa',
        concept: transformForm.concept || `Cambio ${originAcc?.name} -> ${destAcc?.name}`,
        amount_usd: amtUsd,
        amount_ves: amtVes,
        exchange_rate: exRate || rate,
        origin_account_id: transformForm.origin_account_id,
        dest_account_id: transformForm.dest_account_id,
        movement_date: transformForm.movement_date,
      });

      toast.success('Transformación registrada exitosamente');
      setShowTransformModal(false);
      loadOverview();
      loadMovements();
      loadAccounts();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error al transformar');
    }
  };

  // Helper to copy text with feedback
  const handleCopyText = (text, key) => {
    if (!text) return;
    navigator.clipboard?.writeText(text);
    setCopiedFieldKey(key);
    toast.success(`Copiado: ${text}`);
    setTimeout(() => {
      setCopiedFieldKey(null);
    }, 2000);
  };

  // Helper to parse bank info into Pago Móvil pieces (backward compatible)
  const parseSupplierPagoMovil = (sup) => {
    let bank = '';
    let rifCi = sup.rif_ci || '';
    let phone = sup.phone || '';

    // Check if bank_info has JSON format or delimiter format
    if (sup.bank_info) {
      try {
        const parsed = JSON.parse(sup.bank_info);
        if (parsed && typeof parsed === 'object') {
          return {
            bank: parsed.bank || '',
            rifCi: parsed.rif_ci || rifCi,
            phone: parsed.phone || phone,
          };
        }
      } catch {
        // Plain string fallback
        bank = sup.bank_info;
      }
    }

    return { bank, rifCi, phone };
  };

  // Save Supplier
  const handleSaveSupplier = async (e) => {
    e?.preventDefault();
    if (!supplierForm.name.trim()) {
      toast.error('El nombre del proveedor es obligatorio');
      return;
    }

    const pmPayload = {
      bank: supplierForm.pm_bank?.trim() || '',
      rif_ci: supplierForm.pm_id?.trim() || '',
      phone: supplierForm.pm_phone?.trim() || '',
    };

    const payload = {
      name: supplierForm.name.trim(),
      category: 'materia_prima', // Default category internally
      phone: pmPayload.phone || null,
      rif_ci: pmPayload.rif_ci || null,
      bank_info: JSON.stringify(pmPayload),
      notes: supplierForm.notes?.trim() || null,
    };

    try {
      if (editingSupplier) {
        await api.put(`/finance/suppliers/${editingSupplier.id}`, payload);
        toast.success('Proveedor actualizado');
      } else {
        const res = await api.post('/finance/suppliers', payload);
        toast.success('Proveedor registrado');
        // If we were inside expense modal, select this new provider
        if (showExpenseModal && res.data?.id) {
          setExpenseForm((prev) => ({
            ...prev,
            supplier_id: res.data.id,
            recipient_name: res.data.name,
            category: 'materia_prima',
          }));
        }
      }
      setShowSupplierModal(false);
      setEditingSupplier(null);
      loadSuppliers();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error al guardar proveedor');
    }
  };

  // Execute Supplier Deletion
  const confirmDeleteSupplier = async () => {
    if (!supplierToDelete) return;
    try {
      await api.delete(`/finance/suppliers/${supplierToDelete.id}`);
      toast.success('Proveedor eliminado');
      setSupplierToDelete(null);
      loadSuppliers();
      loadMovements();
    } catch {
      toast.error('Error al eliminar proveedor');
    }
  };

  // Open Team Member Pago Móvil Editor
  const openEditTeamMemberPm = (member) => {
    const pmParsed = parseSupplierPagoMovil(member);
    setEditingTeamMember(member);
    setTeamMemberPmForm({
      pm_bank: pmParsed.bank || '',
      pm_id: pmParsed.rifCi || member.rif_ci || '',
      pm_phone: pmParsed.phone || member.phone || '',
    });
    setShowTeamMemberPmModal(true);
  };

  // Save Team Member Pago Móvil
  const handleSaveTeamMemberPm = async (e) => {
    e?.preventDefault();
    if (!editingTeamMember) return;
    setSavingTeamMemberPm(true);
    try {
      const payload = {
        bank: teamMemberPmForm.pm_bank?.trim() || '',
        rif_ci: teamMemberPmForm.pm_id?.trim() || '',
        phone: teamMemberPmForm.pm_phone?.trim() || '',
      };

      const res = await api.put(`/finance/team-payroll/${editingTeamMember.id}/pago-movil`, payload);

      // Update local teamMembers state immediately
      setTeamMembers((prev) =>
        prev.map((m) =>
          m.id === editingTeamMember.id
            ? {
                ...m,
                bank_info: res.data.bank_info,
                rif_ci: res.data.rif_ci,
                phone: res.data.phone,
              }
            : m
        )
      );

      toast.success(`Pago Móvil guardado para ${editingTeamMember.name}`);
      setShowTeamMemberPmModal(false);
      setEditingTeamMember(null);
    } catch (err) {
      console.error('Error saving team member pago movil:', err);
      toast.error(err.response?.data?.detail || 'Error al guardar datos de Pago Móvil');
    } finally {
      setSavingTeamMemberPm(false);
    }
  };

  // Save Account
  const handleSaveAccount = async (e) => {
    e?.preventDefault();
    if (!accountForm.name.trim()) {
      toast.error('Escribe el nombre de la cuenta');
      return;
    }

    try {
      if (editingAccount) {
        await api.put(`/finance/accounts/${editingAccount.id}`, accountForm);
        toast.success('Cuenta actualizada');
      } else {
        await api.post('/finance/accounts', accountForm);
        toast.success('Cuenta creada');
      }
      setShowAccountModal(false);
      setEditingAccount(null);
      loadAccounts();
      loadOverview();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error al guardar cuenta');
    }
  };

  // Set Company Revenue Destination Wallet
  const handleSetRevenueDestination = async (accountId) => {
    if (!accountId) return;
    try {
      await api.put(`/finance/accounts/${accountId}/set-revenue-destination`);
      toast.success('Billetera receptora de ganancias actualizada exitosamente');
      loadAccounts();
      loadOverview();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error al cambiar billetera de ganancias');
    }
  };

  // Execute Account Deletion
  const confirmDeleteAccount = async () => {
    if (!accountToDelete) return;
    try {
      await api.delete(`/finance/accounts/${accountToDelete.id}`);
      toast.success('Cuenta eliminada exitosamente');
      setAccountToDelete(null);
      loadAccounts();
      loadOverview();
      loadMovements();
    } catch {
      toast.error('Error al eliminar cuenta');
    }
  };

  // Execute Movement Deletion
  const confirmDeleteMovement = async () => {
    if (!movementToDelete) return;
    try {
      await api.delete(`/finance/movements/${movementToDelete.id}`);
      toast.success('Movimiento eliminado');
      setMovementToDelete(null);
      loadMovements();
      loadOverview();
      loadAccounts();
      loadSuppliers();
      loadTeamMembers();
    } catch {
      toast.error('Error al eliminar movimiento');
    }
  };

  // Filtered suppliers
  const filteredSuppliers = useMemo(() => {
    if (!supplierSearch.trim()) return suppliers;
    const q = supplierSearch.toLowerCase();
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.phone && s.phone.includes(q)) ||
        (s.rif_ci && s.rif_ci.toLowerCase().includes(q)) ||
        (s.bank_info && s.bank_info.toLowerCase().includes(q))
    );
  }, [suppliers, supplierSearch]);

  // Filtered team members (including drivers)
  const filteredTeamMembers = useMemo(() => {
    if (!teamSearch.trim()) return teamMembers;
    const q = teamSearch.toLowerCase();
    return teamMembers.filter(
      (t) =>
        t.name?.toLowerCase().includes(q) ||
        (t.username && t.username.toLowerCase().includes(q)) ||
        (t.role && t.role.toLowerCase().includes(q))
    );
  }, [teamMembers, teamSearch]);

  const selectedSupplierObj = suppliers.find((s) => s.id === expenseForm.supplier_id);

  return (
    <div className="space-y-6" data-testid="finance-manager-root">
      {/* ── TOP HEADER & ACTIONS ── */}
      <div className="bg-white rounded-[1.8rem] border border-[#501122]/10 p-4 sm:p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-heading text-2xl text-[#501122] flex items-center gap-2.5">
              <Wallet className="h-6 w-6 text-[#501122]" /> Control Financiero y Finanzas
            </h2>
            <p className="text-xs text-[#78686C] mt-1">
              Control de gastos, proveedores, utilidades netas de empresa, cierre diario y cuentas
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => openNewExpense()}
              className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs font-semibold h-9 px-4 gap-1.5 shadow-xs transition-transform active:scale-95"
            >
              <TrendingDown className="h-4 w-4" /> Registrar Gasto
            </Button>
            <Button
              onClick={openNewTransform}
              variant="outline"
              className="border-[#501122]/20 text-[#501122] hover:bg-[#F3EBE0]/50 rounded-full text-xs font-medium h-9 px-4 gap-1.5 transition-transform active:scale-95"
            >
              <ArrowRightLeft className="h-4 w-4 text-[#C27A29]" /> Cambiar Divisas (P2P)
            </Button>
          </div>
        </div>

        {/* Modular Navigation Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pt-4 mt-4 border-t border-[#501122]/5 scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveTab('control')}
            className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
              activeTab === 'control'
                ? 'bg-[#501122] text-white shadow-xs'
                : 'text-[#78686C] hover:text-[#501122] hover:bg-[#F3EBE0]/40'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            Control de Empresa & Ganancias
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('proveedores')}
            className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
              activeTab === 'proveedores'
                ? 'bg-[#501122] text-white shadow-xs'
                : 'text-[#78686C] hover:text-[#501122] hover:bg-[#F3EBE0]/40'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Proveedores ({suppliers.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('equipo')}
            className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
              activeTab === 'equipo'
                ? 'bg-[#501122] text-white shadow-xs'
                : 'text-[#78686C] hover:text-[#501122] hover:bg-[#F3EBE0]/40'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            Equipo & Nómina ({teamMembers.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('cierre')}
            className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
              activeTab === 'cierre'
                ? 'bg-[#501122] text-white shadow-xs'
                : 'text-[#78686C] hover:text-[#501122] hover:bg-[#F3EBE0]/40'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            Cierre de Caja
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('movimientos')}
            className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
              activeTab === 'movimientos'
                ? 'bg-[#501122] text-white shadow-xs'
                : 'text-[#78686C] hover:text-[#501122] hover:bg-[#F3EBE0]/40'
            }`}
          >
            <Receipt className="h-3.5 w-3.5" />
            Movimientos ({movements.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('cuentas')}
            className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
              activeTab === 'cuentas'
                ? 'bg-[#501122] text-white shadow-xs'
                : 'text-[#78686C] hover:text-[#501122] hover:bg-[#F3EBE0]/40'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            Cuentas
          </button>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── TAB 1: CONTROL FINANCIERO DE EMPRESA ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {activeTab === 'control' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          {/* Period selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-[#501122]/10 p-3.5">
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
              {[
                { id: 'today', label: 'Hoy' },
                { id: 'this_week', label: 'Esta Semana' },
                { id: 'this_month', label: 'Este Mes' },
                { id: 'last_month', label: 'Mes Anterior' },
                { id: 'custom', label: 'Personalizado' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setOverviewRange(p.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                    overviewRange === p.id
                      ? 'bg-[#501122] text-white shadow-xs'
                      : 'text-[#78686C] hover:bg-[#F3EBE0]/60'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {overviewRange === 'custom' && (
              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="bg-white border-[#501122]/15 h-8 rounded-xl px-2 text-xs"
                />
                <span className="text-xs text-[#78686C]">a</span>
                <Input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="bg-white border-[#501122]/15 h-8 rounded-xl px-2 text-xs"
                />
              </div>
            )}

            <Button
              variant="outline"
              size="sm"
              onClick={loadOverview}
              disabled={loadingOverview}
              className="border-[#501122]/15 text-[#501122] rounded-full h-8 px-3 text-xs"
            >
              {loadingOverview ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
            </Button>
          </div>

          {loadingOverview && !overviewData ? (
            <div className="flex justify-center py-20">
              <Loader2 className="h-7 w-7 animate-spin text-[#501122]" />
            </div>
          ) : !overviewData ? (
            <p className="text-center py-20 text-[#78686C]">Sin datos financieros registrados</p>
          ) : (
            <>
              {/* Top 3 KPI Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Income */}
                <div className="bg-white rounded-[1.6rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#3F634A]">Ingresos de la Empresa</p>
                    <ArrowUpRight className="h-4 w-4 text-[#3F634A]" />
                  </div>
                  <p className="font-heading text-3xl text-[#3F634A]">
                    {formatUSD(overviewData.income.total_company_income_usd)}
                  </p>
                  <div className="mt-3 pt-3 border-t border-[#501122]/5 space-y-1 text-xs text-[#78686C]">
                    <div className="flex justify-between">
                      <span>Ventas de Tiramisú:</span>
                      <span className="font-medium text-[#501122]">{formatUSD(overviewData.income.revenue_products)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Margen Empresa Delivery ({overviewData.income.company_delivery_pct}%):</span>
                      <span className="font-medium text-[#501122]">{formatUSD(overviewData.income.company_delivery_profit)}</span>
                    </div>
                  </div>
                </div>

                {/* Expenses */}
                <div className="bg-white rounded-[1.6rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-red-500">Gastos Registrados</p>
                    <ArrowDownLeft className="h-4 w-4 text-red-500" />
                  </div>
                  <p className="font-heading text-3xl text-red-500">
                    {formatUSD(overviewData.expenses.total_usd)}
                  </p>
                  <div className="mt-3 pt-3 border-t border-[#501122]/5 space-y-1 text-xs text-[#78686C]">
                    <div className="flex justify-between">
                      <span>Equivalente en Bolívares:</span>
                      <span className="font-medium text-[#501122]">Bs. {Math.round(overviewData.expenses.total_ves || 0).toLocaleString('es-VE')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>En {overviewData.expenses.categories.filter((c) => c.amount_usd > 0).length} categorías activas</span>
                      <Button
                        onClick={() => openNewExpense()}
                        variant="ghost"
                        size="xs"
                        className="h-5 text-[10px] p-0 text-[#501122] font-semibold underline"
                      >
                        + Nuevo gasto
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Net Profit */}
                <div className="bg-gradient-to-br from-[#501122] to-[#360914] rounded-[1.6rem] p-5 text-white shadow-[0_10px_35px_rgba(80,17,34,0.18)]">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-white/60">Ganancia Real / Utilidad Neta</p>
                    <PiggyBank className="h-5 w-5 text-amber-300" />
                  </div>
                  <p className="font-heading text-4xl text-white mt-1">
                    {formatUSD(overviewData.net_profit.usd)}
                  </p>
                  <p className="text-xs text-amber-200 mt-1 font-mono">
                    ≈ Bs. {Math.round(overviewData.net_profit.ves || 0).toLocaleString('es-VE')}
                  </p>
                  <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between text-[11px] text-white/80">
                    <span className="flex items-center gap-1.5 font-medium truncate">
                      <Star className="h-3 w-3 fill-amber-300 text-amber-300 shrink-0" />
                      <span>Destino: <strong className="text-amber-200">{overviewData.revenue_destination_account?.name || 'Billetera asignada'}</strong></span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('cuentas')}
                      className="text-amber-300 hover:text-amber-100 underline text-[10px] font-semibold shrink-0"
                    >
                      Cambiar
                    </button>
                  </div>
                </div>
              </div>

              {/* Expenses Breakdown */}
              <div className="bg-white rounded-[1.6rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h4 className="font-heading text-base text-[#501122] flex items-center gap-2">
                      <TrendingDown className="h-4 w-4 text-red-500" /> Gastos por Categoría
                    </h4>
                    <p className="text-xs text-[#78686C] mt-0.5">Distribución del gasto en el período seleccionado</p>
                  </div>
                  <Button
                    onClick={() => setOpenAddCategoryModal(true)}
                    size="sm"
                    className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs h-8 px-3 gap-1 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Agregar Categoría
                  </Button>
                </div>

                {(() => {
                  const apiMap = new Map();
                  if (overviewData?.expenses?.categories) {
                    overviewData.expenses.categories.forEach((c) => {
                      apiMap.set(c.key, c);
                    });
                  }

                  const displayCategories = activeExpenseCategories.map((cat) => {
                    const stats = apiMap.get(cat.id) || { amount_usd: 0, amount_ves: 0, count: 0 };
                    return {
                      ...cat,
                      amount_usd: stats.amount_usd || 0,
                      amount_ves: stats.amount_ves || 0,
                      count: stats.count || 0,
                    };
                  });

                  // Add any extra category returned by API if it's NOT deleted AND has movements
                  if (overviewData?.expenses?.categories) {
                    overviewData.expenses.categories.forEach((c) => {
                      if (
                        !deletedCategoryIds.includes(c.key) &&
                        !displayCategories.some((item) => item.id === c.key) &&
                        (c.count > 0 || c.amount_usd > 0)
                      ) {
                        displayCategories.push({
                          id: c.key,
                          label: c.label,
                          color: c.color || '#501122',
                          iconName: 'Package',
                          amount_usd: c.amount_usd || 0,
                          amount_ves: c.amount_ves || 0,
                          count: c.count || 0,
                        });
                      }
                    });
                  }

                  const totalExpUsd = overviewData?.expenses?.total_usd || 0;

                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {displayCategories.map((cat) => {
                        const IconComp = getCategoryIcon(cat.iconName);
                        const pct = totalExpUsd > 0 ? Math.round((cat.amount_usd / totalExpUsd) * 100) : 0;

                        return (
                          <div
                            key={cat.id}
                            className="p-4 rounded-2xl border border-[#501122]/10 bg-[#FAF6F0]/40 flex flex-col justify-between hover:border-[#501122]/25 transition-all shadow-2xs"
                          >
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-2.5 min-w-0 pr-2">
                                <div
                                  className="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0"
                                  style={{ backgroundColor: cat.color || '#501122' }}
                                >
                                  <IconComp className="h-4 w-4" />
                                </div>
                                <div className="min-w-0">
                                  <p className="font-semibold text-xs text-[#501122] truncate">{cat.label}</p>
                                  <p className="text-[10px] text-[#78686C]">{cat.count} {cat.count === 1 ? 'gasto' : 'gastos'}</p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/5 text-[#78686C] mr-0.5">
                                  {pct}%
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditCategory(cat)}
                                  title={`Editar categoría ${cat.label}`}
                                  className="p-1 rounded-lg text-[#78686C] hover:text-[#501122] hover:bg-black/5 transition-colors cursor-pointer"
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCategoryToDelete({ id: cat.id, label: cat.label })}
                                  title={`Eliminar categoría ${cat.label}`}
                                  className="p-1 rounded-lg text-[#78686C] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="mt-3 pt-3 border-t border-[#501122]/5 flex items-baseline justify-between">
                              <p className="font-heading text-xl text-[#501122]">{formatUSD(cat.amount_usd)}</p>
                              <p className="text-[11px] font-mono text-[#78686C]">
                                Bs. {Math.round(cat.amount_ves || 0).toLocaleString('es-VE')}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </>
          )}
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── TAB 2: PROVEEDORES ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {activeTab === 'proveedores' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          {/* Header and Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-heading text-xl text-[#501122] flex items-center gap-2">
                <Users className="h-5 w-5 text-[#501122]" /> Directorio de Proveedores
              </h3>
              <p className="text-xs text-[#78686C]">
                Gestiona tus proveedores, datos de Pago Móvil con copiado rápido y control de pagos acumulados.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative min-w-[200px]">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#78686C]" />
                <Input
                  placeholder="Buscar proveedor o RIF..."
                  value={supplierSearch}
                  onChange={(e) => setSupplierSearch(e.target.value)}
                  className="pl-8 bg-white border-[#501122]/15 h-9 rounded-xl text-xs"
                />
              </div>

              <Button
                onClick={() => {
                  setEditingSupplier(null);
                  setSupplierForm({
                    name: '',
                    pm_bank: '',
                    pm_id: '',
                    pm_phone: '',
                    notes: '',
                  });
                  setShowSupplierModal(true);
                }}
                className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs h-9 px-4 gap-1.5 shrink-0"
              >
                <PlusCircle className="h-4 w-4" /> Nuevo Proveedor
              </Button>
            </div>
          </div>

          {/* Date Filter Bar for Suppliers */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-[#501122]/10 p-3">
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
              <span className="text-[11px] font-semibold text-[#78686C] mr-1 shrink-0 flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5 text-[#501122]" /> Período de Pagos:
              </span>
              {[
                { id: 'all', label: 'Histórico Total' },
                { id: 'today', label: 'Hoy' },
                { id: 'this_week', label: 'Esta Semana' },
                { id: 'this_month', label: 'Este Mes' },
                { id: 'last_month', label: 'Mes Anterior' },
                { id: 'custom', label: 'Personalizado' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSupplierDateRange(p.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                    supplierDateRange === p.id
                      ? 'bg-[#501122] text-white shadow-xs'
                      : 'text-[#78686C] hover:text-[#501122] hover:bg-[#F3EBE0]/40'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {supplierDateRange === 'custom' && (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={supplierCustomStartDate}
                  onChange={(e) => setSupplierCustomStartDate(e.target.value)}
                  className="bg-[#FAF6F0] border border-[#501122]/15 rounded-xl px-2.5 py-1 text-xs text-[#501122]"
                />
                <span className="text-xs text-[#78686C]">a</span>
                <input
                  type="date"
                  value={supplierCustomEndDate}
                  onChange={(e) => setSupplierCustomEndDate(e.target.value)}
                  className="bg-[#FAF6F0] border border-[#501122]/15 rounded-xl px-2.5 py-1 text-xs text-[#501122]"
                />
              </div>
            )}
          </div>

          {/* Suppliers Cards Grid */}
          {loadingSuppliers && suppliers.length === 0 ? (
            <div className="flex justify-center py-20">
              <Loader2 className="h-7 w-7 animate-spin text-[#501122]" />
            </div>
          ) : filteredSuppliers.length === 0 ? (
            <div className="bg-white rounded-3xl border border-[#501122]/10 p-12 text-center space-y-3">
              <p className="text-sm text-[#78686C]">
                {supplierSearch ? 'No se encontraron proveedores con esa búsqueda.' : 'Aún no has registrado ningún proveedor.'}
              </p>
              <Button
                onClick={() => {
                  setEditingSupplier(null);
                  setSupplierForm({
                    name: '',
                    pm_bank: '',
                    pm_id: '',
                    pm_phone: '',
                    notes: '',
                  });
                  setShowSupplierModal(true);
                }}
                className="bg-[#501122] text-white rounded-full text-xs h-8 px-4"
              >
                + Registrar Primer Proveedor
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredSuppliers.map((sup) => {
                const pm = parseSupplierPagoMovil(sup);

                return (
                  <div
                    key={sup.id}
                    className="bg-white rounded-2xl border border-[#501122]/10 p-4 shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between"
                  >
                    <div>
                      {/* Header (No internal border line) */}
                      <div className="flex items-center justify-between gap-2 pb-1.5">
                        <h4 className="font-heading font-bold text-base text-[#501122] truncate flex-1">{sup.name}</h4>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const pmParsed = parseSupplierPagoMovil(sup);
                              setEditingSupplier(sup);
                              setSupplierForm({
                                name: sup.name,
                                pm_bank: pmParsed.bank,
                                pm_id: pmParsed.rifCi,
                                pm_phone: pmParsed.phone,
                                notes: sup.notes || '',
                              });
                              setShowSupplierModal(true);
                            }}
                            className="p-1 text-[#78686C] hover:text-[#501122] rounded-md hover:bg-[#F3EBE0]/60"
                            title="Editar proveedor"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setSupplierToDelete(sup)}
                            className="p-1 text-[#78686C] hover:text-red-600 rounded-md hover:bg-red-50"
                            title="Eliminar proveedor"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Pago Móvil Compact Details (Clean container, no internal border lines) */}
                      <div className="mt-1 space-y-1.5 text-xs bg-[#FAF6F0]/70 p-3 rounded-xl">
                        {/* Banco */}
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="text-[10px] text-[#78686C] font-medium shrink-0">Banco:</span>
                          <div className="flex items-center gap-1.5 min-w-0 max-w-[70%] justify-end">
                            <span className="font-medium text-[#501122] truncate text-right">
                              {pm.bank || '-'}
                            </span>
                            {pm.bank && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(pm.bank, `${sup.id}-bank`)}
                                className="p-1 hover:bg-white rounded text-[#78686C] hover:text-[#501122] shrink-0"
                                title="Copiar Banco"
                              >
                                {copiedFieldKey === `${sup.id}-bank` ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* CI / RIF */}
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="text-[10px] text-[#78686C] font-medium shrink-0">CI/RIF:</span>
                          <div className="flex items-center gap-1.5 min-w-0 max-w-[70%] justify-end">
                            <span className="font-mono font-semibold text-[#501122] truncate text-right">
                              {pm.rifCi || '-'}
                            </span>
                            {pm.rifCi && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(pm.rifCi, `${sup.id}-id`)}
                                className="p-1 hover:bg-white rounded text-[#78686C] hover:text-[#501122] shrink-0"
                                title="Copiar Cédula / RIF"
                              >
                                {copiedFieldKey === `${sup.id}-id` ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Teléfono */}
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="text-[10px] text-[#78686C] font-medium shrink-0">Teléfono:</span>
                          <div className="flex items-center gap-1.5 min-w-0 max-w-[70%] justify-end">
                            <span className="font-mono font-semibold text-[#501122] truncate text-right">
                              {pm.phone || '-'}
                            </span>
                            {pm.phone && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(pm.phone, `${sup.id}-phone`)}
                                className="p-1 hover:bg-white rounded text-[#78686C] hover:text-[#501122] shrink-0"
                                title="Copiar Teléfono"
                              >
                                {copiedFieldKey === `${sup.id}-phone` ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {sup.notes && (
                          <p className="text-[10px] italic text-[#78686C] pt-1 truncate">
                            "{sup.notes}"
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Stats & Actions (Clean layout, enlarged amount) */}
                    <div className="mt-3 pt-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[9px] uppercase tracking-wider font-bold text-[#78686C] block leading-none">Pagado</span>
                        <span className="font-heading font-bold text-lg sm:text-xl text-[#3F634A] leading-tight block">
                          {formatUSD(sup.total_paid_usd)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          onClick={() => setViewingSupplierHistory(sup)}
                          variant="outline"
                          size="sm"
                          className="border-[#501122]/20 text-[#501122] rounded-full text-xs h-7.5 px-3"
                          title="Ver historial de pagos"
                        >
                          Historial
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── TAB 2.5: EQUIPO & PAGOS DE NÓMINA ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {activeTab === 'equipo' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          {/* Header and Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-heading text-xl text-[#501122] flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-[#501122]" /> Miembros del Equipo y Nómina
              </h3>
              <p className="text-xs text-[#78686C]">
                Control de pagos de sueldos, comisiones y adelantos de nómina a los miembros del personal.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative min-w-[200px]">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#78686C]" />
                <Input
                  placeholder="Buscar miembro del equipo..."
                  value={teamSearch}
                  onChange={(e) => setTeamSearch(e.target.value)}
                  className="pl-8 bg-white border-[#501122]/15 h-9 rounded-xl text-xs"
                />
              </div>

              <Button
                onClick={() => {
                  openNewExpense({
                    category: 'nomina',
                    concept: 'Pago de Nómina',
                  });
                }}
                className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs h-9 px-4 gap-1.5 shrink-0"
              >
                <PlusCircle className="h-4 w-4" /> Registrar Pago Nómina
              </Button>
            </div>
          </div>

          {/* Date Filter Bar for Team Payroll */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-[#501122]/10 p-3">
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
              <span className="text-[11px] font-semibold text-[#78686C] mr-1 shrink-0 flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5 text-[#501122]" /> Período de Nómina:
              </span>
              {[
                { id: 'all', label: 'Histórico Total' },
                { id: 'today', label: 'Hoy' },
                { id: 'this_week', label: 'Esta Semana' },
                { id: 'this_month', label: 'Este Mes' },
                { id: 'last_month', label: 'Mes Anterior' },
                { id: 'custom', label: 'Personalizado' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setTeamDateRange(p.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                    teamDateRange === p.id
                      ? 'bg-[#501122] text-white shadow-xs'
                      : 'text-[#78686C] hover:text-[#501122] hover:bg-[#F3EBE0]/40'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {teamDateRange === 'custom' && (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={teamCustomStartDate}
                  onChange={(e) => setTeamCustomStartDate(e.target.value)}
                  className="bg-[#FAF6F0] border border-[#501122]/15 rounded-xl px-2.5 py-1 text-xs text-[#501122]"
                />
                <span className="text-xs text-[#78686C]">a</span>
                <input
                  type="date"
                  value={teamCustomEndDate}
                  onChange={(e) => setTeamCustomEndDate(e.target.value)}
                  className="bg-[#FAF6F0] border border-[#501122]/15 rounded-xl px-2.5 py-1 text-xs text-[#501122]"
                />
              </div>
            )}
          </div>

          {/* Team Cards Grid */}
          {loadingTeam && teamMembers.length === 0 ? (
            <div className="flex justify-center py-20">
              <Loader2 className="h-7 w-7 animate-spin text-[#501122]" />
            </div>
          ) : filteredTeamMembers.length === 0 ? (
            <div className="bg-white rounded-3xl border border-[#501122]/10 p-12 text-center space-y-3">
              <p className="text-sm text-[#78686C]">
                {teamSearch ? 'No se encontraron miembros con esa búsqueda.' : 'No hay registros de miembros del equipo.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredTeamMembers.map((member) => {
                const roleLabel =
                  member.role === 'admin'
                    ? 'Administrador'
                    : member.role === 'kitchen'
                    ? 'Cocina / Operaciones'
                    : member.role === 'delivery'
                    ? 'Repartidor'
                    : 'Personal';

                const pm = parseSupplierPagoMovil(member);

                return (
                  <div
                    key={member.id}
                    className="bg-white rounded-2xl border border-[#501122]/10 p-4 shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between"
                  >
                    <div>
                      {/* Header */}
                      <div className="flex items-center justify-between gap-2 pb-1.5">
                        <h4 className="font-heading font-bold text-base text-[#501122] truncate flex-1">{member.name}</h4>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#FAF6F0] text-[#501122] border border-[#501122]/10">
                            {roleLabel}
                          </span>
                          <button
                            type="button"
                            onClick={() => openEditTeamMemberPm(member)}
                            className="p-1 text-[#78686C] hover:text-[#501122] rounded-md hover:bg-[#F3EBE0]/60 transition-colors"
                            title="Editar datos de Pago Móvil"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Member Details */}
                      <div className="mt-1 space-y-1.5 text-xs bg-[#FAF6F0]/70 p-3 rounded-xl">
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="text-[10px] text-[#78686C] font-medium shrink-0">Usuario:</span>
                          <span className="font-medium text-[#501122] truncate text-right">
                            @{member.username}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="text-[10px] text-[#78686C] font-medium shrink-0">Pagos en período:</span>
                          <span className="font-semibold text-[#501122]">
                            {member.payments_count || member.recent_movements?.length || 0} pagos
                          </span>
                        </div>

                        {/* Pago Móvil section (same pattern as Proveedores) */}
                        <div className="pt-2 mt-2 border-t border-[#501122]/10 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-[#501122] flex items-center gap-1">
                              <CreditCard className="h-3 w-3 text-[#501122]" /> Pago Móvil
                            </span>
                            <button
                              type="button"
                              onClick={() => openEditTeamMemberPm(member)}
                              className="text-[10px] text-[#501122] hover:underline font-semibold"
                            >
                              {(pm.bank || pm.rifCi || pm.phone) ? 'Editar' : '+ Configurar'}
                            </button>
                          </div>

                          {/* Banco */}
                          <div className="flex items-center justify-between gap-1 text-[11px]">
                            <span className="text-[10px] text-[#78686C] font-medium shrink-0">Banco:</span>
                            <div className="flex items-center gap-1.5 min-w-0 max-w-[70%] justify-end">
                              <span className="font-medium text-[#501122] truncate text-right">
                                {pm.bank || '-'}
                              </span>
                              {pm.bank && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyText(pm.bank, `team-${member.id}-bank`)}
                                  className="p-1 hover:bg-white rounded text-[#78686C] hover:text-[#501122] shrink-0"
                                  title="Copiar Banco"
                                >
                                  {copiedFieldKey === `team-${member.id}-bank` ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>

                          {/* CI / RIF */}
                          <div className="flex items-center justify-between gap-1 text-[11px]">
                            <span className="text-[10px] text-[#78686C] font-medium shrink-0">CI/RIF:</span>
                            <div className="flex items-center gap-1.5 min-w-0 max-w-[70%] justify-end">
                              <span className="font-mono font-semibold text-[#501122] truncate text-right">
                                {pm.rifCi || '-'}
                              </span>
                              {pm.rifCi && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyText(pm.rifCi, `team-${member.id}-id`)}
                                  className="p-1 hover:bg-white rounded text-[#78686C] hover:text-[#501122] shrink-0"
                                  title="Copiar Cédula / RIF"
                                >
                                  {copiedFieldKey === `team-${member.id}-id` ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Teléfono */}
                          <div className="flex items-center justify-between gap-1 text-[11px]">
                            <span className="text-[10px] text-[#78686C] font-medium shrink-0">Teléfono:</span>
                            <div className="flex items-center gap-1.5 min-w-0 max-w-[70%] justify-end">
                              <span className="font-mono font-semibold text-[#501122] truncate text-right">
                                {pm.phone || '-'}
                              </span>
                              {pm.phone && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyText(pm.phone, `team-${member.id}-phone`)}
                                  className="p-1 hover:bg-white rounded text-[#78686C] hover:text-[#501122] shrink-0"
                                  title="Copiar Teléfono"
                                >
                                  {copiedFieldKey === `team-${member.id}-phone` ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Stats & Actions with spacious padding */}
                    <div className="mt-5 pt-3.5 pb-1 border-t border-[#501122]/10 flex items-center justify-between gap-3">
                      <div>
                        <span className="text-[9px] uppercase tracking-wider font-bold text-[#78686C] block leading-none">Pagado (Nómina)</span>
                        <span className="font-heading font-bold text-lg sm:text-xl text-[#3F634A] leading-tight block mt-1">
                          {formatUSD(member.total_paid_usd || 0)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 py-1">
                        <Button
                          onClick={() => setViewingTeamHistory(member)}
                          variant="outline"
                          size="sm"
                          className="border-[#501122]/20 text-[#501122] hover:bg-[#F3EBE0]/60 rounded-full text-xs h-9 px-4 py-2 font-medium transition-colors"
                          title="Ver historial de pagos"
                        >
                          Historial
                        </Button>
                        <Button
                          onClick={() => {
                            const isDriver = member.role === 'delivery' || member.role === 'repartidor';
                            openNewExpense({
                              category: isDriver ? 'delivery_empresa' : 'nomina',
                              recipient_name: member.name,
                              concept: isDriver ? `Pago a Repartidor - ${member.name}` : `Pago Nómina - ${member.name}`,
                              money_register: isDriver ? 'repartidores' : 'negocio',
                            });
                          }}
                          size="sm"
                          className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs h-9 px-4 py-2 font-semibold shadow-xs transition-colors"
                        >
                          <PlusCircle className="h-3.5 w-3.5 mr-1.5" /> Pagar
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── TAB 3: CIERRE DE CAJA ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {activeTab === 'cierre' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          <div className="flex flex-col space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-heading text-lg text-[#501122]">Cierre de Caja</h3>
                <p className="text-xs text-[#78686C]">
                  Facturación de productos, desglose de ventas y comisiones acumuladas de repartidores
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={loadCierre}
                disabled={loadingCierre}
                className="border-[#501122]/15 text-[#501122] rounded-full h-9 px-3 gap-1.5"
              >
                {loadingCierre ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                <span className="text-xs">Actualizar</span>
              </Button>
            </div>

            {/* Date Preset Filter Bar for Cierre */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-[#501122]/10 p-3">
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                <span className="text-[11px] font-semibold text-[#78686C] mr-1 shrink-0 flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-[#501122]" /> Período del Cierre:
                </span>
                {[
                  { id: 'today', label: 'Hoy' },
                  { id: 'yesterday', label: 'Ayer' },
                  { id: 'this_week', label: 'Esta Semana' },
                  { id: 'last_week', label: 'Semana Pasada' },
                  { id: 'this_month', label: 'Mes Actual' },
                  { id: 'last_month', label: 'Mes Pasado' },
                  { id: 'custom', label: 'Personalizado' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setCierrePreset(p.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                      cierrePreset === p.id
                        ? 'bg-[#501122] text-white shadow-xs'
                        : 'text-[#78686C] hover:text-[#501122] hover:bg-[#F3EBE0]/40'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {cierrePreset === 'custom' && (
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={cierreStartDate}
                    onChange={(e) => setCierreStartDate(e.target.value)}
                    className="bg-[#FAF6F0] border border-[#501122]/15 rounded-xl px-2.5 py-1 text-xs text-[#501122]"
                  />
                  <span className="text-xs text-[#78686C]">a</span>
                  <input
                    type="date"
                    value={cierreEndDate}
                    onChange={(e) => setCierreEndDate(e.target.value)}
                    className="bg-[#FAF6F0] border border-[#501122]/15 rounded-xl px-2.5 py-1 text-xs text-[#501122]"
                  />
                </div>
              )}
            </div>
          </div>

          {loadingCierre && !cierreData ? (
            <div className="flex justify-center py-20">
              <Loader2 className="h-7 w-7 animate-spin text-[#501122]" />
            </div>
          ) : !cierreData ? (
            <p className="text-center py-20 text-[#78686C]">Sin datos registrados para este período</p>
          ) : (
            <>
              {/* Totals */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="bg-[#501122] rounded-[1.5rem] p-5 shadow-[0_8px_30px_rgba(80,17,34,0.12)]">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-white/50">Facturación Total del Período</p>
                  <p className="font-heading text-4xl text-white mt-2">{formatUSD(cierreData.totals.revenue_total)}</p>
                  <p className="text-xs text-white/70 mt-1">{formatVES(cierreData.totals.revenue_total, rate)}</p>
                </div>
                <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                  <div className="flex items-center gap-3 mb-2">
                    <div className="w-10 h-10 rounded-xl bg-[#3F634A] flex items-center justify-center">
                      <IceCream2 className="h-5 w-5 text-white" />
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">Ventas Tiramisús</p>
                      <p className="font-heading text-2xl text-[#501122] mt-0.5">{formatUSD(cierreData.totals.revenue_products)}</p>
                    </div>
                  </div>
                  <p className="text-[10px] text-[#78686C]">Ingresos de productos (sin flete)</p>
                </div>
                <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                  <div className="flex items-center gap-3 mb-2">
                    <div className="w-10 h-10 rounded-xl bg-[#4285F4] flex items-center justify-center">
                      <Truck className="h-5 w-5 text-white" />
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">Delivery Cobrado</p>
                      <p className="font-heading text-2xl text-[#501122] mt-0.5">{formatUSD(cierreData.totals.revenue_delivery)}</p>
                    </div>
                  </div>
                  <p className="text-[10px] text-[#78686C]">Fletes cobrados a clientes</p>
                </div>
              </div>

              {/* Flavors summary */}
              <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                <p className="font-heading text-base text-[#501122] mb-3 flex items-center gap-2">
                  <IceCream2 className="h-4 w-4 text-[#501122]" /> Ventas por Sabor
                </p>
                {cierreData.flavors.length === 0 ? (
                  <p className="text-center py-6 text-[#78686C] text-xs">Sin ventas registradas en este período</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {cierreData.flavors.map((f) => (
                      <div key={f.id} className="flex items-center justify-between p-3 bg-[#F3EBE0]/30 rounded-2xl border border-[#501122]/5">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-[#501122] text-xs truncate">{f.name}</p>
                          <p className="text-[11px] text-[#78686C]">{f.quantity} {f.quantity === 1 ? 'porción' : 'porciones'}</p>
                        </div>
                        <p className="font-heading text-base text-[#3F634A] shrink-0">{formatUSD(f.revenue)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Delivery payouts */}
              <div className="bg-white rounded-[1.5rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)]">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <p className="font-heading text-base text-[#501122] flex items-center gap-2">
                      <Truck className="h-4 w-4 text-[#4285F4]" /> Pagos a Deliverys del Período
                    </p>
                  </div>
                </div>

                {(() => {
                  const deliveries = cierreData.deliveries || [];
                  const totalEarnedAll = cierreData.totals.total_driver_earnings ?? deliveries.reduce((s, d) => s + (d.earned || 0), 0);
                  const totalDeliveredAll = deliveries.reduce((s, d) => s + (d.delivered_count || 0), 0);

                  const includedDrivers = deliveries.filter((d) => !excludedDriverIds.includes(d.id));
                  const activeIncludedDrivers = includedDrivers.filter((d) => (d.delivered_count || 0) > 0);
                  const activeIncludedCount = activeIncludedDrivers.length;
                  const totalEarnedIncluded = activeIncludedDrivers.reduce((s, d) => s + (d.earned || 0), 0);
                  const avgEarned = activeIncludedCount > 0 ? Math.round((totalEarnedIncluded / activeIncludedCount) * 100) / 100 : 0;

                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                      <div className="bg-[#3F634A]/10 border border-[#3F634A]/20 rounded-2xl p-4">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#3F634A]">
                          Total Ganado por Deliverys
                        </p>
                        <p className="font-heading text-2xl text-[#3F634A] mt-1">{formatUSD(totalEarnedAll)}</p>
                        <p className="text-[10px] text-[#78686C] mt-0.5">{totalDeliveredAll} entregas realizadas en el período</p>
                      </div>

                      <div className="bg-[#4285F4]/10 border border-[#4285F4]/20 rounded-2xl p-4">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#1a56db]">
                          Promedio por Repartidor
                        </p>
                        <p className="font-heading text-2xl text-[#1a56db] mt-1">{formatUSD(avgEarned)}</p>
                        <p className="text-[10px] text-[#78686C] mt-0.5">
                          Calculado entre {activeIncludedCount} {activeIncludedCount === 1 ? 'repartidor activo' : 'repartidores activos'}
                          {excludedDriverIds.length > 0 && (
                            <span className="text-amber-700 font-medium ml-1">
                              ({excludedDriverIds.length} {excludedDriverIds.length === 1 ? 'excluido' : 'excluidos'})
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-2">
                  {cierreData.deliveries.length === 0 ? (
                    <p className="text-center py-6 text-[#78686C] text-xs">Sin entregas de repartidores en este período</p>
                  ) : (
                    cierreData.deliveries.map((d) => {
                      const isExpanded = expandedDelivery === d.id;
                      const isExcluded = excludedDriverIds.includes(d.id);
                      const orderList = d.orders || [];

                      return (
                        <div
                          key={d.id}
                          className={`bg-[#FAF6F0]/40 rounded-2xl border transition-all shadow-2xs ${
                            isExcluded ? 'border-amber-300/80 opacity-80 bg-amber-50/20' : 'border-[#501122]/10'
                          }`}
                        >
                          {/* Driver Header Row */}
                          <button
                            type="button"
                            onClick={() => setExpandedDelivery(isExpanded ? null : d.id)}
                            className="w-full p-3.5 flex items-center justify-between text-left hover:bg-[#501122]/5 transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-3">
                              {/* Checkbox to include/exclude driver from average */}
                              <div
                                className="flex items-center justify-center p-1 cursor-pointer"
                                onClick={(e) => e.stopPropagation()}
                                title={isExcluded ? 'Marcar para incluir en el promedio' : 'Desmarcar para excluir del promedio'}
                              >
                                <input
                                  type="checkbox"
                                  checked={!isExcluded}
                                  onChange={(e) => {
                                    e.stopPropagation();
                                    if (isExcluded) {
                                      setExcludedDriverIds(excludedDriverIds.filter((id) => id !== d.id));
                                    } else {
                                      setExcludedDriverIds([...excludedDriverIds, d.id]);
                                    }
                                  }}
                                  className="h-4 w-4 rounded border-[#501122]/30 text-[#501122] focus:ring-[#501122] cursor-pointer accent-[#501122]"
                                />
                              </div>

                              <div className="w-8 h-8 rounded-full bg-[#501122]/10 text-[#501122] flex items-center justify-center font-bold text-xs shrink-0">
                                {d.name ? d.name.substring(0, 2).toUpperCase() : 'DEL'}
                              </div>
                              <div>
                                <p className="font-medium text-[#501122] text-xs font-bold flex items-center gap-2 flex-wrap">
                                  {d.name}
                                  <span className="text-[10px] font-normal text-[#78686C] bg-white border border-[#501122]/10 px-2 py-0.5 rounded-full">
                                    {d.delivered_count} {d.delivered_count === 1 ? 'pedido' : 'pedidos'}
                                  </span>
                                  {isExcluded && (
                                    <span className="text-[9px] font-semibold text-amber-800 bg-amber-100 border border-amber-300 px-1.5 py-0.2 rounded-full">
                                      Fuera del promedio
                                    </span>
                                  )}
                                </p>
                                <p className="text-[10px] text-[#78686C] mt-0.5">
                                  Haz clic para {isExpanded ? 'ocultar' : 'ver'} el desglose de pedidos
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-3">
                              <div className="text-right">
                                <p className="font-heading text-base text-[#3F634A]">{formatUSD(d.earned)}</p>
                                {d.pending_amount > 0 && (
                                  <p className="text-[10px] text-amber-600 font-medium">
                                    +{formatUSD(d.pending_amount)} pendientes
                                  </p>
                                )}
                              </div>
                              <div className="text-[#501122]">
                                {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                              </div>
                            </div>
                          </button>

                          {/* Accordion Order Breakdown */}
                          {isExpanded && (
                            <div className="px-3.5 pb-3.5 pt-1 border-t border-[#501122]/10 bg-white/80 space-y-2 animate-in fade-in duration-150">
                              <p className="text-[10px] uppercase font-bold tracking-wider text-[#78686C] mt-2 mb-1.5 flex items-center gap-1.5">
                                <Package className="h-3.5 w-3.5 text-[#501122]" /> Pedidos Entregados ({orderList.length})
                              </p>

                              {orderList.length === 0 ? (
                                <p className="text-xs text-[#78686C] italic py-2">
                                  No hay detalle de pedidos individuales registrado para este repartidor en el período.
                                </p>
                              ) : (
                                <div className="divide-y divide-[#501122]/10 border border-[#501122]/10 rounded-xl bg-white overflow-hidden text-xs shadow-2xs">
                                  {orderList.map((ord, idx) => (
                                    <div
                                      key={ord.id || idx}
                                      className="p-2.5 flex items-center justify-between hover:bg-[#FAF6F0]/50 transition-colors"
                                    >
                                      <div className="space-y-0.5 min-w-0 pr-2">
                                        <div className="flex items-center gap-2">
                                          <span className="font-bold text-[#501122] text-xs truncate">
                                            {ord.customer_name || 'Cliente sin nombre'}
                                          </span>
                                          {ord.order_number && (
                                            <span className="text-[10px] text-[#78686C] bg-[#FAF6F0] border border-[#501122]/10 px-1.5 py-0.2 rounded font-mono shrink-0">
                                              #{ord.order_number}
                                            </span>
                                          )}
                                        </div>
                                        {ord.items && ord.items.length > 0 && (
                                          <p className="text-[10px] text-[#78686C] truncate">
                                            {ord.items.map((it) => `${it.quantity}x ${it.flavor_name}`).join(', ')}
                                          </p>
                                        )}
                                      </div>

                                      <div className="text-right shrink-0">
                                        <span className="font-heading font-bold text-[#3F634A] text-xs">
                                          +{formatUSD(ord.delivery_fee)}
                                        </span>
                                        {ord.delivered_at && (
                                          <p className="text-[9px] text-[#78686C]">
                                            {new Date(ord.delivered_at).toLocaleTimeString([], {
                                              hour: '2-digit',
                                              minute: '2-digit',
                                            })}
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── TAB 4: LISTADO DE MOVIMIENTOS ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {activeTab === 'movimientos' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-[#501122]/10 p-4 shadow-xs flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[180px] relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#78686C]" />
              <Input
                placeholder="Buscar por concepto o proveedor..."
                value={movementSearch}
                onChange={(e) => setMovementSearch(e.target.value)}
                className="pl-9 bg-[#FAF6F0]/50 border-[#501122]/15 h-9 rounded-xl text-xs"
              />
            </div>

            <select
              value={movementFilterType}
              onChange={(e) => setMovementFilterType(e.target.value)}
              className="bg-white border border-[#501122]/15 h-9 rounded-xl px-3 text-xs text-[#501122]"
            >
              <option value="all">Todos los Tipos</option>
              <option value="gasto">Gastos</option>
              <option value="transformar">Cambios de Divisa</option>
            </select>

            <select
              value={movementFilterCat}
              onChange={(e) => setMovementFilterCat(e.target.value)}
              className="bg-white border border-[#501122]/15 h-9 rounded-xl px-3 text-xs text-[#501122]"
            >
              <option value="all">Todas las Categorías</option>
              {activeExpenseCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              value={movementFilterSupplier}
              onChange={(e) => setMovementFilterSupplier(e.target.value)}
              className="bg-white border border-[#501122]/15 h-9 rounded-xl px-3 text-xs text-[#501122]"
            >
              <option value="all">Todos los Proveedores</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              value={movementFilterRegister}
              onChange={(e) => setMovementFilterRegister(e.target.value)}
              className="bg-white border border-[#501122]/15 h-9 rounded-xl px-3 text-xs text-[#501122]"
            >
              <option value="all">Todos los Registros</option>
              <option value="negocio">💼 Caja Negocio</option>
              <option value="delivery">🚚 Fondo Delivery</option>
              <option value="repartidores">👥 Fondo Repartidores</option>
            </select>

            <Button
              variant="outline"
              size="sm"
              onClick={loadMovements}
              disabled={loadingMovements}
              className="border-[#501122]/15 text-[#501122] rounded-xl h-9 px-3 text-xs"
            >
              {loadingMovements ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            </Button>
          </div>

          <div className="bg-white rounded-[1.6rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] overflow-x-auto">
            {loadingMovements && movements.length === 0 ? (
              <div className="flex justify-center py-20">
                <Loader2 className="h-7 w-7 animate-spin text-[#501122]" />
              </div>
            ) : movements.length === 0 ? (
              <div className="text-center py-16 space-y-3">
                <p className="text-sm text-[#78686C]">No hay movimientos con los filtros seleccionados.</p>
                <Button
                  onClick={() => openNewExpense()}
                  size="sm"
                  className="bg-[#501122] text-white rounded-full text-xs h-8 px-4"
                >
                  Registrar Primer Gasto
                </Button>
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#501122]/10 text-[#78686C] text-[10px] uppercase tracking-wider font-semibold">
                    <th className="pb-3 pr-3">Fecha</th>
                    <th className="pb-3 px-3">Categoría / Tipo</th>
                    <th className="pb-3 px-3">Concepto & Proveedor</th>
                    <th className="pb-3 px-3">Cuenta</th>
                    <th className="pb-3 px-3 text-right">Monto USD</th>
                    <th className="pb-3 px-3 text-right">Monto VES</th>
                    <th className="pb-3 pl-3 text-center">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#501122]/5">
                  {movements.map((m) => {
                    const isExpense = m.type === 'gasto';
                    const isTransform = m.type === 'transformar';
                    const catObj = expenseCategoriesList.find((c) => c.id === m.category);

                    const dateStr = m.movement_date
                      ? new Date(m.movement_date).toLocaleDateString('es-VE', {
                          timeZone: 'America/Caracas',
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        })
                      : '';

                    return (
                      <tr key={m.id} className="hover:bg-[#FAF6F0]/40 transition-colors">
                        <td className="py-3 pr-3 font-mono text-[#78686C] whitespace-nowrap">{dateStr}</td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex flex-col gap-1 items-start">
                            {isExpense && (
                              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${catObj?.bg || 'bg-red-50 text-red-700'}`}>
                                <TrendingDown className="h-3 w-3" />
                                {catObj ? catObj.label.split('(')[0] : 'Gasto'}
                              </span>
                            )}
                            {isTransform && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                <ArrowRightLeft className="h-3 w-3" />
                                Cambio de Divisa
                              </span>
                            )}
                            {m.money_register && (
                              <span className={`inline-flex items-center gap-0.5 px-2 py-0.2 rounded-md text-[9px] font-medium border ${
                                m.money_register === 'delivery'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : m.money_register === 'repartidores'
                                  ? 'bg-orange-50 text-orange-800 border-orange-200'
                                  : 'bg-stone-50 text-stone-700 border-stone-200'
                              }`}>
                                {m.money_register === 'delivery' ? '🚚 Delivery' : m.money_register === 'repartidores' ? '🛵 Repartidores' : '💼 Negocio'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-semibold text-[#501122]">{m.concept}</p>
                          {(m.supplier || m.recipient_name) && (
                            <p className="text-[10px] text-[#78686C] mt-0.5 flex items-center gap-1">
                              <Users className="h-3 w-3 text-[#501122]" /> {m.supplier?.name || m.recipient_name}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-[#501122]">
                          {isTransform ? (
                            <div className="flex items-center gap-1 text-[10px]">
                              <span className="text-red-600 font-medium">{m.origin_account?.name || 'Origen'}</span>
                              <ArrowRightLeft className="h-3 w-3 text-[#78686C]" />
                              <span className="text-emerald-600 font-medium">{m.dest_account?.name || 'Destino'}</span>
                            </div>
                          ) : (
                            <span>{m.origin_account?.name || '—'}</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold whitespace-nowrap">
                          {isExpense && <span className="text-red-600">-{formatUSD(m.amount_usd)}</span>}
                          {isTransform && <span className="text-[#501122]">{formatUSD(m.amount_usd)}</span>}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-[11px] text-[#78686C] whitespace-nowrap">
                          {m.amount_ves ? `Bs. ${Math.round(m.amount_ves).toLocaleString('es-VE')}` : '—'}
                        </td>
                        <td className="py-3 pl-3 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setMovementToDelete(m)}
                            className="p-1.5 text-[#78686C] hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                            title="Eliminar movimiento"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── TAB 5: CUENTAS ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {activeTab === 'cuentas' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-heading text-lg text-[#501122]">Cuentas</h3>
              <p className="text-xs text-[#78686C]">
                Gestión de saldo disponible, cuentas bancarias, billeteras digitales y efectivo.
              </p>
            </div>
            <Button
              onClick={() => {
                setEditingAccount(null);
                setAccountForm({
                  name: '',
                  type: 'banco_ves',
                  currency: 'VES',
                  initial_balance: '0',
                  bank_name: '',
                  account_number: '',
                  holder_name: '',
                  holder_id: '',
                  color: '#004F9F',
                  is_revenue_destination: false,
                });
                setShowAccountModal(true);
              }}
              className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs h-9 px-4 gap-1.5 cursor-pointer"
            >
              <PlusCircle className="h-4 w-4" /> Nueva Cuenta
            </Button>
          </div>

          {/* Tarjetas de Resumen de Dinero */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            {/* 1. Dinero Actual */}
            <div className="bg-gradient-to-br from-[#501122] via-[#63182E] to-[#360914] text-white rounded-[1.6rem] p-5 shadow-[0_10px_30px_rgba(80,17,34,0.12)] flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-amber-300">Dinero Actual</p>
                  <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center">
                    <Wallet className="h-4 w-4 text-amber-300" />
                  </div>
                </div>
                <p className="font-heading text-2xl sm:text-3xl font-bold text-white">
                  {formatUSD(totalDineroActualUsd)}
                </p>
                <p className="text-[11px] text-amber-200/90 font-mono mt-1">
                  ≈ Bs. {Math.round(totalDineroActualVes).toLocaleString('es-VE')}
                </p>
              </div>
              <p className="text-[10px] text-white/60 mt-3 pt-2 border-t border-white/10">
                Saldo real en {accounts.length} {accounts.length === 1 ? 'cuenta' : 'cuentas'}
              </p>
            </div>

            {/* 2. Dinero de Lubo's Tiramisú */}
            <div className="bg-white rounded-[1.6rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#501122]">Lubo's Tiramisú</p>
                  <div className="w-7 h-7 rounded-full bg-[#501122]/5 flex items-center justify-center">
                    <Store className="h-4 w-4 text-[#501122]" />
                  </div>
                </div>
                <p className="font-heading text-2xl sm:text-3xl font-bold text-[#501122]">
                  {formatUSD(overviewData?.income?.revenue_products || 0)}
                </p>
                <p className="text-[11px] text-[#78686C] font-mono mt-1">
                  ≈ Bs. {Math.round((overviewData?.income?.revenue_products || 0) * (rate || 36.5)).toLocaleString('es-VE')}
                </p>
              </div>
              <p className="text-[10px] text-[#78686C] mt-3 pt-2 border-t border-[#501122]/5">
                Ventas directas de productos
              </p>
            </div>

            {/* 3. Dinero del Delivery (Empresa) */}
            <div className="bg-white rounded-[1.6rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#3F634A]">Dinero del Delivery</p>
                  <div className="w-7 h-7 rounded-full bg-[#3F634A]/10 flex items-center justify-center">
                    <Truck className="h-4 w-4 text-[#3F634A]" />
                  </div>
                </div>
                <p className="font-heading text-2xl sm:text-3xl font-bold text-[#3F634A]">
                  {formatUSD(overviewData?.income?.company_delivery_profit || 0)}
                </p>
                <p className="text-[11px] text-[#78686C] font-mono mt-1">
                  ≈ Bs. {Math.round((overviewData?.income?.company_delivery_profit || 0) * (rate || 36.5)).toLocaleString('es-VE')}
                </p>
              </div>
              <p className="text-[10px] text-[#78686C] mt-3 pt-2 border-t border-[#501122]/5">
                Margen Empresa ({overviewData?.income?.company_delivery_pct || 15}%)
              </p>
            </div>

            {/* 4. Dinero de los Repartidores */}
            <div className="bg-white rounded-[1.6rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#E3742F]">Dinero Repartidores</p>
                  <div className="w-7 h-7 rounded-full bg-[#E3742F]/10 flex items-center justify-center">
                    <Users className="h-4 w-4 text-[#E3742F]" />
                  </div>
                </div>
                <p className="font-heading text-2xl sm:text-3xl font-bold text-[#E3742F]">
                  {formatUSD(overviewData?.income?.drivers_delivery_total || 0)}
                </p>
                <p className="text-[11px] text-[#78686C] font-mono mt-1">
                  ≈ Bs. {Math.round((overviewData?.income?.drivers_delivery_total || 0) * (rate || 36.5)).toLocaleString('es-VE')}
                </p>
              </div>
              <p className="text-[10px] text-[#78686C] mt-3 pt-2 border-t border-[#501122]/5">
                Comisión Repartidores ({overviewData?.income?.driver_pct || 85}%)
              </p>
            </div>

            {/* 5. Dinero Total */}
            <div className="bg-white rounded-[1.6rem] border border-[#501122]/10 p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#C27A29]">Dinero Total</p>
                  <div className="w-7 h-7 rounded-full bg-[#C27A29]/10 flex items-center justify-center">
                    <DollarSign className="h-4 w-4 text-[#C27A29]" />
                  </div>
                </div>
                <p className="font-heading text-2xl sm:text-3xl font-bold text-[#C27A29]">
                  {formatUSD(overviewData?.income?.revenue_total || 0)}
                </p>
                <p className="text-[11px] text-[#78686C] font-mono mt-1">
                  ≈ Bs. {Math.round((overviewData?.income?.revenue_total || 0) * (rate || 36.5)).toLocaleString('es-VE')}
                </p>
              </div>
              <p className="text-[10px] text-[#78686C] mt-3 pt-2 border-t border-[#501122]/5">
                Ingresos brutos acumulados
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {accounts.map((acc) => {
              const typeDef = ACCOUNT_TYPES.find((t) => t.id === acc.type);
              const IconComp = typeDef ? typeDef.icon : Building2;
              const isRev = acc.is_revenue_destination;

              return (
                <div
                  key={acc.id}
                  className={`bg-white rounded-[1.6rem] border p-5 shadow-[0_8px_30px_rgba(80,17,34,0.03)] flex flex-col justify-between relative overflow-hidden transition-all ${
                    isRev ? 'border-amber-400/80 ring-2 ring-amber-400/30' : 'border-[#501122]/10'
                  }`}
                >
                  <div className="absolute top-0 left-0 right-0 h-1.5" style={{ backgroundColor: acc.color || '#501122' }} />

                  <div>
                    {isRev && (
                      <div className="mb-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs">
                        <Star className="h-3 w-3 fill-amber-500 text-amber-500" /> Billetera de Ganancias
                      </div>
                    )}

                    <div className="flex items-start justify-between gap-2 mt-1">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-10 h-10 rounded-2xl flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: acc.color || '#501122' }}
                        >
                          <IconComp className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-semibold text-sm text-[#501122] truncate">{acc.name}</h4>
                          <p className="text-[10px] text-[#78686C] capitalize">{acc.bank_name || acc.type.replace('_', ' ')}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAccount(acc);
                            setAccountForm({
                              name: acc.name,
                              type: acc.type,
                              currency: acc.currency,
                              initial_balance: String(acc.initial_balance || 0),
                              bank_name: acc.bank_name || '',
                              account_number: acc.account_number || '',
                              holder_name: acc.holder_name || '',
                              holder_id: acc.holder_id || '',
                              color: acc.color || '#501122',
                              is_revenue_destination: !!acc.is_revenue_destination,
                            });
                            setShowAccountModal(true);
                          }}
                          className="p-1.5 text-[#78686C] hover:text-[#501122] rounded-lg hover:bg-[#F3EBE0]/60"
                          title="Editar cuenta"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setAccountToDelete(acc)}
                          className="p-1.5 text-[#78686C] hover:text-red-600 rounded-lg hover:bg-red-50"
                          title="Eliminar cuenta"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 p-3.5 rounded-2xl bg-[#FAF6F0]/60 border border-[#501122]/5">
                      <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-[#78686C]">Saldo Disponible</p>
                      <p className="font-heading text-2xl text-[#501122] mt-0.5">
                        {acc.currency === 'VES'
                          ? `Bs. ${Math.round(acc.current_balance).toLocaleString('es-VE')}`
                          : acc.currency === 'USDT'
                          ? `${acc.current_balance.toFixed(2)} USDT`
                          : formatUSD(acc.current_balance)}
                      </p>
                    </div>

                    {!isRev && (
                      <button
                        type="button"
                        onClick={() => handleSetRevenueDestination(acc.id)}
                        className="mt-3 w-full py-2 px-3 rounded-xl border border-amber-500/30 text-[#C27A29] hover:bg-amber-50 hover:border-amber-500/60 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all"
                      >
                        <Star className="h-3.5 w-3.5" /> Asignar Billetera de Ganancias
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── MODAL 1: REGISTRAR GASTO (SIMPLIFICADO Y OPTIMIZADO) ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={showExpenseModal} onOpenChange={setShowExpenseModal}>
        <DialogContent className="sm:max-w-md rounded-[1.8rem] bg-white border-[#501122]/15 p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl text-[#501122] flex items-center gap-2">
              <TrendingDown className="h-5 w-5 text-red-500" /> Registrar Gasto
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78686C]">
              Ingresa el monto, categoría y a quién se le paga de forma rápida y sencilla.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveExpense} className="space-y-4 mt-2">
            {/* 1. Category Selection */}
            <div>
              <Label className="text-xs font-semibold text-[#501122]">Categoría</Label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 mt-1.5">
                {activeExpenseCategories.map((cat) => {
                  const IconComp = getCategoryIcon(cat.iconName);
                  const isSelected = expenseForm.category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        const isDeliveryCat = cat.id === 'delivery_empresa';
                        setExpenseForm((p) => ({
                          ...p,
                          category: cat.id,
                          money_register: isDeliveryCat ? 'delivery' : (p.money_register === 'delivery' ? 'negocio' : p.money_register),
                        }));
                      }}
                      className={`p-2 rounded-xl border text-left flex items-center gap-2 text-xs transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#501122] bg-[#501122] text-white shadow-xs font-medium'
                          : 'border-[#501122]/15 hover:bg-[#F3EBE0]/40 text-[#501122]'
                      }`}
                    >
                      <IconComp className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-white' : 'text-[#78686C]'}`} />
                      <span className="truncate">{cat.label.split('(')[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Registro de Dinero (Origen Contable) */}
            <div>
              <Label className="text-xs font-semibold text-[#501122]">Registro de Dinero (Origen Contable)</Label>
              <p className="text-[10px] text-[#78686C] mb-1.5">Selecciona de cuál registro contable se descontará el dinero:</p>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setExpenseForm((p) => ({ ...p, money_register: 'negocio' }))}
                  className={`p-2 rounded-xl border text-center flex flex-col items-center justify-center transition-all cursor-pointer ${
                    (expenseForm.money_register || 'negocio') === 'negocio'
                      ? 'border-[#501122] bg-[#501122] text-white shadow-xs'
                      : 'border-[#501122]/15 bg-white text-[#501122] hover:bg-[#FAF6F0]'
                  }`}
                >
                  <Store className="h-3.5 w-3.5 mb-0.5" />
                  <span className="text-xs font-bold leading-none">Negocio</span>
                  <span className={`text-[9px] mt-0.5 ${(expenseForm.money_register || 'negocio') === 'negocio' ? 'text-white/80' : 'text-[#78686C]'}`}>Caja General</span>
                </button>

                <button
                  type="button"
                  onClick={() => setExpenseForm((p) => ({ ...p, money_register: 'delivery' }))}
                  className={`p-2 rounded-xl border text-center flex flex-col items-center justify-center transition-all cursor-pointer ${
                    expenseForm.money_register === 'delivery'
                      ? 'border-[#3F634A] bg-[#3F634A] text-white shadow-xs'
                      : 'border-[#501122]/15 bg-white text-[#501122] hover:bg-[#FAF6F0]'
                  }`}
                >
                  <Truck className="h-3.5 w-3.5 mb-0.5" />
                  <span className="text-xs font-bold leading-none">Delivery</span>
                  <span className={`text-[9px] mt-0.5 ${expenseForm.money_register === 'delivery' ? 'text-white/80' : 'text-[#78686C]'}`}>Fondo Empresa</span>
                </button>

                <button
                  type="button"
                  onClick={() => setExpenseForm((p) => ({ ...p, money_register: 'repartidores' }))}
                  className={`p-2 rounded-xl border text-center flex flex-col items-center justify-center transition-all cursor-pointer ${
                    expenseForm.money_register === 'repartidores'
                      ? 'border-[#E3742F] bg-[#E3742F] text-white shadow-xs'
                      : 'border-[#501122]/15 bg-white text-[#501122] hover:bg-[#FAF6F0]'
                  }`}
                >
                  <Users className="h-3.5 w-3.5 mb-0.5" />
                  <span className="text-xs font-bold leading-none">Repartidores</span>
                  <span className={`text-[9px] mt-0.5 ${expenseForm.money_register === 'repartidores' ? 'text-white/80' : 'text-[#78686C]'}`}>Conductores</span>
                </button>
              </div>
            </div>

            {/* 3. Supplier / Beneficiary */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <Label className="text-xs font-semibold text-[#501122]">Beneficiario (Proveedor o Equipo)</Label>
                <button
                  type="button"
                  onClick={() => {
                    setEditingSupplier(null);
                    setSupplierForm({
                      name: '',
                      pm_bank: '',
                      pm_id: '',
                      pm_phone: '',
                      notes: '',
                    });
                    setShowSupplierModal(true);
                  }}
                  className="text-[11px] text-[#501122] font-semibold hover:underline flex items-center gap-1"
                >
                  <Plus className="h-3 w-3" /> Crear Proveedor
                </button>
              </div>

              <select
                value={
                  expenseForm.supplier_id
                    ? `sup_${expenseForm.supplier_id}`
                    : teamMembers.some((t) => t.name === expenseForm.recipient_name)
                    ? `team_${teamMembers.find((t) => t.name === expenseForm.recipient_name)?.id}`
                    : expenseForm.recipient_name
                    ? 'custom'
                    : ''
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.startsWith('sup_')) {
                    const supId = val.replace('sup_', '');
                    const sup = suppliers.find((s) => s.id === supId);
                    setExpenseForm((p) => ({
                      ...p,
                      supplier_id: supId,
                      recipient_name: sup ? sup.name : '',
                      money_register: 'negocio',
                    }));
                  } else if (val.startsWith('team_')) {
                    const memberId = val.replace('team_', '');
                    const member = teamMembers.find((t) => String(t.id) === memberId);
                    const isDriver = member?.role === 'delivery' || member?.role === 'repartidor';
                    setExpenseForm((p) => ({
                      ...p,
                      supplier_id: '',
                      recipient_name: member ? member.name : '',
                      category: isDriver ? 'delivery_empresa' : (p.category === 'materia_prima' ? 'nomina' : p.category),
                      concept: p.concept ? p.concept : (isDriver ? `Pago a Repartidor - ${member?.name || ''}` : `Nómina - ${member?.name || ''}`),
                      money_register: isDriver ? 'repartidores' : 'negocio',
                    }));
                  } else {
                    setExpenseForm((p) => ({
                      ...p,
                      supplier_id: '',
                      recipient_name: '',
                    }));
                  }
                }}
                className="w-full bg-white border border-[#501122]/15 h-9 rounded-xl px-3 text-xs text-[#501122] focus:outline-hidden"
              >
                <option value="">-- Seleccionar de Proveedores o Equipo --</option>

                {suppliers.length > 0 && (
                  <optgroup label="🏢 Proveedores Registrados">
                    {suppliers.map((s) => (
                      <option key={`sup-${s.id}`} value={`sup_${s.id}`}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                )}

                {teamMembers.length > 0 && (
                  <optgroup label="👥 Miembros del Equipo">
                    {teamMembers.map((t) => (
                      <option key={`team-${t.id}`} value={`team_${t.id}`}>
                        {t.name} ({t.role === 'admin' ? 'Admin' : t.role === 'kitchen' ? 'Cocina' : t.role === 'delivery' ? 'Repartidor' : 'Personal'})
                      </option>
                    ))}
                  </optgroup>
                )}

                <option value="custom">✍️ Otro / Escribir manualmente...</option>
              </select>

              {/* Show provider bank info badge if selected */}
              {selectedSupplierObj && (
                (() => {
                  const pmSelected = parseSupplierPagoMovil(selectedSupplierObj);
                  return (
                    (pmSelected.bank || pmSelected.rifCi || pmSelected.phone) ? (
                      <div className="mt-1.5 p-2 bg-[#FAF6F0] rounded-xl text-[11px] text-[#501122] flex items-center justify-between border border-[#501122]/10">
                        <span className="truncate">💳 {pmSelected.bank ? `${pmSelected.bank} • ` : ''}{pmSelected.rifCi || ''}</span>
                        {pmSelected.phone && (
                          <span className="font-mono text-[10px] text-[#78686C] shrink-0">{pmSelected.phone}</span>
                        )}
                      </div>
                    ) : null
                  );
                })()
              )}

              {/* Show team member badge if selected */}
              {!expenseForm.supplier_id && expenseForm.recipient_name && teamMembers.some((t) => t.name === expenseForm.recipient_name) && (
                (() => {
                  const member = teamMembers.find((t) => t.name === expenseForm.recipient_name);
                  return (
                    <div className="mt-1.5 p-2 bg-[#FAF6F0] rounded-xl text-[11px] text-[#501122] flex items-center justify-between border border-[#501122]/10">
                      <span className="truncate">👤 Personal: <strong>{member.name}</strong> (@{member.username})</span>
                      {member.phone && (
                        <span className="font-mono text-[10px] text-[#78686C] shrink-0">{member.phone}</span>
                      )}
                    </div>
                  );
                })()
              )}

              {/* Manual name input if custom or not in list */}
              {(!expenseForm.supplier_id && (!expenseForm.recipient_name || !teamMembers.some((t) => t.name === expenseForm.recipient_name))) && (
                <Input
                  placeholder="Escribe el nombre de la persona o empresa..."
                  value={expenseForm.recipient_name}
                  onChange={(e) => setExpenseForm((p) => ({ ...p, recipient_name: e.target.value }))}
                  className="mt-1.5 bg-white border-[#501122]/15 rounded-xl h-8 text-xs"
                />
              )}
            </div>

            {/* 3. Account & Amount */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-[#501122]">Cuenta de Pago</Label>
                <select
                  value={expenseForm.origin_account_id}
                  onChange={(e) => {
                    const accId = e.target.value;
                    const acc = accounts.find((a) => a.id === accId);
                    setExpenseForm((p) => ({
                      ...p,
                      origin_account_id: accId,
                      amount_currency: acc?.currency === 'VES' ? 'VES' : 'USD',
                    }));
                  }}
                  className="w-full mt-1 bg-white border border-[#501122]/15 h-10 rounded-xl px-3 text-xs text-[#501122] focus:outline-hidden"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-[#501122]">Monto</Label>
                  <div className="flex items-center gap-1 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setExpenseForm((p) => ({ ...p, amount_currency: 'USD' }))}
                      className={`px-1.5 py-0.5 rounded ${expenseForm.amount_currency === 'USD' ? 'bg-[#501122] text-white' : 'text-[#78686C]'}`}
                    >
                      USD ($)
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpenseForm((p) => ({ ...p, amount_currency: 'VES' }))}
                      className={`px-1.5 py-0.5 rounded ${expenseForm.amount_currency === 'VES' ? 'bg-[#501122] text-white' : 'text-[#78686C]'}`}
                    >
                      VES (Bs)
                    </button>
                  </div>
                </div>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={expenseForm.amount}
                  onChange={(e) => setExpenseForm((p) => ({ ...p, amount: e.target.value }))}
                  className="mt-1 bg-white border-[#501122]/15 rounded-xl h-10 text-sm font-semibold text-[#501122]"
                  required
                />
              </div>
            </div>

            {/* 4. Optional Concept & Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-[#78686C]">Detalle / Concepto (Opcional)</Label>
                <Input
                  placeholder="Ej. 5kg mascarpone, quincena..."
                  value={expenseForm.concept}
                  onChange={(e) => setExpenseForm((p) => ({ ...p, concept: e.target.value }))}
                  className="mt-1 bg-white border-[#501122]/15 rounded-xl h-9 text-xs"
                />
              </div>

              <div>
                <Label className="text-xs text-[#78686C]">Fecha</Label>
                <Input
                  type="date"
                  value={expenseForm.movement_date}
                  onChange={(e) => setExpenseForm((p) => ({ ...p, movement_date: e.target.value }))}
                  className="mt-1 bg-white border-[#501122]/15 rounded-xl h-9 text-xs"
                />
              </div>
            </div>

            <DialogFooter className="pt-3 border-t border-[#501122]/10 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowExpenseModal(false)}
                className="rounded-full text-xs text-[#78686C]"
              >
                Cancelar
              </Button>
              <Button type="submit" className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs px-6 h-9 font-semibold">
                Guardar Gasto
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── MODAL 2: CREAR / EDITAR PROVEEDOR ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={showSupplierModal} onOpenChange={setShowSupplierModal}>
        <DialogContent className="sm:max-w-md rounded-[1.8rem] bg-white border-[#501122]/15 p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl text-[#501122] flex items-center gap-2">
              <Users className="h-5 w-5 text-[#501122]" />
              {editingSupplier ? 'Editar Proveedor' : 'Nuevo Proveedor'}
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78686C]">
              Registra los datos del proveedor y sus datos de Pago Móvil para transferencias rápidas.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveSupplier} className="space-y-4 mt-2">
            <div>
              <Label className="text-xs font-semibold text-[#501122]">Nombre o Razón Social *</Label>
              <Input
                placeholder="Ej. Distribuidora San Juan / Juan Quesos"
                value={supplierForm.name}
                onChange={(e) => setSupplierForm((p) => ({ ...p, name: e.target.value }))}
                className="mt-1 bg-white border-[#501122]/15 rounded-xl h-10 text-xs"
                required
              />
            </div>

            {/* Datos de Pago Móvil */}
            <div className="p-3.5 bg-[#FAF6F0]/60 rounded-2xl border border-[#501122]/10 space-y-3">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-[#501122]" />
                <span className="text-xs font-bold text-[#501122]">Datos para Pago Móvil</span>
              </div>

              <div>
                <Label className="text-xs font-semibold text-[#501122]">Banco para Pago Móvil</Label>
                <select
                  value={
                    VENEZUELA_BANKS.includes(supplierForm.pm_bank)
                      ? supplierForm.pm_bank
                      : (supplierForm.pm_bank ? '__CUSTOM__' : '')
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__CUSTOM__') {
                      setSupplierForm((p) => ({ ...p, pm_bank: '' }));
                    } else {
                      setSupplierForm((p) => ({ ...p, pm_bank: val }));
                    }
                  }}
                  className="w-full mt-1 bg-white border border-[#501122]/15 h-10 rounded-xl px-3 text-xs text-[#501122] font-medium focus:outline-hidden"
                >
                  <option value="">-- Seleccionar Banco --</option>
                  {VENEZUELA_BANKS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                  <option value="__CUSTOM__">Otro Banco / Billetera (Escribir manual)</option>
                </select>

                {(!VENEZUELA_BANKS.includes(supplierForm.pm_bank) && supplierForm.pm_bank !== undefined) && (
                  <Input
                    placeholder="Escribe el nombre del banco o billetera..."
                    value={supplierForm.pm_bank}
                    onChange={(e) => setSupplierForm((p) => ({ ...p, pm_bank: e.target.value }))}
                    className="mt-2 bg-white border-[#501122]/15 rounded-xl h-9 text-xs"
                    autoFocus={!supplierForm.pm_bank}
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-semibold text-[#501122]">Cédula o RIF</Label>
                  <Input
                    placeholder="Ej. V-12345678 o J-12345678-0"
                    value={supplierForm.pm_id}
                    onChange={(e) => setSupplierForm((p) => ({ ...p, pm_id: e.target.value }))}
                    className="mt-1 bg-white border-[#501122]/15 rounded-xl h-10 text-xs font-mono"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold text-[#501122]">Número de Teléfono</Label>
                  <Input
                    placeholder="Ej. 04141234567"
                    value={supplierForm.pm_phone}
                    onChange={(e) => setSupplierForm((p) => ({ ...p, pm_phone: e.target.value }))}
                    className="mt-1 bg-white border-[#501122]/15 rounded-xl h-10 text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            <div>
              <Label className="text-xs text-[#78686C]">Notas Adicionales (Opcional)</Label>
              <Input
                placeholder="Ej. Despacha los martes y viernes..."
                value={supplierForm.notes}
                onChange={(e) => setSupplierForm((p) => ({ ...p, notes: e.target.value }))}
                className="mt-1 bg-white border-[#501122]/15 rounded-xl h-9 text-xs"
              />
            </div>

            <DialogFooter className="pt-3 border-t border-[#501122]/10 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowSupplierModal(false)}
                className="rounded-full text-xs text-[#78686C]"
              >
                Cancelar
              </Button>
              <Button type="submit" className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs px-5 font-semibold">
                {editingSupplier ? 'Actualizar Proveedor' : 'Guardar Proveedor'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── MODAL 2.1: CONFIGURAR PAGO MÓVIL DEL EQUIPO ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={showTeamMemberPmModal} onOpenChange={setShowTeamMemberPmModal}>
        <DialogContent className="sm:max-w-md rounded-[1.8rem] bg-white border-[#501122]/15 p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl text-[#501122] flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-[#501122]" />
              Pago Móvil - {editingTeamMember?.name}
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78686C]">
              Configura los datos de Pago Móvil para transferencias rápidas de nómina o delivery.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveTeamMemberPm} className="space-y-4 mt-2">
            <div className="p-3.5 bg-[#FAF6F0]/60 rounded-2xl border border-[#501122]/10 space-y-3">
              <div>
                <Label className="text-xs font-semibold text-[#501122]">Banco para Pago Móvil</Label>
                <select
                  value={
                    VENEZUELA_BANKS.includes(teamMemberPmForm.pm_bank)
                      ? teamMemberPmForm.pm_bank
                      : (teamMemberPmForm.pm_bank ? '__CUSTOM__' : '')
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__CUSTOM__') {
                      setTeamMemberPmForm((p) => ({ ...p, pm_bank: '' }));
                    } else {
                      setTeamMemberPmForm((p) => ({ ...p, pm_bank: val }));
                    }
                  }}
                  className="w-full mt-1 bg-white border border-[#501122]/15 h-10 rounded-xl px-3 text-xs text-[#501122] font-medium focus:outline-hidden"
                >
                  <option value="">-- Seleccionar Banco --</option>
                  {VENEZUELA_BANKS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                  <option value="__CUSTOM__">Otro Banco / Billetera (Escribir manual)</option>
                </select>

                {(!VENEZUELA_BANKS.includes(teamMemberPmForm.pm_bank) && teamMemberPmForm.pm_bank !== undefined) && (
                  <Input
                    placeholder="Escribe el nombre del banco o billetera..."
                    value={teamMemberPmForm.pm_bank}
                    onChange={(e) => setTeamMemberPmForm((p) => ({ ...p, pm_bank: e.target.value }))}
                    className="mt-2 bg-white border-[#501122]/15 rounded-xl h-9 text-xs"
                    autoFocus={!teamMemberPmForm.pm_bank}
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-semibold text-[#501122]">Cédula o RIF</Label>
                  <Input
                    placeholder="Ej. V-12345678"
                    value={teamMemberPmForm.pm_id}
                    onChange={(e) => setTeamMemberPmForm((p) => ({ ...p, pm_id: e.target.value }))}
                    className="mt-1 bg-white border-[#501122]/15 rounded-xl h-10 text-xs font-mono"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold text-[#501122]">Número de Teléfono</Label>
                  <Input
                    placeholder="Ej. 04141234567"
                    value={teamMemberPmForm.pm_phone}
                    onChange={(e) => setTeamMemberPmForm((p) => ({ ...p, pm_phone: e.target.value }))}
                    className="mt-1 bg-white border-[#501122]/15 rounded-xl h-10 text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            <DialogFooter className="pt-3 border-t border-[#501122]/10 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowTeamMemberPmModal(false)}
                className="rounded-full text-xs text-[#78686C]"
                disabled={savingTeamMemberPm}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={savingTeamMemberPm}
                className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs px-5 font-semibold"
              >
                {savingTeamMemberPm ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Guardando...
                  </>
                ) : (
                  'Guardar Datos'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── MODAL 3: TRANSFORMAR DIVISAS / BINANCE P2P ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={showTransformModal} onOpenChange={setShowTransformModal}>
        <DialogContent className="sm:max-w-md rounded-[1.8rem] bg-white border-[#501122]/15 p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl text-[#501122] flex items-center gap-2">
              <ArrowRightLeft className="h-5 w-5 text-[#C27A29]" /> Cambiar Divisas (Binance / P2P)
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78686C]">
              Registra conversiones de Bolívares a USDT o transferencias entre cuentas fijando la tasa.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveTransform} className="space-y-4 mt-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-red-600">Cuenta Origen (Sale)</Label>
                <select
                  value={transformForm.origin_account_id}
                  onChange={(e) => setTransformForm((p) => ({ ...p, origin_account_id: e.target.value }))}
                  className="w-full mt-1 bg-white border border-[#501122]/15 h-10 rounded-xl px-3 text-xs text-[#501122]"
                  required
                >
                  <option value="">Seleccionar...</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label className="text-xs font-semibold text-emerald-600">Cuenta Destino (Entra)</Label>
                <select
                  value={transformForm.dest_account_id}
                  onChange={(e) => setTransformForm((p) => ({ ...p, dest_account_id: e.target.value }))}
                  className="w-full mt-1 bg-white border border-[#501122]/15 h-10 rounded-xl px-3 text-xs text-[#501122]"
                  required
                >
                  <option value="">Seleccionar...</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <Label className="text-xs font-semibold text-[#501122]">Tasa de Cambio Utilizada (Bs/$)</Label>
              <Input
                type="number"
                step="0.01"
                value={transformForm.exchange_rate}
                onChange={(e) => setTransformForm((p) => ({ ...p, exchange_rate: e.target.value }))}
                className="mt-1 bg-white border-[#501122]/15 rounded-xl h-10 text-xs font-mono font-bold"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-[#501122]">Monto Enviado (Sale)</Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={transformForm.amount_origin}
                  onChange={(e) => setTransformForm((p) => ({ ...p, amount_origin: e.target.value }))}
                  className="mt-1 bg-white border-[#501122]/15 rounded-xl h-10 text-xs"
                  required
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-[#501122]">Monto Recibido (Entra)</Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={transformForm.amount_dest}
                  onChange={(e) => setTransformForm((p) => ({ ...p, amount_dest: e.target.value }))}
                  className="mt-1 bg-white border-[#501122]/15 rounded-xl h-10 text-xs text-emerald-700 font-semibold"
                  required
                />
              </div>
            </div>

            <DialogFooter className="pt-3 border-t border-[#501122]/10 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowTransformModal(false)}
                className="rounded-full text-xs text-[#78686C]"
              >
                Cancelar
              </Button>
              <Button type="submit" className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs px-5 font-semibold">
                Registrar Cambio
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── MODAL 4: CREAR / EDITAR CUENTA ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={showAccountModal} onOpenChange={setShowAccountModal}>
        <DialogContent className="sm:max-w-md rounded-[1.8rem] bg-white border-[#501122]/15 p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl text-[#501122] flex items-center gap-2">
              <Building2 className="h-5 w-5 text-[#501122]" />
              {editingAccount ? 'Editar Cuenta' : 'Nueva Cuenta o Billetera'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveAccount} className="space-y-4 mt-2">
            <div>
              <Label className="text-xs font-semibold text-[#501122]">Nombre Identificador *</Label>
              <Input
                placeholder="Ej. Lubo's Banesco, Binance USDT, Caja Efectivo..."
                value={accountForm.name}
                onChange={(e) => setAccountForm((p) => ({ ...p, name: e.target.value }))}
                className="mt-1 bg-white border-[#501122]/15 rounded-xl h-10 text-xs"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-[#501122]">Tipo</Label>
                <select
                  value={accountForm.type}
                  onChange={(e) => {
                    const t = e.target.value;
                    const def = ACCOUNT_TYPES.find((x) => x.id === t);
                    setAccountForm((p) => ({ ...p, type: t, currency: def?.currency || 'VES' }));
                  }}
                  className="w-full mt-1 bg-white border border-[#501122]/15 h-10 rounded-xl px-3 text-xs text-[#501122]"
                >
                  {ACCOUNT_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label className="text-xs font-semibold text-[#501122]">Moneda</Label>
                <select
                  value={accountForm.currency}
                  onChange={(e) => setAccountForm((p) => ({ ...p, currency: e.target.value }))}
                  className="w-full mt-1 bg-white border border-[#501122]/15 h-10 rounded-xl px-3 text-xs text-[#501122]"
                >
                  <option value="VES">VES (Bolívares)</option>
                  <option value="USD">USD (Dólares)</option>
                  <option value="USDT">USDT (Cripto)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-[#501122]">Saldo Inicial</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={accountForm.initial_balance}
                  onChange={(e) => setAccountForm((p) => ({ ...p, initial_balance: e.target.value }))}
                  className="mt-1 bg-white border-[#501122]/15 rounded-xl h-10 text-xs"
                />
              </div>

              <div>
                <Label className="text-xs text-[#78686C]">Banco o Plataforma</Label>
                <Input
                  placeholder="Ej. Banesco / Binance"
                  value={accountForm.bank_name}
                  onChange={(e) => setAccountForm((p) => ({ ...p, bank_name: e.target.value }))}
                  className="mt-1 bg-white border-[#501122]/15 rounded-xl h-10 text-xs"
                />
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-3 mt-1">
              <div>
                <p className="text-xs font-bold text-[#501122] flex items-center gap-1.5">
                  <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" /> Billetera Receptora de Ganancias
                </p>
                <p className="text-[10px] text-[#78686C]">
                  Establece esta cuenta como el destino comercial de las utilidades de la empresa
                </p>
              </div>
              <input
                type="checkbox"
                checked={accountForm.is_revenue_destination}
                onChange={(e) => setAccountForm((p) => ({ ...p, is_revenue_destination: e.target.checked }))}
                className="w-4 h-4 accent-amber-600 rounded cursor-pointer shrink-0"
              />
            </div>

            <DialogFooter className="pt-3 border-t border-[#501122]/10 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowAccountModal(false)}
                className="rounded-full text-xs text-[#78686C]"
              >
                Cancelar
              </Button>
              <Button type="submit" className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs px-5 font-semibold">
                {editingAccount ? 'Actualizar Cuenta' : 'Guardar Cuenta'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── MODAL 5: VER HISTORIAL DE PROVEEDOR ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={!!viewingSupplierHistory} onOpenChange={(open) => !open && setViewingSupplierHistory(null)}>
        <DialogContent className="sm:max-w-lg rounded-[1.8rem] bg-white border-[#501122]/15 p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl text-[#501122] flex items-center gap-2">
              <Users className="h-5 w-5 text-[#501122]" /> Historial de {viewingSupplierHistory?.name}
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78686C]">
              Total pagado a la fecha: <strong className="text-[#3F634A] font-bold">{formatUSD(viewingSupplierHistory?.total_paid_usd)}</strong>
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[300px] overflow-y-auto space-y-2 mt-2">
            {viewingSupplierHistory?.recent_movements?.length === 0 ? (
              <p className="text-xs text-[#78686C] text-center py-6">Sin pagos registrados aún.</p>
            ) : (
              viewingSupplierHistory?.recent_movements?.map((m) => (
                <div key={m.id} className="p-3 bg-[#FAF6F0]/60 rounded-xl border border-[#501122]/5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-[#501122]">{m.concept}</p>
                    <p className="text-[10px] text-[#78686C]">
                      {new Date(m.movement_date).toLocaleDateString('es-VE')}
                    </p>
                  </div>
                  <p className="font-heading text-sm text-[#3F634A]">{formatUSD(m.amount_usd)}</p>
                </div>
              ))
            )}
          </div>

          <DialogFooter className="pt-3 border-t border-[#501122]/10">
            <Button
              onClick={() => setViewingSupplierHistory(null)}
              className="bg-[#501122] text-white rounded-full text-xs px-5"
            >
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── MODAL 5.5: VER HISTORIAL DE NÓMINA (EQUIPO) ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={!!viewingTeamHistory} onOpenChange={(open) => !open && setViewingTeamHistory(null)}>
        <DialogContent className="sm:max-w-lg rounded-[1.8rem] bg-white border-[#501122]/15 p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl text-[#501122] flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-[#501122]" /> Historial de Pagos: {viewingTeamHistory?.name}
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78686C]">
              Total pagado en nómina: <strong className="text-[#3F634A] font-bold">{formatUSD(viewingTeamHistory?.total_paid_usd || 0)}</strong>
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[300px] overflow-y-auto space-y-2 mt-2">
            {viewingTeamHistory?.recent_movements?.length === 0 ? (
              <p className="text-xs text-[#78686C] text-center py-6">Sin pagos de nómina registrados en el período.</p>
            ) : (
              viewingTeamHistory?.recent_movements?.map((m) => (
                <div key={m.id} className="p-3 bg-[#FAF6F0]/60 rounded-xl border border-[#501122]/5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-[#501122]">{m.concept}</p>
                    <p className="text-[10px] text-[#78686C]">
                      {new Date(m.movement_date).toLocaleDateString('es-VE')} {m.account?.name ? `• ${m.account.name}` : ''}
                    </p>
                  </div>
                  <p className="font-heading text-sm text-[#3F634A]">{formatUSD(m.amount_usd)}</p>
                </div>
              ))
            )}
          </div>

          <DialogFooter className="pt-3 border-t border-[#501122]/10">
            <Button
              onClick={() => setViewingTeamHistory(null)}
              className="bg-[#501122] text-white rounded-full text-xs px-5"
            >
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── CONFIRMATION DIALOG: ELIMINAR CUENTA (SIN WINDOW.CONFIRM) ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={!!accountToDelete} onOpenChange={(open) => !open && setAccountToDelete(null)}>
        <DialogContent className="sm:max-w-sm rounded-[1.8rem] bg-white border-[#501122]/15 p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-lg text-red-600 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600" /> ¿Eliminar Cuenta?
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78686C] mt-2">
              ¿Estás seguro de eliminar la cuenta <strong className="text-[#501122]">{accountToDelete?.name}</strong>?
              Los movimientos pasados no se borrarán, solo quedarán desvinculados de esta cuenta.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="pt-4 border-t border-[#501122]/10 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setAccountToDelete(null)}
              className="rounded-full text-xs text-[#78686C]"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={confirmDeleteAccount}
              className="bg-red-600 hover:bg-red-700 text-white rounded-full text-xs px-4"
            >
              Sí, Eliminar Cuenta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── CONFIRMATION DIALOG: ELIMINAR PROVEEDOR ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={!!supplierToDelete} onOpenChange={(open) => !open && setSupplierToDelete(null)}>
        <DialogContent className="sm:max-w-sm rounded-[1.8rem] bg-white border-[#501122]/15 p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-lg text-red-600 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600" /> ¿Eliminar Proveedor?
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78686C] mt-2">
              ¿Deseas eliminar a <strong className="text-[#501122]">{supplierToDelete?.name}</strong> del directorio de proveedores?
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="pt-4 border-t border-[#501122]/10 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setSupplierToDelete(null)}
              className="rounded-full text-xs text-[#78686C]"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={confirmDeleteSupplier}
              className="bg-red-600 hover:bg-red-700 text-white rounded-full text-xs px-4"
            >
              Sí, Eliminar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── CONFIRMATION DIALOG: ELIMINAR MOVIMIENTO ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={!!movementToDelete} onOpenChange={(open) => !open && setMovementToDelete(null)}>
        <DialogContent className="sm:max-w-sm rounded-[1.8rem] bg-white border-[#501122]/15 p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-lg text-red-600 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600" /> ¿Eliminar Movimiento?
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78686C] mt-2">
              Se eliminará el registro de <strong className="text-[#501122]">{movementToDelete?.concept}</strong> por{' '}
              <strong className="text-[#501122]">{formatUSD(movementToDelete?.amount_usd)}</strong>.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="pt-4 border-t border-[#501122]/10 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setMovementToDelete(null)}
              className="rounded-full text-xs text-[#78686C]"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={confirmDeleteMovement}
              className="bg-red-600 hover:bg-red-700 text-white rounded-full text-xs px-4"
            >
              Eliminar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── DIALOG: AGREGAR CATEGORÍA DE GASTO ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={openAddCategoryModal} onOpenChange={setOpenAddCategoryModal}>
        <DialogContent className="sm:max-w-[440px] bg-[#FAF6F0] border-[#501122]/15 text-[#501122] rounded-[1.8rem] p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl text-[#501122] flex items-center gap-2">
              <PlusCircle className="h-5 w-5 text-[#501122]" /> Agregar Nueva Categoría
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78686C] mt-1">
              Crea una categoría personalizada para agrupar y filtrar tus gastos financieros.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddCategory} className="space-y-4 pt-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-[#501122]">Nombre de la Categoría *</Label>
              <Input
                type="text"
                placeholder="Ej. Publicidad, Mantenimiento, Impuestos..."
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                required
                className="bg-white border-[#501122]/15 text-xs h-9 rounded-xl focus:border-[#501122]"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-[#501122]">Color Identificador</Label>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {[
                  '#501122', '#3F634A', '#4285F4', '#C27A29', '#E3742F',
                  '#9C27B0', '#E53935', '#00897B', '#D81B60', '#78686C'
                ].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setNewCatColor(hex)}
                    className={`w-7 h-7 rounded-full border-2 transition-all cursor-pointer ${
                      newCatColor === hex ? 'border-[#501122] scale-110 shadow-xs ring-2 ring-[#501122]/20' : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-[#501122]">Icono Representativo</Label>
              <div className="grid grid-cols-4 gap-2 pt-1">
                {[
                  { id: 'Package', label: 'Paquete', icon: Package },
                  { id: 'Users', label: 'Personal', icon: Users },
                  { id: 'Building2', label: 'Local', icon: Building2 },
                  { id: 'Truck', label: 'Transporte', icon: Truck },
                  { id: 'Sparkles', label: 'Servicios', icon: Sparkles },
                  { id: 'CreditCard', label: 'Tarjeta', icon: CreditCard },
                  { id: 'DollarSign', label: 'Dinero', icon: DollarSign },
                  { id: 'ShieldCheck', label: 'Seguros', icon: ShieldCheck },
                ].map((item) => {
                  const Icon = item.icon;
                  const isSelected = newCatIcon === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setNewCatIcon(item.id)}
                      className={`p-2.5 rounded-xl border flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#501122] bg-[#501122] text-white shadow-xs'
                          : 'border-[#501122]/15 bg-white hover:bg-[#FAF6F0] text-[#501122]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <DialogFooter className="pt-3 border-t border-[#501122]/10 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setOpenAddCategoryModal(false)}
                className="rounded-full text-xs text-[#78686C]"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs px-5 gap-1.5 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Guardar Categoría
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── DIALOG: EDITAR CATEGORÍA DE GASTO ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={openEditCategoryModal} onOpenChange={setOpenEditCategoryModal}>
        <DialogContent className="sm:max-w-[440px] bg-[#FAF6F0] border-[#501122]/15 text-[#501122] rounded-[1.8rem] p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl text-[#501122] flex items-center gap-2">
              <Edit2 className="h-5 w-5 text-[#501122]" /> Editar Categoría
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78686C] mt-1">
              Modifica el nombre, icono o color de esta categoría.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveEditCategory} className="space-y-4 pt-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-[#501122]">Nombre de la Categoría *</Label>
              <Input
                type="text"
                placeholder="Ej. Publicidad, Mantenimiento..."
                value={editCatName}
                onChange={(e) => setEditCatName(e.target.value)}
                required
                className="bg-white border-[#501122]/15 text-xs h-9 rounded-xl focus:border-[#501122]"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-[#501122]">Color Identificador</Label>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {[
                  '#501122', '#3F634A', '#4285F4', '#C27A29', '#E3742F',
                  '#9C27B0', '#E53935', '#00897B', '#D81B60', '#78686C'
                ].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setEditCatColor(hex)}
                    className={`w-7 h-7 rounded-full border-2 transition-all cursor-pointer ${
                      editCatColor === hex ? 'border-[#501122] scale-110 shadow-xs ring-2 ring-[#501122]/20' : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-[#501122]">Icono Representativo</Label>
              <div className="grid grid-cols-4 gap-2 pt-1">
                {[
                  { id: 'Package', label: 'Paquete', icon: Package },
                  { id: 'Users', label: 'Personal', icon: Users },
                  { id: 'Building2', label: 'Local', icon: Building2 },
                  { id: 'Truck', label: 'Transporte', icon: Truck },
                  { id: 'Sparkles', label: 'Servicios', icon: Sparkles },
                  { id: 'CreditCard', label: 'Tarjeta', icon: CreditCard },
                  { id: 'DollarSign', label: 'Dinero', icon: DollarSign },
                  { id: 'ShieldCheck', label: 'Seguros', icon: ShieldCheck },
                ].map((item) => {
                  const Icon = item.icon;
                  const isSelected = editCatIcon === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setEditCatIcon(item.id)}
                      className={`p-2.5 rounded-xl border flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#501122] bg-[#501122] text-white shadow-xs'
                          : 'border-[#501122]/15 bg-white hover:bg-[#FAF6F0] text-[#501122]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <DialogFooter className="pt-3 border-t border-[#501122]/10 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setOpenEditCategoryModal(false)}
                className="rounded-full text-xs text-[#78686C]"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                className="bg-[#501122] hover:bg-[#3d0d1a] text-white rounded-full text-xs px-5 gap-1.5 cursor-pointer"
              >
                <Check className="h-4 w-4" /> Guardar Cambios
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* ── DIALOG: CONFIRMAR ELIMINACIÓN DE CATEGORÍA ── */}
      {/* ══════════════════════════════════════════════════════════════ */}
      <Dialog open={!!categoryToDelete} onOpenChange={(open) => !open && setCategoryToDelete(null)}>
        <DialogContent className="sm:max-w-[400px] bg-[#FAF6F0] border-[#501122]/15 text-[#501122] rounded-[1.8rem] p-6">
          <DialogHeader>
            <DialogTitle className="font-heading text-lg text-red-700 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600" /> Eliminar Categoría
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78686C] mt-2">
              ¿Estás seguro de que deseas eliminar la categoría{' '}
              <strong className="text-[#501122]">{categoryToDelete?.label}</strong>?
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="pt-4 border-t border-[#501122]/10 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setCategoryToDelete(null)}
              className="rounded-full text-xs text-[#78686C]"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={confirmDeleteCategory}
              className="bg-red-600 hover:bg-red-700 text-white rounded-full text-xs px-5 gap-1.5 cursor-pointer"
            >
              <Trash2 className="h-4 w-4" /> Eliminar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
