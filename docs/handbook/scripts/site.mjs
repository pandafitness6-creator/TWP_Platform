// The website on this computer, for the handbook's pictures. Nothing in the website's folder changes and its own
// database is not used: the site gets an empty SQLite database and its own storage folder, both in the temp folder.
//   node docs/handbook/scripts/run.mjs site.mjs            start it (stops with Ctrl+C); --fresh starts from an empty site
// - Emails go to a mail catcher inside this script (a file per email); none leaves this computer.
// - Stripe is in test mode: the script stops for any other key. Payments are passed on to the site by polling.
// - It talks to the dev portal only; lib.mjs checks the address.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {parseEnv} from 'node:util';
import {fileURLToPath} from 'node:url';
import {devSettings} from '../../../scripts/demo/guard.mjs';
import {WEBSITE,HERE} from './lib.mjs';

export const PORT=8123,MAIL_PORT=8125,URL_=`http://127.0.0.1:${PORT}`,ADMIN='admin',DIR=path.join(os.tmpdir(),'twp-handbook-site'),MAILS=path.join(DIR,'mails');
export const ADMIN_LOGIN={name:'Coach Panda',email:'coach@example.com',password:'Handbook-demo-2027!'};
// Laravel reads its storage folder from $_ENV, which PHP leaves empty unless it is asked to fill it.
const PHP=['-d','variables_order=EGPCS'];
const slash=p=>p.replaceAll('\\','/');
function own(){return parseEnv(fs.readFileSync(path.join(WEBSITE,'.env'),'utf8'));}
export function siteEnv(){
 const e=own(),t=devSettings();
 for(const k of ['STRIPE_KEY','STRIPE_SECRET'])if(!/^[ps]k_test_/.test(e[k]||''))throw Error('Stripe is not in test mode. Nothing was started.');
 if(new URL(e.PANDA_SIGNUP_URL).host!==t.ref+'.supabase.co')throw Error('The website is not connected to the dev portal. Nothing was started.');
 const hook=path.join(DIR,'hook');if(!fs.existsSync(hook)){fs.mkdirSync(DIR,{recursive:true});fs.writeFileSync(hook,'whsec_'+crypto.randomBytes(24).toString('hex'));}
 const clean=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(PANDA_|STRIPE|DB_|MAIL_|COACH_|NOREPLY_|CONTACT_)/i.test(k)));
 return {...clean,APP_ENV:'local',APP_DEBUG:'false',APP_URL:URL_,DB_CONNECTION:'sqlite',DB_DATABASE:slash(path.join(DIR,'site.sqlite')),LARAVEL_STORAGE_PATH:slash(path.join(DIR,'storage')),
  SESSION_DRIVER:'file',CACHE_STORE:'file',QUEUE_CONNECTION:'database',ADMIN_PATH:ADMIN,ADMIN_2FA_REQUIRED:'true',ADMIN_TIMEZONE:'Asia/Dubai',LOG_CHANNEL:'single',
  MAIL_MAILER:'smtp',MAIL_SCHEME:'smtp',MAIL_HOST:'127.0.0.1',MAIL_PORT:String(MAIL_PORT),MAIL_USERNAME:'',MAIL_PASSWORD:'',MAIL_FROM_ADDRESS:'hello@example.com',MAIL_FROM_NAME:'Train With Panda',
  COACH_EMAIL:'coach@example.com',NOREPLY_EMAIL:'hello@example.com',CONTACT_EMAIL:'hello@example.com',COACH_PASSWORD:'',NOREPLY_PASSWORD:'',CONTACT_PASSWORD:'',
  PORTAL_INTEGRATION_ENABLED:'true',STRIPE_WEBHOOK_SECRET:fs.readFileSync(hook,'utf8'),PHP_CLI_SERVER_WORKERS:'6'};
}
export function artisan(args,{input}={}){const r=spawnSync('php',[...PHP,'artisan',...args],{cwd:WEBSITE,env:siteEnv(),encoding:'utf8',input});if(r.status!==0)throw Error('artisan '+args[0]+': '+(r.stdout+r.stderr).trim().slice(-700));return r.stdout.trim();}
export function php(file,args=[]){const r=spawnSync('php',[...PHP,path.join(HERE,file),WEBSITE,...args],{cwd:WEBSITE,env:siteEnv(),encoding:'utf8'});if(r.status!==0)throw Error(file+': '+(r.stdout+r.stderr).trim().slice(-900));return r.stdout.trim();}

function prepare(){
 for(const d of ['storage/app/public','storage/app/private','storage/framework/cache/data','storage/framework/sessions','storage/framework/views','storage/logs','mails'])fs.mkdirSync(path.join(DIR,d),{recursive:true});
 const db=path.join(DIR,'site.sqlite');if(!fs.existsSync(db))fs.writeFileSync(db,'');
 artisan(['migrate','--force','--seed']);
}
// One file per email: {to, subject, html}. Reads quoted-printable and base64 bodies.
function mailCatcher(){
 let n=0;const decode=(b,enc)=>/base64/i.test(enc)?Buffer.from(b.replace(/\s/g,''),'base64').toString('utf8'):/quoted/i.test(enc)?Buffer.from(b.replace(/=\r?\n/g,'').replace(/=([0-9A-F]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16))),'latin1').toString('utf8'):Buffer.from(b,'latin1').toString('utf8');
 const word=s=>s.replace(/\r?\n\s+/g,' ').replace(/\?=\s+=\?/g,'?==?').replace(/=\?utf-8\?([QB])\?(.*?)\?=/gi,(_,k,v)=>k.toUpperCase()==='B'?Buffer.from(v,'base64').toString('utf8'):Buffer.from(v.replace(/_/g,' ').replace(/=([0-9A-F]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16))),'latin1').toString('utf8'));
 const save=raw=>{const cut=raw.indexOf('\r\n\r\n'),head=raw.slice(0,cut),get=k=>word((head.match(new RegExp('^'+k+':((?:.*)(?:\\r\\n[ \\t].*)*)','im'))||[])[1]||'').trim();let html='',text='';const inline={};
  const part=(h,b)=>{const type=(h.match(/content-type:\s*([^;\r\n]+)/i)||[])[1]||'text/plain',bound=(h.match(/boundary="?([^"\r\n;]+)/i)||[])[1];if(bound){for(const p of b.split('--'+bound).slice(1,-1)){const c=p.indexOf('\r\n\r\n');part(p.slice(0,c),p.slice(c+4));}return;}const cid=(h.match(/content-id:\s*<([^>]+)>/i)||[])[1];if(cid){inline[cid]='data:'+type+';base64,'+b.replace(/\s/g,'');return;}const v=decode(b,(h.match(/content-transfer-encoding:\s*(\S+)/i)||[])[1]||'');if(/html/i.test(type))html=v;else if(/plain/i.test(type))text=v;};
  part(head,raw.slice(cut+4));for(const [k,v] of Object.entries(inline))html=html.replaceAll('cid:'+k,v);const m={to:get('To'),subject:get('Subject'),html,text,at:new Date().toISOString()};fs.writeFileSync(path.join(MAILS,String(Date.now())+'-'+String(++n).padStart(3,'0')+'.json'),JSON.stringify(m));console.log('[mail] '+m.to+' | '+m.subject);};
 return net.createServer(s=>{let buf='',data=false;s.setEncoding('latin1');s.on('error',()=>{});s.write('220 catcher\r\n');s.on('data',d=>{buf+=d;for(;;){if(data){const i=buf.indexOf('\r\n.\r\n');if(i<0)return;save(buf.slice(0,i).replace(/^\.\./gm,'.'));buf=buf.slice(i+5);data=false;s.write('250 ok\r\n');continue;}const i=buf.indexOf('\r\n');if(i<0)return;const l=buf.slice(0,i);buf=buf.slice(i+2);if(/^DATA/i.test(l)){data=true;s.write('354 go\r\n');}else if(/^QUIT/i.test(l)){s.end('221 bye\r\n');return;}else s.write('250 ok\r\n');}});}).listen(MAIL_PORT,'127.0.0.1');
}
// Stripe cannot reach this computer, so its test events are fetched and handed to the site, signed as Stripe signs them.
async function stripeEvents(stopped){
 const env=siteEnv(),key=own().STRIPE_SECRET,done=new Set();let since=Math.floor(Date.now()/1000)-5;
 while(!stopped()){try{const r=await fetch('https://api.stripe.com/v1/events?limit=30&created[gte]='+since,{headers:{Authorization:'Bearer '+key}}),list=(await r.json()).data||[];
  for(const e of list.reverse())if(!done.has(e.id)){const body=JSON.stringify(e),ts=Math.floor(Date.now()/1000),sig=crypto.createHmac('sha256',env.STRIPE_WEBHOOK_SECRET).update(ts+'.'+body).digest('hex');const w=await fetch(URL_+'/payments/webhook',{method:'POST',headers:{'Content-Type':'application/json','Stripe-Signature':`t=${ts},v1=${sig}`},body});done.add(e.id);console.log('[stripe] '+e.type+' -> '+w.status);}
 }catch(e){console.log('[stripe] '+e.message);}await new Promise(r=>setTimeout(r,2500));}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 if(process.argv.includes('--fresh')&&fs.existsSync(DIR))fs.rmSync(DIR,{recursive:true,force:true});
 siteEnv();prepare();mailCatcher();
 const env=siteEnv();let off=false;const kids=[];
 const run=(args,again)=>{const p=spawn('php',[...PHP,...args],{cwd:WEBSITE,env,stdio:'ignore'});kids.push(p);p.on('exit',()=>{if(!off&&again)setTimeout(()=>run(args,again),500);});};
 run(['-S',`127.0.0.1:${PORT}`,'-t',path.join(WEBSITE,'public'),path.join(HERE,'site-router.php')],true);
 run(['artisan','queue:work','--sleep=1','--tries=3','--max-time=600'],true);
 const end=()=>{off=true;for(const k of kids)k.kill();process.exit(0);};process.on('SIGINT',end);process.on('SIGTERM',end);
 console.log('Website on '+URL_+' (process '+process.pid+').');
 stripeEvents(()=>off);
}
