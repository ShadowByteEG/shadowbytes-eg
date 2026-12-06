/**
 * POST /api/subscribe — newsletter signup for shadowBytes - eg.
 *
 * Flow: validate the email server-side -> store it in the SUBSCRIBERS
 * KV namespace (key `sub:<email>`, idempotent: re-subscribing the same
 * address is a no-op success) -> optionally notify the owner by email.
 *
 * KV binding (set in the Pages dashboard, Settings -> Functions ->
 * KV namespace bindings): variable name `SUBSCRIBERS`, namespace
 * `shadowbytes-eg-subscribers`.
 *
 * Email notification: the old free MailChannels route from Workers/Pages
 * is DEAD — MailChannels ended the free Cloudflare integration on
 * 2024-06-30 / 2024-08-31; it now needs a paid Email API account + key.
 * So notification here is optional via Resend (free tier ~100/day),
 * gated on three secrets — if they are unset, subscription still works
 * and nothing fails:
 *   RESEND_API_KEY — Resend API key (Pages -> Settings -> Environment
 *     variables -> Secrets, encrypt it)
 *   NOTIFY_EMAIL   — where the "new subscriber" mail goes
 *     (e.g. mohhammedismail96@gmail.com)
 *   FROM_EMAIL     — verified sender on Resend (needs a verified domain;
 *     until the site has a custom domain, use Resend's onboarding sender
 *     `onboarding@resend.dev`, which only delivers to the account
 *     owner's own address — fine for notifying Mohammed himself).
 * Notification is best-effort: it never fails the subscription.
 *
 * DEPLOY CAVEAT: this Function does NOT go live with the project's
 * current deploy helper (`pages_deploy.py` skips `functions/`). See
 * `../newsletter-SETUP.md` for the deploy step that is still needed.
 * Until then the homepage form uses Buttondown (see the wiring snippet
 * in `../newsletter-wiring-snippet.js`); this Function is the future
 * path, not the live one.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_EMAIL_LEN = 254;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

async function notifyOwner(env, email) {
  if (!env.RESEND_API_KEY || !env.NOTIFY_EMAIL || !env.FROM_EMAIL) return;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.FROM_EMAIL,
        to: [env.NOTIFY_EMAIL],
        subject: 'مشترك جديد في نشرة Shadow Bytes',
        text: 'بريد جديد اشترك في النشرة: ' + email,
      }),
    });
    if (!res.ok) console.error('Resend notify failed:', res.status);
  } catch (err) {
    console.error('Resend notify error:', err);
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;

  let data;
  try {
    data = await request.json();
  } catch {
    return json(400, { ok: false, error: 'invalid_json' });
  }

  const email =
    typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  if (email.length === 0 || email.length > MAX_EMAIL_LEN || !EMAIL_RE.test(email)) {
    return json(400, { ok: false, error: 'invalid_email' });
  }

  if (!env.SUBSCRIBERS) {
    console.error('SUBSCRIBERS KV binding is not configured');
    return json(500, { ok: false, error: 'kv_not_bound' });
  }

  const key = 'sub:' + email;
  const existing = await env.SUBSCRIBERS.get(key);
  if (!existing) {
    await env.SUBSCRIBERS.put(
      key,
      JSON.stringify({
        email: email,
        subscribedAt: new Date().toISOString(),
        source: 'shadowbytes-eg.pages.dev',
      }),
    );
    await notifyOwner(env, email);
  }

  return json(200, { ok: true });
}

// Only POST is supported; anything else gets a clear JSON 405.
export async function onRequest(context) {
  if (context.request.method === 'POST') return onRequestPost(context);
  return json(405, { ok: false, error: 'method_not_allowed' });
}
