// Train With Panda · panda-media-sweep: deletes stored files that no record uses (migration 035).
// Plain JavaScript so the same module runs in Deno and in the Node test suite (tests/media-cleanup.cjs).
//
// Called on a schedule by pg_cron through pg_net (set up by npm run media:schedule:<env>), with the
// random key kept in Vault in the x-panda-sweep-key header. The database checks the key; it works for
// nothing but this function. Everything else uses the project's secret key, server-side only.
//   {"task":"queue"}    every 15 minutes: the paths migration 033 queued (a deleted photo, a replaced
//                       image, a deleted client). The database drops any path a record uses again.
//   {"task":"orphans"}  once a day: files older than 24 hours that no record uses.
// A path leaves the queue only when its file is really gone, so a failed delete is retried next time.
// Nothing about the files is logged but counts.
import {supabaseKeys, keyHeaders} from '../_shared/keys.js';

const BUCKETS = ['progress-photos', 'coach-media'];
const BATCH = 500;          // paths per Storage delete
const ROUNDS = 20;          // at most 10,000 queued paths per run

export function createHandler({env, fetch: fetcher = fetch}) {
 const base = String(env.SUPABASE_URL || '').replace(/\/$/, '');
 const {secret} = supabaseKeys(name => env[name]);
 const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});

 async function call(path, {method = 'POST', body} = {}) {
  const res = await fetcher(base + path, {method, headers: {...keyHeaders(secret), 'Content-Type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)});
  const text = await res.text(); let data = null; try {data = text ? JSON.parse(text) : null;} catch {}
  if (!res.ok) {const err = new Error('Request failed: ' + path.split('?')[0] + ' (' + res.status + ')'); err.status = res.status; throw err;}
  return data;
 }
 const rpc = (name, args) => call('/rest/v1/rpc/' + name, {body: args});
 // Storage API delete: removes the named objects; names that are already gone are simply not returned.
 const remove = (bucket, names) => call('/storage/v1/object/' + encodeURIComponent(bucket), {method: 'DELETE', body: {prefixes: names}});

 function byBucket(rows) {
  const out = new Map();
  for (const r of rows || []) if (BUCKETS.includes(r.bucket) && typeof r.name === 'string') (out.get(r.bucket) || out.set(r.bucket, []).get(r.bucket)).push(r.name);
  return out;
 }
 async function deleteAll(rows, done) {
  let deleted = 0, failed = 0;
  for (const [bucket, names] of byBucket(rows)) for (let i = 0; i < names.length; i += BATCH) {
   const part = names.slice(i, i + BATCH);
   try {await remove(bucket, part);} catch {failed += part.length; continue;}
   deleted += done ? await done(bucket, part) : part.length;
  }
  return {deleted, failed};
 }

 async function queue() {
  let deleted = 0, failed = 0, rounds = 0;
  for (; rounds < ROUNDS; rounds++) {
   const rows = await rpc('panda_media_trash_take', {p_limit: 1000});
   if (!rows?.length) break;
   const r = await deleteAll(rows, (bucket, names) => rpc('panda_media_trash_done', {p_bucket: bucket, p_names: names}));
   deleted += r.deleted; failed += r.failed;
   if (!r.deleted) break;    // nothing could be removed this round: stop and try again next run
  }
  return {task: 'queue', deleted, failed};
 }
 async function orphans() {
  const rows = await rpc('panda_media_orphans', {p_limit: 1000});
  const r = await deleteAll(rows);
  return {task: 'orphans', found: rows?.length || 0, ...r};
 }

 return async function handle(req) {
  if (req.method !== 'POST') return json({error: 'POST required.'}, 405);
  if (!base || !secret) {console.error('panda-media-sweep not configured: SUPABASE_URL or the secret key is missing'); return json({error: 'Not configured.'}, 503);}
  const key = req.headers.get('x-panda-sweep-key') || '';
  let allowed = false;
  try {allowed = key.length >= 32 && key.length <= 200 && await rpc('panda_media_sweep_authorized', {p_key: key}) === true;} catch {return json({error: 'The sweep is unavailable.'}, 503);}
  if (!allowed) return json({error: 'Not allowed.'}, 401);
  let body = {};
  try {const raw = await req.text(); body = raw ? JSON.parse(raw) : {};} catch {return json({error: 'Send JSON.'}, 400);}
  const task = body?.task || 'queue';
  if (!['queue', 'orphans'].includes(task)) return json({error: 'Unknown task.'}, 400);
  try {
   const result = task === 'queue' ? await queue() : await orphans();
   console.log(JSON.stringify(result));
   return json({ok: true, ...result});
  } catch (err) {
   console.error('panda-media-sweep failed: ' + (err instanceof Error ? err.message : 'unknown error'));
   return json({error: 'The sweep did not finish. It runs again on schedule.'}, 500);
  }
 };
}
