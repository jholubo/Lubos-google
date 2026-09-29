import React, { useState, useEffect } from 'react';
import { getLogoForBank } from '@/lib/bankLogos';

/**
 * BankLogo Component
 * Renders an authentic, crisp badge for Venezuelan banks or the user-uploaded logo
 */
export default function BankLogo({ bank, size = 'md', className = '' }) {
  const [customLogo, setCustomLogo] = useState(() => getLogoForBank(bank));

  useEffect(() => {
    setCustomLogo(getLogoForBank(bank));
    const handleUpdate = () => {
      setCustomLogo(getLogoForBank(bank));
    };
    window.addEventListener('lubos:bank_logos_updated', handleUpdate);
    return () => window.removeEventListener('lubos:bank_logos_updated', handleUpdate);
  }, [bank]);

  const normalized = (bank || '').toLowerCase();

  let bankConfig = {
    name: bank || 'Pago Móvil',
    short: 'PM',
    bg: 'bg-gradient-to-br from-[#501122] to-[#341F23]',
    textColor: 'text-white',
    borderColor: 'border-[#501122]/30',
    tag: 'Banco',
    accentColor: '#501122',
    icon: (
      <svg viewBox="0 0 24 24" className="w-full h-full fill-none stroke-current" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <line x1="2" y1="10" x2="22" y2="10" />
      </svg>
    ),
  };

  if (normalized.includes('banesco')) {
    bankConfig = {
      name: 'Banesco',
      short: 'BANESCO',
      bg: 'bg-[#007A33]',
      textColor: 'text-white',
      borderColor: 'border-[#005a26]',
      tag: 'Banesco',
      accentColor: '#007A33',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full fill-white">
          <circle cx="12" cy="12" r="10" fill="#007A33" />
          <path d="M7 6h6a4 4 0 0 1 0 8H7V6zm0 6h6a4 4 0 0 1 0 8H7v-8z" fill="#FFCC00" opacity="0.95" />
        </svg>
      ),
    };
  } else if (normalized.includes('mercantil')) {
    bankConfig = {
      name: 'Mercantil',
      short: 'MERCANTIL',
      bg: 'bg-[#003882]',
      textColor: 'text-white',
      borderColor: 'border-[#00265c]',
      tag: 'Mercantil',
      accentColor: '#003882',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full fill-white">
          <circle cx="12" cy="12" r="10" fill="#003882" />
          <path d="M6 17L12 7l6 10H6z" fill="#EF7D00" />
          <circle cx="12" cy="14" r="2.5" fill="#FFFFFF" />
        </svg>
      ),
    };
  } else if (normalized.includes('venezuela') || normalized.includes('bdv')) {
    bankConfig = {
      name: 'Banco de Venezuela',
      short: 'BDV',
      bg: 'bg-[#B30006]',
      textColor: 'text-white',
      borderColor: 'border-[#8B0000]',
      tag: 'BDV',
      accentColor: '#B30006',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full fill-white">
          <rect width="24" height="24" rx="5" fill="#B30006" />
          <rect x="3" y="4" width="18" height="4" fill="#F4B400" />
          <rect x="3" y="8" width="18" height="4" fill="#0039A6" />
          <rect x="3" y="12" width="18" height="8" fill="#D9262E" />
          <text x="12" y="18" textAnchor="middle" fill="#FFFFFF" fontSize="6" fontWeight="bold" fontFamily="sans-serif">BDV</text>
        </svg>
      ),
    };
  } else if (normalized.includes('bancamiga')) {
    bankConfig = {
      name: 'Bancamiga',
      short: 'BANCAMIGA',
      bg: 'bg-[#00A3E0]',
      textColor: 'text-white',
      borderColor: 'border-[#0082b3]',
      tag: 'Bancamiga',
      accentColor: '#00A3E0',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <rect width="24" height="24" rx="5" fill="#0D2C54" />
          <circle cx="12" cy="12" r="7" fill="#00A3E0" />
          <circle cx="12" cy="12" r="4" fill="#FFFFFF" />
        </svg>
      ),
    };
  } else if (normalized.includes('provincial') || normalized.includes('bbva')) {
    bankConfig = {
      name: 'BBVA Provincial',
      short: 'BBVA',
      bg: 'bg-[#004481]',
      textColor: 'text-white',
      borderColor: 'border-[#002f5a]',
      tag: 'Provincial',
      accentColor: '#004481',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <rect width="24" height="24" rx="5" fill="#004481" />
          <text x="12" y="15" textAnchor="middle" fill="#FFFFFF" fontSize="7" fontWeight="black" fontFamily="sans-serif">BBVA</text>
        </svg>
      ),
    };
  } else if (normalized.includes('bnc') || normalized.includes('nacional de credito')) {
    bankConfig = {
      name: 'BNC',
      short: 'BNC',
      bg: 'bg-[#006837]',
      textColor: 'text-white',
      borderColor: 'border-[#004d29]',
      tag: 'BNC',
      accentColor: '#006837',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <rect width="24" height="24" rx="5" fill="#006837" />
          <text x="12" y="15" textAnchor="middle" fill="#FFFFFF" fontSize="8" fontWeight="bold" fontFamily="sans-serif">BNC</text>
        </svg>
      ),
    };
  } else if (normalized.includes('banplus')) {
    bankConfig = {
      name: 'Banplus',
      short: 'BANPLUS',
      bg: 'bg-[#8B1D2C]',
      textColor: 'text-white',
      borderColor: 'border-[#6e1622]',
      tag: 'Banplus',
      accentColor: '#8B1D2C',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <rect width="24" height="24" rx="5" fill="#8B1D2C" />
          <text x="12" y="15" textAnchor="middle" fill="#FFFFFF" fontSize="7" fontWeight="bold" fontFamily="sans-serif">B+</text>
        </svg>
      ),
    };
  } else if (normalized.includes('bancaribe')) {
    bankConfig = {
      name: 'Bancaribe',
      short: 'BANCARIBE',
      bg: 'bg-[#004B87]',
      textColor: 'text-white',
      borderColor: 'border-[#003866]',
      tag: 'Bancaribe',
      accentColor: '#004B87',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <rect width="24" height="24" rx="5" fill="#004B87" />
          <circle cx="12" cy="12" r="6" fill="#F4B400" />
        </svg>
      ),
    };
  } else if (normalized.includes('exterior')) {
    bankConfig = {
      name: 'Banco Exterior',
      short: 'EXTERIOR',
      bg: 'bg-[#002B49]',
      textColor: 'text-white',
      borderColor: 'border-[#001D33]',
      tag: 'Exterior',
      accentColor: '#002B49',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <rect width="24" height="24" rx="5" fill="#002B49" />
          <path d="M6 7h12M6 12h8M6 17h12" stroke="#FFCC00" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      ),
    };
  } else if (normalized.includes('tesoro')) {
    bankConfig = {
      name: 'Banco del Tesoro',
      short: 'TESORO',
      bg: 'bg-[#8B0000]',
      textColor: 'text-white',
      borderColor: 'border-[#660000]',
      tag: 'Tesoro',
      accentColor: '#8B0000',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <rect width="24" height="24" rx="5" fill="#8B0000" />
          <text x="12" y="15" textAnchor="middle" fill="#FFD700" fontSize="7" fontWeight="bold" fontFamily="sans-serif">BDT</text>
        </svg>
      ),
    };
  } else if (normalized.includes('bicentenario')) {
    bankConfig = {
      name: 'Banco Bicentenario',
      short: 'BICENTENARIO',
      bg: 'bg-[#0055A5]',
      textColor: 'text-white',
      borderColor: 'border-[#003B73]',
      tag: 'Bicentenario',
      accentColor: '#0055A5',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <rect width="24" height="24" rx="5" fill="#0055A5" />
          <text x="12" y="15" textAnchor="middle" fill="#FFFFFF" fontSize="7" fontWeight="bold" fontFamily="sans-serif">BB</text>
        </svg>
      ),
    };
  } else if (normalized.includes('activo')) {
    bankConfig = {
      name: 'Banco Activo',
      short: 'ACTIVO',
      bg: 'bg-[#E36C09]',
      textColor: 'text-white',
      borderColor: 'border-[#B85404]',
      tag: 'Activo',
      accentColor: '#E36C09',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <rect width="24" height="24" rx="5" fill="#E36C09" />
          <text x="12" y="15" textAnchor="middle" fill="#FFFFFF" fontSize="7" fontWeight="bold" fontFamily="sans-serif">ACT</text>
        </svg>
      ),
    };
  } else if (normalized.includes('plaza')) {
    bankConfig = {
      name: 'Banco Plaza',
      short: 'PLAZA',
      bg: 'bg-[#1C3F73]',
      textColor: 'text-white',
      borderColor: 'border-[#132B4F]',
      tag: 'Plaza',
      accentColor: '#1C3F73',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <rect width="24" height="24" rx="5" fill="#1C3F73" />
          <text x="12" y="15" textAnchor="middle" fill="#FFFFFF" fontSize="7" fontWeight="bold" fontFamily="sans-serif">BP</text>
        </svg>
      ),
    };
  } else if (bank && bank !== 'Otro' && bank !== 'Pago Móvil') {
    // Elegant fallback badge with bank initials for any other Venezuelan bank
    const initials = (bank.replace(/Banco/i, '').trim().slice(0, 3) || 'PM').toUpperCase();
    bankConfig = {
      name: bank,
      short: initials,
      bg: 'bg-gradient-to-br from-[#3D2228] to-[#501122]',
      textColor: 'text-white',
      borderColor: 'border-[#501122]/30',
      tag: bank,
      accentColor: '#501122',
      icon: (
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <rect width="24" height="24" rx="5" fill="#501122" />
          <text x="12" y="15" textAnchor="middle" fill="#F3EBE0" fontSize="7" fontWeight="bold" fontFamily="sans-serif">{initials}</text>
        </svg>
      ),
    };
  }

  const dims = size === 'xs' 
    ? 'w-6 h-6 rounded-lg' 
    : size === 'sm' 
    ? 'w-8 h-8 rounded-xl' 
    : size === 'lg' 
    ? 'w-14 h-14 rounded-2xl' 
    : 'w-11 h-11 rounded-2xl';

  if (customLogo) {
    return (
      <div
        className={`shrink-0 flex items-center justify-center p-0.5 shadow-2xs border border-[#501122]/15 bg-white overflow-hidden ${dims} ${className}`}
        title={bankConfig.name}
      >
        <img
          src={customLogo}
          alt={bankConfig.name}
          className="w-full h-full object-contain rounded-md"
          referrerPolicy="no-referrer"
        />
      </div>
    );
  }

  return (
    <div
      className={`shrink-0 flex items-center justify-center p-1 shadow-2xs border ${bankConfig.borderColor} ${bankConfig.bg} ${dims} ${className}`}
      title={bankConfig.name}
    >
      <div className="w-full h-full flex items-center justify-center text-white">
        {bankConfig.icon}
      </div>
    </div>
  );
}
