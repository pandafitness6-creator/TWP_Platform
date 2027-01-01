// Dev/prod guard. Every command that writes to a Supabase project or to Cloudflare Pages runs through
// here, so nothing can reach the wrong project by accident.
//
//   node scripts/target.mjs <action> <dev|prod>        (npm run deploy:dev, npm run db:push:prod, …)
//
// Actions: db-push, deploy, preview, configure, bootstrap-coach, coach-reset, media-schedule, push-keys, push-schedule, health-on, health-off, renewals-on, renewals-off, refunds-on, refunds-off, credit-on, credit-off, expiry-on, expiry-off, startrule-on, startrule-off, media-backup, live-test, live-health, live-today, live-reminders, live-overview, live-simple, live-coach, live-checkin, live-plans, live-client-plans,
// and the dev-only promo demo actions demo-seed, demo-clear, demo-capture and packages-match-prod.
// Without a target it stops.
//
// Each environment has its own file: dev → .env.local, prod → .env.production (both gitignored; the
// templates are .env.example and .env.production.example). Only that file is loaded. The other
// environment's file is read for two values only (PANDA_PROJECT_REF and PANDA_PAGES_PROJECT) to make sure
// the two environments never point at the same project. Production steps that write ask you to type the
// project ref first; nothing skips that question. The Supabase CLI and Wrangler are the project's pinned copies in node_modules.
//
// Wrangler works in the Cloudflare account named by PANDA_CLOUDFLARE_ACCOUNT_ID (passed to it as
// CLOUDFLARE_ACCOUNT_ID, replacing any value in the shell), not whichever account the login defaults to.
// deploy:prod and preview:prod stop unless it is set: production lives in the coach's account.
//
// Every :prod command that writes to production or publishes (db:push, deploy, preview, bootstrap:coach,
// coach:reset, media:schedule, push:keys, push:schedule, health:on, health:off, renewals:on, renewals:off, refunds:on, refunds:off, credit:on, credit:off, expiry:on, expiry:off, startrule:on, startrule:off), and media:backup:prod, which reads production with a secret key,
// also runs only from what is on origin: the main branch, a clean working tree (no uncommitted or untracked
// files) and main the same commit as origin/main, fetched just before. configure:prod only writes the local
// deployment-config.json, so it is not checked.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import {parseEnv} from 'node:util';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const FILES={dev:'.env.local',prod:'.env.production'};
const TEMPLATES={dev:'.env.example',prod:'.env.production.example'};
const ACTIONS={'db-push':'db:push',deploy:'deploy',preview:'preview',configure:'configure','bootstrap-coach':'bootstrap:coach','coach-reset':'coach:reset','media-schedule':'media:schedule','push-keys':'push:keys','push-schedule':'push:schedule','health-on':'health:on','health-off':'health:off','renewals-on':'renewals:on','renewals-off':'renewals:off','refunds-on':'refunds:on','refunds-off':'refunds:off','credit-on':'credit:on','credit-off':'credit:off','expiry-on':'expiry:on','expiry-off':'expiry:off','startrule-on':'startrule:on','startrule-off':'startrule:off','media-backup':'media:backup','live-test':'test:live','live-health':'test:live:health','live-today':'test:live:today','live-reminders':'test:live:reminders','live-overview':'test:live:overview','live-simple':'test:live:simple','live-coach':'test:live:coach','live-checkin':'test:live:checkin','live-plans':'test:live:plans','live-client-plans':'test:live:client-plans','demo-seed':'demo:seed','demo-clear':'demo:clear','demo-capture':'demo:capture','packages-match-prod':'packages:match-prod'};
const FUNCTIONS=['panda-accounts','panda-signup','panda-media-sweep','panda-push'];
const SUPABASE=path.join(root,'node_modules/supabase/dist/supabase.js');
const WRANGLER=path.join(root,'node_modules/wrangler/bin/wrangler.js');

class Stop extends Error{}
const stop=message=>{throw new Stop(message);};
const say=message=>console.log('[target] '+message);

// --- Environment --------------------------------------------------------------------------------------
function readFile(target){
 const file=path.join(root,FILES[target]);
 if(!fs.existsSync(file))return null;
 return parseEnv(fs.readFileSync(file,'utf8'));
}
function load(target){
 const env=readFile(target),file=FILES[target];
 if(!env)stop(`${file} is missing. Copy ${TEMPLATES[target]} to ${file} and fill it in.`);
 for(const name of ['PANDA_ENV','PANDA_PROJECT_REF','PANDA_PUBLIC_SUPABASE_URL','PANDA_PUBLIC_SUPABASE_KEY','PANDA_PAGES_PROJECT'])
  if(!String(env[name]||'').trim())stop(`${file}: ${name} is empty.`);
 const ref=env.PANDA_PROJECT_REF.trim(),pages=env.PANDA_PAGES_PROJECT.trim(),key=env.PANDA_PUBLIC_SUPABASE_KEY.trim();
 if(env.PANDA_ENV.trim()!==target)stop(`${file} says PANDA_ENV=${env.PANDA_ENV.trim()}, but this is the ${target} command. Nothing was done.`);
 if(!/^[a-z]{20}$/.test(ref))stop(`${file}: PANDA_PROJECT_REF must be the 20-letter project ref.`);
 let url;try{url=new URL(env.PANDA_PUBLIC_SUPABASE_URL.trim());}catch{stop(`${file}: PANDA_PUBLIC_SUPABASE_URL is not a URL.`);}
 if(url.protocol!=='https:'||url.hostname!==ref+'.supabase.co'||url.pathname!=='/'||url.search||url.hash)
  stop(`${file}: PANDA_PUBLIC_SUPABASE_URL (${url.href}) is not https://${ref}.supabase.co, the project in PANDA_PROJECT_REF. Nothing was done.`);
 if(key.startsWith('sb_secret_'))stop(`${file}: PANDA_PUBLIC_SUPABASE_KEY holds a secret key. It must be the publishable key (sb_publishable_…).`);
 if(!/^[a-z0-9][a-z0-9-]{0,57}$/.test(pages))stop(`${file}: PANDA_PAGES_PROJECT is not a Cloudflare Pages project name.`);
 const account=String(env.PANDA_CLOUDFLARE_ACCOUNT_ID||'').trim();
 if(account&&!/^[0-9a-f]{32}$/.test(account))stop(`${file}: PANDA_CLOUDFLARE_ACCOUNT_ID must be the 32-character Cloudflare account id (wrangler whoami lists them). Nothing was done.`);
 // The other environment must not share the project or the Pages project.
 const otherTarget=target==='dev'?'prod':'dev',other=readFile(otherTarget);
 if(other){
  if(String(other.PANDA_PROJECT_REF||'').trim()===ref)stop(`${FILES.dev} and ${FILES.prod} name the same Supabase project (${ref}). Dev and prod must be different projects. Nothing was done.`);
  if(String(other.PANDA_PAGES_PROJECT||'').trim()===pages)stop(`${FILES.dev} and ${FILES.prod} name the same Cloudflare Pages project (${pages}). Nothing was done.`);
 }
 return {target,file,env,ref,pages,account,url:url.origin,key,portal:String(env.PANDA_PORTAL_URL||'').trim()};
}

// Child processes get the inherited environment without any PANDA_* value, plus only what they need.
function childEnv(extra={}){
 const out={};
 for(const [k,v] of Object.entries(process.env))if(!/^PANDA_/i.test(k))out[k]=v;
 return {...out,...extra};
}
function run(command,args,{env=childEnv(),label}={}){
 if(label)say(label);
 const r=spawnSync(command,args,{cwd:root,stdio:'inherit',env});
 if(r.error)stop(`${label||command} could not start: ${r.error.message}`);
 if(r.status!==0)stop(`${label||command} failed (exit ${r.status}). Stopped here; later steps were not run.`);
}
function supabase(args,label){
 if(!fs.existsSync(SUPABASE))stop('The project\'s Supabase CLI is not installed. Run npm ci.');
 run(process.execPath,[SUPABASE,...args],{label});
}
// The same, for a step whose words are needed: shown when it ends, and returned.
function supabaseText(args,label){
 if(!fs.existsSync(SUPABASE))stop('The project\'s Supabase CLI is not installed. Run npm ci.');
 say(label);const r=spawnSync(process.execPath,[SUPABASE,...args],{cwd:root,encoding:'utf8',stdio:['inherit','pipe','pipe'],env:childEnv()});
 process.stderr.write(r.stderr||'');process.stdout.write(r.stdout||'');
 if(r.error)stop(`${label} could not start: ${r.error.message}`);
 if(r.status!==0)stop(`${label} failed (exit ${r.status}). Stopped here; later steps were not run.`);
 return (r.stdout||'')+(r.stderr||'');
}
// The CLI's own words when there is no new migration. Anything else counts as something to apply, so the question is asked.
const upToDate=text=>/\bRemote database is up to date\b/i.test(text)&&!/\bWould\b/.test(text);
function wrangler(t,args,label){
 if(!fs.existsSync(WRANGLER))stop('The project\'s Wrangler is not installed. Run npm ci.');
 run(process.execPath,[WRANGLER,...args],{label,env:childEnv(t.account?{CLOUDFLARE_ACCOUNT_ID:t.account}:{})});
}
// Production is published only to the coach's Cloudflare account, never to the login's default account.
function requireAccount(t){
 if(t.target==='prod'&&!t.account)stop(`${t.file}: PANDA_CLOUDFLARE_ACCOUNT_ID is empty. Set it to the coach's Cloudflare account id; production is never published to the login's default account. Nothing was done.`);
}
const node=(script,env,label)=>run(process.execPath,[path.join(root,script)],{env:childEnv(env),label});

// What was typed before the question must not answer it. While the steps before it run, nothing reads the keyboard, so an
// Enter pressed in that time waits in the console (Windows keeps it across the programs in between) and the question took it
// as an empty answer. Only a real terminal has such input: a pipe holds the answer itself.
function clearWaitingInput(){
 const input=process.stdin;if(!input.isTTY)return Promise.resolve();
 return new Promise((resolve,reject)=>{
  let timer;const quiet=()=>{clearTimeout(timer);timer=setTimeout(()=>end(resolve),150);};
  const end=(then,value)=>{clearTimeout(timer);input.off('data',seen);input.setRawMode(false);input.pause();then(value);};
  const seen=data=>{if(Buffer.from(data).includes(3))end(reject,new Stop('Cancelled with Ctrl+C. Nothing was done.'));else quiet();};
  input.setRawMode(true);input.on('data',seen);input.resume();quiet();
 });
}
// The project ref has to be typed, every time; no option or setting skips it. An empty answer is asked again, up to three
// questions in all. A wrong one stops at once, and so does the end of input (no terminal, Ctrl+C, Ctrl+D).
const TRIES=3;
async function confirmProduction(t,what){
 if(t.target!=='prod')return;
 console.log(`\n  PRODUCTION: ${what}\n  Project ${t.url}  ·  Pages project ${t.pages}${t.account?'  ·  Cloudflare account '+t.account:''}\n`);
 await clearWaitingInput();
 const typed=await new Promise(resolve=>{
  const rl=readline.createInterface({input:process.stdin,output:process.stdout});let done=false;
  const finish=value=>{if(done)return;done=true;rl.close();resolve(value);};
  rl.on('close',()=>finish(null));
  const ask=n=>rl.question('  Type the production project ref to continue: ',answer=>{
   answer=answer.trim();if(answer||n===TRIES)return finish(answer);
   console.log(`  Nothing was typed. Asking again (${n+1} of ${TRIES}).`);ask(n+1);
  });
  ask(1);
 });
 if(typed==='')stop(`The project ref was not typed: ${TRIES} empty answers. Nothing was done.`);
 if(typed!==t.ref)stop('The project ref was not typed correctly. Nothing was done.');
}

// --- Release check (production) -------------------------------------------------------------------------
function git(args){
 const r=spawnSync('git',args,{cwd:root,encoding:'utf8',env:childEnv()});
 if(r.error)stop(`git could not start (${r.error.message}), so the release check cannot run. Nothing was done.`);
 return {status:r.status,out:String(r.stdout||'').trim(),err:String(r.stderr||'').trim()};
}
function requirePushedMain(t,what){
 if(t.target!=='prod')return;
 const branch=git(['rev-parse','--abbrev-ref','HEAD']);
 if(branch.status!==0)stop(`${what}: this folder is not a git checkout, so the branch cannot be checked. Nothing was done.`);
 if(branch.out!=='main')stop(`${what} runs only from the main branch. This checkout is on "${branch.out}". Nothing was done.`);
 const status=git(['status','--porcelain','--untracked-files=all']);
 if(status.status!==0)stop(`git status failed (${status.err||'exit '+status.status}). Nothing was done.`);
 if(status.out){
  const lines=status.out.split('\n');
  stop(`${what} needs a clean working tree. Commit or remove these first:\n  ${lines.slice(0,10).join('\n  ')}${lines.length>10?`\n  … and ${lines.length-10} more`:''}\nNothing was done.`);
 }
 const fetched=git(['fetch','--quiet','origin','main']);
 if(fetched.status!==0)stop(`Could not fetch main from origin (${fetched.err||'exit '+fetched.status}), so it cannot be confirmed that main is pushed. Nothing was done.`);
 const local=git(['rev-parse','HEAD']).out,remote=git(['rev-parse','--verify','--quiet','refs/remotes/origin/main']).out;
 if(!remote)stop('origin has no main branch. Push main first. Nothing was done.');
 if(local!==remote){
  const ahead=git(['rev-list','--count','refs/remotes/origin/main..HEAD']).out,behind=git(['rev-list','--count','HEAD..refs/remotes/origin/main']).out;
  stop(`main is not the same commit as origin/main (${ahead} commit(s) not pushed, ${behind} not pulled). Push or pull first, so production gets exactly what is on origin. Nothing was done.`);
 }
 say(`Git: main, clean, same commit as origin/main (${local.slice(0,12)}).`);
}

// --- Actions ------------------------------------------------------------------------------------------
// Links the CLI to the target and reads the link back; production is unlinked again in unlink().
function link(t){
 supabase(['link','--project-ref',t.ref],`Linking the Supabase CLI to ${t.target} (${t.ref})`);
 const linkFile=path.join(root,'supabase/.temp/project-ref');
 const linked=fs.existsSync(linkFile)?fs.readFileSync(linkFile,'utf8').trim():'';
 if(linked!==t.ref)stop(`The CLI is linked to "${linked||'nothing'}", not ${t.ref}. Nothing was done.`);
 say(`Linked project read back: ${linked}`);
}
// Do not leave the CLI pointing at production: a plain `supabase db push` would go there.
function unlink(t){if(t.target==='prod'){spawnSync(process.execPath,[SUPABASE,'unlink'],{cwd:root,stdio:'ignore',env:childEnv()});say('Unlinked the Supabase CLI from production.');}}
async function dbPush(t){
 requirePushedMain(t,'db:push:prod');
 try{
  link(t);
  supabase(['migration','list','--linked'],'Migrations: local and remote');
  if(upToDate(supabaseText(['db','push','--linked','--dry-run'],'Dry run: what would be applied'))){say(`Nothing to apply: the database on ${t.target} already has every migration. Nothing was done.`);return;}
  await confirmProduction(t,'apply the migrations listed above');
  supabase(['db','push','--linked','--yes'],`Applying migrations to ${t.target} (${t.ref})`);
  say(`Database up to date on ${t.target}.`);
 }finally{unlink(t);}
}
// The safety net for stored files (migration 035): a random key in Vault and two pg_cron jobs that call
// panda-media-sweep (every 15 minutes for the queue, daily for old unused files). Deploy the function first
// (deploy:<env>); running this again replaces the key and the jobs.
async function mediaSchedule(t){
 requirePushedMain(t,'media:schedule:prod');
 const url=`https://${t.ref}.supabase.co/functions/v1/panda-media-sweep`;
 try{
  link(t);
  await confirmProduction(t,'create the sweep key in Vault and schedule panda-media-sweep (pg_cron: every 15 minutes, and daily)');
  supabase(['db','query','--linked',`select panda_private.media_sweep_schedule('${url}')`],`Scheduling panda-media-sweep on ${t.target} (${t.ref})`);
  say(`panda-media-sweep is scheduled on ${t.target}.`);
 }finally{unlink(t);}
}
// Notifications (migration 039): the key in Vault and two pg_cron jobs, one that calls panda-push when something is
// due (looked at every 15 seconds) and one hourly. Deploy the function first; running this again replaces them.
async function pushSchedule(t){
 requirePushedMain(t,'push:schedule:prod');
 if(!String(t.env.PANDA_VAPID_PUBLIC_KEY||'').trim())stop(`${t.file}: PANDA_VAPID_PUBLIC_KEY is empty. Run npm run push:keys:${t.target} first. Nothing was done.`);
 const url=`https://${t.ref}.supabase.co/functions/v1/panda-push`;
 try{
  link(t);
  await confirmProduction(t,'create the panda-push key in Vault and schedule notifications (pg_cron: every 15 seconds, and hourly)');
  supabase(['db','query','--linked',`select panda_private.push_schedule('${url}')`],`Scheduling panda-push on ${t.target} (${t.ref})`);
  say(`panda-push is scheduled on ${t.target}.`);
 }finally{unlink(t);}
}
// The health log's switch (migration 041), kept in each environment's own database: off in a new one. Production cannot
// switch it on while the consent wording is a draft; the database refuses. Open pages follow at their next refresh.
async function healthSwitch(t,on){
 const word=on?'on':'off';
 requirePushedMain(t,`health:${word}:prod`);
 try{
  link(t);
  await confirmProduction(t,`switch the health log ${word.toUpperCase()} for every client and the coach`);
  supabase(['db','query','--linked',`select panda_private.health_log_switch(${on}${on&&t.target==='dev'?',true':''}) as health_log`],`Switching the health log ${word} on ${t.target} (${t.ref})`);
  say(`The health log is ${word} on ${t.target}.`);
 }finally{unlink(t);}
}
// The switches for website orders: renewals (a returning buyer's days are added) and refunds (their days are taken back) of
// migration 050, credit (another package, migration 051), expiry (emails before the access ends, migration 052), and startrule
// (access begins 14 days after the payment, migration 053; it needs refunds too). The website has a switch of its own for each of
// them but credit. Off is the behaviour from before. Everything but refunds needs renewals; the database refuses otherwise. "clock":true in the answer means
// that pg_cron starts what begins by itself, every 15 minutes.
const SWITCHES={renewals:['renewals','renewals'],refunds:['refunds','refunds'],credit:['credit','credit for another package'],expiry:['expiry_emails','emails before access ends'],startrule:['start_rule','the 14-day rule']};
async function accessSwitch(t,command,on){
 const word=on?'on':'off',[name,label]=SWITCHES[command];
 requirePushedMain(t,`${command}:${word}:prod`);
 try{
  link(t);
  await confirmProduction(t,`switch ${label} from the website ${word.toUpperCase()}`);
  supabase(['db','query','--linked',`select panda_private.access_switch('${name}',${on}) as switches`],`Switching ${label} ${word} on ${t.target} (${t.ref})`);
  say(`Switched ${word} on ${t.target}: ${label}.`);
 }finally{unlink(t);}
}
// Makes this environment's own notification (VAPID) keys and stores both as Edge Function secrets. The private key
// is never printed: it goes to the CLI in a temporary file that is deleted at once. Existing keys are never replaced,
// because every device would have to switch notifications on again.
async function pushKeys(t){
 requirePushedMain(t,'push:keys:prod');
 if(!fs.existsSync(SUPABASE))stop('The project\'s Supabase CLI is not installed. Run npm ci.');
 const list=spawnSync(process.execPath,[SUPABASE,'secrets','list','--project-ref',t.ref],{cwd:root,encoding:'utf8',env:childEnv()});
 if(list.status!==0)stop('Could not list the project\'s secrets, so it is not known whether keys exist. Nothing was done.');
 if(/PANDA_VAPID_/.test(list.stdout))stop(`${t.ref} already has notification keys. Nothing was done. To replace them (every device must then switch notifications on again), remove PANDA_VAPID_PUBLIC_KEY and PANDA_VAPID_PRIVATE_KEY from the project's secrets first.`);
 await confirmProduction(t,'create the notification (VAPID) keys and store them as Edge Function secrets');
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),k=privateKey.export({format:'jwk'}),p=publicKey.export({format:'jwk'});
 const open=Buffer.concat([Buffer.from([4]),Buffer.from(p.x,'base64url'),Buffer.from(p.y,'base64url')]).toString('base64url');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'panda-push-')),file=path.join(dir,'keys.env');
 try{
  fs.writeFileSync(file,`PANDA_VAPID_PUBLIC_KEY=${open}\nPANDA_VAPID_PRIVATE_KEY=${k.d}\n`,{mode:0o600});
  supabase(['secrets','set','--env-file',file,'--project-ref',t.ref],`Storing the notification keys on ${t.target} (${t.ref})`);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 say(`Done. The private key is stored only in the project's secrets. Put this public key in ${t.file}, then deploy:`);
 console.log(`\nPANDA_VAPID_PUBLIC_KEY=${open}\n`);
}

function configure(t){
 node('scripts/configure-portal.mjs',{PANDA_PUBLIC_SUPABASE_URL:t.url,PANDA_PUBLIC_SUPABASE_KEY:t.key,PANDA_PASSWORD_RESET_URL:String(t.env.PANDA_PASSWORD_RESET_URL||'').trim(),PANDA_VAPID_PUBLIC_KEY:String(t.env.PANDA_VAPID_PUBLIC_KEY||'').trim()},`Writing deployment-config.json for ${t.target}`);
}
function buildAndCheck(t){
 configure(t);
 node('scripts/assemble.mjs',{},'Assembling the standalone page');
 node('scripts/build.mjs',{},'Building public/');
 node('scripts/check.mjs',{},'Checking public/');
 // The connection baked into the page must be this environment's.
 const html=fs.readFileSync(path.join(root,'public/index.html'),'utf8');
 const m=/window\.PANDA_CONFIG = (\{.*?\});/.exec(html);
 if(!m)stop('public/index.html has no connection settings. Nothing was deployed.');
 const baked=JSON.parse(m[1]);
 if(new URL(baked.supabaseUrl).origin!==t.url||baked.publishableKey!==t.key)
  stop(`public/index.html is wired to ${baked.supabaseUrl}, not ${t.url}. Nothing was deployed.`);
 // No secret from the env file, and no secret key of any project, may be in what is published.
 const secrets=['PANDA_VAPID_PRIVATE_KEY','PANDA_SERVER_SECRET_KEY','PANDA_SERVER_SERVICE_ROLE_KEY','PANDA_BOOTSTRAP_PASSWORD','PANDA_BACKUP_SECRET_KEY','PANDA_R2_ACCESS_KEY_ID','PANDA_R2_SECRET_ACCESS_KEY'].map(k=>String(t.env[k]||'').trim()).filter(v=>v.length>=8);
 const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):[path.join(d,e.name)]);
 for(const file of walk(path.join(root,'public'))){
  const text=fs.readFileSync(file,'latin1');
  if(/sb_secret_[A-Za-z0-9_-]{8,}/.test(text)||secrets.some(s=>text.includes(s)))stop(`${path.relative(root,file)} contains a secret key or password. Nothing was deployed.`);
 }
 say(`public/index.html is wired to ${t.url} and contains no secret.`);
}
// Wrangler sends new files in requests of up to 40 MB and gives up when a slow connection cannot finish them.
// So when many files are new (the first release with separate photographs, or many new photographs), they are
// sent ahead a few MB at a time, as preview deployments of the branch "panda-upload" that nobody is sent to.
// Cloudflare keeps every file it has received, so the real deployment then only sends what is left, and a
// stopped run continues where it ended. What was sent is noted per Pages project in node_modules/.cache; if the
// note is lost, files already there are simply not sent again.
const PART=6*1048576;
function uploadInParts(t){
 const noteFile=path.join(root,'node_modules/.cache',`panda-upload-${t.pages}.json`),dir=path.join(root,'public/media');
 if(!fs.existsSync(dir))return;
 const sent=new Set(fs.existsSync(noteFile)?JSON.parse(fs.readFileSync(noteFile,'utf8')):[]);
 const list=fs.readdirSync(dir,{recursive:true}).map(f=>f.replaceAll('\\','/')).filter(f=>/[a-f0-9]{24}(\.\w+)?\.\w+$/.test(f)&&!sent.has(f)).map(f=>({f,bytes:fs.statSync(path.join(dir,f)).size}));
 const total=list.reduce((n,x)=>n+x.bytes,0);if(total<=2*PART)return;
 const parts=[];let size=Infinity;
 for(const x of list){if(size+x.bytes>PART){parts.push([]);size=0;}parts.at(-1).push(x.f);size+=x.bytes;}
 for(const [i,part] of parts.entries()){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'panda-upload-'));
  try{
   for(const f of part){const to=path.join(tmp,'media',f);fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(path.join(dir,f),to);}
   wrangler(t,['pages','deploy',tmp,'--project-name',t.pages,'--branch','panda-upload','--commit-dirty=true'],`Sending new photographs ahead, part ${i+1} of ${parts.length} (${(total/1048576).toFixed(0)} MB in all; run the command again if it stops)`);
   for(const f of part)sent.add(f);fs.mkdirSync(path.dirname(noteFile),{recursive:true});fs.writeFileSync(noteFile,JSON.stringify([...sent]));
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
 }
}
async function deploy(t){
 requirePushedMain(t,'deploy:prod');
 requireAccount(t);
 await confirmProduction(t,`deploy the portal to Pages project ${t.pages} and the Edge Functions to ${t.ref}`);
 buildAndCheck(t);
 for(const fn of FUNCTIONS)supabase(['functions','deploy',fn,'--project-ref',t.ref,'--use-api'],`Deploying Edge Function ${fn} to ${t.ref}`);
 uploadInParts(t);
 wrangler(t,['pages','deploy','public','--project-name',t.pages,'--branch','main'],`Deploying public/ to Pages project ${t.pages}${t.account?' (Cloudflare account '+t.account+')':''}`);
 say(`Deployed ${t.target}.${t.portal?' Portal: '+t.portal:''}`);
}
async function preview(t){
 requirePushedMain(t,'preview:prod');
 requireAccount(t);
 await confirmProduction(t,`publish a preview (branch panda-review) of Pages project ${t.pages}, connected to the production database`);
 buildAndCheck(t);
 uploadInParts(t);
 wrangler(t,['pages','deploy','public','--project-name',t.pages,'--branch','panda-review'],`Deploying a preview to Pages project ${t.pages}${t.account?' (Cloudflare account '+t.account+')':''}`);
}
async function bootstrapCoach(t){
 requirePushedMain(t,'bootstrap:coach:prod');
 await confirmProduction(t,'create the first coach account');
 const pick=k=>t.env[k]===undefined?{}:{[k]:t.env[k]};
 node('scripts/bootstrap-coach.mjs',{PANDA_PUBLIC_SUPABASE_URL:t.url,...pick('PANDA_SERVER_SECRET_KEY'),...pick('PANDA_SERVER_SERVICE_ROLE_KEY'),
  ...pick('PANDA_BOOTSTRAP_USERNAME'),...pick('PANDA_BOOTSTRAP_PASSWORD')},`Creating the coach on ${t.target} (${t.ref})`);
}

// The coach forgot their password: a temporary one, shown once in this terminal (scripts/reset-coach.mjs).
async function coachReset(t){
 requirePushedMain(t,'coach:reset:prod');
 if(!String(t.env.PANDA_SERVER_SECRET_KEY||t.env.PANDA_SERVER_SERVICE_ROLE_KEY||'').trim())stop(`${t.file}: coach:reset needs PANDA_SERVER_SECRET_KEY. Add it for this command and remove it afterwards. Nothing was done.`);
 await confirmProduction(t,'replace the coach\'s password with a temporary one and sign the coach out everywhere');
 const pick=k=>t.env[k]===undefined?{}:{[k]:t.env[k]};
 node('scripts/reset-coach.mjs',{PANDA_PUBLIC_SUPABASE_URL:t.url,...pick('PANDA_SERVER_SECRET_KEY'),...pick('PANDA_SERVER_SERVICE_ROLE_KEY')},`Resetting the coach's password on ${t.target} (${t.ref})`);
}

// Copies both Storage buckets straight to the R2 bucket in the env file (scripts/media-backup.mjs); nothing is
// written on this machine. Only these values are passed on; the R2 address always comes from the account id.
const BACKUP=['PANDA_BACKUP_SECRET_KEY','PANDA_R2_ACCOUNT_ID','PANDA_R2_BUCKET','PANDA_R2_ACCESS_KEY_ID','PANDA_R2_SECRET_ACCESS_KEY'];
async function mediaBackup(t){
 requirePushedMain(t,'media:backup:prod');
 for(const k of BACKUP)if(!String(t.env[k]||'').trim())stop(`${t.file}: ${k} is empty. Set up the R2 bucket and keys first (see .env.production.example). Nothing was copied.`);
 const pick=k=>t.env[k]===undefined?{}:{[k]:t.env[k]};
 node('scripts/media-backup.mjs',{PANDA_PUBLIC_SUPABASE_URL:t.url,...Object.assign({},...BACKUP.map(pick)),...pick('PANDA_R2_JURISDICTION'),...pick('PANDA_R2_KEEP_REMOVED_DAYS')},
  `Copying the ${t.target} Storage buckets to R2 bucket ${String(t.env.PANDA_R2_BUCKET).trim()}`);
}
// The live media test (tests/live-media-dev.mjs) against the dev project and the deployed dev portal. It
// creates throwaway accounts and removes them again. Never on production.
async function liveTest(t,script='tests/live-media-dev.mjs',what='media'){
 if(t.target!=='dev')stop('The live test runs only on dev. Nothing was done.');
 const key=String(t.env.PANDA_SERVER_SECRET_KEY||t.env.PANDA_SERVER_SERVICE_ROLE_KEY||'').trim();
 if(!key)stop(`${t.file}: the live test needs PANDA_SERVER_SECRET_KEY (or PANDA_SERVER_SERVICE_ROLE_KEY) to create its throwaway accounts.`);
 if(!t.portal)stop(`${t.file}: PANDA_PORTAL_URL is empty.`);
 link(t);
 run(process.execPath,[path.join(root,script)],{env:childEnv({PANDA_LIVE_REF:t.ref,PANDA_LIVE_URL:t.url,PANDA_LIVE_PUBLIC_KEY:t.key,PANDA_LIVE_SECRET_KEY:key,PANDA_LIVE_PORTAL:t.portal,PANDA_LIVE_SUPABASE_CLI:SUPABASE,...Object.fromEntries(['PANDA_LIVE_SHOTS','PANDA_LIVE_OLD'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))}),label:`Live ${what} test on ${t.target} (${t.ref}) and ${t.portal}`});
}

// The live test of the health log (tests/live-health-dev.mjs), the same way.
const liveHealth=t=>liveTest(t,'tests/live-health-dev.mjs','health log');
// And of the Today card (tests/live-today-dev.mjs).
const liveToday=t=>liveTest(t,'tests/live-today-dev.mjs','Today card');
// And of the reminders (tests/live-reminders-dev.mjs).
const liveReminders=t=>liveTest(t,'tests/live-reminders-dev.mjs','reminders');
// And of the coach's overview and the client pages (tests/live-overview-dev.mjs).
const liveOverview=t=>liveTest(t,'tests/live-overview-dev.mjs','coach overview');
// And of the client's five tabs (tests/live-simple-dev.mjs).
const liveSimple=t=>liveTest(t,'tests/live-simple-dev.mjs','five tabs');
// And of the coach's side (tests/live-coach-dev.mjs).
const liveCoach=t=>liveTest(t,'tests/live-coach-dev.mjs','coach side');
// And of the weekly check-in and the client's time zone (tests/live-checkin-dev.mjs).
const liveCheckin=t=>liveTest(t,'tests/live-checkin-dev.mjs','check-in');
// And of clients without a plan, and a plan that several clients use (tests/live-plans-dev.mjs).
const livePlans=t=>liveTest(t,'tests/live-plans-dev.mjs','plans');
// And of plans made on the client's page (tests/live-client-plans-dev.mjs).
const liveClientPlans=t=>liveTest(t,'tests/live-client-plans-dev.mjs','client plans');

// Promo demo data and screen capture (scripts/demo/). Dev only: production is refused here and again in
// scripts/demo/guard.mjs. Uses the dev secret key from .env.local, passed to the script only.
const PROD_REF='lvqgcwqpgjmmbmlzpppa';
function demoAction(script,label){
 return async t=>{
  if(t.target!=='dev'||t.ref===PROD_REF)stop(`${label} runs only on dev, never on production. Nothing was done.`);
  const key=String(t.env.PANDA_SERVER_SECRET_KEY||t.env.PANDA_SERVER_SERVICE_ROLE_KEY||'').trim();
  if(!key)stop(`${t.file}: ${label} needs PANDA_SERVER_SECRET_KEY (or PANDA_SERVER_SERVICE_ROLE_KEY).`);
  node(script,{PANDA_DEMO_REF:t.ref,PANDA_DEMO_URL:t.url,PANDA_DEMO_PUBLIC_KEY:t.key,PANDA_DEMO_SECRET_KEY:key,PANDA_DEMO_PORTAL:t.portal},`${label} on ${t.target} (${t.ref})`);
 };
}
const demoSeed=demoAction('scripts/demo/seed.mjs','Seeding the promo demo data'),demoClear=demoAction('scripts/demo/clear.mjs','Removing the promo demo data');
const demoCapture=demoAction('scripts/demo/capture.mjs','Capturing the promo screenshots and recordings'),packagesMatchProd=demoAction('scripts/demo/packages.mjs','Matching the dev packages to production');

// --- Entry point --------------------------------------------------------------------------------------
async function main(){
 const [action,target,...extra]=process.argv.slice(2);
 if(extra.length)stop(`Unexpected arguments: ${extra.join(' ')}. The environment comes from the script name (for example npm run deploy:dev).`);
 if(!ACTIONS[action])stop(`Unknown action "${action||''}". Use one of: ${Object.keys(ACTIONS).join(', ')}.`);
 const script=ACTIONS[action];
 if(!target)stop(`Choose an environment: npm run ${script}:dev or npm run ${script}:prod.`);
 if(!FILES[target])stop(`Unknown environment "${target}". Use dev or prod.`);
 const t=load(target);
 say(`${target.toUpperCase()} · ${action} · Supabase ${t.ref} · Pages ${t.pages}${t.account?' · Cloudflare account '+t.account:''} · settings from ${t.file}`);
 if(['deploy','preview'].includes(action)&&['PANDA_SERVER_SECRET_KEY','PANDA_SERVER_SERVICE_ROLE_KEY','PANDA_BOOTSTRAP_PASSWORD'].some(k=>String(t.env[k]||'').trim()))
  say(`Warning: ${t.file} still holds the secret key or the coach's first password. Remove them once the coach exists; deploys do not need them.`);
 const actions={'db-push':dbPush,deploy,preview,configure,'bootstrap-coach':bootstrapCoach,'coach-reset':coachReset,'media-schedule':mediaSchedule,'push-keys':pushKeys,'push-schedule':pushSchedule,'health-on':t=>healthSwitch(t,true),'health-off':t=>healthSwitch(t,false),'renewals-on':t=>accessSwitch(t,'renewals',true),'renewals-off':t=>accessSwitch(t,'renewals',false),'refunds-on':t=>accessSwitch(t,'refunds',true),'refunds-off':t=>accessSwitch(t,'refunds',false),'credit-on':t=>accessSwitch(t,'credit',true),'credit-off':t=>accessSwitch(t,'credit',false),'expiry-on':t=>accessSwitch(t,'expiry',true),'expiry-off':t=>accessSwitch(t,'expiry',false),'startrule-on':t=>accessSwitch(t,'startrule',true),'startrule-off':t=>accessSwitch(t,'startrule',false),'media-backup':mediaBackup,'live-test':liveTest,'live-health':liveHealth,'live-today':liveToday,'live-reminders':liveReminders,'live-overview':liveOverview,'live-simple':liveSimple,'live-coach':liveCoach,'live-checkin':liveCheckin,'live-plans':livePlans,'live-client-plans':liveClientPlans,'demo-seed':demoSeed,'demo-clear':demoClear,'demo-capture':demoCapture,'packages-match-prod':packagesMatchProd};
 await actions[action](t);
}
main().catch(err=>{
 if(err instanceof Stop){console.error('[target] STOPPED: '+err.message);process.exit(1);}
 console.error(err);process.exit(1);
});
