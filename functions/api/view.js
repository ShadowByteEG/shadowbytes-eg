/**
 * POST /api/view — view counter for shadowBytes - eg.
 *
 * Body: { "path": "/articles/muse-video-production-v24" }
 * Increments the view counter for that path in the VIEWS KV namespace
 * (key = the path itself, value = integer count as a string) and
 * returns { ok: true }.
 *
 * KV binding (set in the Pages dashboard, Settings -> Functions ->
 * KV namespace bindings): variable name `VIEWS`, namespace
 * `shadowbytes-eg-views` (create it first; any name works as long as
 * the variable is `VIEWS`).
 *
 * Never throws on bad input: invalid body/path or a missing KV binding
 * just returns { ok: false }. The browser snippet fires this
 * fire-and-forget with .catch(()=>{}), so a failure is invisible.
 *
 * DEPLOY CAVEAT: this Function does NOT go live with the project's
 * current deploy helper (`pages_deploy.py` skips `functions/`). See
 * `newsletter-SETUP.md` for the deploy step that is still needed.
 * Until then /api/view 404s and the homepage falls back to the
 * `views` field in articles.json (see index.html, «الأكثر مشاهدة» IIFE).
 */

const MAX_PATH_LEN = 200;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function validPath(p) {
  return (
    typeof p === 'string' &&
    p.length > 0 &&
    p.length <= MAX_PATH_LEN &&
    p.charAt(0) === '/'
  );
}

export async function onRequestPost(context) {
  const { request, env } = context;

  let data;
  try {
    data = await request.json();
  } catch {
    return json(200, { ok: false, error: 'invalid_json' });
  }

  if (!data || !validPath(data.path)) {
    return json(200, { ok: false, error: 'invalid_path' });
  }

  if (!env.VIEWS) {
    console.error('VIEWS KV binding is not configured');
    return json(200, { ok: false, error: 'kv_not_bound' });
  }

  try {
    const current = await env.VIEWS.get(data.path);
    const count = (parseInt(current, 10) || 0) + 1;
    await env.VIEWS.put(data.path, String(count));
    return json(200, { ok: true });
  } catch (err) {
    console.error('VIEWS increment failed:', err);
    return json(200, { ok: false, error: 'kv_error' });
  }
}

// Only POST is supported; anything else gets a clear JSON 405.
export async function onRequest(context) {
  if (context.request.method === 'POST') return onRequestPost(context);
  return json(405, { ok: false, error: 'method_not_allowed' });
}
