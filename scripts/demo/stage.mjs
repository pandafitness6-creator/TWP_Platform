// The capture stage: one signed-in portal page per scene, at a fixed device size, showing DEMO_TODAY.
//  - The page's clock is moved to DEMO_TODAY 09:00 in the scene's time zone (Date only; the server's
//    clock is untouched). Session expiry times are moved with it, so the portal never thinks they expired.
//  - Writes never reach the server: panda_save, chat send and mark-read get a local answer, so a flow can be
//    filmed through Save and every run starts from the same seeded data.
//  - The coach sees only the demo clients: dev's own test accounts are left out of what the page receives.
//  - Recordings are made frame by frame on a virtual clock: animations, animation frames, longer timers and
//    videos advance exactly 1/60 s per frame, then the frame is captured and piped to ffmpeg (H.264, 60 fps).
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {openPage} from './cdp.mjs';
import {linkSession,stop} from './guard.mjs';

export const DEVICES={
 phone:{width:393,height:852,scale:3,mobile:true,folder:'phone'},
 laptop:{width:1440,height:900,scale:2,mobile:false,folder:'laptop-16x10'},
 monitor:{width:1920,height:1080,scale:2,mobile:false,folder:'monitor-16x9'}
};
export const FPS=60;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// Runs in the page before any portal script.
function pageInit(cfg){
 const RealDate=Date,OFFSET=cfg.offset;
 class ShiftedDate extends RealDate{constructor(...a){if(a.length)super(...a);else super(RealDate.now()+OFFSET);}static now(){return RealDate.now()+OFFSET;}}
 globalThis.Date=new Proxy(ShiftedDate,{apply(){return new ShiftedDate().toString();}});
 try{
  if(cfg.prefs)localStorage.setItem('panda.presentation.v1',JSON.stringify(cfg.prefs));
  if(cfg.session&&!sessionStorage.getItem('twp-capture-session')){sessionStorage.setItem('panda:session:v1',JSON.stringify({project:cfg.url,session:cfg.session}));sessionStorage.setItem('twp-capture-session','1');}
 }catch{}
 window.__pandaStatus=[];addEventListener('panda:cloud-status',e=>window.__pandaStatus.push(e.detail));
 // Capture look: no caret, no smooth scrolling (positions are set frame by frame).
 const style=()=>{if(document.getElementById('twp-capture-style'))return;const s=document.createElement('style');s.id='twp-capture-style';s.textContent='*,*::before,*::after{caret-color:transparent!important;scroll-behavior:auto!important}:focus-visible:not(input):not(textarea):not(select){outline:none!important}';(document.head||document.documentElement).appendChild(s);};
 if(document.documentElement)style();document.addEventListener('DOMContentLoaded',style);
 // Virtual clock for recordings.
 const vt={on:false,t:0,q:[],seq:0,seen:new WeakSet(),timers:new Map(),tid:2e9};
 const rRAF=window.requestAnimationFrame.bind(window),rCAF=window.cancelAnimationFrame.bind(window),rNow=performance.now.bind(performance);
 const rST=window.setTimeout.bind(window),rCT=window.clearTimeout.bind(window),rSI=window.setInterval.bind(window),rCI=window.clearInterval.bind(window);
 window.requestAnimationFrame=cb=>{if(!vt.on)return rRAF(cb);const id=1e9+(++vt.seq);vt.q.push({id,cb});return id;};
 window.cancelAnimationFrame=id=>{if(id>1e9){vt.q=vt.q.filter(x=>x.id!==id);return;}rCAF(id);};
 performance.now=()=>vt.on?vt.t:rNow();
 const later=(repeat)=>(fn,ms=0,...args)=>{if(vt.on&&typeof fn==='function'&&Number(ms)>=100){const id=++vt.tid;vt.timers.set(id,{due:vt.t+Number(ms),ms:Number(ms),fn,args,repeat});return id;}return (repeat?rSI:rST)(fn,ms,...args);};
 const cancel=real=>id=>{if(vt.timers.has(id)){vt.timers.delete(id);return;}real(id);};
 window.setTimeout=later(false);window.setInterval=later(true);window.clearTimeout=cancel(rCT);window.clearInterval=cancel(rCI);
 const freeze=()=>{for(const a of document.getAnimations()){if(vt.seen.has(a))continue;vt.seen.add(a);try{a.pause();}catch{}}};
 const observer=new MutationObserver(()=>{if(vt.on)freeze();});
 const nativeAnimate=Element.prototype.animate;
 Element.prototype.animate=function(...a){const x=nativeAnimate.apply(this,a);if(vt.on){vt.seen.add(x);try{x.pause();}catch{}}return x;};
 const seek=(v,time)=>new Promise(r=>{if(Math.abs(v.currentTime-time)<1e-4)return r();const done=()=>{v.removeEventListener('seeked',done);r();};v.addEventListener('seeked',done);rST(done,1500);v.currentTime=time;});
 window.__vt={
  start(){if(vt.on)return;vt.on=true;vt.t=rNow();vt.seen=new WeakSet();freeze();observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true});for(const v of document.querySelectorAll('video'))v.pause();},
  freeze,
  async step(ms){
   vt.t+=ms;
   for(const a of document.getAnimations()){
    if(!vt.seen.has(a)){vt.seen.add(a);try{a.pause();}catch{}continue;}
    if(a.playState==='finished'||a.playState==='idle')continue;
    const end=a.effect?.getComputedTiming?.().endTime??Infinity,next=(a.currentTime??0)+ms*(a.playbackRate||1);
    try{if(Number.isFinite(end)&&next>=end)a.finish();else a.currentTime=next;}catch{}
   }
   for(let guard=0;guard<50;guard++){let due=null;for(const [id,x] of vt.timers)if(x.due<=vt.t&&(!due||x.due<due[1].due))due=[id,x];if(!due)break;const [id,x]=due;if(x.repeat)x.due+=Math.max(x.ms,1);else vt.timers.delete(id);try{x.fn(...x.args);}catch(e){console.error(e);}}
   const q=vt.q;vt.q=[];for(const x of q){try{x.cb(vt.t);}catch(e){console.error(e);}}
   freeze();
   await Promise.all([...document.querySelectorAll('video')].filter(v=>v.duration>0).map(v=>{v.pause();let t=v.currentTime+ms/1000;if(t>=v.duration)t=v.loop?t%v.duration:v.duration;return seek(v,t);}));
   await new Promise(r=>rRAF(()=>r()));
  },
  stop(){if(!vt.on)return;vt.on=false;observer.disconnect();for(const a of document.getAnimations())if(vt.seen.has(a)&&a.playState==='paused')try{a.play();}catch{}
   const q=vt.q;vt.q=[];for(const x of q)rRAF(x.cb);for(const [,x] of vt.timers)(x.repeat?rSI:rST)(x.fn,Math.max(0,x.due-vt.t),...x.args);vt.timers.clear();
   for(const v of document.querySelectorAll('video'))if(v.autoplay||v.loop)v.play().catch(()=>{});}
 };
}

// What the coach's page may see: the demo clients, the coach, and shared content.
function filterFor(kind,rows,keep){
 if(!Array.isArray(rows))return rows;
 if(kind==='records')return rows.filter(r=>r.owner_id===null||keep.has(r.owner_id));
 if(kind==='accounts')return rows.filter(r=>keep.has(r.user_id));
 if(kind==='events')return rows.filter(r=>r.owner_id&&keep.has(r.owner_id));
 if(kind==='contacts')return rows.filter(r=>keep.has(r.id));
 if(kind==='inbox')return rows.filter(r=>keep.has(r.peer_id));
 return rows;
}

export async function openScene(conn,ctx,{user,device,timezone,prefs,route='',clockShift=0,signedIn=true}){
 const {t,api,today,keep,at}=ctx,dev=DEVICES[device];
 const offset=Date.parse(at(today,'09:00',timezone))+clockShift-Date.now();
 const session=signedIn?await linkSession(t,api,user):null;
 const shifted=session&&{...session,expires_at:(session.expires_at||Math.floor(Date.now()/1000)+session.expires_in)+Math.floor(offset/1000)};
 const page=await openPage(conn,{...dev,timezone});
 page.device=device;page.offset=offset;page.user=user;page.session=session;page.signedIn=signedIn;
 page.on('Page.javascriptDialogOpening',()=>page.send('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{}));
 await page.send('Page.addScriptToEvaluateOnNewDocument',{source:`(${pageInit})(${JSON.stringify({offset,session:shifted,url:t.url,prefs})});`});
 const origin=new URL(t.portal).origin;
 let recordCache=null,fakeId=9e12;
 await page.send('Fetch.enable',{patterns:[{urlPattern:`${t.url}/rest/v1/*`,requestStage:'Request'},{urlPattern:`${t.url}/auth/v1/token*`,requestStage:'Response'}]});
 page.on('Fetch.requestPaused',async ev=>{
  const {requestId,request}=ev,u=new URL(request.url),p=u.pathname,method=request.method;
  const reply=(body,status=200)=>page.send('Fetch.fulfillRequest',{requestId,responseCode:status,responseHeaders:[{name:'Content-Type',value:'application/json; charset=utf-8'},{name:'Access-Control-Allow-Origin',value:origin},{name:'Access-Control-Expose-Headers',value:'Content-Range'}],body:Buffer.from(body===undefined?'':JSON.stringify(body)).toString('base64')}).catch(()=>{});
  const pass=()=>page.send('Fetch.continueRequest',{requestId}).catch(()=>{});
  try{
   if(ev.responseStatusCode!==undefined){ // auth token responses: move expiry onto the page's clock
    const b=await page.send('Fetch.getResponseBody',{requestId});const text=b.base64Encoded?Buffer.from(b.body,'base64').toString():b.body;let data=JSON.parse(text);
    if(data&&data.access_token){data={...data,expires_at:(data.expires_at||Math.floor(Date.now()/1000)+data.expires_in)+Math.floor(offset/1000)};}
    await page.send('Fetch.fulfillRequest',{requestId,responseCode:ev.responseStatusCode,responseHeaders:ev.responseHeaders,body:Buffer.from(JSON.stringify(data)).toString('base64')});return;
   }
   if(method==='OPTIONS')return pass();
   const headers={apikey:request.headers.apikey||request.headers.Apikey,Authorization:request.headers.Authorization||request.headers.authorization,'Content-Type':'application/json'};
   const fetchJSON=async(url,opts={})=>{const r=await fetch(url,{headers:{...headers,...(opts.headers||{})},method:opts.method||'GET',body:opts.body,signal:AbortSignal.timeout(30000)});const text=await r.text();return {status:r.status,data:text?JSON.parse(text):null};};
   if(p==='/rest/v1/rpc/panda_save'){
    let changes=[];try{changes=JSON.parse(request.postData||'{}').changes||[];}catch{}
    return reply(changes.map(c=>({kind:c.kind,id:c.id,revision:c.data===null?0:(Number(c.revision)||0)+1})));
   }
   if(p==='/rest/v1/rpc/panda_chat_mark_read'){let b={};try{b=JSON.parse(request.postData||'{}');}catch{}return reply({through_id:String(b.through_id||'0')});}
   if(p==='/rest/v1/rpc/panda_chat_send'){let b={};try{b=JSON.parse(request.postData||'{}');}catch{}
    return reply({id:String(++fakeId),thread_id:b.thread,sender_id:session?.user?.id,body:String(b.message||'').trim(),created_at:new Date(Date.now()+offset).toISOString()});}
   if(p.startsWith('/rest/v1/rpc/')&&!/\/panda_chat_(contacts|inbox|history|open)$|\/panda_access_status$|\/panda_signup_mapping$|\/panda_health_(board|log)$/.test(p))return reply({message:'Not available while capturing.'},400);
   if(method!=='GET'&&!p.startsWith('/rest/v1/rpc/'))return reply({message:'Not available while capturing.'},400);
   if(p==='/rest/v1/panda_records'&&method==='GET'&&u.searchParams.get('order')==='kind.asc,id.asc'){
    const offsetRows=Number(u.searchParams.get('offset')||0),limit=Number(u.searchParams.get('limit')||500);
    if(offsetRows===0||!recordCache){const all=[];for(let o=0;;o+=1000){const q=new URL(u);q.searchParams.set('limit','1000');q.searchParams.set('offset',String(o));const r=await fetchJSON(q);if(r.status!==200)return reply(r.data,r.status);all.push(...r.data);if(r.data.length<1000)break;}recordCache=filterFor('records',all,keep);}
    return reply(recordCache.slice(offsetRows,offsetRows+limit));
   }
   const kind=p==='/rest/v1/panda_accounts'?'accounts':p==='/rest/v1/panda_events'?'events':p.endsWith('/panda_chat_contacts')?'contacts':p.endsWith('/panda_chat_inbox')?'inbox':null;
   if(kind){const r=await fetchJSON(request.url,{method,body:request.postData});return reply(r.status===200?filterFor(kind,r.data,keep):r.data,r.status);}
   return pass();
  }catch(e){
   // Never let a request through unfiltered: dev's other clients must not appear. Answer with an error and
   // mark the scene, so the capture throws its files away and records the scene again.
   if(ev.responseStatusCode!==undefined)return pass(); // an auth token response with no JSON body: harmless
   page.requestFailed=(page.requestFailed||0)+1;console.error('[capture] request failed, the scene will be recorded again:',e.message);
   return reply({message:'Request failed while capturing.'},503);
  }
 });
 await page.send('Page.navigate',{url:`${t.portal}/#/${route}`});
 await waitReady(page);
 return page;
}

export async function waitReady(page,{timeout=45000}={}){
 const end=Date.now()+timeout;
 while(Date.now()<end){
  const s=await page.eval(`({status:(window.__pandaStatus||[]).slice(-1)[0]||'',fonts:document.fonts?.status,main:!!document.querySelector('#main')?.children.length})`).catch(()=>null);
  if(!page.signedIn){if(s&&s.fonts==='loaded'&&await page.eval(`!!document.querySelector('body.auth-gate input[type=password]')`).catch(()=>false))break;await sleep(250);continue;}
  if(s&&['signed-out','offline','password-required','setup'].includes(s.status))stop(`The portal page for ${page.user} stopped at "${s.status}".`);
  if(s&&s.status==='ready'&&s.fonts==='loaded'&&s.main)break;
  await sleep(250);
 }
 if(Date.now()>=end)stop(`The portal page for ${page.user} did not finish loading.`);
 await settle(page);
}

// Waits until images in view are decoded and entrance animations have ended.
export async function settle(page,{min=700}={}){
 await sleep(min);
 for(let i=0;i<40;i++){
  const busy=await page.eval(`(async()=>{const imgs=[...document.images].filter(i=>{const r=i.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight&&r.width>0;});await Promise.all(imgs.map(i=>i.decode().catch(()=>{})));return document.getAnimations().filter(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming?.().endTime)).length;})()`);
  if(!busy)break;await sleep(150);
 }
}

export async function closeScene(page,ctx){
 if(page.session)try{await fetch(`${ctx.t.url}/auth/v1/logout?scope=local`,{method:'POST',headers:{apikey:ctx.t.publicKey,Authorization:'Bearer '+page.session.access_token},signal:AbortSignal.timeout(15000)});}catch{}
 await page.close();
}

export async function screenshot(page,file){
 const {data}=await page.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
 fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,Buffer.from(data,'base64'));
 return file;
}

// --- Frame-by-frame recording -----------------------------------------------------------------------------
export const ease=x=>x<.5?4*x*x*x:1-(-2*x+2)**3/2;
export class Recording{
 constructor(page,file,ffmpeg){
  this.page=page;this.file=file;this.frames=0;fs.mkdirSync(path.dirname(file),{recursive:true});
  this.proc=spawn(ffmpeg,['-y','-loglevel','error','-f','image2pipe','-c:v','mjpeg','-framerate',String(FPS),'-i','-',
   '-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2:0:0:color=black,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
   '-c:v','libx264','-preset','medium','-crf','16','-profile:v','high','-r',String(FPS),'-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-movflags','+faststart',file],{stdio:['pipe','ignore','pipe']});
  this.err='';this.proc.stderr.on('data',d=>{this.err+=d;});
  this.done=new Promise(r=>this.proc.on('close',code=>r(code)));
 }
 async begin(){await this.page.eval('window.__vt.start()');}
 async frame(){
  await this.page.eval('window.__vt.step(1000/60)');
  const {data}=await this.page.send('Page.captureScreenshot',{format:'jpeg',quality:94,captureBeyondViewport:false});
  const buf=Buffer.from(data,'base64');if(!this.proc.stdin.write(buf))await new Promise(r=>this.proc.stdin.once('drain',r));this.frames++;
 }
 async hold(seconds){for(let i=0,n=Math.round(seconds*FPS);i<n;i++)await this.frame();}
 // Eased scroll of the page (or of the element matched by `within`) to y, over `seconds`.
 async scrollTo(y,seconds,within=null){
  const el=within?`document.querySelector(${JSON.stringify(within)})`:'document.scrollingElement';
  const from=await this.page.eval(`${el}.scrollTop`),max=await this.page.eval(`${el}.scrollHeight-${el}.clientHeight`);
  const to=Math.max(0,Math.min(max,typeof y==='function'?y(max):y)),n=Math.max(1,Math.round(seconds*FPS));
  for(let i=1;i<=n;i++){const v=from+(to-from)*ease(i/n);await this.page.eval(`${el}.scrollTop=${v.toFixed(2)}`);await this.frame();}
 }
 // Scrolls so the element's top sits `margin` px below the top of the view.
 async scrollToElement(selector,seconds,{margin=90,within=null}={}){
  const el=within?`document.querySelector(${JSON.stringify(within)})`:'document.scrollingElement';
  const y=await this.page.eval(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;const s=${el};const top=e.getBoundingClientRect().top-(s===document.scrollingElement?0:s.getBoundingClientRect().top);return s.scrollTop+top-${margin};})()`);
  if(y===null)throw Error('Not on the page: '+selector);
  await this.scrollTo(y,seconds,within);
 }
 // Runs page code (a tap, a selection) and freezes any animation it starts on frame 0.
 async act(code){await this.page.eval(`(async()=>{${code}})().then(r=>{window.__vt.freeze();return r;})`);}
 async tap(selector){await this.act(`const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('No element: '+${JSON.stringify(selector)});e.click();`);}
 // Types text into a field one character at a time.
 async type(selector,text,cps=14){
  const perChar=Math.max(1,Math.round(FPS/cps));
  const kind=await this.page.eval(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;e.focus({preventScroll:true});return e.type;})()`);
  if(kind===null)throw Error('No field: '+selector);
  // A number field cannot hold a partial value such as "7.", so it is filled in one go.
  if(kind==='number'){await this.act(`const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(text)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));`);await this.hold(.35);return;}
  for(const ch of text){await this.act(`const e=document.querySelector(${JSON.stringify(selector)});e.value+=${JSON.stringify(ch)};e.dispatchEvent(new Event('input',{bubbles:true}));`);for(let i=0;i<perChar;i++)await this.frame();}
 }
 // Scrolls down the page (or a dialog) a step at a time with short pauses, up to the end or to just
 // above the element matched by `until`.
 async tour({step=.7,seconds=1.3,pause=.7,until=null,within=null,maxSteps=8}={}){
  const el=within?`document.querySelector(${JSON.stringify(within)})`:'document.scrollingElement';
  const vh=await this.page.eval(`${el}.clientHeight`);
  let limit=await this.page.eval(`${el}.scrollHeight-${el}.clientHeight`);
  if(until){const y=await this.page.eval(`(()=>{const e=document.querySelector(${JSON.stringify(until)});if(!e)return null;const s=${el};return s.scrollTop+e.getBoundingClientRect().top-(s===document.scrollingElement?0:s.getBoundingClientRect().top);})()`);if(y!==null)limit=Math.min(limit,y-vh*.75);}
  for(let i=0;i<maxSteps;i++){const cur=await this.page.eval(`${el}.scrollTop`);if(cur>=limit-4)break;await this.scrollTo(Math.min(limit,cur+step*vh),seconds,within);await this.hold(pause);}
 }
 // Waits (in real time, no frames) for something the server sends; animations stay frozen meanwhile.
 async waitFor(expr,timeout=20000){const end=Date.now()+timeout;while(Date.now()<end){if(await this.page.eval(`!!(${expr})`))return;await sleep(100);}throw Error('Timed out waiting for: '+expr);}
 async end(){
  await this.page.eval('window.__vt.stop()').catch(()=>{});
  this.proc.stdin.end();const code=await this.done;
  if(code!==0)throw Error(`ffmpeg failed for ${path.basename(this.file)}: ${this.err.trim().slice(0,400)}`);
  return this.frames;
 }
 abort(){try{this.proc.stdin.destroy();this.proc.kill();}catch{}try{fs.rmSync(this.file,{force:true});}catch{}}
}
