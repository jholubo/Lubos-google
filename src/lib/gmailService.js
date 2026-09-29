import api from './api';

function decodeBase64Url(str) {
  if (!str) return '';
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  try {
    return decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
  } catch {
    try {
      return atob(base64);
    } catch {
      return '';
    }
  }
}

function extractBodyText(payload) {
  if (!payload) return '';
  let text = '';

  if (payload.body && payload.body.data) {
    text += decodeBase64Url(payload.body.data) + '\n';
  }

  if (payload.parts && Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body && part.body.data) {
        text += decodeBase64Url(part.body.data) + '\n';
      } else if (part.mimeType === 'text/html' && part.body && part.body.data && !text) {
        const rawHtml = decodeBase64Url(part.body.data);
        // Strip basic tags for cleaner plain text
        text += rawHtml.replace(/<[^>]+>/g, ' ') + '\n';
      } else if (part.parts) {
        text += extractBodyText(part) + '\n';
      }
    }
  }

  return text;
}

/**
 * Fetches recent payment emails from Gmail using the active OAuth accessToken
 * and sends them to the Lubo's Tiramisu backend for parsing & real-time broadcast.
 */
export async function syncGmailPayments(accessToken) {
  if (!accessToken) {
    throw new Error('Se requiere token de acceso para sincronizar Gmail');
  }

  // Filter reliably by Banco Exterior sender and subject
  const query = 'newer_than:2d (from:exteriornexo@bancoexterior.com OR from:bancoexterior.com OR "Exterior NEXO" OR "Pago Móvil Interbancario")';
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(query)}&maxResults=20`;

  const listRes = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
  });

  if (listRes.status === 401) {
    const err = new Error('Sesión de Google expirada');
    err.status = 401;
    throw err;
  }

  if (!listRes.ok) {
    throw new Error(`Error en Gmail API: ${listRes.statusText}`);
  }

  const listData = await listRes.json();
  const messages = listData.messages || [];

  if (messages.length === 0) {
    return { processed: 0, inserted: 0, items: [] };
  }

  const detailedEmails = [];

  // Fetch full details of messages in parallel (max 15)
  await Promise.all(
    messages.slice(0, 15).map(async (msgItem) => {
      try {
        const msgRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msgItem.id}?format=full`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
          }
        );
        if (!msgRes.ok) return;

        const msgData = await msgRes.json();
        const headers = msgData.payload?.headers || [];
        const fromHeader = headers.find((h) => h.name.toLowerCase() === 'from')?.value || '';
        const subject = headers.find((h) => h.name.toLowerCase() === 'subject')?.value || '';
        const dateHeader = headers.find((h) => h.name.toLowerCase() === 'date')?.value || '';

        const bodyText = extractBodyText(msgData.payload) || msgData.snippet || '';

        // Strict verification: only allow emails that are from Banco Exterior
        const fromLower = fromHeader.toLowerCase();
        const bodyLower = bodyText.toLowerCase();
        const isExterior =
          fromLower.includes('bancoexterior.com') ||
          fromLower.includes('exteriornexo') ||
          bodyLower.includes('exterior c.a.') ||
          bodyLower.includes('exterior nexo') ||
          bodyLower.includes('banco exterior');

        if (!isExterior) {
          return;
        }

        detailedEmails.push({
          id: msgData.id,
          from: fromHeader,
          subject,
          snippet: msgData.snippet || '',
          raw_text: bodyText,
          date: dateHeader ? new Date(dateHeader).toISOString() : new Date().toISOString(),
        });
      } catch (err) {
        console.warn('Error fetching message details:', err);
      }
    })
  );

  if (detailedEmails.length === 0) {
    return { processed: 0, inserted: 0, items: [] };
  }

  // Send to backend batch ingest
  const { data } = await api.post('/pagomovil/ingest-batch', {
    emails: detailedEmails,
  });

  return data;
}
