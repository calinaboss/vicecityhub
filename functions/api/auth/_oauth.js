export function getGoogleCredentials(env) {
  const clientId = (env && env.GOOGLE_CLIENT_ID) ? String(env.GOOGLE_CLIENT_ID).trim() : '';
  const clientSecret = (env && env.GOOGLE_CLIENT_SECRET) ? String(env.GOOGLE_CLIENT_SECRET).trim() : '';
  return { clientId, clientSecret };
}

export function getSafeAuthOrigin(request) {
  try {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    if (host === 'www.vicecityhub.eu') return 'https://www.vicecityhub.eu';
    if (host === 'shop.vicecityhub.eu') return 'https://shop.vicecityhub.eu';
    if ((host === 'localhost' || host === '127.0.0.1') && (url.protocol === 'http:' || url.protocol === 'https:')) {
      return url.origin;
    }
  } catch (e) {}
  return 'https://vicecityhub.eu';
}

export function sanitizeOauthPictureUrl(rawVal) {
  if (!rawVal || typeof rawVal !== 'string') return '';
  const val = rawVal.trim();
  if (!val || val.length > 400 || /[\u0000-\u001F\u007F\s"'<>]/.test(val)) return '';
  try {
    const u = new URL(val);
    if (u.protocol !== 'https:' || u.username || u.password) return '';
    const h = u.hostname.toLowerCase();
    if (!h || !h.includes('.') || h.includes(':') || /^(\d{1,3}\.){3}\d{1,3}$/.test(h)) return '';
    return u.href;
  } catch (e) {
    return '';
  }
}

export function getGoogleRedirectUri(request) {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  if (host === 'www.vicecityhub.eu') {
    return 'https://www.vicecityhub.eu/api/auth/google/callback';
  }
  if ((host === 'localhost' || host === '127.0.0.1') && (url.protocol === 'http:' || url.protocol === 'https:')) {
    return `${url.origin}/api/auth/google/callback`;
  }
  return 'https://vicecityhub.eu/api/auth/google/callback';
}

export function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const aBuf = new TextEncoder().encode(a);
  const bBuf = new TextEncoder().encode(b);
  if (aBuf.byteLength !== bBuf.byteLength) return false;
  let c = 0;
  for (let i = 0; i < aBuf.byteLength; i++) {
    c |= aBuf[i] ^ bBuf[i];
  }
  return c === 0;
}

export async function signOauthPayload(data, secret) {
  if (!secret || typeof secret !== 'string') {
    throw new Error('OAuth signing secret is not configured');
  }
  const keySecret = 'vch-oauth-hmac-v2:' + secret;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(keySecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const jsonStr = JSON.stringify(data);
  const b64 = btoa(unescape(encodeURIComponent(jsonStr)));
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(b64));
  const sigHex = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
  return `${b64}.${sigHex}`;
}

export async function verifyOauthPayload(token, secret) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [b64, sigHex] = parts;
  if (!sigHex || !/^[0-9a-f]{64}$/i.test(sigHex)) return null;
  if (!secret || typeof secret !== 'string') return null;
  const keySecret = 'vch-oauth-hmac-v2:' + secret;
  const enc = new TextEncoder();
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(keySecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = new Uint8Array(sigHex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(b64));
    if (!valid) return null;
    const jsonStr = decodeURIComponent(escape(atob(b64)));
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || Date.now() > parsed.exp) return null;
    return parsed;
  } catch (e) {
    return null;
  }
}

export function sanitizeUsernameCandidate(candidate) {
  if (!candidate || typeof candidate !== 'string') return '';
  let clean = candidate.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  if (clean.length < 3) clean = `user_${clean}`;
  return clean.slice(0, 20);
}
