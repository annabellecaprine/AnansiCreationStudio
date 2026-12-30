// Cloudflare Pages Function: public JanitorAI stats proxy.
// GET /api/janitor-metrics?uuid=<character-uuid>
// Public counters only. No credentials, no favorites, no open proxy.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': status === 200 ? 'public, max-age=300' : 'no-store'
    }
  });
}

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const uuid = String(url.searchParams.get('uuid') || '').trim().toLowerCase();
  if (!UUID_RE.test(uuid)) return json({ ok:false, error:'Valid character UUID required.' }, 400);
  try {
    const upstream = await fetch(`https://janitorai.com/hampter/characters/${encodeURIComponent(uuid)}`, {
      headers: { accept:'application/json', 'user-agent':'AnansiCreationStudio-Metrics/1.0' },
      signal: AbortSignal.timeout(15000)
    });
    if (upstream.status === 404) return json({ ok:false, error:'Character not found — private, deleted, or wrong UUID.', upstreamStatus:404 }, 404);
    if (!upstream.ok) return json({ ok:false, error:`JanitorAI returned HTTP ${upstream.status}.`, upstreamStatus:upstream.status }, 502);
    const data = await upstream.json();
    if (data?.statusCode === 404) return json({ ok:false, error:'Character not found — private, deleted, or wrong UUID.', upstreamStatus:404 }, 404);
    const stats = data?.stats || {};
    return json({
      ok:true,
      uuid,
      name:data?.name || null,
      totalChats:Number(stats.message) || 0,
      uniqueChats:Number(stats.chat) || 0,
      favorites:null,
      favoritesNote:'Favorites require manual entry.',
      capturedAt:new Date().toISOString(),
      transport:'studio-proxy'
    });
  } catch (error) {
    return json({ ok:false, error:`Could not reach JanitorAI: ${error.message}` }, 502);
  }
}
