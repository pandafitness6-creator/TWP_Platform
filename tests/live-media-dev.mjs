// Live media test on the DEV project and the deployed dev portal: two throwaway clients and a temporary coach.
//   npm run test:live:dev        (through scripts/target.mjs, which refuses any other environment)
//
// What it does, end to end, against the real Supabase Storage, database, Edge Functions and portal:
//   1. Creates a temporary coach (live-<run>-coach) and, through the portal's own account function, two clients
//      (live-<run>-a and live-<run>-b), who then set their own passwords. All live in memory only.
//   2. Client A signs in to the deployed portal in headless Edge or Chrome and adds a 4000 x 3000 phone photo
//      carrying GPS and a rotation tag through the real "Add progress photograph" form.
//   3. Checks the stored files: JPEG, no EXIF/GPS/XMP, 1600 px and 400 px, under 1 MiB, the right way up; the
//      record holds only the path and "client"; the portal showed the thumbnail through a 5-minute link.
//   4. Checks the bucket limits (over 1 MiB, not JPEG/WebP, overwrite) and that client B cannot sign, download,
//      list, delete, upload into or save a record for client A's photos.
//   5. The coach adds a photo into A's folder (recorded as "coach" whatever the browser sends) and a coach-media
//      image, which A opens through a 1-hour link. Client and coach delete photos the way the portal does.
//   6. A removed coach image is deleted by the scheduled sweep: the test runs the cron job's own command.
//   7. "Delete client and all data" on client B: wrong name refused, then the account, records and files go,
//      the invoice is kept read-only with the name and email, the activity log has one entry, website orders
//      are untouched.
//   8. Always, even after a failure: deletes every live-<run> account and file it made, and checks none is left.
// It prints PASS/FAIL lines and counts only: never a key, password, token or link.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';

const env=process.env;
const REF=env.PANDA_LIVE_REF||'',URL_=String(env.PANDA_LIVE_URL||'').replace(/\/$/,''),PUBLIC=env.PANDA_LIVE_PUBLIC_KEY||'',SECRET=env.PANDA_LIVE_SECRET_KEY||'',PORTAL=String(env.PANDA_LIVE_PORTAL||'').replace(/\/$/,''),CLI=env.PANDA_LIVE_SUPABASE_CLI||'';
if(!REF||!URL_||!PUBLIC||!SECRET||!PORTAL||!CLI){console.error('Run this through npm run test:live:dev.');process.exit(1);}
if(new URL(URL_).host!==REF+'.supabase.co'){console.error('The Supabase URL does not belong to '+REF+'. Nothing was done.');process.exit(1);}
const candidates=[env.PANDA_BROWSER,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/microsoft-edge'].filter(Boolean);
const browser=candidates.find(p=>fs.existsSync(p));
if(!browser){console.error('No Edge or Chrome found (set PANDA_BROWSER). Nothing was done.');process.exit(1);}

const P='progress-photos',C='coach-media';
const RUN=crypto.randomBytes(3).toString('hex');
const NAMES={coach:`live-${RUN}-coach`,a:`live-${RUN}-a`,b:`live-${RUN}-b`};
const LEFTOVER=/^live-[0-9a-f]{6}-(coach|a|b)$/;
const password=()=>crypto.randomBytes(18).toString('base64url');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const thumb=name=>name.replace(/\.(jpg|webp)$/,'.thumb.$1');
const today=new Date().toISOString().slice(0,10),later=new Date(Date.now()+90*864e5).toISOString().slice(0,10);
class Failed extends Error{}
const need=(ok,message)=>{if(!ok)throw new Failed(message);};

// --- HTTP ---------------------------------------------------------------------------------------------------
// The secret key (sb_secret_...) goes in apikey only; a legacy service-role JWT also as the bearer.
const serviceHeaders=()=>({apikey:SECRET,...(SECRET.startsWith('sb_')?{}:{Authorization:'Bearer '+SECRET})});
async function http(method,pathname,{headers={},json,body,raw=false}={}){
 const res=await fetch(URL_+pathname,{method,headers:{...headers,...(json!==undefined?{'Content-Type':'application/json'}:{})},...(json!==undefined?{body:JSON.stringify(json)}:body!==undefined?{body}:{})});
 const buf=Buffer.from(await res.arrayBuffer());let data=null;
 if(!raw){try{data=buf.length?JSON.parse(buf.toString('utf8')):null;}catch{data=buf.toString('utf8').slice(0,200);}}
 return {status:res.status,ok:res.ok,data,bytes:buf,type:res.headers.get('content-type')||'',code:String((data&&data.statusCode)||res.status)};
}
const admin=(method,pathname,opts={})=>http(method,pathname,{...opts,headers:{...serviceHeaders(),...(opts.headers||{})}});
const as=(user,method,pathname,opts={})=>http(method,pathname,{...opts,headers:{apikey:PUBLIC,Authorization:'Bearer '+user.token,...(opts.headers||{})}});
const must=async(promise,what)=>{const r=await promise;need(r.ok,`${what}: HTTP ${r.status} ${typeof r.data==='object'?(r.data?.message||r.data?.msg||r.data?.error||''):''}`.trim());return r.data;};
const message=r=>String((r.data&&(r.data.message||r.data.msg||r.data.error))||'');

async function signIn(username,pw){
 const r=await http('POST','/auth/v1/token?grant_type=password',{headers:{apikey:PUBLIC},json:{email:username+'@accounts.panda.invalid',password:pw}});
 need(r.ok&&r.data?.access_token,`${username} could not sign in (HTTP ${r.status})`);return r.data.access_token;
}
const rpc=(user,fn,args)=>as(user,'POST','/rest/v1/rpc/'+fn,{json:args});
const save=(user,changes,label='Live test')=>rpc(user,'panda_save',{changes,label});
const record=async(kind,id)=>(await must(admin('GET',`/rest/v1/panda_records?kind=eq.${kind}&id=eq.${encodeURIComponent(id)}&select=id,owner_id,revision,data`),'read record'))[0]||null;
const upload=(user,bucket,name,bytes,type='image/jpeg')=>as(user,'POST',`/storage/v1/object/${bucket}/${name}`,{headers:{'Content-Type':type,'x-upsert':'false'},body:bytes});
// Whether a file is stored, from Storage's own list (a plain download can be answered from the CDN cache for up
// to a minute after a delete).
const exists=async(bucket,name)=>{const at=name.lastIndexOf('/'),r=await admin('POST',`/storage/v1/object/list/${bucket}`,{json:{prefix:name.slice(0,at),search:name.slice(at+1),limit:100,offset:0}});need(r.ok&&Array.isArray(r.data),'list '+bucket+': HTTP '+r.status);return r.data.some(o=>o.id&&o.name===name.slice(at+1));};
const download=async(bucket,name)=>{const r=await admin('GET',`/storage/v1/object/${bucket}/${name}`,{raw:true});need(r.ok,`download ${bucket} file: HTTP ${r.status}`);return r.bytes;};
const listAll=async(bucket,prefix)=>{const r=await admin('POST',`/storage/v1/object/list/${bucket}`,{json:{prefix,limit:1000,offset:0}});return r.ok&&Array.isArray(r.data)?r.data.filter(o=>o.id):[];};
const removeFiles=(user,bucket,names)=>(user?as(user,'DELETE',`/storage/v1/object/${bucket}`,{json:{prefixes:names}}):admin('DELETE',`/storage/v1/object/${bucket}`,{json:{prefixes:names}}));
const tokenTtl=url=>{const t=new URL(url,URL_).searchParams.get('token')||'';const p=JSON.parse(Buffer.from(t.split('.')[1]||'','base64url').toString('utf8')||'{}');return p.exp-p.iat;};

// --- SQL on dev, through the Supabase CLI (linked by scripts/target.mjs) ---------------------------------------
function sql(query){
 const r=spawnSync(process.execPath,[CLI,'db','query','--linked','--project-ref',REF,query],{encoding:'utf8',timeout:120000});
 const out=String(r.stdout||'');const at=out.indexOf('{');
 if(r.status!==0||at<0)throw new Failed('SQL on dev failed: '+String(r.stderr||out).split('\n').filter(l=>l.trim()&&!/new version|recommend/i.test(l)).slice(-2).join(' ').slice(0,300));
 return JSON.parse(out.slice(at)).rows||[];
}

// --- JPEG inspection ------------------------------------------------------------------------------------------
function jpeg(bytes){
 const b=Buffer.from(bytes),out={jpeg:b[0]===0xFF&&b[1]===0xD8,app1:false,width:0,height:0,bytes:b.length};
 let i=2;
 while(out.jpeg&&i+4<=b.length&&b[i]===0xFF){
  const m=b[i+1];if(m===0xDA||m===0xD9)break;
  if(m===0xD8||(m>=0xD0&&m<=0xD7)||m===0x01){i+=2;continue;}
  const len=b.readUInt16BE(i+2);
  if(m===0xE1)out.app1=true;
  if([0xC0,0xC1,0xC2].includes(m)){out.height=b.readUInt16BE(i+5);out.width=b.readUInt16BE(i+7);}
  i+=2+len;
 }
 const header=b.subarray(0,i).toString('latin1');out.metadataText=/Exif\0|GPS|xmpmeta|25,12N/.test(header);
 return out;
}

// --- The browser (DevTools protocol) -------------------------------------------------------------------------
// The phone photo is made inside the page: 4000 x 3000, left half red, right half blue, EXIF with a rotation
// tag (6 = rotate 90° clockwise) and GPS, plus an XMP block with a location.
const PHOTO_SCRIPT=String.raw`
function exifBlock(){
 const b=[],u16=v=>b.push(v&255,v>>8&255),u32=v=>b.push(v&255,v>>8&255,v>>16&255,v>>>24&255);
 b.push(...'Exif'.split('').map(c=>c.charCodeAt(0)),0,0);
 b.push(0x49,0x49);u16(42);u32(8);
 u16(2);u16(0x0112);u16(3);u32(1);u16(6);u16(0);u16(0x8825);u16(4);u32(1);u32(38);u32(0);
 u16(4);
 u16(1);u16(2);u32(2);b.push(78,0,0,0);
 u16(2);u16(5);u32(3);u32(92);
 u16(3);u16(2);u32(2);b.push(69,0,0,0);
 u16(4);u16(5);u32(3);u32(116);
 u32(0);
 for(const v of [25,1,12,1,0,1,55,1,16,1,0,1])u32(v);
 return new Uint8Array(b);
}
function segment(marker,payload){const len=payload.length+2;return new Uint8Array([0xFF,marker,len>>8,len&255,...payload]);}
async function livePhoto(){
 const c=document.createElement('canvas');c.width=4000;c.height=3000;const x=c.getContext('2d');
 x.fillStyle='#d00000';x.fillRect(0,0,2000,3000);x.fillStyle='#0000d0';x.fillRect(2000,0,2000,3000);
 // Noise, so the photo is as large as a real one (several MB) and compresses like one.
 const img=x.getImageData(0,0,4000,3000),d=img.data;for(let i=0;i<d.length;i+=4){const n=(Math.random()*90)|0;d[i]=Math.min(255,d[i]+n);d[i+1]=n;d[i+2]=Math.min(255,d[i+2]+n);}x.putImageData(img,0,0);
 const jpeg=new Uint8Array(await (await new Promise(r=>c.toBlob(r,'image/jpeg',.95))).arrayBuffer());
 const xmp=new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="25,12N"/></rdf:RDF></x:xmpmeta>');
 const parts=[jpeg.subarray(0,2),segment(0xE1,exifBlock()),segment(0xE1,xmp),jpeg.subarray(2)];
 const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let o=0;for(const p of parts){out.set(p,o);o+=p.length;}return out;
}`;
async function openBrowser(dir){
 const profile=path.join(dir,'profile');
 const child=spawn(browser,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--window-size=1280,1800','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
 let port=null;for(let i=0;i<150&&!port;i++){await wait(200);try{port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0].trim();}catch{}}
 if(!port){child.kill();throw new Failed('the browser did not open its DevTools port');}
 let target=null;for(let i=0;i<50&&!target;i++){try{target=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page');}catch{}if(!target)await wait(200);}
 if(!target){child.kill();throw new Failed('the browser opened no page');}
 const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Failed('DevTools connection failed'));});
 let seq=0;const pending=new Map();
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}};
 const send=(method,params={})=>new Promise(res=>{const id=++seq;pending.set(id,res);ws.send(JSON.stringify({id,method,params}));});
 // Runs an async function body in the page; until(test,label,ms) waits for a condition.
 async function run(body,ms=90000){
  const expression=`(async()=>{const until=async(f,label,t=60000)=>{const end=Date.now()+t;for(;;){const v=f();if(v)return v;if(Date.now()>end)throw Error('timed out waiting for '+label+' at '+location.hash+'; page: '+((document.querySelector('[role=alert],.form-error,.error')||document.body||{}).innerText||'').replace(/\s+/g,' ').trim().slice(0,240));await new Promise(r=>setTimeout(r,100));}};${body}})()`;
  const reply=await Promise.race([send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true}),wait(ms).then(()=>({error:{message:'the page step did not finish in time'}}))]);
  if(reply.error)throw new Failed(reply.error.message);
  if(reply.result?.exceptionDetails)throw new Failed(String(reply.result.exceptionDetails.exception?.description||reply.result.exceptionDetails.text).split('\n')[0].slice(0,300));
  return reply.result.result.value;
 }
 const close=async()=>{try{ws.close();}catch{}child.kill();await wait(500);};
 return {send,run,close};
}

// --- The test -------------------------------------------------------------------------------------------------
let failed=0,passed=0;
const pass=label=>{passed++;console.log('PASS '+label);};
const users={};        // name -> {id, username, pw, token}
const coachFiles=[];   // coach-media paths this run created
const RECORDS=[['recipe_images',`recipe-image:live${RUN}`],['invoices',`invoice_live${RUN}`]];   // records this run may leave without an owner
const LEFTOVER_RECORD=/^(recipe-image:live|invoice_live)[0-9a-f]{6}$/;

async function createCoach(){
 const pw=password();
 const created=await must(admin('POST','/auth/v1/admin/users',{json:{email:NAMES.coach+'@accounts.panda.invalid',password:pw,email_confirm:true}}),'create the temporary coach');
 const id=created.id||created.user?.id;users.coach={id,username:NAMES.coach,pw};
 await must(admin('POST','/rest/v1/panda_accounts',{headers:{Prefer:'return=minimal'},json:{user_id:id,username:NAMES.coach,role:'coach',active:true,must_change_password:false}}),'register the temporary coach');
 users.coach.token=await signIn(NAMES.coach,pw);
}
async function createClient(key,label){
 const first=password(),pw=password(),username=NAMES[key];
 const profile={name:`Live ${label} ${RUN}`,email:'',location:'',goal:'Strength',occupation:'',activity_level:'',preferences:'',allergies:'',limitations:'',sex:'Not specified',age:30,height:170,weight:70,goal_weight:70,package_id:'coaching',program_id:'plan_strength',nutrition_id:'nutrition_balanced',status:'active',start_date:today,end_date:later,checkin_day:'Sunday',training_days:3,steps_target:8000,sleep_target:8,cardio_minutes:0,cardio_days:0};
 const r=await must(as(users.coach,'POST','/functions/v1/panda-accounts',{json:{action:'create_client',profile,username,password:first}}),`create client ${label}`);
 users[key]={id:r.user_id,username,pw,name:profile.name};
 const token=await signIn(username,first);
 const changed=await must(as({token},'POST','/functions/v1/panda-accounts',{json:{action:'change_password',current_password:first,password:pw}}),`client ${label} sets a password`);
 users[key].token=changed.session?.access_token||await signIn(username,pw);
 // The coach completes the client's set-up (active, onboarding done), as the coach's client page does.
 const row=await record('clients',r.user_id);need(row,'the client profile was not created');
 const done=await save(users.coach,[{kind:'clients',id:r.user_id,data:{...row.data,status:'active',onboarding:{profile:true,guidelines:true,plans:true}},revision:row.revision}]);
 need(done.ok,`the coach could not complete client ${label}'s set-up: ${message(done)}`);
}
async function addPhotoByApi(user,owner,bytes){
 const name=`${owner}/${crypto.randomUUID()}.jpg`;
 for(const n of [thumb(name),name]){const r=await upload(user,P,n,bytes);need(r.ok,`upload a progress photo: HTTP ${r.status} ${message(r)}`);}
 const photo={id:'photo_'+crypto.randomUUID().slice(0,8),client_id:owner,date:today,pose:'Front',path:name};
 return {photo,name};
}

// Removes leftovers of an earlier run that stopped before its clean-up (names live-xxxxxx-coach|a|b only).
async function sweepLeftovers(){
 const rows=await must(admin('GET','/rest/v1/panda_accounts?username=like.live-*&select=user_id,username'),'look for leftovers');
 const old=rows.filter(r=>LEFTOVER.test(r.username));
 for(const r of old){
  for(const o of await listAll(P,r.user_id+'/'))await removeFiles(null,P,[r.user_id+'/'+o.name]);
  await admin('DELETE','/auth/v1/admin/users/'+r.user_id);
 }
 let records=0;
 for(const kind of ['recipe_images','invoices'])for(const r of await must(admin('GET',`/rest/v1/panda_records?kind=eq.${kind}&id=like.${kind==='invoices'?'invoice_live':'recipe-image:live'}*&select=id`),'look for leftover records'))
  if(LEFTOVER_RECORD.test(r.id)){await must(admin('DELETE',`/rest/v1/panda_records?kind=eq.${kind}&id=eq.${encodeURIComponent(r.id)}`),'remove a leftover record');records++;}
 return old.length+records;
}

async function cleanup(){
 console.log('\nClean-up');
 const ids=Object.values(users).map(u=>u.id).filter(Boolean);
 let files=0;
 for(const id of ids){const names=(await listAll(P,id+'/')).map(o=>id+'/'+o.name);if(names.length){await removeFiles(null,P,names);files+=names.length;}}
 const coach=coachFiles.filter(Boolean).flatMap(n=>[n,thumb(n)]),present=[];for(const n of coach)if(await exists(C,n))present.push(n);
 if(present.length){await removeFiles(null,C,present);files+=present.length;}
 for(const [kind,id] of RECORDS)await admin('DELETE',`/rest/v1/panda_records?kind=eq.${kind}&id=eq.${encodeURIComponent(id)}`);
 for(const id of ids){const r=await admin('DELETE','/auth/v1/admin/users/'+id);if(!r.ok&&r.status!==404)console.log('  could not delete a live account: HTTP '+r.status);}
 const accounts=(await must(admin('GET',`/rest/v1/panda_accounts?username=like.live-${RUN}-*&select=user_id`),'check accounts')).length;
 const authLeft=(await Promise.all(ids.map(id=>admin('GET','/auth/v1/admin/users/'+id)))).filter(r=>r.ok).length;
 let objects=0;for(const id of ids)objects+=(await listAll(P,id+'/')).length;
 for(const n of coach)if(await exists(C,n))objects++;
 let records=ids.length?(await must(admin('GET',`/rest/v1/panda_records?owner_id=in.(${ids.join(',')})&select=id`),'check records')).length:0;
 for(const [kind,id] of RECORDS)records+=(await must(admin('GET',`/rest/v1/panda_records?kind=eq.${kind}&id=eq.${encodeURIComponent(id)}&select=id`),'check records')).length;
 console.log(`  removed ${ids.length} live account(s) and ${files} file(s)`);
 const clean=!accounts&&!authLeft&&!objects&&!records;
 if(clean)pass('Clean-up: no live account, sign-in, record or file of this run is left on dev');
 else{failed++;console.log(`FAIL Clean-up left ${accounts} account(s), ${authLeft} sign-in(s), ${records} record(s), ${objects} file(s)`);}
}

async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'panda-live-'));
 let b=null;
 console.log(`Live media test on dev (${REF}) and ${PORTAL} · run ${RUN} · browser ${path.basename(browser)}\n`);
 try{
  const left=await sweepLeftovers();if(left)console.log(`Removed ${left} leftover live account(s) or record(s) from an earlier run.\n`);
  const ordersBefore=sql("select count(*)::int n, coalesce(md5(string_agg(t::text,',' order by t::text)),'') h from public.panda_signups t")[0];

  // 1. Accounts.
  await createCoach();await createClient('a','A');await createClient('b','B');
  pass('Accounts: a temporary coach, and clients A and B created through the portal\'s account function; each client set their own password');
  const A=users.a,B=users.b,coach=users.coach;

  // 2. Client A adds a photo in the deployed portal.
  b=await openBrowser(dir);
  await b.send('Page.navigate',{url:PORTAL+'/'});
  await b.run(`// The first-visit language and imagery choice: keep the defaults and continue to sign in.
   const first=await until(()=>document.querySelector('[data-auth-form="login"],[data-experience-continue]'),'the portal to open',180000);
   if(first.matches('[data-experience-continue]'))first.click();
   const f=await until(()=>document.querySelector('[data-auth-form="login"]'),'the sign-in form');
   const set=(n,v)=>{const i=f.querySelector('[name="'+n+'"]');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));};
   set('username',${JSON.stringify(A.username)});set('password',${JSON.stringify(A.pw)});f.requestSubmit();
   await until(()=>!document.querySelector('[data-auth-form]')&&document.querySelector('#main nav,#main h1,main h1'),'the portal after sign-in');
   location.hash='#/progress';await until(()=>document.querySelector('[data-action="photo"]'),'the progress page');return true;`,300000);
  const shown=await b.run(`${PHOTO_SCRIPT}
   const bytes=await livePhoto();
   document.querySelector('[data-action="photo"]').click();
   const form=await until(()=>document.querySelector('#modal[open] [data-form="photo"]'),'the photo form');
   const dt=new DataTransfer();dt.items.add(new File([bytes],'IMG_0001.jpg',{type:'image/jpeg'}));form.querySelector('[name="file"]').files=dt.files;
   form.querySelector('[name="pose"]').value='Front';form.requestSubmit();
   await until(()=>!document.querySelector('#modal[open]'),'the photo to be saved',90000);
   const img=await until(()=>{const i=document.querySelector('[data-photo-id] img[data-panda-media]');if(i)i.scrollIntoView();return i&&i.dataset.mediaState==='shown'&&i.complete&&i.naturalWidth?i:null;},'the photo card image',60000);
   return {id:img.closest('[data-photo-id]').dataset.photoId,src:img.src,width:img.naturalWidth,height:img.naturalHeight,input:bytes.length};`,180000);
  pass(`In the deployed portal, client A added a ${(shown.input/1048576).toFixed(1)} MB 4000 x 3000 phone photo (GPS, XMP, rotation tag) and the card shows it`);

  // 3. The stored files and the record.
  const rec=await record('photos',shown.id);need(rec&&rec.owner_id===A.id,'the photo record was not saved for client A');
  const aPath=rec.data.path;
  need(JSON.stringify(Object.keys(rec.data).sort())===JSON.stringify(['client_id','date','id','path','pose','uploaded_by']),'unexpected record fields: '+Object.keys(rec.data).join(','));
  need(rec.data.uploaded_by==='client'&&aPath.startsWith(A.id+'/')&&/\.jpg$/.test(aPath)&&!JSON.stringify(rec.data).includes('base64'),'the record does not hold just the path and "client"');
  const fullBytes=await download(P,aPath),smallBytes0=await download(P,thumb(aPath)),full=jpeg(fullBytes),small=jpeg(smallBytes0);
  for(const [k,f,w,h] of [['photo',full,1200,1600],['thumbnail',small,300,400]]){
   need(f.jpeg,`the stored ${k} is not JPEG`);need(!f.app1&&!f.metadataText,`the stored ${k} still carries EXIF, GPS or XMP`);
   need(f.width===w&&f.height===h,`the stored ${k} is ${f.width} x ${f.height}, expected ${w} x ${h} (portrait, rotation applied)`);
   need(f.bytes<=1048576,`the stored ${k} is over 1 MiB`);
  }
  // The right way up: the original's left half (red) is now on top, its right half (blue) at the bottom.
  const sides=await b.run(`const out={};for(const [k,b64] of Object.entries(${JSON.stringify({full:fullBytes.toString('base64'),thumb:smallBytes0.toString('base64')})})){
    const bm=await createImageBitmap(new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],{type:'image/jpeg'})),c=document.createElement('canvas');c.width=bm.width;c.height=bm.height;const x=c.getContext('2d');x.drawImage(bm,0,0);
    const at=fy=>{const p=x.getImageData(bm.width>>1,Math.floor(bm.height*fy),1,1).data;return p[0]>p[2]?'red':'blue';};out[k]=at(.1)+'/'+at(.9);}return out;`);
  need(sides.full==='red/blue'&&sides.thumb==='red/blue',`the stored photo is not the right way up (top/bottom: photo ${sides.full}, thumbnail ${sides.thumb})`);
  const meta=await listAll(P,A.id+'/');need(meta.length===2&&meta.every(o=>o.metadata?.mimetype==='image/jpeg'),'client A\'s folder should hold the photo and its thumbnail, both image/jpeg');
  need(new URL(shown.src).pathname.endsWith('/object/sign/'+P+'/'+thumb(aPath))&&tokenTtl(shown.src)===300,'the card did not show the thumbnail through a 5-minute signed link');
  need(shown.width===300&&shown.height===400,'the card image is not the 300 x 400 thumbnail');
  pass(`Stored: photo 1200 x 1600 (${Math.round(full.bytes/1024)} KB) and thumbnail 300 x 400 (${Math.round(small.bytes/1024)} KB), JPEG, no EXIF/GPS/XMP, the right way up (checked by pixel); record holds the path and "client"; the card used the thumbnail through a 5-minute link`);

  // 4a. Bucket limits.
  const smallBytes=smallBytes0;
  const big=await upload(A,P,`${A.id}/${crypto.randomUUID()}.jpg`,Buffer.concat([smallBytes,crypto.randomBytes(1048576)]));
  need(!big.ok&&big.code==='413',`a file over 1 MiB was not refused with 413 (HTTP ${big.status}, ${big.code})`);
  const png=await upload(A,P,`${A.id}/${crypto.randomUUID()}.jpg`,smallBytes,'image/png');
  need(!png.ok&&png.code==='415',`a PNG was not refused with 415 (HTTP ${png.status}, ${png.code})`);
  const again=await upload(A,P,thumb(aPath),Buffer.from([0xFF,0xD8,0xFF,0xD9]));
  need(!again.ok&&(await download(P,thumb(aPath))).length===smallBytes.length,'overwriting a stored photo was not refused');
  need((await listAll(P,A.id+'/')).length===2,'a refused upload left a file behind');
  pass(`Bucket limits: over 1 MiB refused (413), PNG refused (415), overwriting a stored photo refused (${again.code})`);

  // 4b. Client A's own access, client B's none.
  const signA=await as(A,'POST',`/storage/v1/object/sign/${P}/${aPath}`,{json:{expiresIn:300}});
  need(signA.ok&&tokenTtl(signA.data.signedURL)===300,'client A could not sign a 5-minute link for their photo');
  const viaLink=await fetch(URL_+'/storage/v1'+signA.data.signedURL);need(viaLink.ok&&Buffer.from(await viaLink.arrayBuffer()).length===full.bytes,'client A\'s signed link did not return the photo');
  const denied=[];
  if((await as(B,'POST',`/storage/v1/object/sign/${P}/${aPath}`,{json:{expiresIn:300}})).ok)denied.push('sign a link');
  if((await as(B,'POST',`/storage/v1/object/sign/${P}`,{json:{expiresIn:300,paths:[aPath]}})).data?.some?.(x=>x.signedURL))denied.push('sign in a batch');
  if((await as(B,'GET',`/storage/v1/object/authenticated/${P}/${aPath}`,{raw:true})).ok)denied.push('download');
  const bList=await as(B,'POST',`/storage/v1/object/list/${P}`,{json:{prefix:A.id+'/',limit:100,offset:0}});if(bList.ok&&Array.isArray(bList.data)&&bList.data.length)denied.push('list');
  if((await upload(B,P,`${A.id}/${crypto.randomUUID()}.jpg`,smallBytes)).ok)denied.push('upload into A\'s folder');
  await removeFiles(B,P,[aPath,thumb(aPath)]);if(!(await exists(P,aPath))||!(await exists(P,thumb(aPath))))denied.push('delete');
  const forged=await addPhotoByApi(A,A.id,smallBytes);   // a stored file of A's, so only the owner check can refuse B's record
  if((await save(B,[{kind:'photos',id:forged.photo.id,data:forged.photo,revision:0}])).ok)denied.push('save a record for A');
  await removeFiles(A,P,[forged.name,thumb(forged.name)]);
  need(!denied.length,'client B could '+denied.join(', ')+' with client A\'s photos');
  pass('Client A signs a 5-minute link that opens their photo; client B cannot sign (alone or in a batch), download, list, upload into, delete or save a record for client A\'s photos');

  // 5a. The coach adds a photo into A's folder; the server records "coach" whatever is sent.
  const byCoach=await addPhotoByApi(coach,A.id,smallBytes);
  const cs=await save(coach,[{kind:'photos',id:byCoach.photo.id,data:{...byCoach.photo,uploaded_by:'client'},revision:0}]);need(cs.ok,'the coach could not save a photo for client A: '+message(cs));
  need((await record('photos',byCoach.photo.id))?.data?.uploaded_by==='coach','the coach\'s photo was not recorded as "coach"');
  need((await as(coach,'POST',`/storage/v1/object/sign/${P}/${aPath}`,{json:{expiresIn:300}})).ok,'the coach could not open client A\'s photo');
  pass('The coach adds a photo into client A\'s folder; sent as "client", the server records "coach"; the coach opens client A\'s photos');

  // 5b. Coach media: uploaded by the coach, opened by a client through a 1-hour link; a client cannot upload.
  const recipeImage=`recipes/${crypto.randomUUID()}.jpg`;coachFiles.push(recipeImage);
  for(const n of [thumb(recipeImage),recipeImage]){const r=await upload(coach,C,n,smallBytes);need(r.ok,'the coach could not upload coach media: HTTP '+r.status);}
  const rid=`recipe-image:live${RUN}`;
  const ri=await save(coach,[{kind:'recipe_images',id:rid,data:{id:rid,image:recipeImage},revision:0}]);need(ri.ok,'the coach could not save a recipe image: '+message(ri));
  const signC=await as(A,'POST',`/storage/v1/object/sign/${C}/${recipeImage}`,{json:{expiresIn:3600}});need(signC.ok&&tokenTtl(signC.data.signedURL)===3600,'client A could not open coach media through a 1-hour link');
  need(!(await upload(A,C,`recipes/${crypto.randomUUID()}.jpg`,smallBytes)).ok,'a client could upload coach media');
  pass('Coach media: the coach uploads a recipe image; client A opens it through a 1-hour link; a client cannot upload coach media');

  // 5c. Deleting photos as the portal does: remove the record, ask which files are unused, delete them.
  const del=async(user,id,name)=>{
   const row=await record('photos',id);const s=await save(user,[{kind:'photos',id,data:null,revision:row.revision}]);need(s.ok,'remove the photo record: '+message(s));
   const unused=await rpc(user,'panda_media_unused',{p_paths:[name]});need(unused.ok&&unused.data?.includes(name),'panda_media_unused did not return the removed photo');
   await must(removeFiles(user,P,[name,thumb(name)]),'delete the files');
   need(!(await exists(P,name))&&!(await exists(P,thumb(name))),'the photo files are still stored');
  };
  await del(A,shown.id,aPath);await del(coach,byCoach.photo.id,byCoach.name);
  need((await listAll(P,A.id+'/')).length===0,'client A\'s folder is not empty');
  pass('Deleting: client A deletes their photo and the coach deletes the photo they added for A; record and both files are gone');

  // 6. The sweep: a removed recipe image is queued and deleted by the cron job's own command.
  const row=await record('recipe_images',rid);const rm=await save(coach,[{kind:'recipe_images',id:rid,data:null,revision:row.revision}]);need(rm.ok,'remove the recipe image: '+message(rm));
  const queued=sql(`select count(*)::int n from panda_private.media_trash where bucket='${C}' and name in ('${recipeImage}','${thumb(recipeImage)}')`)[0].n;
  const job=sql("select command from cron.job where jobname='panda-media-sweep-queue' and active")[0];need(job,'the scheduled sweep job is missing or inactive');
  const request=sql(job.command)[0];const requestId=Object.values(request)[0];
  let reply=null;for(let i=0;i<60&&!reply;i++){await wait(2000);reply=sql(`select status_code, content from net._http_response where id=${Number(requestId)}`)[0]||null;if(reply&&reply.status_code==null)reply=null;}
  need(reply,'the sweep call did not answer within 2 minutes');
  const result=(()=>{try{return JSON.parse(reply.content);}catch{return {};}})();
  need(reply.status_code===200&&result.ok,`the sweep answered HTTP ${reply.status_code}`);
  need(!(await exists(C,recipeImage))&&!(await exists(C,thumb(recipeImage))),'the sweep did not delete the removed recipe image');
  need(sql(`select count(*)::int n from panda_private.media_trash where bucket='${C}' and name in ('${recipeImage}','${thumb(recipeImage)}')`)[0].n===0,'the removed image is still queued');
  pass(`Sweep: the removed recipe image was queued (${queued} files) and the scheduled job's own call deleted it (HTTP 200, deleted ${result.deleted}, failed ${result.failed})`);

  // 7. Delete client B and all data.
  const bPhoto=await addPhotoByApi(B,B.id,smallBytes);
  const bs=await save(B,[{kind:'photos',id:bPhoto.photo.id,data:bPhoto.photo,revision:0}]);need(bs.ok,'client B could not save a photo: '+message(bs));
  const invoiceId=`invoice_live${RUN}`;
  await must(admin('POST','/rest/v1/panda_records',{headers:{Prefer:'return=minimal'},json:{kind:'invoices',id:invoiceId,owner_id:B.id,data:{id:invoiceId,client_id:B.id,number:`LIVE-${RUN}`,date:today,lines:[{name:'Coaching',quantity:1,price:500}],discount:0,tax:5,currency:'AED',notes:''}}}),'add an invoice for client B');
  const wrong=await rpc(coach,'panda_delete_client',{p_user:B.id,p_name:B.name+' x'});need(!wrong.ok&&/exactly as shown/.test(message(wrong)),'a wrong name was not refused');
  const self=await rpc(B,'panda_delete_client',{p_user:B.id,p_name:B.name});need(!self.ok,'a client could delete an account');
  const byA=await rpc(A,'panda_delete_client',{p_user:B.id,p_name:B.name});need(!byA.ok,'another client could delete client B');
  need((await admin('GET','/auth/v1/admin/users/'+B.id)).ok,'client B was deleted by a refused request');
  const done=await rpc(coach,'panda_delete_client',{p_user:B.id,p_name:B.name});need(done.ok,'the coach could not delete client B: '+message(done));
  need(done.data.username===B.username&&done.data.invoices_kept===1&&done.data.files?.length===2,'unexpected result: '+JSON.stringify({u:done.data.username===B.username,kept:done.data.invoices_kept,files:done.data.files?.length}));
  await must(removeFiles(coach,P,done.data.files),'delete client B\'s files');
  need(!(await admin('GET','/auth/v1/admin/users/'+B.id)).ok,'client B\'s sign-in still exists');
  need(!(await must(admin('GET',`/rest/v1/panda_accounts?user_id=eq.${B.id}&select=user_id`),'check account')).length,'client B\'s account row still exists');
  need(!(await must(admin('GET',`/rest/v1/panda_records?owner_id=eq.${B.id}&select=id`),'check records')).length,'client B still owns records');
  need(!(await must(admin('GET',`/rest/v1/panda_records?kind=eq.clients&id=eq.${B.id}&select=id`),'check profile')).length,'client B\'s profile still exists');
  need((await listAll(P,B.id+'/')).length===0,'client B\'s files are still stored');
  const inv=await record('invoices',invoiceId);
  need(inv&&inv.owner_id===coach.id&&inv.data.client_deleted?.name===B.name&&'email' in inv.data.client_deleted&&inv.data.client_deleted.at,'the invoice was not kept with the client\'s name and email');
  const edit=await save(coach,[{kind:'invoices',id:invoiceId,data:{...inv.data,notes:'Changed'},revision:inv.revision}]);need(!edit.ok,'the kept invoice could be changed');
  const events=await must(admin('GET',`/rest/v1/panda_events?actor_id=eq.${coach.id}&label=like.Deleted%20client%20account*&select=owner_id,label,at`),'read the activity log');
  need(events.length===1&&events[0].owner_id===null&&events[0].at&&events[0].label===`Deleted client account ${B.username} (user id ${B.id}) and all their data`,'the activity log entry is missing or not as expected');
  const oldToken=await as(B,'GET','/rest/v1/panda_records?select=id');need(!oldToken.ok||!oldToken.data?.length,'client B\'s old session still reads records');
  const ordersAfter=sql("select count(*)::int n, coalesce(md5(string_agg(t::text,',' order by t::text)),'') h from public.panda_signups t")[0];
  need(ordersAfter.n===ordersBefore.n&&ordersAfter.h===ordersBefore.h,'website orders changed');
  pass(`Delete client and all data: wrong name, the client and another client refused; then client B's sign-in, account, profile, records and both files are gone; the invoice is kept read-only with name and email; one log entry (who, when, which account); website orders unchanged (${ordersAfter.n} rows)`);
 }catch(err){
  failed++;console.log('FAIL '+(err instanceof Failed?err.message:(err&&err.stack||String(err)).split('\n').slice(0,3).join(' ')));
 }finally{
  if(b)await b.close();
  try{fs.rmSync(dir,{recursive:true,force:true});}catch{}
  try{await cleanup();}catch(err){failed++;console.log('FAIL Clean-up: '+(err&&err.message||err));}
 }
 console.log(failed?`\n${passed} passed, ${failed} failed.`:`\nAll ${passed} live checks passed.`);
 process.exit(failed?1:0);
}
main();
