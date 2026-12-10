import { useState, useEffect, useMemo } from 'react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  UserPlus,
  Copy,
  Check,
  Loader2,
  Power,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Code2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Send,
  Download,
} from 'lucide-react';

function buildAppsScriptCode(secretToken) {
  const safeToken = String(secretToken || 'CARGANDO_CLAVE');
  return `const SECRET_TOKEN = '${safeToken}';

function findMatchingContact(queryText, targetLast10, targetNameLower) {
  if (!queryText) return null;
  try {
    var searchRes = People.People.searchContacts({
      query: queryText,
      readMask: 'names,phoneNumbers,metadata'
    });
    var results = (searchRes && searchRes.results) || [];
    for (var i = 0; i < results.length; i++) {
      var person = results[i].person;
      if (!person || !person.resourceName) continue;
      var phones = person.phoneNumbers || [];
      for (var j = 0; j < phones.length; j++) {
        var existingDigits = String(phones[j].value || '').replace(/[^0-9]/g, '');
        if (targetLast10 && existingDigits && existingDigits.slice(-10) === targetLast10) {
          return person;
        }
      }
      if (targetNameLower) {
        var names = person.names || [];
        for (var k = 0; k < names.length; k++) {
          var disp = String(names[k].displayName || names[k].givenName || '').trim().toLowerCase();
          if (disp && disp === targetNameLower) {
            return person;
          }
        }
      }
    }
  } catch (err) {}
  return null;
}

function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (data.secret !== SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: 'Clave secreta inválida' });
    }

    if (typeof People === 'undefined' || !People.People) {
      return jsonResponse({
        ok: false,
        error: 'Falta activar el servicio "People API" en Apps Script (botón + junto a Servicios).'
      });
    }

    if (data.action === 'ping') {
      return jsonResponse({
        ok: true,
        people_api_ready: true,
        message: 'Conexión exitosa y People API activa (creación y actualización habilitadas).'
      });
    }

    const name = String(data.name || '').trim();
    const phone = String(data.phone || '').trim();
    const oldName = String(data.old_name || '').trim();
    const oldPhone = String(data.old_phone || '').trim();

    const cleanDigits = phone.replace(/[^0-9]/g, '');
    const oldCleanDigits = oldPhone.replace(/[^0-9]/g, '');

    if (!name || cleanDigits.length < 7) {
      return jsonResponse({ ok: false, error: 'Nombre o teléfono inválido' });
    }

    const last10 = cleanDigits.slice(-10);
    const oldLast10 = oldCleanDigits.length >= 7 ? oldCleanDigits.slice(-10) : '';
    const oldNameLower = oldName ? oldName.toLowerCase() : '';

    // 1. Buscar si el contacto ya existe (por teléfono anterior, teléfono actual o nombre anterior)
    var matchedPerson = null;
    if (oldLast10) {
      matchedPerson = findMatchingContact(oldLast10, oldLast10, oldNameLower);
    }
    if (!matchedPerson) {
      matchedPerson = findMatchingContact(last10, last10, oldNameLower || name.toLowerCase());
    }
    if (!matchedPerson && oldName) {
      matchedPerson = findMatchingContact(oldName, oldLast10 || last10, oldNameLower);
    }

    // 2. Si ya existe, actualizar nombre y/o teléfono si hubo algún cambio
    if (matchedPerson && matchedPerson.resourceName) {
      var fullPerson = People.People.get(matchedPerson.resourceName, {
        personFields: 'names,phoneNumbers,metadata'
      });
      var currentName =
        (fullPerson.names && fullPerson.names[0] && (fullPerson.names[0].displayName || fullPerson.names[0].givenName)) || '';
      var currentPhone =
        (fullPerson.phoneNumbers && fullPerson.phoneNumbers[0] && fullPerson.phoneNumbers[0].value) || '';
      var currentLast10 = String(currentPhone).replace(/[^0-9]/g, '').slice(-10);

      if (String(currentName).trim() === name && currentLast10 === last10) {
        return jsonResponse({
          ok: true,
          created: false,
          updated: false,
          duplicate: true,
          message: 'El contacto ya tenía esos mismos datos en Google Contactos.'
        });
      }

      var updated = People.People.updateContact(
        {
          etag: fullPerson.etag,
          names: [{ givenName: name }],
          phoneNumbers: [{ value: phone, type: 'mobile' }]
        },
        matchedPerson.resourceName,
        { updatePersonFields: 'names,phoneNumbers' }
      );

      return jsonResponse({
        ok: true,
        created: false,
        updated: true,
        duplicate: false,
        resourceName: updated && updated.resourceName ? updated.resourceName : matchedPerson.resourceName,
        message: 'Contacto actualizado en Google Contactos.'
      });
    }

    // 3. Si no existe, crearlo en Google Contactos
    var contactResource = {
      names: [{ givenName: name }],
      phoneNumbers: [{ value: phone, type: 'mobile' }],
      biographies: [{ value: "Cliente registrado desde Lubo's App", contentType: 'TEXT_PLAIN' }]
    };

    var created = People.People.createContact(contactResource);
    return jsonResponse({
      ok: true,
      created: true,
      updated: false,
      duplicate: false,
      resourceName: created && created.resourceName ? created.resourceName : ''
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}`;
}

export default function GoogleContactsSyncCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  const [enabled, setEnabled] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [secretToken, setSecretToken] = useState('');
  const [syncOnWebApproval, setSyncOnWebApproval] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [lastSyncedName, setLastSyncedName] = useState(null);
  const [lastSyncedPhone, setLastSyncedPhone] = useState(null);
  const [lastError, setLastError] = useState(null);

  const [showScriptCode, setShowScriptCode] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [exportingFormat, setExportingFormat] = useState(null);

  const handleDownloadContacts = async (format = 'csv') => {
    setExportingFormat(format);
    try {
      const response = await api.get(`/contacts-sync/export?format=${format}`, {
        responseType: 'blob',
      });
      const countHeader = response.headers?.['x-contacts-count'];
      const blob = new Blob([response.data], {
        type: format === 'vcf' ? 'text/vcard;charset=utf-8' : 'text/csv;charset=utf-8',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.setAttribute(
        'download',
        format === 'vcf' ? `contactos_lubos_${dateStr}.vcf` : `contactos_lubos_google_${dateStr}.csv`
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success(
        countHeader
          ? `Base de datos descargada (${countHeader} contactos únicos listos para Google Contactos)`
          : 'Base de datos de contactos descargada'
      );
    } catch {
      toast.error('No se pudo descargar la base de datos de contactos');
    } finally {
      setExportingFormat(null);
    }
  };

  const applyConfig = (data) => {
    if (!data) return;
    setEnabled(Boolean(data.enabled));
    setWebhookUrl(data.webhook_url || '');
    setSecretToken(data.secret_token || '');
    setSyncOnWebApproval(data.sync_on_web_approval !== false);
    setLastSyncedAt(data.last_synced_at || null);
    setLastSyncedName(data.last_synced_name || null);
    setLastSyncedPhone(data.last_synced_phone || null);
    setLastError(data.last_error || null);
  };

  useEffect(() => {
    let active = true;
    api
      .get('/contacts-sync/config')
      .then(({ data }) => {
        if (active) applyConfig(data);
      })
      .catch((err) => {
        console.warn('Error cargando config de Google Contactos:', err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const appsScriptCode = useMemo(() => buildAppsScriptCode(secretToken), [secretToken]);

  const handleCopyScript = () => {
    try {
      navigator.clipboard.writeText(appsScriptCode);
      setCopiedScript(true);
      toast.success('Código de Google Apps Script copiado');
      setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      toast.error('No se pudo copiar automáticamente');
    }
  };

  const handleSave = async (overrides = {}) => {
    setSaving(true);
    setTestResult(null);
    try {
      const payload = {
        enabled: overrides.enabled !== undefined ? overrides.enabled : enabled,
        webhook_url: overrides.webhook_url !== undefined ? overrides.webhook_url : webhookUrl,
        secret_token: overrides.secret_token !== undefined ? overrides.secret_token : secretToken,
        name_prefix: '',
        sync_on_web_approval:
          overrides.sync_on_web_approval !== undefined ? overrides.sync_on_web_approval : syncOnWebApproval,
      };
      const { data } = await api.put('/contacts-sync/config', payload);
      applyConfig(data);
      toast.success(
        data.enabled
          ? 'Sincronización con Google Contactos guardada y activa'
          : 'Configuración de Google Contactos guardada'
      );
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Error al guardar configuración');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async () => {
    const nextEnabled = !enabled;
    if (nextEnabled && !webhookUrl.trim()) {
      toast.error('Pega primero la URL de tu Google Apps Script antes de activar.');
      return;
    }
    await handleSave({ enabled: nextEnabled });
  };

  const handleTestConnection = async () => {
    if (!webhookUrl.trim()) {
      toast.error('Pega primero la URL de tu Google Apps Script para probar.');
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const { data } = await api.post('/contacts-sync/test', {
        webhook_url: webhookUrl.trim(),
        secret_token: secretToken.trim(),
      });
      setTestResult({ ok: true, message: data.message || 'Conexión verificada correctamente.' });
      setLastError(null);
      toast.success('¡Conexión exitosa con Google Contactos!');
    } catch (err) {
      const msg = err.response?.data?.detail || 'No se pudo conectar con el script';
      setTestResult({ ok: false, message: msg });
      setLastError(msg);
      toast.error(msg);
    } finally {
      setTesting(false);
    }
  };

  const handleRegenerateSecret = async () => {
    if (!confirmRotate) {
      setConfirmRotate(true);
      setTimeout(() => setConfirmRotate(false), 5000);
      return;
    }
    setConfirmRotate(false);
    setRegenerating(true);
    try {
      const { data } = await api.put('/contacts-sync/config', { regenerate_secret: true });
      applyConfig(data);
      toast.success('Nueva clave secreta generada. Copia y actualiza el código en Apps Script.');
    } catch {
      toast.error('No se pudo regenerar la clave secreta');
    } finally {
      setRegenerating(false);
    }
  };

  const formattedLastSync = useMemo(() => {
    if (!lastSyncedAt) return null;
    try {
      return new Date(lastSyncedAt).toLocaleString('es-VE', {
        timeZone: 'America/Caracas',
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return lastSyncedAt;
    }
  }, [lastSyncedAt]);

  return (
    <div
      className="bg-white rounded-[1.5rem] border border-[#501122]/15 p-5 sm:p-6 shadow-[0_8px_30px_rgba(80,17,34,0.04)] md:col-span-2 lg:col-span-3 space-y-5"
      data-testid="google-contacts-sync-card"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#501122]/10">
        <div className="flex items-start gap-3">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center border shrink-0 ${
              enabled
                ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                : 'bg-[#501122]/10 text-[#501122] border-[#501122]/15'
            }`}
          >
            <UserPlus className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold text-[#1F1517] text-base sm:text-lg leading-tight">
                Sincronización con Google Contactos (WhatsApp)
              </h3>
              <span
                className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                  enabled
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : 'bg-[#F3EBE0] text-[#78686C] border-[#501122]/15'
                }`}
              >
                {enabled ? 'ACTIVO 24/7' : 'DESACTIVADO'}
              </span>
            </div>
            <p className="text-xs text-[#78686C] mt-1">
              Envía automáticamente cada cliente nuevo a tu otra cuenta de Google Contactos para que aparezca guardado en el celular y WhatsApp.
            </p>
          </div>
        </div>

        <Button
          type="button"
          onClick={handleToggleEnabled}
          disabled={loading || saving}
          className={`h-10 px-4 rounded-xl font-bold text-xs shadow-sm transition-all shrink-0 ${
            enabled
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
              : 'bg-[#501122] hover:bg-[#3D0C19] text-white'
          }`}
          data-testid="toggle-contacts-sync-btn"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
          ) : (
            <Power className="h-4 w-4 mr-1.5" />
          )}
          {enabled ? 'Sincronización Encendida' : 'Activar Sincronización'}
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-6 text-xs text-[#78686C] gap-2">
          <Loader2 className="h-4 w-4 animate-spin text-[#501122]" />
          Cargando configuración de Google Contactos...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Columna izquierda: Configuración y prueba */}
          <div className="space-y-4">
            <div className="bg-[#FBF7F0] border border-[#501122]/10 rounded-2xl p-4 space-y-4">
              <div>
                <Label className="text-xs font-bold text-[#1F1517]">
                  URL de la Aplicación Web (Google Apps Script)
                </Label>
                <p className="text-[11px] text-[#78686C] mt-0.5 mb-2">
                  Pega aquí el enlace que termina en <code className="bg-white px-1 py-0.5 rounded border border-[#501122]/10 font-mono">/exec</code> generado desde el correo donde guardas tus contactos.
                </p>
                <Input
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                  className="bg-white border-[#501122]/20 text-xs font-mono h-10 rounded-xl"
                  data-testid="contacts-sync-url-input"
                />
              </div>

              <div>
                <Label className="text-xs font-bold text-[#1F1517]">
                  Clave secreta (debe coincidir con <code className="bg-white px-1 py-0.5 rounded border border-[#501122]/10 font-mono text-[10px]">SECRET_TOKEN</code> en Apps Script)
                </Label>
                <Input
                  type="text"
                  value={secretToken}
                  onChange={(e) => setSecretToken(e.target.value)}
                  placeholder="Clave secreta compartida"
                  className="bg-white border-[#501122]/20 text-xs font-mono h-9 rounded-xl mt-1"
                  data-testid="contacts-sync-secret-input"
                />
              </div>

              <div>
                <label className="flex items-start gap-2.5 cursor-pointer bg-white border border-[#501122]/10 rounded-xl p-2.5">
                  <input
                    type="checkbox"
                    checked={syncOnWebApproval}
                    onChange={(e) => setSyncOnWebApproval(e.target.checked)}
                    className="mt-0.5 accent-[#501122] h-4 w-4 rounded"
                    data-testid="contacts-sync-web-approval-checkbox"
                  />
                  <span className="text-[11px] leading-snug text-[#1F1517]">
                    <strong>Incluir pedidos web nuevos</strong>
                    <span className="block text-[10px] text-[#78686C]">
                      También guarda al cliente al aprobar un pedido web nuevo (usando su nombre normal).
                    </span>
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  onClick={() => handleSave()}
                  disabled={saving}
                  className="bg-[#501122] hover:bg-[#3D0C19] text-white h-9 px-4 rounded-xl text-xs font-bold"
                  data-testid="save-contacts-sync-btn"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Check className="h-3.5 w-3.5 mr-1.5" />}
                  Guardar cambios
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={handleTestConnection}
                  disabled={testing || !webhookUrl.trim()}
                  className="border-[#501122]/25 text-[#501122] hover:bg-[#501122]/5 h-9 px-3.5 rounded-xl text-xs font-bold"
                  data-testid="test-contacts-sync-btn"
                >
                  {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Send className="h-3.5 w-3.5 mr-1.5" />}
                  Probar conexión
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  onClick={handleRegenerateSecret}
                  disabled={regenerating}
                  className={`h-9 px-2.5 rounded-xl text-[11px] ${
                    confirmRotate
                      ? 'bg-amber-100 text-amber-900 hover:bg-amber-200 font-bold'
                      : 'text-[#78686C] hover:text-[#501122]'
                  }`}
                  title="Generar una nueva clave secreta de seguridad"
                >
                  {regenerating ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <RefreshCw className="h-3 w-3 mr-1" />}
                  {confirmRotate ? 'Confirmar nueva clave' : 'Rotar clave'}
                </Button>
              </div>
            </div>

            {/* Descarga masiva para importar en contacts.google.com */}
            <div className="bg-white border border-[#501122]/15 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <p className="text-xs font-bold text-[#501122]">
                    Base de datos actual para subir a Google Contactos
                  </p>
                  <p className="text-[11px] text-[#78686C]">
                    Descarga todos los clientes registrados (sin duplicados y con formato <code className="font-mono">+58...</code>) y súbelos en <strong>contacts.google.com &rarr; Importar</strong>.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  onClick={() => handleDownloadContacts('csv')}
                  disabled={Boolean(exportingFormat)}
                  className="bg-[#501122] hover:bg-[#3D0C19] text-white h-9 px-3.5 rounded-xl text-xs font-bold"
                  data-testid="export-google-contacts-csv-btn"
                >
                  {exportingFormat === 'csv' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  ) : (
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  Descargar CSV (Google Contactos)
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleDownloadContacts('vcf')}
                  disabled={Boolean(exportingFormat)}
                  className="border-[#501122]/25 text-[#501122] hover:bg-[#501122]/5 h-9 px-3.5 rounded-xl text-xs font-bold"
                  data-testid="export-google-contacts-vcf-btn"
                >
                  {exportingFormat === 'vcf' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  ) : (
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  Descargar vCard (.vcf para celular)
                </Button>
              </div>
            </div>

            {/* Resultado de prueba / estado reciente */}
            {testResult && (
              <div
                className={`rounded-xl p-3 border text-xs flex items-start gap-2.5 ${
                  testResult.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-bold">{testResult.ok ? 'Conexión verificada' : 'Revisa la configuración'}</p>
                  <p className="text-[11px] opacity-90 mt-0.5">{testResult.message}</p>
                </div>
              </div>
            )}

            {lastSyncedName && formattedLastSync && (
              <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-xl p-3 text-[11px] text-emerald-900 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>
                  Último contacto enviado: <strong>{lastSyncedName}</strong> ({lastSyncedPhone}) el <strong>{formattedLastSync}</strong>.
                </span>
              </div>
            )}

            {lastError && !testResult && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[11px] text-amber-900 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  <strong>Último aviso:</strong> {lastError}
                </span>
              </div>
            )}
          </div>

          {/* Columna derecha: Pasos + Código listo para copiar */}
          <div className="bg-white border border-[#501122]/10 rounded-2xl p-4 space-y-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold text-[#501122] uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <Code2 className="h-4 w-4 text-[#C27A29]" /> Pasos en el otro correo (2 minutos)
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={handleCopyScript}
                className="h-8 px-3 rounded-lg border-[#501122]/25 text-[#501122] hover:bg-[#501122] hover:text-white text-[11px] font-bold transition-all"
                data-testid="copy-apps-script-btn"
              >
                {copiedScript ? <Check className="h-3.5 w-3.5 text-emerald-500 mr-1" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
                {copiedScript ? 'Código copiado' : 'Copiar código'}
              </Button>
            </div>

            <ol className="space-y-1.5 text-[#1F1517] list-decimal list-inside leading-relaxed text-[11px]">
              <li>
                Abre <strong className="text-[#501122]">script.google.com</strong> iniciando sesión con el <strong>correo donde quieres guardar los contactos</strong> y crea un <strong>Nuevo proyecto</strong>.
              </li>
              <li>
                En el menú izquierdo, toca el <strong>+</strong> al lado de <strong>Servicios</strong>, elige <strong>People API</strong> y dale <strong>Agregar</strong>.
              </li>
              <li>
                Borra el contenido del editor, presiona arriba <strong>"Copiar código"</strong> y pégalo ahí (ya trae tu clave secreta privada incluida). Guarda con el ícono de disquete.
              </li>
              <li>
                Arriba a la derecha pulsa <strong>Implementar &rarr; Nueva implementación</strong>, selecciona tipo <strong>Aplicación web</strong>:
                <ul className="pl-4 mt-1 space-y-0.5 text-[#78686C] list-disc text-[10.5px]">
                  <li>Ejecutar como: <strong className="text-[#1F1517]">Yo</strong></li>
                  <li>Quién tiene acceso: <strong className="text-[#1F1517]">Cualquier usuario</strong></li>
                </ul>
              </li>
              <li>
                Autoriza los permisos (si sale pantalla de aviso, toca <em>Configuración avanzada &rarr; Ir al proyecto</em>), copia la <strong>URL de la aplicación web</strong>, pégala a la izquierda y pulsa <strong>Probar conexión</strong>.
              </li>
            </ol>

            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowScriptCode((prev) => !prev)}
                className="text-[11px] font-semibold text-[#501122] hover:underline inline-flex items-center gap-1"
              >
                {showScriptCode ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                {showScriptCode ? 'Ocultar código del script' : 'Ver código del script'}
              </button>

              {showScriptCode && (
                <pre className="mt-2 bg-[#1F1517] text-[#FBF7F0] p-3 rounded-xl text-[10px] font-mono overflow-x-auto max-h-56 leading-relaxed select-all">
                  {appsScriptCode}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
