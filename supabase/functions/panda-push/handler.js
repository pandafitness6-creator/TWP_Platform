// Train With Panda · panda-push: sends the notifications waiting in the queue (migrations 039, 044 and 055).
// Plain JavaScript so the same module runs in Deno and in the Node test suite (tests/push.cjs).
//
// Called by pg_cron through pg_net, only when something is due, with the random key kept in Vault in the
// x-panda-push-key header; the database checks the key. Nothing the caller sends is used.
// The wording is fixed here: never a name, a message, a check-in answer or anything about health. Logs hold
// counts and HTTP statuses only, never an address of a device.
import {supabaseKeys, keyHeaders} from '../_shared/keys.js';
import {encrypt, vapidKey, vapidHeader} from './webpush.js';

const TITLE = 'Train With Panda';
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
export const TEXT = {
 'coach.message': {en: 'You have a new message.', ar: 'لديك رسالة جديدة.'},
 'coach.checkin': {en: 'A check-in is ready for your review.', ar: 'هناك متابعة جاهزة لمراجعتك.'},
 'coach.intake': {en: 'A new intake has been submitted.', ar: 'تم إرسال استبيان جديد.'},
 'coach.access': {en: 'Client access is ending soon.', ar: 'صلاحية وصول أحد العملاء تنتهي قريباً.'},
 'coach.quiet': {en: 'Someone could use a friendly hello today.', ar: 'قد يسعد أحدهم بتحية لطيفة منك اليوم.'},
 'coach.update': {en: 'A client update needs your attention.', ar: 'هناك تحديث من أحد العملاء يحتاج إلى انتباهك.'},
 'client.message': {en: 'You have a new message.', ar: 'لديك رسالة جديدة.'},
 'client.checkin': {en: 'Your check-in has been reviewed.', ar: 'تمت مراجعة متابعتك.'},
 'client.plan': {en: 'Your coach updated your plan.', ar: 'حدّث مدربك خطتك.'},
 // Reminders the client asked for (migration 044). They name nothing the client takes, eats or measures, and blame no one.
 'client.reminder.supplements': {en: 'A small step from your plan is ready for you.', ar: 'خطوة صغيرة من خطتك بانتظارك.'},
 'client.reminder.steps': {en: 'Time for some fresh air? Your day has room for it.', ar: 'ما رأيك ببعض الهواء النقي؟ في يومك متسع لذلك.'},
 'client.reminder.log': {en: 'Got a minute? Your Today card is ready for you.', ar: 'هل لديك دقيقة؟ بطاقة اليوم جاهزة لك.'},
 'client.reminder.checkin': {en: 'It is your check-in day. Your coach looks forward to hearing from you.', ar: 'اليوم موعد متابعتك. مدربك يتطلع إلى سماع أخبارك.'},
 // At a meal time the client chose (migration 055). The database says "meal" and never which one.
 'client.reminder.meal': {en: 'Time for your next meal. Your plan is ready.', ar: 'حان وقت وجبتك التالية. خطتك جاهزة.'},
 // After two quiet days, once (migration 045).
 'client.reminder.nudge': {en: 'Hello from Panda. Your Today card is here whenever you are ready.', ar: 'تحية من باندا. بطاقة اليوم هنا متى أردت.'}
};
// The same four push services the database accepts (migration 039).
const SERVICES = /^https:\/\/(fcm\.googleapis\.com|([a-z0-9-]+\.)+push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com|([a-z0-9-]+\.)+push\.apple\.com)\//;
const ROUNDS = 10;           // at most 200 queue rows per call; the next call takes the rest
const TTL = 86400;           // a device that is off gets it within a day, or not at all; a reminder brings its own, an hour at most

export function createHandler({env, fetch: fetcher = fetch, timeout = 10000}) {
 const base = String(env.SUPABASE_URL || '').replace(/\/$/, '');
 const {secret} = supabaseKeys(name => env[name]);
 const publicKey = String(env.PANDA_VAPID_PUBLIC_KEY || '').trim(), privateKey = String(env.PANDA_VAPID_PRIVATE_KEY || '').trim();
 // The contact address the push services ask for: the portal itself.
 const subject = String(env.PANDA_ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).find(x => x.startsWith('https://')) || '';
 const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});

 async function rpc(name, args) {
  const res = await fetcher(base + '/rest/v1/rpc/' + name, {method: 'POST', headers: {...keyHeaders(secret), 'Content-Type': 'application/json'}, body: JSON.stringify(args)});
  const text = await res.text(); let data = null; try {data = text ? JSON.parse(text) : null;} catch {}
  if (!res.ok) throw new Error('Request failed: ' + name + ' (' + res.status + ')');
  return data;
 }

 // 'sent', 'gone' (the push service no longer knows the device), 'retry' or 'failed'.
 async function send(row, device, key, seen) {
  const reminder = row.event === 'reminder', words = TEXT[row.role + '.' + row.event + (reminder ? '.' + row.ref : '')];
  if (!words || !SERVICES.test(device.endpoint)) return 'failed';
  const tag = row.event + (row.ref ? ':' + row.ref : '');
  const message = JSON.stringify({title: TITLE, body: words[device.language] || words.en, lang: device.language, tag, url: row.url});
  try {
   const res = await fetcher(device.endpoint, {method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(timeout), body: await encrypt(message, device),
    headers: {Authorization: await vapidHeader(device.endpoint, {key, publicKey, subject}), 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', TTL: String(reminder ? Math.max(1, Math.min(3600, Number(row.ttl) || 1)) : TTL), Urgency: 'high'}});
   await res.body?.cancel?.();
   seen[res.status] = (seen[res.status] || 0) + 1;
   if (res.status >= 200 && res.status < 300) return 'sent';
   if (res.status === 404 || res.status === 410) return 'gone';
   return res.status === 429 || res.status >= 500 ? 'retry' : 'failed';
   // No answer: it may have arrived. Another notification is tried again; a reminder is never sent twice.
  } catch {seen.network = (seen.network || 0) + 1; return reminder ? 'failed' : 'retry';}
 }

 return async function handle(req) {
  if (req.method !== 'POST') return json({error: 'POST required.'}, 405);
  if (!base || !secret) {console.error('panda-push not configured: SUPABASE_URL or the secret key is missing'); return json({error: 'Not configured.'}, 503);}
  const given = req.headers.get('x-panda-push-key') || '';
  let allowed = false;
  try {allowed = given.length >= 32 && given.length <= 200 && await rpc('panda_push_authorized', {p_key: given}) === true;} catch {return json({error: 'Notifications are unavailable.'}, 503);}
  if (!allowed) return json({error: 'Not allowed.'}, 401);
  let key;
  try {if (!subject) throw Error(); key = await vapidKey(publicKey, privateKey);} catch {
   console.error('panda-push not configured: PANDA_VAPID_PUBLIC_KEY, PANDA_VAPID_PRIVATE_KEY or PANDA_ALLOWED_ORIGINS is missing or not valid');
   return json({error: 'Not configured.'}, 503);
  }
  const total = {sent: 0, gone: 0, retry: 0, failed: 0}, seen = {};
  try {
   for (let i = 0; i < ROUNDS; i++) {
    const rows = await rpc('panda_push_take', {p_limit: 20});
    if (!rows?.length) break;
    await Promise.all(rows.map(async row => {
     const results = await Promise.all(row.devices.map(async d => [d.id, await send(row, d, key, seen)]));
     const of = kind => results.filter(([, r]) => r === kind).map(([id]) => id);
     for (const [, r] of results) total[r]++;
     await rpc('panda_push_done', {p_id: row.id, p_version: row.version, p_sent: of('sent'), p_gone: of('gone'), p_retry: of('retry').length > 0});
    }));
   }
   console.log(JSON.stringify({...total, statuses: seen}));
   return json({ok: true, ...total});
  } catch (err) {
   console.error('panda-push failed: ' + (err instanceof Error ? err.message : 'unknown error'));
   return json({error: 'Sending did not finish. It runs again on schedule.'}, 500);
  }
 };
}
