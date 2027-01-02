export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const safeOrigin = host === 'www.vicecityhub.eu'
    ? 'https://www.vicecityhub.eu'
    : ((host === 'localhost' || host === '127.0.0.1') ? url.origin : 'https://vicecityhub.eu');
  const id = (url.searchParams.get('id') || url.searchParams.get('post') || '').trim();
  if (id && /^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    return Response.redirect(`${safeOrigin}/d/${encodeURIComponent(id)}`, 301);
  }
  return Response.redirect(`${safeOrigin}/index.html`, 302);
}
