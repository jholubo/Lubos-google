import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  Loader2, User, Lock, Eye, EyeOff, ArrowLeft, Delete, 
  ShieldCheck, ShoppingBag, Truck, KeyRound, Sparkles, UserCheck, Check
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';

const roleMeta = {
  admin: {
    label: 'Administrador',
    icon: ShieldCheck,
    badgeBg: 'bg-[#501122]/10 text-[#501122] border-[#501122]/20',
    avatarBg: 'bg-[#501122] text-white',
  },
  operador: {
    label: 'Operador',
    icon: ShoppingBag,
    badgeBg: 'bg-[#C27A29]/10 text-[#C27A29] border-[#C27A29]/20',
    avatarBg: 'bg-[#C27A29] text-white',
  },
  vendedor: {
    label: 'Operador',
    icon: ShoppingBag,
    badgeBg: 'bg-[#C27A29]/10 text-[#C27A29] border-[#C27A29]/20',
    avatarBg: 'bg-[#C27A29] text-white',
  },
  delivery: {
    label: 'Repartidor',
    icon: Truck,
    badgeBg: 'bg-[#3F634A]/10 text-[#3F634A] border-[#3F634A]/20',
    avatarBg: 'bg-[#3F634A] text-white',
  },
};

export default function LoginPage() {
  const [team, setTeam] = useState([]);
  const [loadingTeam, setLoadingTeam] = useState(true);
  const [selectedUser, setSelectedUser] = useState(null);
  const [pin, setPin] = useState('');
  const [showPinText, setShowPinText] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pinError, setPinError] = useState(false);
  const [isManualMode, setIsManualMode] = useState(false);

  // Manual fallback inputs
  const [manualUsername, setManualUsername] = useState('');
  const [manualPassword, setManualPassword] = useState('');

  const { login } = useAuth();
  const navigate = useNavigate();

  // Fetch team members from public endpoint
  useEffect(() => {
    let isMounted = true;
    const fetchTeam = async () => {
      try {
        const { data } = await api.get('/public/team');
        if (isMounted) {
          setTeam(data || []);
        }
      } catch (err) {
        console.error('Error loading team for login:', err);
      } finally {
        if (isMounted) setLoadingTeam(false);
      }
    };
    fetchTeam();
    return () => { isMounted = false; };
  }, []);

  // Handle Login submission
  const executeLogin = useCallback(async (username, password) => {
    if (loading) return;
    setLoading(true);
    setPinError(false);
    try {
      const user = await login(username, password);
      toast.success(`¡Bienvenido, ${user.name}!`, { id: 'welcome-login' });
      const targetRoute = { admin: '/admin', operador: '/vendor', vendedor: '/vendor', delivery: '/delivery' }[user.role] || '/admin';
      navigate(targetRoute);
    } catch (err) {
      setPinError(true);
      setPin('');
      const msg = err.response?.data?.detail || 'Contraseña incorrecta';
      toast.error(msg);
      setTimeout(() => setPinError(false), 1200);
    } finally {
      setLoading(false);
    }
  }, [login, navigate, loading]);

  // Keypad digit press
  const handleKeyPress = useCallback((digit) => {
    if (loading) return;
    setPin(prev => {
      if (prev.length >= 8) return prev;
      const nextPin = prev + digit;
      if (nextPin.length === 4 && selectedUser) {
        setTimeout(() => executeLogin(selectedUser.username, nextPin), 150);
      }
      return nextPin;
    });
  }, [loading, selectedUser, executeLogin]);

  // Backspace key
  const handleBackspace = useCallback(() => {
    if (loading) return;
    setPin(prev => prev.slice(0, -1));
  }, [loading]);

  // Clear PIN
  const handleClearPin = useCallback(() => {
    if (loading) return;
    setPin('');
  }, [loading]);

  // Hardware keyboard event listener
  useEffect(() => {
    if (!selectedUser || isManualMode) return;

    const handleKeyDown = (e) => {
      if (e.key >= '0' && e.key <= '9') {
        handleKeyPress(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      } else if (e.key === 'Escape') {
        setSelectedUser(null);
        setPin('');
      } else if (e.key === 'Enter' && pin.length > 0) {
        executeLogin(selectedUser.username, pin);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedUser, isManualMode, pin, handleKeyPress, handleBackspace, executeLogin]);

  // Manual form submit
  const handleManualSubmit = (e) => {
    e.preventDefault();
    if (!manualUsername || !manualPassword) return;
    executeLogin(manualUsername, manualPassword);
  };

  return (
    <div className="h-screen h-[100dvh] max-h-screen overflow-hidden bg-[#FBF7F0] flex flex-col lg:flex-row text-[#1F1517]">
      {/* Interactive Login Panel (Left on Desktop, Full screen on Mobile) */}
      <div className="flex-1 h-full max-h-screen flex flex-col justify-between p-3.5 sm:p-5 md:p-8 overflow-y-auto lg:overflow-hidden">
        {/* Header Branding (Compact) */}
        <div className="w-full max-w-md mx-auto flex items-center justify-between gap-3 border-b border-[#501122]/10 pb-2.5 sm:pb-3 shrink-0">
          <div className="flex items-center gap-2">
            <img src="/logo.svg" alt="Lubo's Tiramisú" className="h-7 sm:h-8 w-auto" />
          </div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#501122]/5 text-[#501122] text-[11px] font-bold border border-[#501122]/10">
            <Sparkles className="h-3 w-3 text-[#C27A29]" />
            <span>Sistema de Gestión</span>
          </div>
        </div>

        {/* Center Content: View 1 (Team), View 2 (PIN), or View 3 (Manual) */}
        <div className="w-full max-w-md mx-auto my-auto py-2">
          {/* VIEW 1: Team Member Selection Grid */}
          {!selectedUser && !isManualMode && (
            <div className="space-y-3 sm:space-y-4 animate-in fade-in duration-200">
              <div className="text-center sm:text-left">
                <h1 className="font-heading text-lg sm:text-xl md:text-2xl text-[#501122] font-bold tracking-tight">
                  ¿Quién está ingresando?
                </h1>
                <p className="text-[#78686C] text-xs mt-0.5">
                  Selecciona tu perfil de equipo para iniciar sesión
                </p>
              </div>

              {loadingTeam ? (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-[#78686C]">
                  <Loader2 className="h-6 w-6 animate-spin text-[#501122]" />
                  <span className="text-xs font-medium">Cargando equipo...</span>
                </div>
              ) : team.length === 0 ? (
                <div className="p-5 text-center bg-white rounded-2xl border border-[#501122]/10 shadow-xs space-y-2">
                  <UserCheck className="h-8 w-8 text-[#78686C] mx-auto opacity-50" />
                  <p className="text-xs font-semibold text-[#501122]">No hay usuarios registrados</p>
                  <Button 
                    onClick={() => setIsManualMode(true)}
                    className="bg-[#501122] text-white rounded-full text-xs h-8 px-3"
                  >
                    Ingresar manualmente
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:gap-2.5 max-h-[58vh] sm:max-h-[62vh] overflow-y-auto pr-0.5">
                  {team.map((member) => {
                    const meta = roleMeta[member.role] || roleMeta.vendedor;
                    const RoleIcon = meta.icon;
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => {
                          setSelectedUser(member);
                          setPin('');
                          setPinError(false);
                        }}
                        data-testid={`team-card-${member.username}`}
                        className="group relative bg-white hover:bg-[#501122]/[0.03] border border-[#501122]/15 hover:border-[#501122]/40 rounded-2xl p-2 sm:p-2.5 text-left transition-all duration-150 shadow-xs hover:shadow-sm active:scale-98 flex items-center gap-2 sm:gap-2.5"
                      >
                        {/* Circular Avatar */}
                        {member.photo_data_url ? (
                          <img
                            src={member.photo_data_url}
                            alt={member.name}
                            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover border border-white shadow-xs shrink-0 ring-1 ring-[#501122]/15 group-hover:ring-[#501122]/40 transition-all"
                          />
                        ) : (
                          <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full ${meta.avatarBg} shadow-xs font-heading text-xs sm:text-sm font-bold flex items-center justify-center border border-white shrink-0 ring-1 ring-[#501122]/15 group-hover:ring-[#501122]/40 transition-all`}>
                            {member.name ? member.name.charAt(0).toUpperCase() : '?'}
                          </div>
                        )}

                        {/* Member Info */}
                        <div className="min-w-0 flex-1">
                          <h3 className="font-heading text-xs sm:text-sm text-[#501122] font-bold truncate leading-tight group-hover:text-[#3D0C19]">
                            {member.name}
                          </h3>
                          <div className="flex items-center gap-1 mt-0.5">
                            <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full text-[9px] font-bold border ${meta.badgeBg}`}>
                              <RoleIcon className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate">{meta.label}</span>
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Bottom Toggle to Manual Mode */}
              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => setIsManualMode(true)}
                  data-testid="switch-manual-login"
                  className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-[#501122] hover:underline p-1.5 rounded-lg transition-all"
                >
                  <Lock className="h-3 w-3 text-[#C27A29]" />
                  <span>Ingresar manualmente con usuario y contraseña</span>
                </button>
              </div>
            </div>
          )}

          {/* VIEW 2: Selected User Numeric Keypad / PIN Screen */}
          {selectedUser && !isManualMode && (
            <div className="space-y-2.5 sm:space-y-3.5 animate-in fade-in duration-200">
              {/* Navigation Back Header & Selected User Card */}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUser(null);
                    setPin('');
                    setPinError(false);
                  }}
                  data-testid="back-to-team-btn"
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#501122] hover:bg-[#501122]/5 px-2.5 py-1 rounded-full transition-all border border-[#501122]/15 bg-white shadow-xs shrink-0"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Volver</span>
                </button>

                <div className="flex items-center gap-2 bg-white px-2.5 py-1 rounded-full border border-[#501122]/15 shadow-xs truncate">
                  {selectedUser.photo_data_url ? (
                    <img
                      src={selectedUser.photo_data_url}
                      alt={selectedUser.name}
                      className="w-5 h-5 rounded-full object-cover shrink-0 ring-1 ring-[#501122]/20"
                    />
                  ) : (
                    <div className={`w-5 h-5 rounded-full ${roleMeta[selectedUser.role]?.avatarBg || 'bg-[#501122] text-white'} text-[10px] font-bold flex items-center justify-center shrink-0`}>
                      {selectedUser.name ? selectedUser.name.charAt(0).toUpperCase() : '?'}
                    </div>
                  )}
                  <span className="font-heading text-xs font-bold text-[#501122] truncate max-w-[120px]">
                    {selectedUser.name}
                  </span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-bold border ${roleMeta[selectedUser.role]?.badgeBg || ''}`}>
                    {roleMeta[selectedUser.role]?.label || selectedUser.role}
                  </span>
                </div>
              </div>

              {/* PIN Indicator Box */}
              <div className="text-center space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#78686C]">
                  Ingresa tu PIN
                </p>

                {/* 4 Digit Dots Indicator */}
                <div className={`flex justify-center items-center gap-2.5 py-1 ${pinError ? 'animate-bounce text-red-500' : ''}`}>
                  {[0, 1, 2, 3].map((index) => {
                    const isFilled = pin.length > index;
                    const digitChar = pin[index];
                    return (
                      <div
                        key={index}
                        className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-base sm:text-lg font-bold border transition-all duration-150 shadow-xs ${
                          pinError
                            ? 'border-red-500 bg-red-50 text-red-600'
                            : isFilled
                            ? 'border-[#501122] bg-[#501122] text-white scale-105'
                            : 'border-[#501122]/20 bg-white text-transparent'
                        }`}
                      >
                        {isFilled ? (showPinText ? digitChar : '•') : ''}
                      </div>
                    );
                  })}
                </div>

                {pinError && (
                  <p className="text-[11px] font-bold text-red-600 animate-in fade-in">
                    PIN incorrecto. Intenta nuevamente.
                  </p>
                )}
              </div>

              {/* Numeric Keypad (Compact 3x4 Grid) */}
              <div className="bg-white/90 backdrop-blur-md rounded-2xl p-2.5 sm:p-3 border border-[#501122]/15 shadow-sm max-w-[260px] sm:max-w-[280px] mx-auto">
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                    <button
                      key={digit}
                      type="button"
                      disabled={loading}
                      onClick={() => handleKeyPress(digit)}
                      data-testid={`keypad-${digit}`}
                      className="h-10 sm:h-11 rounded-xl bg-white hover:bg-[#501122]/10 active:bg-[#501122] active:text-white border border-[#501122]/15 text-[#501122] text-lg sm:text-xl font-bold shadow-xs active:scale-95 transition-all flex items-center justify-center font-mono disabled:opacity-50"
                    >
                      {digit}
                    </button>
                  ))}

                  {/* Toggle Show Text */}
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => setShowPinText(v => !v)}
                    title={showPinText ? 'Ocultar PIN' : 'Ver PIN'}
                    data-testid="keypad-toggle-pin"
                    className="h-10 sm:h-11 rounded-xl bg-[#F3EBE0] hover:bg-[#E2D4C3] text-[#501122] text-xs font-bold border border-[#501122]/10 active:scale-95 transition-all flex items-center justify-center"
                  >
                    {showPinText ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>

                  {/* Zero Key */}
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleKeyPress('0')}
                    data-testid="keypad-0"
                    className="h-10 sm:h-11 rounded-xl bg-white hover:bg-[#501122]/10 active:bg-[#501122] active:text-white border border-[#501122]/15 text-[#501122] text-lg sm:text-xl font-bold shadow-xs active:scale-95 transition-all flex items-center justify-center font-mono disabled:opacity-50"
                  >
                    0
                  </button>

                  {/* Backspace Key */}
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleBackspace}
                    title="Borrar último dígito"
                    data-testid="keypad-backspace"
                    className="h-10 sm:h-11 rounded-xl bg-[#501122]/5 hover:bg-[#501122]/15 text-[#501122] border border-[#501122]/15 active:scale-95 transition-all flex items-center justify-center"
                  >
                    <Delete className="h-5 w-5" />
                  </button>
                </div>

                {/* Submit Action Button */}
                <div className="mt-2">
                  <Button
                    type="button"
                    disabled={loading || pin.length === 0}
                    onClick={() => executeLogin(selectedUser.username, pin)}
                    data-testid="keypad-submit-btn"
                    className="w-full h-10 bg-[#501122] hover:bg-[#3D0C19] text-white rounded-xl font-bold text-xs sm:text-sm shadow-sm active:scale-98 transition-all flex items-center justify-center gap-1.5"
                  >
                    {loading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <Check className="h-4 w-4" />
                        <span>Entrar</span>
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* VIEW 3: Standard Manual Fallback Input */}
          {isManualMode && (
            <div className="space-y-3 sm:space-y-4 animate-in fade-in duration-200">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setIsManualMode(false);
                    setSelectedUser(null);
                  }}
                  data-testid="back-to-team-from-manual"
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#501122] hover:bg-[#501122]/5 px-2.5 py-1 rounded-full transition-all border border-[#501122]/15 bg-white shadow-xs"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Volver al equipo</span>
                </button>
              </div>

              <div>
                <h1 className="font-heading text-lg sm:text-xl text-[#501122] font-bold tracking-tight">
                  Ingreso manual
                </h1>
                <p className="text-[#78686C] text-xs mt-0.5">
                  Introduce tu usuario y contraseña
                </p>
              </div>

              <form onSubmit={handleManualSubmit} className="space-y-2.5 sm:space-y-3" autoComplete="on">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[#78686C]">Usuario</label>
                  <div className="relative">
                    <User className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#78686C]" />
                    <Input
                      type="text"
                      value={manualUsername}
                      onChange={(e) => setManualUsername(e.target.value)}
                      required
                      placeholder="usuario"
                      autoComplete="username"
                      className="bg-white border-[#501122]/15 text-[#1F1517] rounded-xl h-10 pl-10 pr-3 text-sm focus-visible:ring-2 focus-visible:ring-[#501122]/20"
                      data-testid="login-username-input"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[#78686C]">Contraseña</label>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#78686C]" />
                    <Input
                      type={showPinText ? 'text' : 'password'}
                      value={manualPassword}
                      onChange={(e) => setManualPassword(e.target.value)}
                      required
                      placeholder="••••••••"
                      autoComplete="current-password"
                      className="bg-white border-[#501122]/15 text-[#1F1517] rounded-xl h-10 pl-10 pr-10 text-sm focus-visible:ring-2 focus-visible:ring-[#501122]/20"
                      data-testid="login-password-input"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPinText(v => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[#78686C] hover:text-[#501122]"
                    >
                      {showPinText ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={loading}
                  data-testid="login-submit-btn"
                  className="w-full bg-[#501122] hover:bg-[#3D0C19] text-white h-10 rounded-xl font-bold text-xs sm:text-sm shadow-sm active:scale-98 transition-all mt-1"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Iniciar Sesión'}
                </Button>
              </form>
            </div>
          )}
        </div>

        {/* Footer (Compact) */}
        <p className="text-[9px] sm:text-[10px] text-[#78686C] text-center tracking-wider uppercase font-mono py-1 shrink-0">
          Lubo's Tiramisú · Sistema v2.0
        </p>
      </div>

      {/* Decorative Branding Side Panel (Desktop only: lg+ screens) */}
      <div className="hidden lg:block lg:w-[46%] xl:w-[50%] h-full relative overflow-hidden bg-[#241316] shrink-0 select-none">
        <img
          src="/somosesapausa.webp"
          alt="Lubo's Tiramisú - Somos esa pausa"
          className="w-full h-full object-cover object-center"
        />
      </div>
    </div>
  );
}
