import React, { useState, useEffect, useRef } from 'react';
import { Upload, Trash2, Search, Check, Landmark, Image as ImageIcon, Loader2, Mail, CheckCircle2, Copy, Zap, ChevronDown, ChevronUp, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { VENEZUELAN_BANKS, getCustomBankLogos, saveCustomBankLogo, removeCustomBankLogo, initBankLogosSync } from '@/lib/bankLogos';
import { fileToCompressedDataUrl } from '@/lib/imageUtils';
import BankLogo from './BankLogo';
import { useGoogleAuth } from '@/context/GoogleAuthContext';
import api from '@/lib/api';

export default function BankLogosConfig() {
  const {
    googleUser,
    isConnected: isGoogleConnected,
    isLoggingIn: isGoogleLoggingIn,
    connectGoogle,
    disconnectGoogle,
    effectiveEmail,
    sharedServerStatus,
  } = useGoogleAuth();

  const [logos, setLogos] = useState(() => getCustomBankLogos());
  const [searchTerm, setSearchTerm] = useState('');
  const [uploadingId, setUploadingId] = useState(null);
  const [showPermanentSetup, setShowPermanentSetup] = useState(false);
  const [activeSetupTab, setActiveSetupTab] = useState('cloudmailin'); // 'cloudmailin' | 'appsscript'
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [forwardingCodeData, setForwardingCodeData] = useState(null);
  const fileInputRefs = useRef({});

  useEffect(() => {
    initBankLogosSync();
    const handleUpdate = (e) => {
      setLogos(e.detail || getCustomBankLogos());
    };
    window.addEventListener('lubos:bank_logos_updated', handleUpdate);

    // Fetch any detected Gmail forwarding verification code once on mount and on SSE event
    const checkForwardingCode = async () => {
      try {
        const { data } = await api.get('/pagomovil/forwarding-code');
        if (data && (data.code || data.url)) {
          setForwardingCodeData(data);
        }
      } catch {}
    };
    checkForwardingCode();
    window.addEventListener('lubos:pagomovil_received', checkForwardingCode);

    return () => {
      window.removeEventListener('lubos:bank_logos_updated', handleUpdate);
      window.removeEventListener('lubos:pagomovil_received', checkForwardingCode);
    };
  }, []);

  const handleFileChange = async (bankId, file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Por favor selecciona un archivo de imagen (PNG, JPG o WebP)');
      return;
    }

    setUploadingId(bankId);
    try {
      // Compress to high quality small square data URL (max 280px)
      const dataUrl = await fileToCompressedDataUrl(file, 280, 0.9);
      if (!dataUrl) {
        throw new Error('No se pudo procesar la imagen');
      }
      await saveCustomBankLogo(bankId, dataUrl);
      setLogos(getCustomBankLogos());
      toast.success('Logo actualizado correctamente');
    } catch (err) {
      console.error('Error al subir logo de banco:', err);
      toast.error('Error al procesar la imagen');
    } finally {
      setUploadingId(null);
    }
  };

  const handleRemove = async (bankId, bankName) => {
    try {
      await removeCustomBankLogo(bankId);
      setLogos(getCustomBankLogos());
      toast.success(`Logo de ${bankName} restaurado al predeterminado`);
    } catch (err) {
      toast.error('No se pudo eliminar el logo');
    }
  };

  const filteredBanks = VENEZUELAN_BANKS.filter((b) => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return true;
    return (
      b.name.toLowerCase().includes(q) ||
      b.code.includes(q) ||
      b.short.toLowerCase().includes(q)
    );
  });

  const customCount = Object.keys(logos).filter((k) => logos[k]).length;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header card */}
      <div className="bg-white rounded-2xl p-5 border border-[#501122]/10 shadow-[0_8px_30px_rgba(80,17,34,0.03)] flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-[#FAF6F0] rounded-xl text-[#501122]">
              <Landmark className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-heading text-lg font-bold text-[#501122]">
                Logos de Bancos (Pago Móvil)
              </h3>
              <p className="text-xs text-[#78686C]">
                Sube el logo de cada banco para identificar de inmediato las notificaciones de pago móvil.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="px-3 py-1.5 bg-[#FAF6F0] rounded-full border border-[#501122]/10 text-xs font-semibold text-[#501122]">
            <span className="text-emerald-600 font-bold">{customCount}</span> de {VENEZUELAN_BANKS.length} logos personalizados
          </div>
        </div>
      </div>

      {/* Gmail Automatic Sync Banner */}
      <div className="bg-white rounded-2xl border border-[#501122]/15 p-4 sm:p-5 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#FAF6F0] border border-[#501122]/10 flex items-center justify-center shrink-0">
            <svg className="w-6 h-6" viewBox="0 0 24 24">
              <path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.8 14.8 1 12 1 7.5 1 3.7 3.6 1.8 7.3l3.7 2.9C6.4 7.4 8.9 5 12 5z"/>
              <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.8z"/>
              <path fill="#FBBC05" d="M5.5 14.8c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3L1.8 7.3C.7 9.5 0 11.9 0 14.5s.7 5 1.8 7.2l3.7-2.9z"/>
              <path fill="#34A853" d="M12 23.5c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.6-2.4-6.5-5.6L1.8 16.1C3.7 19.8 7.5 23.5 12 23.5z"/>
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="font-heading text-sm font-bold text-[#501122]">
                Sincronización Directa de Pagos con Gmail
              </h4>
              {isGoogleConnected ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                  <CheckCircle2 className="w-3 h-3" />
                  Conectado
                </span>
              ) : (
                <span className="text-[11px] font-medium text-[#78686C] bg-[#FAF6F0] px-2 py-0.5 rounded-full">
                  No conectado
                </span>
              )}
            </div>
            <p className="text-xs text-[#78686C] mt-0.5 max-w-xl">
              {isGoogleConnected
                ? `Conectado como ${effectiveEmail || 'jhonnylubo9@gmail.com'}${sharedServerStatus?.admin_name && !googleUser ? ` (conectado por ${sharedServerStatus.admin_name})` : ''}. Los pagos se sincronizan automáticamente en segundo plano de forma continua.`
                : 'Conecta tu cuenta de Google o activa el script 24/7 para procesar los pagos de Banco Exterior de forma automática.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 w-full md:w-auto justify-end flex-wrap">
          <button
            type="button"
            onClick={() => setShowPermanentSetup((prev) => !prev)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold hover:bg-amber-100 transition shadow-2xs"
          >
            <Zap className="w-3.5 h-3.5 text-amber-600 fill-amber-500" />
            <span>Sincronización Permanente (24/7)</span>
            {showPermanentSetup ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          {isGoogleConnected ? (
            <button
              type="button"
              onClick={disconnectGoogle}
              className="px-3 py-2 rounded-xl bg-gray-100 text-[#78686C] text-xs font-medium hover:text-rose-600 hover:bg-rose-50 transition"
            >
              Desconectar
            </button>
          ) : (
            <button
              type="button"
              onClick={connectGoogle}
              disabled={isGoogleLoggingIn}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#501122] text-white text-xs font-bold hover:bg-[#3D0D1A] transition shadow-xs active:scale-95 disabled:opacity-50"
            >
              {isGoogleLoggingIn ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Conectando...</span>
                </>
              ) : (
                <>
                  <Mail className="w-3.5 h-3.5" />
                  <span>Conectar Cuenta de Gmail</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Permanent Setup Helper Accordion (CloudMailin / Apps Script) */}
      {showPermanentSetup && (
        <div className="bg-[#FAF6F0] rounded-2xl border-2 border-amber-300/80 p-5 shadow-sm space-y-5 animate-in fade-in duration-200">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <div className="flex items-center gap-2">
                <span className="p-1.5 bg-amber-500/10 text-amber-800 rounded-lg">
                  <Zap className="w-4 h-4 fill-amber-500" />
                </span>
                <h4 className="font-heading text-base font-bold text-[#501122]">
                  Sincronización Automática 24/7 en la Nube
                </h4>
              </div>
              <p className="text-xs text-[#78686C] mt-1">
                Recibe los pagos de Banco Exterior al instante sin necesidad de tener abierta la app ni tu cuenta de Gmail en la computadora.
              </p>
            </div>

            {/* Tab switch */}
            <div className="flex items-center bg-white p-1 rounded-xl border border-[#501122]/15 gap-1">
              <button
                type="button"
                onClick={() => setActiveSetupTab('cloudmailin')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  activeSetupTab === 'cloudmailin'
                    ? 'bg-[#501122] text-white shadow-2xs'
                    : 'text-[#78686C] hover:text-[#501122]'
                }`}
              >
                Opción 1: CloudMailin (Inmediato ~3s)
              </button>
              <button
                type="button"
                onClick={() => setActiveSetupTab('appsscript')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  activeSetupTab === 'appsscript'
                    ? 'bg-[#501122] text-white shadow-2xs'
                    : 'text-[#78686C] hover:text-[#501122]'
                }`}
              >
                Opción 2: Google Apps Script
              </button>
            </div>
          </div>

          {activeSetupTab === 'cloudmailin' ? (
            <div className="space-y-4">
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded-xl text-xs flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <span className="font-bold">¿Cómo funciona CloudMailin?</span>
                  <p className="text-emerald-700 mt-0.5">
                    Gmail reenvía automáticamente cada correo de Banco Exterior a CloudMailin, y CloudMailin lo envía a tu app en menos de 3 segundos. Gratis hasta 10.000 correos al mes.
                  </p>
                </div>
                <a
                  href="https://www.cloudmailin.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 transition shrink-0"
                >
                  <span>Crear Cuenta Gratis en CloudMailin</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              {/* Gmail Forwarding Confirmation Alert if detected */}
              {forwardingCodeData && (
                <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 space-y-2 shadow-xs animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
                      <Check className="w-4 h-4 text-emerald-600" /> ¡Código de Verificación de Gmail Recibido!
                    </span>
                    <span className="text-[10px] text-emerald-700">Recibido hace un momento</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {forwardingCodeData.code && (
                      <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-emerald-300">
                        <span className="text-xs text-neutral-600">Código:</span>
                        <span className="font-mono text-sm font-bold text-emerald-950 select-all">{forwardingCodeData.code}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(forwardingCodeData.code);
                              toast.success('¡Código copiado!');
                            } catch {}
                          }}
                          className="text-xs text-emerald-700 hover:text-emerald-900 font-bold underline cursor-pointer"
                        >
                          Copiar
                        </button>
                      </div>
                    )}
                    {forwardingCodeData.url && (
                      <a
                        href={forwardingCodeData.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 transition"
                      >
                        <span>Confirmar en Google</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* Webhook URL Box */}
              <div className="bg-white p-4 rounded-xl border border-[#501122]/15 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#501122]">URL de Webhook para CloudMailin:</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const webhookUrl = `${window.location.origin}/api/webhooks/pagomovil?token=lubos_pagomovil_secret`;
                      try {
                        await navigator.clipboard.writeText(webhookUrl);
                        setCopiedUrl(true);
                        toast.success('¡URL de Webhook copiada!');
                        setTimeout(() => setCopiedUrl(false), 2500);
                      } catch (e) {
                        toast.error('No se pudo copiar');
                      }
                    }}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#FAF6F0] hover:bg-amber-100 text-xs font-bold text-[#501122] transition border border-[#501122]/10"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedUrl ? '¡Copiada!' : 'Copiar URL'}</span>
                  </button>
                </div>
                <input
                  readOnly
                  type="text"
                  value={typeof window !== 'undefined' ? `${window.location.origin}/api/webhooks/pagomovil?token=lubos_pagomovil_secret` : ''}
                  className="w-full px-3 py-2 bg-gray-50 rounded-lg text-xs font-mono text-gray-800 border border-gray-200 select-all"
                  onClick={(e) => e.currentTarget.select()}
                />
              </div>

              {/* Steps */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs text-[#501122]">
                <div className="bg-white rounded-xl p-3 border border-[#501122]/10 space-y-1.5">
                  <span className="font-bold text-amber-700">Paso 1: CloudMailin</span>
                  <p className="text-[#78686C]">
                    Regístrate en <strong>cloudmailin.com</strong> gratis y crea una nueva dirección (ej. <em>pagos@cloudmailin.net</em>).
                  </p>
                </div>
                <div className="bg-white rounded-xl p-3 border border-[#501122]/10 space-y-1.5">
                  <span className="font-bold text-amber-700">Paso 2: Target URL</span>
                  <p className="text-[#78686C]">
                    En CloudMailin, pega la <strong>URL de Webhook</strong> de arriba, selecciona formato <strong>JSON (Normalized)</strong> y guarda.
                  </p>
                </div>
                <div className="bg-white rounded-xl p-3 border border-[#501122]/10 space-y-1.5">
                  <span className="font-bold text-amber-700">Paso 3: Reenvío en Gmail</span>
                  <p className="text-[#78686C]">
                    En Gmail &gt; Configuración &gt; <em>Reenvío y correo POP/IMAP</em>, añade tu dirección de CloudMailin como dirección de reenvío.
                  </p>
                </div>
                <div className="bg-white rounded-xl p-3 border border-[#501122]/10 space-y-1.5">
                  <span className="font-bold text-amber-700">Paso 4: Filtro Automático</span>
                  <p className="text-[#78686C]">
                    En Gmail &gt; <em>Filtros</em>, crea un filtro con <strong>De: exteriornexo@bancoexterior.com</strong> que reenvíe automáticamente a CloudMailin.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-[#78686C]">
                  Usa este script en Google Apps Script para que los servidores de Google consulten tu buzón periódicamente.
                </p>
                <a
                  href="https://script.google.com/home/start"
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#501122] text-white text-xs font-bold hover:bg-[#3D0D1A] transition shrink-0"
                >
                  <span>Abrir Apps Script</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-[#501122]">
                <div className="bg-white rounded-xl p-3 border border-[#501122]/10 space-y-1">
                  <span className="font-bold text-amber-700">Paso 1</span>
                  <p className="text-[#78686C]">Entra en <strong>script.google.com</strong> con tu cuenta <em>jhonnylubo9@gmail.com</em> y dale a <strong>Nuevo Proyecto</strong>.</p>
                </div>
                <div className="bg-white rounded-xl p-3 border border-[#501122]/10 space-y-1">
                  <span className="font-bold text-amber-700">Paso 2</span>
                  <p className="text-[#78686C]">Borra el código que aparezca, pega el script de abajo y dale al botón <strong>Guardar</strong> (disco).</p>
                </div>
                <div className="bg-white rounded-xl p-3 border border-[#501122]/10 space-y-1">
                  <span className="font-bold text-amber-700">Paso 3</span>
                  <p className="text-[#78686C]">Haz clic en <strong>Activadores (reloj)</strong> &gt; <em>Añadir activador</em> &gt; Función <em>checkPagoMovil</em> &gt; <em>Basado en tiempo</em> (cada minuto).</p>
                </div>
              </div>

              {/* Code block with copy */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#501122]">Código optimizado para Apps Script (Producción + Desarrollo):</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const scriptCode = `function checkPagoMovil() {
  var webhookUrls = [
    "https://lubostiramisu.ai.studio/api/webhooks/pagomovil?token=lubos_pagomovil_secret",
    "${window.location.origin}/api/webhooks/pagomovil?token=lubos_pagomovil_secret"
  ];
  
  var labelName = "lubos_procesado";
  var label = GmailApp.getUserLabelByName(labelName);
  if (!label) {
    label = GmailApp.createLabel(labelName);
  }

  var startTime = new Date().getTime();
  
  while (new Date().getTime() - startTime < 50000) {
    // Busca correos recientes exclusivamente de Banco Exterior (exteriornexo@bancoexterior.com)
    var query = 'newer_than:2d -label:' + labelName + ' from:exteriornexo@bancoexterior.com';
    var threads = GmailApp.search(query, 0, 15);
    
    for (var i = 0; i < threads.length; i++) {
      var thread = threads[i];
      var messages = thread.getMessages();
      for (var j = 0; j < messages.length; j++) {
        var msg = messages[j];
        var payload = {
          bank: "Banco Exterior",
          subject: msg.getSubject(),
          raw_text: msg.getPlainBody(),
          date: msg.getDate() ? msg.getDate().toISOString() : new Date().toISOString(),
          secret_token: "lubos_pagomovil_secret"
        };
        for (var u = 0; u < webhookUrls.length; u++) {
          try {
            UrlFetchApp.fetch(webhookUrls[u], {
              method: "post",
              contentType: "application/json",
              payload: JSON.stringify(payload),
              muteHttpExceptions: true
            });
          } catch (e) {}
        }
      }
      thread.addLabel(label);
    }
    Utilities.sleep(8000);
  }
}`;
                      try {
                        await navigator.clipboard.writeText(scriptCode);
                        setCopiedCode(true);
                        toast.success('¡Código copiado al portapapeles!');
                        setTimeout(() => setCopiedCode(false), 2500);
                      } catch (e) {
                        toast.error('No se pudo copiar');
                      }
                    }}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-[#501122]/20 hover:bg-[#FAF6F0] text-xs font-bold text-[#501122] transition"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCode ? '¡Copiado!' : 'Copiar Código'}</span>
                  </button>
                </div>

                <pre className="bg-[#1e1e1e] text-emerald-300 p-3.5 rounded-xl text-[11px] font-mono overflow-x-auto border border-black/20 leading-relaxed">
{`function checkPagoMovil() {
  var webhookUrls = [
    "https://lubostiramisu.ai.studio/api/webhooks/pagomovil?token=lubos_pagomovil_secret",
    "${typeof window !== 'undefined' ? window.location.origin : ''}/api/webhooks/pagomovil?token=lubos_pagomovil_secret"
  ];
  
  var labelName = "lubos_procesado";
  var label = GmailApp.getUserLabelByName(labelName);
  if (!label) {
    label = GmailApp.createLabel(labelName);
  }

  var startTime = new Date().getTime();
  
  while (new Date().getTime() - startTime < 50000) {
    var query = 'newer_than:2d -label:' + labelName + ' from:exteriornexo@bancoexterior.com';
    var threads = GmailApp.search(query, 0, 15);
    
    for (var i = 0; i < threads.length; i++) {
      var thread = threads[i];
      var messages = thread.getMessages();
      for (var j = 0; j < messages.length; j++) {
        var msg = messages[j];
        var payload = {
          bank: "Banco Exterior",
          subject: msg.getSubject(),
          raw_text: msg.getPlainBody(),
          date: msg.getDate() ? msg.getDate().toISOString() : new Date().toISOString(),
          secret_token: "lubos_pagomovil_secret"
        };
        for (var u = 0; u < webhookUrls.length; u++) {
          try {
            UrlFetchApp.fetch(webhookUrls[u], {
              method: "post",
              contentType: "application/json",
              payload: JSON.stringify(payload),
              muteHttpExceptions: true
            });
          } catch (e) {}
        }
      }
      thread.addLabel(label);
    }
    Utilities.sleep(8000);
  }
}`}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Search and filter bar */}
      <div className="relative max-w-md">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#78686C]" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Buscar banco por nombre o código (ej: 0102, Banesco, Mercantil)..."
          className="w-full pl-10 pr-4 py-2.5 bg-white rounded-full border border-[#501122]/15 text-xs text-[#501122] placeholder:text-[#78686C]/60 focus:outline-none focus:border-[#501122] shadow-2xs"
        />
        {searchTerm && (
          <button
            onClick={() => setSearchTerm('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#78686C] hover:text-[#501122]"
          >
            Limpiar
          </button>
        )}
      </div>

      {/* Grid of banks */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5">
        {filteredBanks.map((bank) => {
          const hasCustom = Boolean(logos[bank.id]);
          const isUploading = uploadingId === bank.id;

          return (
            <div
              key={bank.id}
              className={`group bg-white rounded-xl border p-3 flex flex-col justify-between gap-3 transition-all duration-200 ${
                hasCustom
                  ? 'border-emerald-600/30 shadow-xs ring-1 ring-emerald-500/10'
                  : 'border-[#501122]/10 hover:border-[#501122]/25 shadow-2xs'
              }`}
            >
              {/* Top row: Code + Status */}
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#FAF6F0] text-[#501122] border border-[#501122]/10">
                  {bank.code}
                </span>

                {hasCustom ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
                    <Check className="h-3 w-3 stroke-[3]" /> Personalizado
                  </span>
                ) : (
                  <span className="text-[10px] text-[#78686C]">Predeterminado</span>
                )}
              </div>

              {/* Middle row: Logo preview + Name */}
              <div className="flex items-center gap-3">
                <div className="shrink-0 w-12 h-12 rounded-xl bg-[#FAF6F0] border border-[#501122]/10 flex items-center justify-center p-1 overflow-hidden relative shadow-2xs">
                  {isUploading ? (
                    <Loader2 className="h-5 w-5 animate-spin text-[#501122]" />
                  ) : hasCustom ? (
                    <img
                      src={logos[bank.id]}
                      alt={bank.name}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <BankLogo bank={bank.name} size="md" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <h4 className="font-heading text-xs font-bold text-[#501122] leading-tight line-clamp-2" title={bank.name}>
                    {bank.name}
                  </h4>
                  <p className="text-[10px] text-[#78686C] font-mono mt-0.5">
                    {bank.short}
                  </p>
                </div>
              </div>

              {/* Bottom row: Action buttons */}
              <div className="flex items-center gap-2 pt-2 border-t border-[#501122]/5">
                <input
                  type="file"
                  ref={(el) => (fileInputRefs.current[bank.id] = el)}
                  onChange={(e) => handleFileChange(bank.id, e.target.files?.[0])}
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="hidden"
                />

                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => fileInputRefs.current[bank.id]?.click()}
                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-[#FAF6F0] hover:bg-[#501122] text-[#501122] hover:text-white text-xs font-semibold transition-all duration-150 active:scale-95 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{hasCustom ? 'Cambiar Logo' : 'Subir Imagen'}</span>
                </button>

                {hasCustom && (
                  <button
                    type="button"
                    onClick={() => handleRemove(bank.id, bank.name)}
                    title="Eliminar logo personalizado"
                    className="p-1.5 rounded-lg text-[#78686C] hover:text-rose-600 hover:bg-rose-50 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
