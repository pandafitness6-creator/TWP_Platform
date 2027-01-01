// The handbook's camera: opens the dev portal (or the local website) in headless Chrome at a fixed size, taps and
// types like a person, draws a numbered red ring around the button of a step, and saves the picture.
// What is tapped really happens on dev, so a picture proves that the step works.
// Dev's other test accounts and the promo people are taken out of every answer before the page sees them.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {openPage} from '../../../scripts/demo/cdp.mjs';
import {launchChrome} from './chrome.mjs';
import {devSettings,client,linkSession,DEMO_TAG} from '../../../scripts/demo/guard.mjs';
import {SHOTS,TAG,BUYERS} from './lib.mjs';
// Pictures of the handbook that the Quick Start uses too: its own name, and how much lower its numbers are.
const QUICK={'c-overview':['s-overview',3],'c-health':['s-health',3],'c-plans':['s-plans',3],'c-choose':['s-choose',3],'c-read':['s-read',3],'c-targets':['s-targets',4],'e-overview':['s-checkins',6],'e-list':['s-list',6],'e-reply':['s-reply',6]};

export const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export const SIZES={phone:{width:390,height:660,scale:2,mobile:true},laptop:{width:1180,height:760,scale:1.5,mobile:false},web:{width:580,height:480,scale:1.6,mobile:false}};
const QUALITY=78;

// Runs in the page before its own scripts.
function pageInit(cfg){
 try{
  if(cfg.session&&!sessionStorage.getItem('hb')){sessionStorage.setItem('panda:session:v1',JSON.stringify({project:cfg.url,session:cfg.session}));sessionStorage.setItem('hb','1');}
  if(cfg.prefs)localStorage.setItem('panda.presentation.v1',JSON.stringify(cfg.prefs));
 }catch{}
 // "Forgot password?" opens a page of the website; the dev page has no address for it.
 if(cfg.url){let c;Object.defineProperty(window,'PANDA_CONFIG',{configurable:true,get:()=>c,set:v=>{c={passwordResetUrl:'https://trainwithpanda.com/forgot-password',...v};}});}
 window.__status=[];addEventListener('panda:cloud-status',e=>window.__status.push(e.detail));
 const style=()=>{if(document.getElementById('hb-style'))return;const s=document.createElement('style');s.id='hb-style';s.textContent='.preloader,#scroll-percentage,.whatsapp-sticky-btn{display:none!important}'+(/stripe/.test(location.host)?'.x':'*,*::before,*::after')+'{caret-color:transparent!important;scroll-behavior:auto!important;transition-duration:.01s!important;animation-duration:.01s!important;animation-delay:0s!important}:focus-visible:not(input):not(textarea):not(select){outline:none!important}.hb-ring{position:fixed;z-index:2147483646;border:3px solid #ff3b30;box-shadow:0 0 0 2px #fff,inset 0 0 0 1px #fff;border-radius:12px;pointer-events:none}.hb-no{position:fixed;z-index:2147483647;min-width:26px;height:26px;padding:0 6px;box-sizing:border-box;border-radius:14px;background:#ff3b30;color:#fff;font:700 15px/22px Arial,sans-serif;text-align:center;border:2px solid #fff;pointer-events:none;direction:ltr}';(document.head||document.documentElement).appendChild(s);};
 if(document.documentElement)style();document.addEventListener('DOMContentLoaded',style);
 const seen=e=>{if(e.checkVisibility&&!e.checkVisibility())return false;const r=e.getBoundingClientRect();if(r.width<2||r.height<2)return false;const c=getComputedStyle(e);return c.visibility!=='hidden'&&c.display!=='none';};
 const words=e=>((e.getAttribute('aria-label')||'')+' '+(e.innerText||e.textContent||'')+' '+(e.value&&e.tagName!=='TEXTAREA'?e.value:'')).replace(/\s+/g,' ').trim();
 const D=window.__hb={
  // "css", "css::text" or "::text" (a button, link or label with that text; "=text" for exactly that text)
  all(q){const [css,text='']=q.split('::');let list=[...document.querySelectorAll(css||'button,a,summary,label,[role=button],[role=tab],[role=menuitem]')].filter(seen);
   if(text){const want=text.replace(/^=/,'').toLowerCase(),exact=text[0]==='=';list=list.filter(e=>{const w=words(e).toLowerCase();return exact?(w===want||(e.innerText||'').trim().toLowerCase()===want||(e.getAttribute('aria-label')||'').toLowerCase()===want):w.includes(want);});if(!exact)list.sort((a,b)=>words(a).length-words(b).length);}
   const top=[...document.querySelectorAll('dialog[open],[role=dialog]')].filter(seen).at(-1);if(top&&list.some(e=>top.contains(e)))list=list.filter(e=>top.contains(e));
   return list;},
  find(q){return this.all(q)[0]||null;},
  ring(marks){this.clear();const out=[];for(const m of marks){const list=[].concat(m.q).map(q=>this.find(q));if(list.some(e=>!e)){out.push(JSON.stringify(m.q));continue;}
    const rs=list.map(e=>e.getBoundingClientRect()),p=m.pad??5,x1=Math.max(2,Math.min(...rs.map(r=>r.left))-p),y1=Math.max(2,Math.min(...rs.map(r=>r.top))-p),x2=Math.min(innerWidth-2,Math.max(...rs.map(r=>r.right))+p),y2=Math.min(innerHeight-2,Math.max(...rs.map(r=>r.bottom))+p);
    if(y2<8||y1>innerHeight-8){out.push('outside the picture: '+JSON.stringify(m.q));continue;}
    const d=document.createElement('div');d.className='hb-ring';Object.assign(d.style,{left:x1+'px',top:y1+'px',width:x2-x1+'px',height:y2-y1+'px',boxSizing:'border-box'});
    const n=document.createElement('div');n.className='hb-no';n.textContent=m.n;const side=m.side||'left';
    n.style.top=Math.max(2,Math.min(innerHeight-28,side.includes('mid')?(y1+y2)/2-13:side.includes('bottom')?y2-13:y1-13))+'px';n.style.left=(side.includes('right')?Math.min(innerWidth-30,x2-16):Math.max(2,x1-9))+'px';
    const host=list[0].closest('dialog[open]')||document.body;host.append(d,n);}return out;},
  // Scrolls whatever holds the element (a window inside a page, or the page) until its top is at y.
  put(e,y){if(document.querySelector('.admin-topbar')&&!e.closest('.modal'))y=Math.max(y,72);e.scrollIntoView({block:'start'});let s=e.parentElement;while(s&&s!==document.body){if(s.scrollHeight>s.clientHeight+4&&/auto|scroll/.test(getComputedStyle(s).overflowY)){const d=e.getBoundingClientRect().top-y;if(Math.abs(d)<2)return;s.scrollTop+=d;}s=s.parentElement;}const d=e.getBoundingClientRect().top-y;if(Math.abs(d)>1&&!e.closest('dialog'))scrollBy(0,d);},
  // Moves the picture when a marked button would be cut off and all of them fit in it.
  fit(qs){const es=qs.flat().map(q=>this.find(q)).filter(Boolean);if(!es.length)return;const r=es.map(e=>e.getBoundingClientRect()),t=Math.min(...r.map(x=>x.top)),b=Math.max(...r.map(x=>x.bottom)),nav=document.querySelector('#mobile-nav'),low=innerHeight-(nav&&!es[0].closest('dialog,#mobile-nav')&&nav.offsetHeight?nav.offsetHeight+8:8),high=es[0].closest('dialog')?90:document.querySelector('.admin-topbar')&&!es[0].closest('.modal')?66:16;
   if((t<high||b>low)&&b-t<low-high-20&&!es[0].closest('#mobile-nav,#topbar'))this.put(es[r.findIndex(x=>x.top===t)],Math.max(high+10,high+(low-high-(b-t))*.45));},
  clear(){document.querySelectorAll('.hb-ring,.hb-no').forEach(e=>e.remove());},
  outline(){const top=[...document.querySelectorAll('dialog[open],[role=dialog]')].filter(seen).at(-1),root=top||document.querySelector('#main')||document.body,o=[];
   for(const e of root.querySelectorAll('h1,h2,h3,h4,button,a,summary,input,select,textarea,label,p,li,small,td')){if(!seen(e))continue;const t=e.tagName.toLowerCase(),w=words(e).slice(0,110);
    if(/^(p|li|small|td|label)$/.test(t)){if(!w||e.querySelector('button,a,input,select,p,li'))continue;o.push('  '+w);continue;}
    const d=Object.entries(e.dataset).map(([k,v])=>k+'='+String(v).slice(0,30)).join(' ');o.push(`<${t}${e.type&&t!=='button'&&t!=='a'?':'+e.type:''}${e.name?' name='+e.name:''}${d?' '+d:''}${e.disabled?' DISABLED':''}> ${w}`);}
   return (top?'[DIALOG]\n':'')+o.join('\n');}
 };
}

let hidden=null;
// Everyone who is on dev already and is not of the handbook stays out of the pictures.
async function hiddenIds(api){
 if(hidden)return hidden;
 const users=await api.authUsers(),mine=new Set(users.filter(u=>u.app_metadata?.twp_handbook===TAG).map(u=>u.id)),file=path.join(SHOTS,'../.work/hidden.json');
 for(const r of await api.rest('panda_signups?select=user_id,email_norm'))if(BUYERS.includes(r.email_norm)&&r.user_id)mine.add(r.user_id);
 // People that "Add client" makes during a run are new: whoever is not on the list of the first run is ours.
 if(!fs.existsSync(file)){fs.mkdirSync(path.dirname(file),{recursive:true});const coach=(await api.rest('panda_accounts?select=user_id&username=eq.panda-coach'))[0]?.user_id;fs.writeFileSync(file,JSON.stringify(users.map(u=>u.id).filter(id=>!mine.has(id)&&id!==coach)));}
 return hidden=new Set(JSON.parse(fs.readFileSync(file,'utf8')));
}
function strip(v,hide){
 const bad=o=>o&&typeof o==='object'&&!Array.isArray(o)&&(Object.values(o).some(x=>typeof x==='string'&&hide.has(x))||o.data?.demo_seed===DEMO_TAG||(typeof o.id==='string'&&o.id.startsWith('demo_')));
 if(Array.isArray(v))return v.filter(x=>!bad(x)).map(x=>strip(x,hide));
 if(v&&typeof v==='object'){for(const k of Object.keys(v)){if(hide.has(k))delete v[k];else if(k!=='data')v[k]=strip(v[k],hide);}}
 return v;
}

export class Stage{
 static async start(){const s=new Stage();s.t=devSettings();s.api=client(s.t);s.conn=await launchChrome();s.hide=await hiddenIds(s.api);s.problems=[];s.taken=[];return s;}
 // One sign-in per person and run: a second sign-in link would cancel the first.
 session(user){const all=this.sessions??=new Map();if(!all.has(user))all.set(user,linkSession(this.t,this.api,user));return all.get(user);}
 async stop(){await this.conn.close();}
 // Chrome refuses push subscriptions in throw-away contexts, so the page that turns notifications on opens in the lasting one.
 async lasting(portal){await this.conn.send('Browser.setPermission',{permission:{name:'notifications'},setting:'granted',origin:new URL(portal).origin});
  const c=this.conn;return {send:(m,p={},id)=>m==='Target.createBrowserContext'?Promise.resolve({}):m==='Target.disposeBrowserContext'?Promise.resolve({}):c.send(m,m==='Target.createTarget'?{url:p.url,newWindow:true}:p,id),on:f=>c.on(f)};}
 // user: a portal username, or null for a page without sign-in. url: another start address (the website).
 async open({user=null,size='phone',route='',url=null,prefs=null,timezone='Asia/Dubai',height=null,session=null,cookies=null,push=false}={}){
  const dev={...SIZES[size]};if(user&&!prefs)prefs={language:'en',imagery:/^(omar|liam|nikau|hamad)/.test(user)?'male':'female',confirmed:true};if(height)dev.height=height;
  const {t,api,hide}=this,ses=session||(user?await this.session(user):null),page=await openPage(push?await this.lasting(t.portal):this.conn,{...dev,timezone}),v=new View(this,page,dev,user);
  v.dialogs=[];page.on('Page.javascriptDialogOpening',e=>{v.dialogs.push(e.message);page.send('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{});});
  page.on('Runtime.exceptionThrown',e=>v.errors.push(String(e.exceptionDetails?.exception?.description||e.exceptionDetails?.text).slice(0,200)));
  if(!url||String(url).startsWith(t.portal))await page.send('Page.addScriptToEvaluateOnNewDocument',{source:`(${pageInit})(${JSON.stringify({session:ses,url:t.url,prefs})});`});
  else await page.send('Page.addScriptToEvaluateOnNewDocument',{source:`(${pageInit})({});`});
  if(user){
   const origin=new URL(t.portal).origin,cache=new Map();
   await page.send('Fetch.enable',{patterns:[{urlPattern:`${t.url}/rest/v1/*`,requestStage:'Response'}]});
   page.on('Fetch.requestPaused',async ev=>{
    const {requestId,request}=ev,u=new URL(request.url),pass=()=>page.send('Fetch.continueRequest',{requestId}).catch(()=>{});
    if(request.method==='OPTIONS'||!ev.responseStatusCode||ev.responseStatusCode>=400||ev.responseStatusCode===204)return pass();
    const reply=body=>page.send('Fetch.fulfillRequest',{requestId,responseCode:ev.responseStatusCode,responseHeaders:(ev.responseHeaders||[]).filter(h=>!/content-(encoding|length)/i.test(h.name)),body:Buffer.from(JSON.stringify(body)).toString('base64')}).catch(()=>{});
    try{
     if(request.method==='GET'&&u.searchParams.has('offset')){
      const off=Number(u.searchParams.get('offset')),lim=Number(u.searchParams.get('limit')||500),key=u.pathname+u.searchParams.get('order');
      if(off===0)cache.set(key,(async()=>{const all=[];for(let o=0;;o+=1000){const q=new URL(u);q.searchParams.set('limit','1000');q.searchParams.set('offset',String(o));const r=await fetch(q,{headers:{apikey:t.publicKey,Authorization:request.headers.Authorization||request.headers.authorization}});const rows=await r.json();all.push(...rows);if(rows.length<1000)break;}return strip(all,hide);})());
      return reply((await cache.get(key)).slice(off,off+lim));
     }
     const b=await page.send('Fetch.getResponseBody',{requestId}),text=b.base64Encoded?Buffer.from(b.body,'base64').toString():b.body;if(!text)return pass();
     return reply(strip(JSON.parse(text),hide));
    }catch(e){v.errors.push('filter: '+e.message);return page.send('Fetch.failRequest',{requestId,errorReason:'Failed'}).catch(()=>{});}
   });
  }
  if(cookies)await page.send('Network.setCookies',{cookies:cookies.map(({name,value,domain,path,httpOnly,secure})=>({name,value,domain,path,httpOnly,secure}))});
  await page.send('Page.navigate',{url:url||`${t.portal}/#/${route}`});
  if(user)await v.ready();else{await v.wait("document.readyState==='complete'",40000);await v.settle(900);}
  return v;
 }
}

export class View{
 constructor(stage,page,dev,user){Object.assign(this,{stage,page,dev,user,errors:[]});}
 eval(x){return this.page.eval(x);}
 js(fn,...a){return this.page.eval(`(${fn})(...${JSON.stringify(a)})`);}
 async wait(x,ms=20000){const end=Date.now()+ms;while(Date.now()<end){if(await this.eval(`!!(${x})`).catch(()=>false))return true;await sleep(120);}throw Error(`${this.user||'page'}: waited in vain for ${x}`);}
 has(q){return this.eval(`!!__hb.find(${JSON.stringify(q)})`);}
 async see(q,ms=20000){await this.wait(`__hb.find(${JSON.stringify(q)})`,ms);}
 async ready(){await this.wait(`(window.__status||[]).slice(-1)[0]==='ready'&&document.fonts.status==='loaded'&&document.querySelector('#main')?.children.length`,45000);await this.settle();}
 async settle(min=350){await sleep(min);for(let i=0;i<30;i++){if(await this.eval(`(async()=>{await Promise.race([document.fonts.ready,new Promise(r=>setTimeout(r,3000))]);const im=[...document.images].filter(i=>{const r=i.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight&&r.width>0;});await Promise.race([Promise.all(im.map(i=>i.decode().catch(()=>{}))),new Promise(r=>setTimeout(r,4000))]);return !document.querySelector('[aria-busy=true]')&&!/Checking the last|Checking…|Loading…/.test(document.querySelector('#main')?.innerText||'');})()`).catch(()=>false))return;await sleep(150);}}
 async go(route){await this.eval(`(()=>{document.querySelectorAll('dialog[open]').forEach(d=>d.close());location.hash='#/${route}';scrollTo(0,0);})()`);await this.settle(600);}
 async reload(){await this.eval('window.__status=[]');await this.page.send('Page.reload');await sleep(500);await this.ready();}
 async tap(q,wait=450){const r=await this.eval(`(()=>{__hb.clear();const e=__hb.find(${JSON.stringify(q)});if(!e)return 'none';if(e.disabled)return 'disabled';e.scrollIntoView({block:'center'});e.click();return 'ok';})()`);if(r!=='ok')throw Error(`${this.user||'page'}: cannot tap ${q} (${r})`);await this.settle(wait);}
 async fill(q,value){const r=await this.eval(`(()=>{const e=__hb.find(${JSON.stringify(q)});if(!e)return false;e.focus();if(e.tagName==='SELECT'){const o=[...e.options].find(o=>o.value===${JSON.stringify(String(value))}||o.text.trim()===${JSON.stringify(String(value))});if(!o)return 'no option: '+[...e.options].map(o=>o.text).join('|');e.value=o.value;}else if(e.type==='checkbox'||e.type==='radio'){if(e.checked!==!!${JSON.stringify(value)})e.click();return true;}else e.value=${JSON.stringify(String(value))};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);if(r!==true)throw Error(`${this.user||'page'}: cannot fill ${q} ${r||''}`);await sleep(80);}
 // Types like a keyboard does; for pages that ignore values set by a script (Stripe).
 async type(q,text){const ok=await this.eval(`(()=>{const e=__hb.find(${JSON.stringify(q)});if(!e)return false;e.scrollIntoView({block:'center'});e.focus();if(e.select)e.select();return true;})()`);if(!ok)throw Error(`${this.user||'page'}: no field ${q}`);await this.page.send('Input.insertText',{text});await sleep(120);}
 // Runs a script in every frame of the page (Stripe draws its card form in one) until one gives an answer.
 async frames(x){const ids=[],off=this.page.on('Runtime.executionContextCreated',e=>{if(e.context.auxData?.isDefault!==false)ids.push(e.context.id);});await this.page.send('Runtime.disable');await this.page.send('Runtime.enable');await sleep(60);off();
  for(const contextId of ids){const r=await this.page.send('Runtime.evaluate',{expression:x,contextId,returnByValue:true,awaitPromise:true,userGesture:true}).catch(()=>null);const v=r?.result?.value;if(v)return v;}return null;}
 async waitFrames(x,ms=30000){const end=Date.now()+ms;while(Date.now()<end){const r=await this.frames(x);if(r)return r;await sleep(400);}throw Error('waited in vain in the frames for '+x);}
 // The portal's own drop-down lists: opens one and picks the line with this text.
 async openList(name){const q=`button[data-select-key^="${name}|"]`;await this.see(q);await this.eval(`__hb.find(${JSON.stringify(q)}).scrollIntoView({block:'center'})`);await sleep(300);await this.eval(`__hb.find(${JSON.stringify(q)}).click()`);await sleep(150);}
 async choose(name,text){await this.openList(name);const ok=await this.eval(`(()=>{const m=[...document.querySelectorAll('.select-menu')].find(m=>!m.hidden);const r=m&&([...m.children].find(x=>x.innerText.trim()===${JSON.stringify(text)})||[...m.children].find(x=>x.innerText.includes(${JSON.stringify(text)})));if(!r)return m?[...m.children].map(x=>x.innerText.trim()).join(' | '):'no list';r.click();return true;})()`);if(ok!==true)throw Error(`${this.user||'page'}: "${text}" is not in the list ${name}: ${String(ok).slice(0,300)}`);await sleep(150);}
 async file(q,files){const {result}=await this.page.send('Runtime.evaluate',{expression:`document.querySelector(${JSON.stringify(q)})`});await this.page.send('DOM.setFileInputFiles',{files:[].concat(files),objectId:result.objectId});await this.settle(900);}
 // Puts an element at a height in the picture (0 top … 1 bottom); works inside dialogs too.
 async at(q,where=.35){const ok=await this.eval(`(()=>{const e=__hb.find(${JSON.stringify(q)});if(!e)return false;__hb.put(e,innerHeight*${where});return true;})()`);if(!ok)throw Error(`${this.user||'page'}: not on the page: ${q}`);await this.settle(200);}
 async top(){await this.eval(`(()=>{scrollTo(0,0);document.querySelectorAll('dialog[open],dialog[open] *').forEach(e=>{if(e.scrollTop)e.scrollTop=0;});})()`);await sleep(150);}
 // marks: a query, a list of queries, or {n,q,pad,side}. first: the number of the first mark.
 async shot(name,marks=[],{at=null,where=.35,first=1,height=null,clip=null,blur=[],toast=false}={}){
  if(at)await this.at(at,where);
  if(height){await this.page.send('Emulation.setDeviceMetricsOverride',{width:this.dev.width,height,deviceScaleFactor:this.dev.scale,mobile:this.dev.mobile,screenWidth:this.dev.width,screenHeight:height});if(at)await this.at(at,where);}
  await this.settle(200);
  // The local website's address is shown as the real one.
  await this.eval("(()=>{if(!location.host.startsWith('127.'))return;const w=document.createTreeWalker(document.body,4);while(w.nextNode())if(/127\\.0\\.0\\.1:8123/.test(w.currentNode.data))w.currentNode.data=w.currentNode.data.replace(/https?:\\/\\/127\\.0\\.0\\.1:8123/g,'https://trainwithpanda.com');})()");
  if(!toast)await this.eval("(()=>{const t=document.querySelector('#toast');if(t)t.style.display='none';})()");
  if(blur.length)await this.eval(`(()=>{for(const q of ${JSON.stringify(blur)})for(const e of __hb.all(q)){e.style.filter='blur(6px)';}})()`);
  const list=[].concat(marks).map((m,i)=>typeof m==='string'?{q:m,n:first+i}:{n:first+i,...m});
  if(list.length){await this.eval(`__hb.fit(${JSON.stringify(list.map(m=>m.q))})`);await this.settle(150);}
  const bad=await this.eval(`__hb.ring(${JSON.stringify(list)})`);
  for(const b of bad){this.stage.problems.push(`${name}: mark not found: ${b}`);console.log('  !! '+name+': '+b);}
  const {data}=await this.page.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  // The same picture for the Quick Start, where the steps have other numbers.
  let again=null;if(QUICK[name]){const [id,less]=QUICK[name];await this.eval('__hb.clear()');await this.eval(`__hb.ring(${JSON.stringify(list.map(m=>({...m,n:m.n-less})))})`);again={id,data:(await this.page.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data};}
  await this.eval("(()=>{__hb.clear();const t=document.querySelector('#toast');if(t)t.style.display='';})()");
  const file=path.join(SHOTS,name+'.jpg');fs.mkdirSync(path.dirname(file),{recursive:true});
  const k=this.dev.scale,pic=sharp(Buffer.from(data,'base64'));if(clip)pic.extract({left:Math.round(clip.x*k),top:Math.round(clip.y*k),width:Math.round(clip.width*k),height:Math.round(clip.height*k)});
  await pic.jpeg({quality:QUALITY,mozjpeg:true}).toFile(file);
  if(again)await sharp(Buffer.from(again.data,'base64')).jpeg({quality:QUALITY,mozjpeg:true}).toFile(path.join(SHOTS,again.id+'.jpg'));
  if(height)await this.page.send('Emulation.setDeviceMetricsOverride',{width:this.dev.width,height:this.dev.height,deviceScaleFactor:this.dev.scale,mobile:this.dev.mobile,screenWidth:this.dev.width,screenHeight:this.dev.height});
  this.stage.taken.push(name);console.log('  '+name);
 }
 outline(){return this.eval('__hb.outline()');}
 async close(){if(this.errors.length)console.log('  page errors: '+[...new Set(this.errors)].slice(0,4).join(' | '));await this.page.close();}
}

// Runs scenes: node run.mjs scenes/coach.mjs [regex]. Up to three scenes at a time unless a scene says it is alone.
export async function runScenes(scenes,{only=process.argv[2],together=3}={}){
 const re=only?new RegExp(only,'i'):null,list=scenes.filter(s=>!re||re.test(s.name)),stage=await Stage.start(),failed=[],t0=Date.now();
 const one=async s=>{const views=[];const open=async o=>{const v=await stage.open(o);views.push(v);return v;};try{await s.run(open,stage);}catch(e){failed.push(s.name+': '+e.message);console.log('!! '+s.name+': '+e.message);for(const v of views.slice(-1))try{const {data}=await v.page.send('Page.captureScreenshot',{format:'jpeg',quality:60});const f=path.join(SHOTS,'../.work/fail-'+s.name.replace(/\W+/g,'-')+'.jpg');fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,Buffer.from(data,'base64'));}catch{}}for(const v of views)await v.close().catch(()=>{});};
 try{
  const free=list.filter(s=>!s.alone),alone=list.filter(s=>s.alone);
  await Promise.all(Array.from({length:Math.min(together,free.length)},async()=>{while(free.length)await one(free.shift());}));
  for(const s of alone)await one(s);
 }finally{await stage.stop();}
 console.log(`${stage.taken.length} pictures in ${Math.round((Date.now()-t0)/1000)} s, ${failed.length} scenes failed, ${stage.problems.length} marks missing.`);
 for(const f of failed)console.log(' - '+f);
 if(failed.length||stage.problems.length)process.exitCode=1;
}
