import api from './api';

export const VENEZUELAN_BANKS = [
  { id: '0102', code: '0102', name: 'Banco de Venezuela (BDV)', short: 'BDV', matchKeys: ['venezuela', 'bdv'] },
  { id: '0134', code: '0134', name: 'Banesco', short: 'Banesco', matchKeys: ['banesco'] },
  { id: '0105', code: '0105', name: 'Banco Mercantil', short: 'Mercantil', matchKeys: ['mercantil'] },
  { id: '0108', code: '0108', name: 'BBVA Provincial', short: 'BBVA', matchKeys: ['provincial', 'bbva'] },
  { id: '0172', code: '0172', name: 'Bancamiga', short: 'Bancamiga', matchKeys: ['bancamiga'] },
  { id: '0191', code: '0191', name: 'BNC (Banco Nacional de Crédito)', short: 'BNC', matchKeys: ['bnc', 'nacional de credito', 'credito'] },
  { id: '0115', code: '0115', name: 'Banco Exterior', short: 'Exterior', matchKeys: ['exterior'] },
  { id: '0174', code: '0174', name: 'Banplus', short: 'Banplus', matchKeys: ['banplus'] },
  { id: '0114', code: '0114', name: 'Bancaribe', short: 'Bancaribe', matchKeys: ['bancaribe', 'del caribe', 'banco del caribe', 'caribe'] },
  { id: '0163', code: '0163', name: 'Banco del Tesoro', short: 'Tesoro', matchKeys: ['tesoro', 'bdt'] },
  { id: '0175', code: '0175', name: 'Banco Bicentenario', short: 'Bicentenario', matchKeys: ['bicentenario', 'bco.digital d los trabajadores', 'banco digital de los trabajadores', 'bco digital', 'digital de los trabajadores'] },
  { id: '0171', code: '0171', name: 'Banco Activo', short: 'Activo', matchKeys: ['activo'] },
  { id: '0138', code: '0138', name: 'Banco Plaza', short: 'Plaza', matchKeys: ['plaza'] },
  { id: '0156', code: '0156', name: '100% Banco', short: '100%', matchKeys: ['100%', '100banco', 'cien por ciento'] },
  { id: '0128', code: '0128', name: 'Banco Caroní', short: 'Caroní', matchKeys: ['caroni', 'caroní'] },
  { id: '0137', code: '0137', name: 'Banco Sofitasa', short: 'Sofitasa', matchKeys: ['sofitasa'] },
  { id: '0157', code: '0157', name: 'Delsur Banco Universal', short: 'Delsur', matchKeys: ['delsur', 'del sur'] },
  { id: '0151', code: '0151', name: 'Banco Fondo Común (BFC)', short: 'BFC', matchKeys: ['bfc', 'fondo comun', 'fondo común'] },
  { id: '0104', code: '0104', name: 'Venezolano de Crédito (BVC)', short: 'BVC', matchKeys: ['venezolano de credito', 'venezolano de crédito', 'banco venezolano de credito', 'banco venezolano de crédito', 'bvc'] },
  { id: '0168', code: '0168', name: 'Bancrecer', short: 'Bancrecer', matchKeys: ['bancrecer'] },
  { id: '0169', code: '0169', name: 'Mi Banco', short: 'Mi Banco', matchKeys: ['mi banco', 'mibanco'] },
  { id: '0166', code: '0166', name: 'Banco Agrícola de Venezuela', short: 'Agrícola', matchKeys: ['agricola', 'agrícola'] },
  { id: '0146', code: '0146', name: 'Bangente', short: 'Bangente', matchKeys: ['bangente'] },
  { id: '0178', code: '0178', name: 'N58 Banco Digital', short: 'N58', matchKeys: ['n58'] },
  { id: 'otro', code: '9999', name: 'Otro Banco / Genérico', short: 'Otro', matchKeys: ['otro', 'pago móvil', 'pagomovil'] },
];

function svgToDataUrl(svgString) {
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svgString.trim().replace(/\n\s*/g, ''));
}

export const DEFAULT_BANK_LOGOS = {
  // 0134 - Banesco
  '0134': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#007A33"/>
      <circle cx="50" cy="42" r="28" fill="#FFFFFF" opacity="0.12"/>
      <path d="M34 26 C46 20 62 25 66 36 C54 42 38 37 34 26 Z" fill="#FFCC00"/>
      <path d="M34 38 C48 32 64 37 66 48 C52 54 36 49 34 38 Z" fill="#FFFFFF"/>
      <text x="50" y="78" text-anchor="middle" fill="#FFFFFF" font-size="14" font-weight="900" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" letter-spacing="0.5">Banesco</text>
    </svg>
  `),

  // 0102 - Banco de Venezuela (BDV)
  '0102': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#B30006"/>
      <rect x="20" y="22" width="60" height="8" rx="3" fill="#FFCC00"/>
      <rect x="20" y="33" width="60" height="8" rx="3" fill="#0038A8"/>
      <rect x="20" y="44" width="60" height="8" rx="3" fill="#E31B23"/>
      <text x="50" y="78" text-anchor="middle" fill="#FFFFFF" font-size="18" font-weight="900" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" letter-spacing="1">BDV</text>
    </svg>
  `),

  // 0105 - Banco Mercantil
  '0105': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#003882"/>
      <circle cx="50" cy="40" r="22" fill="#004DA8"/>
      <path d="M34 52 L50 24 L66 52 Z" fill="#EF7D00"/>
      <circle cx="50" cy="44" r="6" fill="#FFFFFF"/>
      <text x="50" y="77" text-anchor="middle" fill="#FFFFFF" font-size="12.5" font-weight="800" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" letter-spacing="0.4">Mercantil</text>
    </svg>
  `),

  // 0108 - BBVA Provincial
  '0108': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#004481"/>
      <text x="50" y="48" text-anchor="middle" fill="#FFFFFF" font-size="21" font-weight="900" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" letter-spacing="1.5">BBVA</text>
      <rect x="25" y="56" width="50" height="2" fill="#5AC4E5" opacity="0.8"/>
      <text x="50" y="74" text-anchor="middle" fill="#5AC4E5" font-size="10" font-weight="700" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" letter-spacing="0.8">PROVINCIAL</text>
    </svg>
  `),

  // 0172 - Bancamiga
  '0172': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#0D2C54"/>
      <circle cx="50" cy="38" r="20" fill="none" stroke="#00A3E0" stroke-width="7"/>
      <circle cx="50" cy="38" r="10" fill="#00A3E0"/>
      <text x="50" y="76" text-anchor="middle" fill="#FFFFFF" font-size="12" font-weight="800" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" letter-spacing="0.5">BANCAMIGA</text>
    </svg>
  `),

  // 0191 - BNC (Banco Nacional de Crédito)
  '0191': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#006837"/>
      <g transform="translate(50, 36)">
        <rect x="-14" y="-14" width="12" height="12" fill="#F5A623" rx="2" transform="rotate(45)"/>
        <rect x="2" y="-14" width="12" height="12" fill="#FFFFFF" rx="2" transform="rotate(45)"/>
        <rect x="-14" y="2" width="12" height="12" fill="#FFFFFF" rx="2" transform="rotate(45)"/>
        <rect x="2" y="2" width="12" height="12" fill="#F5A623" rx="2" transform="rotate(45)"/>
      </g>
      <text x="50" y="77" text-anchor="middle" fill="#FFFFFF" font-size="20" font-weight="900" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" letter-spacing="2">BNC</text>
    </svg>
  `),

  // 0115 - Banco Exterior
  '0115': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#002B49"/>
      <g stroke="#FFCC00" stroke-width="4.5" stroke-linecap="round">
        <line x1="28" y1="28" x2="72" y2="28" />
        <line x1="28" y1="40" x2="58" y2="40" />
        <line x1="28" y1="52" x2="72" y2="52" />
      </g>
      <text x="50" y="76" text-anchor="middle" fill="#FFFFFF" font-size="11.5" font-weight="800" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" letter-spacing="1">EXTERIOR</text>
    </svg>
  `),

  // 0174 - Banplus
  '0174': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#8B1D2C"/>
      <text x="50" y="52" text-anchor="middle" fill="#FFFFFF" font-size="30" font-weight="900" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" letter-spacing="0.5">B+</text>
      <text x="50" y="76" text-anchor="middle" fill="#FFC5CE" font-size="12" font-weight="700" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" letter-spacing="1">Banplus</text>
    </svg>
  `),

  // 0114 - Bancaribe
  '0114': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#004B87"/>
      <circle cx="50" cy="38" r="16" fill="#F4B400"/>
      <path d="M50 16 L50 21 M50 55 L50 60 M28 38 L33 38 M67 38 L72 38 M35 23 L39 27 M61 49 L65 53 M35 53 L39 49 M61 27 L65 23" stroke="#F4B400" stroke-width="3" stroke-linecap="round"/>
      <text x="50" y="77" text-anchor="middle" fill="#FFFFFF" font-size="11.5" font-weight="800" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" letter-spacing="0.5">Bancaribe</text>
    </svg>
  `),

  // 0163 - Banco del Tesoro
  '0163': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#8B0000"/>
      <circle cx="50" cy="36" r="18" fill="#D4AF37"/>
      <circle cx="50" cy="36" r="14" fill="#8B0000"/>
      <text x="50" y="42" text-anchor="middle" fill="#D4AF37" font-size="14" font-weight="900" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif">BDT</text>
      <text x="50" y="74" text-anchor="middle" fill="#FFFFFF" font-size="11" font-weight="800" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" letter-spacing="0.5">TESORO</text>
    </svg>
  `),

  // 0175 - Banco Bicentenario
  '0175': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#005C29"/>
      <rect x="22" y="24" width="26" height="26" rx="5" fill="#D9262E"/>
      <rect x="52" y="24" width="26" height="26" rx="5" fill="#FFFFFF"/>
      <text x="35" y="43" text-anchor="middle" fill="#FFFFFF" font-size="17" font-weight="900">B</text>
      <text x="65" y="43" text-anchor="middle" fill="#005C29" font-size="17" font-weight="900">B</text>
      <text x="50" y="75" text-anchor="middle" fill="#FFFFFF" font-size="10" font-weight="700" letter-spacing="0.5">BICENTENARIO</text>
    </svg>
  `),

  // 0171 - Banco Activo
  '0171': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#FF5900"/>
      <circle cx="50" cy="38" r="18" fill="#FFFFFF"/>
      <path d="M42 38 L54 28 L54 48 Z" fill="#FF5900"/>
      <text x="50" y="76" text-anchor="middle" fill="#FFFFFF" font-size="12" font-weight="900" letter-spacing="1">ACTIVO</text>
    </svg>
  `),

  // 0138 - Banco Plaza
  '0138': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#004B8D"/>
      <rect x="28" y="20" width="44" height="34" rx="6" fill="#D71920"/>
      <text x="50" y="44" text-anchor="middle" fill="#FFFFFF" font-size="20" font-weight="900">P</text>
      <text x="50" y="76" text-anchor="middle" fill="#FFFFFF" font-size="12" font-weight="800" letter-spacing="1">PLAZA</text>
    </svg>
  `),

  // 0156 - 100% Banco
  '0156': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#FF6600"/>
      <text x="50" y="50" text-anchor="middle" fill="#FFFFFF" font-size="24" font-weight="900">100%</text>
      <text x="50" y="74" text-anchor="middle" fill="#FFFFFF" font-size="11" font-weight="700" letter-spacing="0.5">BANCO</text>
    </svg>
  `),

  // 0151 - BFC (Banco Fondo Común)
  '0151': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#005BAC"/>
      <text x="50" y="52" text-anchor="middle" fill="#FFFFFF" font-size="24" font-weight="900" letter-spacing="1">BFC</text>
      <rect x="28" y="58" width="44" height="4" rx="2" fill="#F39200"/>
      <text x="50" y="76" text-anchor="middle" fill="#FFFFFF" font-size="8.5" font-weight="700" letter-spacing="0.5">FONDO COMÚN</text>
    </svg>
  `),

  // 0104 - BVC (Venezolano de Crédito)
  '0104': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#004A26"/>
      <text x="50" y="52" text-anchor="middle" fill="#FFFFFF" font-size="24" font-weight="900" letter-spacing="1">BVC</text>
      <text x="50" y="74" text-anchor="middle" fill="#99D6A8" font-size="9" font-weight="700" letter-spacing="0.5">VENEZOLANO</text>
    </svg>
  `),

  // otro - Pago Móvil genérico
  'otro': svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
      <rect width="100" height="100" rx="18" fill="#501122"/>
      <rect x="32" y="18" width="36" height="48" rx="7" fill="none" stroke="#FFFFFF" stroke-width="4"/>
      <circle cx="50" cy="56" r="3" fill="#FFFFFF"/>
      <path d="M42 34 L58 34 M42 42 L52 42" stroke="#FFCC00" stroke-width="3" stroke-linecap="round"/>
      <text x="50" y="82" text-anchor="middle" fill="#FFFFFF" font-size="10" font-weight="800" letter-spacing="0.5">PAGO MÓVIL</text>
    </svg>
  `),
};

const LOCAL_STORAGE_KEY = 'lubos-bank-custom-logos';

let memoryBankLogos = null;

export function getCustomBankLogos() {
  if (memoryBankLogos !== null) return memoryBankLogos;
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    memoryBankLogos = raw ? JSON.parse(raw) : {};
  } catch {
    memoryBankLogos = {};
  }
  return memoryBankLogos;
}

export function setBankLogosFromRemote(logos) {
  if (logos && typeof logos === 'object') {
    const current = getCustomBankLogos();
    const merged = { ...current, ...logos };
    memoryBankLogos = merged;
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(merged));
    } catch {}
    window.dispatchEvent(new CustomEvent('lubos:bank_logos_updated', { detail: merged }));
  }
}

export function findBankMatch(bankName) {
  if (!bankName) return null;
  const lower = String(bankName).toLowerCase().trim();
  for (const b of VENEZUELAN_BANKS) {
    if (b.id === lower || b.code === lower) return b;
    for (const k of b.matchKeys) {
      if (lower.includes(k)) return b;
    }
  }
  return null;
}

export function getLogoForBank(bankName) {
  const bank = findBankMatch(bankName);
  const logos = getCustomBankLogos();

  // 1. Verificar si hay un logo personalizado subido por el usuario
  if (bank && logos[bank.id]) {
    return logos[bank.id];
  }
  if (bankName && logos[bankName]) {
    return logos[bankName];
  }

  // 2. Si no hay personalizado, usar el logo oficial nítido predeterminado
  if (bank && DEFAULT_BANK_LOGOS[bank.id]) {
    return DEFAULT_BANK_LOGOS[bank.id];
  }
  if (bankName && DEFAULT_BANK_LOGOS[bankName]) {
    return DEFAULT_BANK_LOGOS[bankName];
  }

  // 3. Fallback genérico de Pago Móvil si es un pago identificado
  if (bank) {
    return DEFAULT_BANK_LOGOS['otro'] || null;
  }

  return null;
}

export async function saveCustomBankLogo(bankId, imageUrl) {
  const current = { ...getCustomBankLogos(), [bankId]: imageUrl };
  memoryBankLogos = current;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(current));
  } catch (err) {
    console.warn('Could not save to localStorage:', err);
  }

  window.dispatchEvent(new CustomEvent('lubos:bank_logos_updated', { detail: current }));

  try {
    const res = await api.put('/pagomovil/bank-logos', { logos: current });
    if (res?.data?.logos && typeof res.data.logos === 'object') {
      memoryBankLogos = res.data.logos;
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(res.data.logos));
      } catch {}
      window.dispatchEvent(new CustomEvent('lubos:bank_logos_updated', { detail: res.data.logos }));
      return res.data.logos;
    }
  } catch (err) {
    console.warn('Could not sync bank logos with server:', err);
  }
  return current;
}

export async function removeCustomBankLogo(bankId) {
  const current = { ...getCustomBankLogos() };
  delete current[bankId];
  memoryBankLogos = current;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(current));
  } catch (err) {
    console.warn('Could not save to localStorage:', err);
  }

  window.dispatchEvent(new CustomEvent('lubos:bank_logos_updated', { detail: current }));

  try {
    await api.put('/pagomovil/bank-logos', { logos: current });
  } catch (err) {
    console.warn('Could not sync bank logos with server:', err);
  }
  return current;
}

export async function initBankLogosSync() {
  try {
    const { data } = await api.get('/pagomovil/bank-logos');
    const remoteLogos = (data?.logos && typeof data.logos === 'object') ? data.logos : {};
    const localLogos = getCustomBankLogos();

    const merged = { ...localLogos, ...remoteLogos };
    memoryBankLogos = merged;
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(merged));
    } catch {}

    window.dispatchEvent(new CustomEvent('lubos:bank_logos_updated', { detail: merged }));

    // Si el cliente local tiene logos que el servidor no tiene en su base de datos,
    // sincronizarlos automáticamente al servidor para que todos los demás perfiles (Joherly, tablet) los tengan
    const localHasExtra = Object.keys(localLogos).some(k => !remoteLogos[k] && localLogos[k]);
    if (localHasExtra) {
      try {
        await api.put('/pagomovil/bank-logos', { logos: merged });
      } catch (e) {
        // Silencioso si no tiene permisos en esta sesión
      }
    }
  } catch {
    // Modo offline silencioso
  }
}
