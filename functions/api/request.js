/**
 * POST /api/request — "request a tutorial" form for shadowBytes - eg.
 *
 * Flow: validate the topic server-side -> store the request in the
 * SUBSCRIBERS KV namespace (key `req:<id>`, value JSON with
 * `type: "tutorial-request"`) -> optionally notify the owner by email.
 *
 * Same KV binding as the newsletter endpoint (set in the Pages
 * dashboard, Settings -> Functions -> KV namespace bindings):
 * variable name `SUBSCRIBERS`, namespace `shadowbytes-eg-subscribers`.
 *
 * Email notification: optional via Resend (free tier ~100/day), gated
 * on the same three secrets as subscribe.js — if they are unset, the
 * request still works and nothing fails:
 *   RESEND_API_KEY — Resend API key (Pages -> Settings -> Environment
 *     variables -> Secrets, encrypt it)
 *   NOTIFY_EMAIL   — where the "new tutorial request" mail goes
 *     (e.g. mohhammedismail96@gmail.com)
 *   FROM_EMAIL     — verified sender on Resend (until the site has a
 *     custom domain, use Resend's onboarding sender
 *     `onboarding@resend.dev`, which only delivers to the account
 *     owner's own address — fine for notifying Mohammed himself).
 * Notification is best-effort: it never fails the request.
 *
 * DEPLOY CAVEAT: this Function does NOT go live with the project's
 * current deploy helper (`pages_deploy.py` skips `functions/`). See
 * `../newsletter-SETUP.md` for the deploy step that is still needed
 * (same steps as /api/subscribe). Until then the homepage form uses
 * Formspree (see the "اطلب شرح" script block in `../index.html`);
 * this Function is the future path, not the live one.
 */

const MAX_TOPIC_LEN = 300;
const MAX_NAME_LEN = 100;
const MAX_DETAILS_LEN = 2000;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function strField(data, key, maxLen) {
  if (typeof data[key] !== 'string') return '';
  var value = data[key].trim();
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

async function notifyOwner(env, topic, name) {
  if (!env.RESEND_API_KEY || !env.NOTIFY_EMAIL || !env.FROM_EMAIL) return;
  try {
    var subject = 'طلب شرح جديد: ' + topic.slice(0, 80);
    var text =
      'طلب شرح جديد على موقع Shadow Bytes:\n\nالموضوع: ' +
      topic +
      (name ? '\nالاسم: ' + name : '');
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.FROM_EMAIL,
        to: [env.NOTIFY_EMAIL],
        subject: subject,
        text: text,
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

  const topic = strField(data, 'topic', MAX_TOPIC_LEN);
  if (topic.length === 0) {
    return json(400, { ok: false, error: 'invalid_topic' });
  }
  const name = strField(data, 'name', MAX_NAME_LEN);
  const details = strField(data, 'details', MAX_DETAILS_LEN);

  if (!env.SUBSCRIBERS) {
    console.error('SUBSCRIBERS KV binding is not configured');
    return json(500, { ok: false, error: 'kv_not_bound' });
  }

  var id =
    Date.now().toString(36) +
    '-' +
    (typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10));
  const key = 'req:' + id;
  await env.SUBSCRIBERS.put(
    key,
    JSON.stringify({
      type: 'tutorial-request',
      topic: topic,
      name: name,
      details: details,
      requestedAt: new Date().toISOString(),
      source: 'shadowbytes-eg.pages.dev',
    }),
  );
  await notifyOwner(env, topic, name);

  return json(200, { ok: true });
}

// Only POST is supported; anything else gets a clear JSON 405.
export async function onRequest(context) {
  if (context.request.method === 'POST') return onRequestPost(context);
  return json(405, { ok: false, error: 'method_not_allowed' });
}
