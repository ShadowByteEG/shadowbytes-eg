/**
 * GET /api/popular — top-3 most-viewed pages for shadowBytes - eg.
 *
 * Reads every key from the VIEWS KV namespace (written by
 * functions/api/view.js), sorts by view count desc, and returns:
 *   { "top": [ { "path": "/articles/...", "views": 123 }, ... ] }
 * Top 3 only. Paths with no parseable count are treated as 0.
 *
 * Never 500s: any error (KV not bound, list/get failure) returns
 * { "top": [] } with status 200, so the homepage falls back to the
 * `views` field in articles.json instead of showing an error.
 *
 * KV binding: variable name `VIEWS` (same namespace as /api/view).
 *
 * DEPLOY CAVEAT: same as view.js — `pages_deploy.py` skips
 * `functions/`, so this needs the manual deploy step in
 * newsletter-SETUP.md before it goes live.
 */

const TOP_N = 3;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

export async function onRequestGet(context) {
  const { env } = context;

  try {
    if (!env.VIEWS) {
      console.error('VIEWS KV binding is not configured');
      return json(200, { top: [] });
    }

    const listed = await env.VIEWS.list();
    if (!listed || !Array.isArray(listed.keys) || !listed.keys.length) {
      return json(200, { top: [] });
    }

    const counts = await Promise.all(
      listed.keys.map(async function (entry) {
        const raw = await env.VIEWS.get(entry.name);
        return { path: entry.name, views: parseInt(raw, 10) || 0 };
      }),
    );

    counts.sort(function (a, b) {
      return b.views - a.views;
    });

    return json(200, { top: counts.slice(0, TOP_N) });
  } catch (err) {
    console.error('popular lookup failed:', err);
    return json(200, { top: [] });
  }
}

// Only GET is supported; anything else gets a clear JSON 405.
export async function onRequest(context) {
  if (context.request.method === 'GET') return onRequestGet(context);
  return json(405, { ok: false, error: 'method_not_allowed' });
}
