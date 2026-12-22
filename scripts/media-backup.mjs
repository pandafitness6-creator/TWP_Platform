// Copies both Storage buckets (progress-photos, coach-media) straight into the coach's Cloudflare R2
// bucket. Run it through the guard, never directly:  npm run media:backup:prod  (or :dev)
//
// Nothing is written on this machine: each file goes from Supabase to R2 in memory. This script does not
// import node:fs.
//
// What it does, every run:
//  1. Lists every file in both buckets (Storage API, with the secret key in PANDA_BACKUP_SECRET_KEY).
//  2. Copies each file R2 does not have yet to  <bucket>/<path>  in the R2 bucket. Stored files never
//     change (new uuid names, no overwrite), so a file already there with the same size is skipped.
//  3. A file in R2 that is no longer in Supabase (a deleted photo, a deleted client) is moved to
//     removed/<YYYY-MM-DD>/<bucket>/<path>, and anything under removed/ older than
//     PANDA_R2_KEEP_REMOVED_DAYS (default 30) is deleted. So a mistaken deletion can be recovered for
//     30 days, and a client's data removal reaches the backup within 30 days.
//  4. Lists R2 again and checks that it holds exactly the files Supabase holds.
// It prints counts only, never file names or keys. Exit code 1 if anything failed.
//
// R2 settings (in the environment's env file): PANDA_R2_ACCOUNT_ID, PANDA_R2_BUCKET, PANDA_R2_ACCESS_KEY_ID,
// PANDA_R2_SECRET_ACCESS_KEY (an R2 API token with Object Read & Write on that bucket only), optional
// PANDA_R2_JURISDICTION (eu or fedramp, if the bucket was created in one) and PANDA_R2_KEEP_REMOVED_DAYS.
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';

const BUCKETS = ['progress-photos', 'coach-media'];
const REMOVED = 'removed/';

// --- AWS Signature Version 4 (R2's S3-compatible API) -------------------------------------------------------
export const rfc3986 = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
export const encodeKey = key => key.split('/').map(rfc3986).join('/');
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
// Returns the headers to send: the given ones plus host, x-amz-date, x-amz-content-sha256, Authorization.
export function signV4({method, url, headers = {}, body = '', accessKeyId, secretAccessKey, region = 'auto', service = 's3', now = new Date(), payloadHash}) {
 const u = new URL(url);
 const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''), date = amzDate.slice(0, 8);
 const hash = payloadHash || sha256(body);
 const all = {...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim().replace(/\s+/g, ' ')])), host: u.host, 'x-amz-date': amzDate, 'x-amz-content-sha256': hash};
 const names = Object.keys(all).sort();
 const query = [...u.searchParams].map(([k, v]) => [rfc3986(k), rfc3986(v)]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1).map(([k, v]) => k + '=' + v).join('&');
 const canonical = [method, u.pathname || '/', query, names.map(n => n + ':' + all[n] + '\n').join(''), names.join(';'), hash].join('\n');
 const scope = `${date}/${region}/${service}/aws4_request`;
 const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
 const key = hmac(hmac(hmac(hmac('AWS4' + secretAccessKey, date), region), service), 'aws4_request');
 const signature = crypto.createHmac('sha256', key).update(toSign).digest('hex');
 const out = {...headers, 'x-amz-date': amzDate, 'x-amz-content-sha256': hash, Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`};
 return out;
}

// --- Settings ------------------------------------------------------------------------------------------------
class Stop extends Error {}
const stop = m => {throw new Stop(m);};
const loopback = url => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
function settings(env) {
 const need = name => String(env[name] || '').trim() || stop(`${name} is empty. Set it in the env file (see .env.production.example).`);
 let supabase; try {supabase = new URL(need('PANDA_PUBLIC_SUPABASE_URL'));} catch (err) {if (err instanceof Stop) throw err; stop('PANDA_PUBLIC_SUPABASE_URL is not a URL.');}
 if (supabase.protocol !== 'https:' && !loopback(supabase)) stop('PANDA_PUBLIC_SUPABASE_URL must use https.');
 const secret = need('PANDA_BACKUP_SECRET_KEY');
 if (secret.startsWith('sb_publishable_')) stop('PANDA_BACKUP_SECRET_KEY holds a publishable key. Use a secret key (sb_secret_…).');
 const account = need('PANDA_R2_ACCOUNT_ID'), bucket = need('PANDA_R2_BUCKET');
 if (!/^[0-9a-f]{32}$/.test(account)) stop('PANDA_R2_ACCOUNT_ID must be the 32-character Cloudflare account id.');
 if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) stop('PANDA_R2_BUCKET is not an R2 bucket name.');
 const jurisdiction = String(env.PANDA_R2_JURISDICTION || '').trim();
 if (jurisdiction && !['eu', 'fedramp'].includes(jurisdiction)) stop('PANDA_R2_JURISDICTION must be empty, eu or fedramp.');
 let endpoint = new URL(`https://${account}.${jurisdiction ? jurisdiction + '.' : ''}r2.cloudflarestorage.com`);
 // Tests only: a stand-in for R2 on this machine.
 if (env.PANDA_R2_ENDPOINT) {endpoint = new URL(env.PANDA_R2_ENDPOINT); if (!loopback(endpoint)) stop('PANDA_R2_ENDPOINT may only point to a test server on this machine.');}
 const keep = env.PANDA_R2_KEEP_REMOVED_DAYS === undefined || env.PANDA_R2_KEEP_REMOVED_DAYS === '' ? 30 : Number(env.PANDA_R2_KEEP_REMOVED_DAYS);
 if (!Number.isInteger(keep) || keep < 1 || keep > 3650) stop('PANDA_R2_KEEP_REMOVED_DAYS must be a whole number of days from 1 to 3650.');
 return {supabase: supabase.origin, secret, endpoint: endpoint.origin, bucket, keep,
  accessKeyId: need('PANDA_R2_ACCESS_KEY_ID'), secretAccessKey: need('PANDA_R2_SECRET_ACCESS_KEY')};
}

// --- Supabase Storage (secret key) -----------------------------------------------------------------------------
function storage(s, fetcher) {
 const auth = /^eyJ[\w-]*\.[\w-]+\.[\w-]*$/.test(s.secret) ? {apikey: s.secret, Authorization: 'Bearer ' + s.secret} : {apikey: s.secret};
 async function list(bucket, prefix = '') {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
   const res = await fetcher(`${s.supabase}/storage/v1/object/list/${bucket}`, {method: 'POST', headers: {...auth, 'Content-Type': 'application/json'}, body: JSON.stringify({prefix, limit: 1000, offset, sortBy: {column: 'name', order: 'asc'}})});
   if (!res.ok) stop(`Listing the ${bucket} bucket failed (HTTP ${res.status}).`);
   const rows = await res.json();
   for (const r of rows) {
    if (r.id === null || r.id === undefined) out.push(...await list(bucket, prefix + r.name + '/'));   // a folder
    else out.push({name: prefix + r.name, size: Number(r.metadata?.size ?? -1), type: r.metadata?.mimetype || 'application/octet-stream'});
   }
   if (rows.length < 1000) return out;
  }
 }
 async function download(bucket, name) {
  const res = await fetcher(`${s.supabase}/storage/v1/object/authenticated/${bucket}/${encodeKey(name)}`, {headers: auth});
  if (!res.ok) throw Error(`HTTP ${res.status}`);
  return {body: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') || 'application/octet-stream'};
 }
 return {list, download};
}

// --- R2 ----------------------------------------------------------------------------------------------------------
function r2(s, fetcher) {
 async function call(method, key, {query = {}, headers = {}, body} = {}) {
  const url = new URL(`${s.endpoint}/${s.bucket}${key === null ? '' : '/' + encodeKey(key)}`);
  for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, v);
  const signed = signV4({method, url: url.href, headers, body: body || '', accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey});
  const res = await fetcher(url.href, {method, headers: signed, body});
  if (!res.ok && !(method === 'DELETE' && res.status === 404)) {const text = await res.text(); throw Error(`R2 ${method} failed (HTTP ${res.status}${/<Code>([^<]+)/.exec(text) ? ', ' + /<Code>([^<]+)/.exec(text)[1] : ''})`);}
  return res;
 }
 const xml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
 async function list(prefix) {
  const out = new Map(); let token;
  do {
   const text = await (await call('GET', null, {query: {'list-type': '2', prefix, 'continuation-token': token, 'max-keys': '1000'}})).text();
   for (const m of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) out.set(xml(/<Key>([\s\S]*?)<\/Key>/.exec(m[1])[1]), Number(/<Size>(\d+)<\/Size>/.exec(m[1])?.[1] ?? -1));
   token = /<IsTruncated>true<\/IsTruncated>/.test(text) ? xml(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(text)?.[1] || '') : undefined;
  } while (token);
  return out;
 }
 const put = (key, body, type) => call('PUT', key, {body, headers: {'content-type': type}});
 const copy = (from, to) => call('PUT', to, {headers: {'x-amz-copy-source': `/${s.bucket}/${encodeKey(from)}`}});
 const remove = key => call('DELETE', key);
 return {list, put, copy, remove};
}

// Runs jobs with at most `n` at a time; returns the number that failed.
async function pool(items, n, job) {
 let failed = 0, i = 0;
 await Promise.all(Array.from({length: Math.min(n, items.length)}, async () => {while (i < items.length) {const item = items[i++]; try {await job(item);} catch {failed++;}}}));
 return failed;
}

export async function backup(env, {fetch: fetcher = fetch, now = new Date(), log = console.log} = {}) {
 const s = settings(env), sb = storage(s, fetcher), dest = r2(s, fetcher);
 const totals = {files: 0, bytes: 0, copied: 0, present: 0, moved: 0, purged: 0, failed: 0};
 const today = now.toISOString().slice(0, 10);
 for (const bucket of BUCKETS) {
  const files = await sb.list(bucket), held = await dest.list(bucket + '/');
  const names = new Set(files.map(f => f.name));
  totals.files += files.length; totals.bytes += files.reduce((n, f) => n + Math.max(f.size, 0), 0);
  const missing = files.filter(f => !(held.has(bucket + '/' + f.name) && (f.size < 0 || held.get(bucket + '/' + f.name) === f.size)));
  totals.present += files.length - missing.length;
  totals.failed += await pool(missing, 4, async f => {
   const {body, type} = await sb.download(bucket, f.name);
   if (f.size >= 0 && body.length !== f.size) throw Error('size mismatch');
   await dest.put(bucket + '/' + f.name, body, type); totals.copied++;
  });
  const gone = [...held.keys()].filter(k => !names.has(k.slice(bucket.length + 1)));
  totals.failed += await pool(gone, 4, async k => {await dest.copy(k, `${REMOVED}${today}/${k}`); await dest.remove(k); totals.moved++;});
 }
 const cutoff = new Date(now.getTime() - s.keep * 86400000).toISOString().slice(0, 10);
 const old = [...(await dest.list(REMOVED)).keys()].filter(k => {const d = k.slice(REMOVED.length, REMOVED.length + 10); return /^\d{4}-\d\d-\d\d$/.test(d) && d < cutoff;});
 totals.failed += await pool(old, 4, async k => {await dest.remove(k); totals.purged++;});
 // Check: R2 now holds exactly what Supabase holds.
 let mismatched = 0;
 for (const bucket of BUCKETS) {
  const files = await sb.list(bucket), held = await dest.list(bucket + '/');
  const want = new Set(files.map(f => bucket + '/' + f.name));
  mismatched += [...want].filter(k => !held.has(k)).length + [...held.keys()].filter(k => !want.has(k)).length;
 }
 log(`Media backup to R2 bucket ${s.bucket}: ${totals.files} files (${(totals.bytes / 1048576).toFixed(1)} MiB) in Supabase; ${totals.copied} copied, ${totals.present} already there, ${totals.moved} moved to ${REMOVED} (kept ${s.keep} days), ${totals.purged} older removed files deleted, ${totals.failed} failed.`);
 if (mismatched) log(`Check: ${mismatched} file(s) differ between Supabase and R2 (files added or removed during the run show up here; run it again).`);
 else log('Check: R2 holds exactly the files in Supabase.');
 return {...totals, mismatched};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 backup(process.env).then(r => {process.exitCode = r.failed || r.mismatched ? 1 : 0;}, err => {
  console.error('Media backup stopped: ' + (err instanceof Stop ? err.message : err?.message || err));
  process.exitCode = 1;
 });
}
