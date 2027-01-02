import { getClientIp, sha256Hex, checkRateLimit } from '../../_turso.js';
import { getGoogleCredentials, getGoogleRedirectUri, getSafeAuthOrigin, signOauthPayload } from '../_oauth.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET') {
    return new Response('Method Not Allowed', { status: 405, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  }

  const ipHash = await sha256Hex(getClientIp(request));
  const allowed = await checkRateLimit(env, `oauth_init_${ipHash}`, 25, 60000, false);
  if (!allowed) {
    return new Response('Too many requests', { status: 429, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  }

  const { clientId, clientSecret } = getGoogleCredentials(env);
  const redirectUri = getGoogleRedirectUri(request);
  const safeOrigin = getSafeAuthOrigin(request);
  const url = new URL(request.url);

  if (!clientId || !clientSecret) {
    return Response.redirect(`${safeOrigin}/login.html?error=oauth_config_missing`, 302);
  }

  const stateBytes = crypto.getRandomValues(new Uint8Array(24));
  const state = Array.from(stateBytes).map(b => b.toString(16).padStart(2, '0')).join('');

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('prompt', 'select_account');

  const isViStore = url.searchParams.get('app') === 'vistore';
  const app = isViStore ? 'vistore' : 'vch';
  const next = isViStore && url.searchParams.get('next') === 'checkout' ? 'checkout' : '';
  const signedState = await signOauthPayload(
    { nonce: state, app, next, exp: Date.now() + 600000 },
    clientSecret
  );

  const headers = new Headers();
  headers.set('Cache-Control', 'no-store, private');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Location', authUrl.toString());
  headers.append('Set-Cookie', `vch_oauth_state=${signedState}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
  headers.append('Set-Cookie', 'vch_oauth_app=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');

  return new Response(null, {
    status: 302,
    headers
  });
}
