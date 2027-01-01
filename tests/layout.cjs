// The coach pages in a real browser: nothing in a row may overlap, be cut off or widen the page, and every
// button that shows only an icon needs a tooltip and a name for screen readers. jsdom has no layout, so this
// opens headless Chrome or Edge (PANDA_BROWSER chooses another one) on the page assembled from src/, signed in
// as the coach against PGlite with every migration. Nothing leaves this machine: the page comes from a local
// server and every other request is answered here or refused.
// Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {helpers:{as,one,install,coachAccount,profile,plans,filled,save}}=require('./client-intake.cjs');
const {backend}=require('./intake-restore.cjs');
const {helpers:{days,old}}=require('./overview.cjs');
const {helpers:{longAgo}}=require('./today.cjs');
const COACH='00000000-0000-4000-9000-000000000001',API='https://test.supabase.co';
const id=n=>'00000000-0000-4000-9600-'+String(n).padStart(12,'0');
const EDGE=['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge','/usr/bin/microsoft-edge'];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// Every page the coach has: the five tabs, what is under them, and what is behind the profile picture.
const PAGES=['coach','clients','messages','all-plans','plans','cardio-plans','meal-plans','recipes','supplements','foods','reviews','review?id=layout_checkin_0','library','cardio-library','content','packages','invoices','sources','contact','settings'];

// Clients with long and short names, every package, a health warning, an intake, an expiry date and long plan names.
const PEOPLE=[
 {name:'Alexandria Montgomery-Featherstonehaugh',pkg:'coaching',goal:'Rebuild strength and lose 8 kg after two years off',access_expires_on:'2027-01-02'},
 {name:'عبد الرحمن بن محمد الكتبي',pkg:'coaching',goal:'زيادة القوة وخسارة الدهون'},
 {name:'Jo Li',pkg:'essential',goal:'Strength',status:'paused'},
 {name:'Kai Client',pkg:'coaching',goal:'Hypertrophy',status:'active'}
];
async function database({PGlite,bootstrap,migrations}){
 const db=await install(PGlite,bootstrap,migrations);await db.exec("set timezone='UTC'");await coachAccount(db);
 const longest=async(kind,where)=>(await one(db,`select id from panda_records where kind=$1 and data->>'status'='published' and ${where} order by length(data->>'name') desc,id limit 1`,[kind]))?.id;
 const cardio=await longest('programs',"data->>'plan_type'='cardio'"),training=await longest('programs',"coalesce(data->>'plan_type','')<>'cardio'"),food=await longest('nutrition_plans','true'),pills=await longest('supplement_templates','true');
 assert(cardio&&training&&food&&pills,'seeded plans');
 for(const [i,p] of PEOPLE.entries()){
  const uid=id(i+1),full=p.pkg==='coaching',{pkg,...extra}=p;
  await db.query('insert into auth.users(id) values($1)',[uid]);
  await db.query('select panda_register_client($1,$2,$3)',[uid,'client.layout'+(i+1),JSON.stringify(profile(uid,await plans(db,pkg),{...extra,status:'onboarding'}))]);
  await db.query('update panda_accounts set must_change_password=false where user_id=$1',[uid]);
  if(!i)await save(db,uid,[{kind:'client_intake',id:uid,data:filled(uid),revision:0}],'Updated intake questionnaire');
  await db.query("update panda_records set data=data||$2::jsonb where kind='clients' and id=$1",[uid,JSON.stringify({status:p.status||'active',program_id:training,cardio_id:i%2?'':cardio,...(full?{nutrition_id:food,supplement_template_id:pills}:{})})]);
  if(full){
   const week='2026-12-'+String(7+7*(i%2)).padStart(2,'0'),rid='layout_checkin_'+i;
   await db.query("insert into panda_records(kind,id,owner_id,data) values('checkins',$1,$2,$3)",[rid,uid,JSON.stringify({id:rid,client_id:uid,date:week,week,weight:81.5,adherence:80,energy:4,sleep_hours:7.5,sleep_quality:4,hunger:3,digestion:4,stress:2,training_days:3,training:'Good week',nutrition:'',wins:'',challenges:'',questions:'',status:i?'reviewed':'submitted',coach_feedback:i?'Well done':''})]);
  }
  const inv='layout_invoice_'+i;
  await db.query("insert into panda_records(kind,id,owner_id,data) values('invoices',$1,$2,$3)",[inv,uid,JSON.stringify({id:inv,number:'TWP-2026-00'+(i+1),client_id:uid,date:'2026-12-0'+(i+1),currency:'AED',lines:[{name:'Coaching',quantity:1,price:1250}],discount:0,tax:5,notes:''})]);
 }
 // Two weeks behind them, with a log or without: the overview shows a group for each, with every kind of day.
 await old(db);await longAgo(db);await db.query("update panda_records set data=data||'{\"start_date\":\"2026-01-02\",\"phone\":\"+971501234567\",\"timezone\":\"UTC\"}' where kind='clients'");
 const today=(await one(db,'select current_date::text d')).d;await days(db,id(1),[null,null,null,null,40,100,'skip'],today);await days(db,id(2),[95,100,85,90,88,92,100],today);await days(db,id(4),[20,35,40,30,null,45,10],today);
 // The health log on, as npm run health:on:dev sets it, and one new report: the row shows its warning and button.
 await one(db,'select panda_private.health_log_switch(true,true) r');
 await as(db,COACH,()=>db.query('select panda_health_report($1,$2,$3,null)',[id(90),id(1),JSON.stringify({type:'injury',area:'knee',side:'left',started_on:'2026-12-01',effect:'all',note:'Hurts on stairs'})]));
 return db;
}

// Runs in the page. Returns the problems found as text.
//  - overlap: two controls, or a control and a text, that cover each other by more than 1 px.
//  - cut off: a control or text that ends outside the window or outside a box that hides what does not fit,
//    or a text shortened with "…". A list the user can scroll sideways is allowed (except where noScroll says so).
//  - icon: a control without visible words (a count is not a name) that has no tooltip or no name.
function inspect({scope,noScroll}){
 const root=document.querySelector(scope);if(!root)return ['missing '+scope];
 const out=new Set(),vw=document.documentElement.clientWidth,shown=el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true});
 const words=el=>(el.innerText||'').replace(/\s+/g,' ').trim();
 const name=el=>{const t=el.getAttribute('title')||el.getAttribute('aria-label')||words(el)||el.getAttribute('placeholder')||'';return `${el.tagName.toLowerCase()}${el.classList.length?'.'+[...el.classList].slice(0,2).join('.'):''} "${t.slice(0,40)}"`;};
 // A bar fixed to the window lies over the page on purpose: only things in the same layer are compared.
 const layer=el=>{for(let p=el;p;p=p.parentElement)if(/fixed|sticky/.test(getComputedStyle(p).position))return p;return null;};
 const hides=v=>v==='hidden'||v==='clip',scrolls=v=>v==='auto'||v==='scroll';
 // The visible part of a box, and whether something hides the rest sideways.
 const visible=(el,rect)=>{let {left,right,top,bottom}=rect,cut=null;const inside=right-left;
  for(let p=el;p&&p!==document.documentElement;p=p.parentElement){const s=getComputedStyle(p);if(p===el&&!hides(s.overflowX))continue;
   if(s.overflowX==='visible'&&s.overflowY==='visible')continue;const b=p.getBoundingClientRect();
   if(hides(s.overflowX)&&(rect.left<b.left-1||rect.right>b.right+1))cut=cut||p;
   if(scrolls(s.overflowX)&&p.scrollWidth>p.clientWidth+1){rect={...rect,left:Math.max(rect.left,b.left),right:Math.min(rect.right,b.right)};}
   left=Math.max(left,b.left);right=Math.min(right,b.right);top=Math.max(top,b.top);bottom=Math.min(bottom,b.bottom);}
  if(!cut&&(rect.left<-1||rect.right>vw+1))cut=document.body;
  return {left,right,top,bottom,cut,empty:inside<=0||right-left<=1||bottom-top<=1};};
 const controls=[...root.querySelectorAll('button,a[href],input,textarea,select,[role=button],summary')].filter(el=>!el.matches('.select-native,.studio-file,[type=hidden],[type=file]')&&shown(el));
 const items=controls.map(el=>({el,control:true,box:visible(el,el.getBoundingClientRect())}));
 const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 for(let node;(node=walk.nextNode());){
  const el=node.parentElement;if(!node.data.trim()||!el||el.closest('script,style,option,svg,.select-native,textarea')||!shown(el))continue;
  const range=document.createRange();range.selectNodeContents(node);
  // Text meant only for screen readers sits in a box of 1 px.
  if([...range.getClientRects()].every(r=>r.width<1||r.height<1)||el.getBoundingClientRect().width<=1)continue;
  for(let p=el;p&&p!==root.parentElement;p=p.parentElement)if(getComputedStyle(p).textOverflow==='ellipsis'&&p.scrollWidth>p.clientWidth+1)out.add('cut off: shortened text "'+node.data.trim().slice(0,40)+'"');
  for(const r of range.getClientRects())if(r.width>1&&r.height>1)items.push({el,node,control:false,box:visible(el,{left:r.left,right:r.right,top:r.top+2,bottom:r.bottom-2})});
 }
 for(const x of items){if(!x.box.cut)continue;out.add(`cut off: ${x.control?name(x.el):'text "'+x.node.data.trim().slice(0,40)+'"'} by ${x.box.cut===document.body?'the window':name(x.box.cut)}`);}
 for(const x of items)x.layer=layer(x.el);
 const live=items.filter(x=>!x.box.empty).sort((a,b)=>a.box.top-b.box.top);
 for(let i=0;i<live.length;i++)for(let j=i+1;j<live.length;j++){const a=live[i],b=live[j];if(b.box.top>=a.box.bottom-1)break;
  if(a.layer!==b.layer||!a.control&&!b.control||a.el.contains(b.el)||b.el.contains(a.el))continue;
  const w=Math.min(a.box.right,b.box.right)-Math.max(a.box.left,b.box.left),h=Math.min(a.box.bottom,b.box.bottom)-Math.max(a.box.top,b.box.top);
  if(w>1&&h>1){const s=x=>x.control?name(x.el):`text "${x.node.data.trim().slice(0,40)}"`;out.add(`overlap: ${s(a)} and ${s(b)} by ${Math.round(w)}x${Math.round(h)} px`);}}
 for(const el of controls){if(!el.matches('button,a,[role=button]')||/[^\d+\s]/.test(words(el)))continue;
  const label=(el.getAttribute('aria-label')||'').trim(),image=[...el.querySelectorAll('img[alt]')].some(x=>x.alt.trim());
  if(!label&&!image)out.add('icon without a name: '+el.outerHTML.slice(0,120));
  if(el.querySelector('svg')&&!el.querySelector('img')&&!(el.getAttribute('title')||'').trim())out.add('icon without a tooltip: '+name(el));}
 if(document.documentElement.scrollWidth>vw+1)out.add(`wider than the window: ${document.documentElement.scrollWidth} > ${vw}`);
 for(const el of noScroll?root.querySelectorAll(noScroll):[])if(el.scrollWidth>el.clientWidth+1)out.add(`scrolls sideways: ${name(el)} ${el.scrollWidth} > ${el.clientWidth}`);
 return [...out];
}

// Runs in the page: buttons and links whose words do not stand out from what is behind them (WCAG AA: 4.5 to 1, large or bold
// words and icons 3 to 1). A gradient counts as its least readable colour; a control on a photo is left out.
function faint(scope){
 const root=document.querySelector(scope);if(!root)return ['missing '+scope];
 // A page that is still fading in is measured as it will be.
 for(const a of document.getAnimations())try{a.finish();}catch{/* One without an end. */}
 const parse=x=>{const m=/rgba?\(([^)]+)\)/.exec(x);if(!m)return [0,0,0,0];const v=m[1].split(/[\s,/]+/).filter(Boolean).map(Number);return [v[0],v[1],v[2],v[3]??1];};
 const over=(a,b)=>[0,1,2].map(i=>a[i]*a[3]+b[i]*(1-a[3])),light=c=>{const [r,g,b]=c.map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;};
 const ratio=(a,b)=>{const [x,y]=[light(a),light(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05);};
 const behind=el=>{const up=[];for(let p=el;p;p=p.parentElement)up.unshift(getComputedStyle(p));let seen=[[255,255,255]];
  for(const s of up){const c=parse(s.backgroundColor);seen=seen.map(x=>over(c,x));const image=s.backgroundImage;if(image==='none')continue;if(/url\(/.test(image)){seen=null;break;}
   const stops=(image.match(/rgba?\([^)]+\)/g)||[]).map(parse);if(stops.length)seen=stops.flatMap(c=>seen.map(x=>over(c,x)));seen.sort((a,b)=>light(a)-light(b));if(seen.length>2)seen=[seen[0],seen.at(-1)];}
  return seen;};
 const out=new Set();
 for(const el of root.querySelectorAll('button,a[href],summary,[role=button]')){
  if(el.disabled||el.matches('[aria-disabled=true],.select-native')||!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
  const parts=[...new Set([...el.querySelectorAll('*')].concat(el).filter(x=>!x.closest('svg')&&[...x.childNodes].some(n=>n.nodeType===3&&n.data.trim())&&x.checkVisibility()&&x.getBoundingClientRect().width>1))];
  for(const x of parts.length?parts:[el]){const back=behind(x);if(!back)continue;const s=getComputedStyle(x),c=parse(s.color);let fade=1;for(let p=x;p;p=p.parentElement)fade*=Number(getComputedStyle(p).opacity);c[3]*=fade;
   const px=parseFloat(s.fontSize),big=!parts.length||px>=24||px>=18.5&&Number(s.fontWeight)>=700,worst=Math.min(...back.map(b=>ratio(over(c,b),b)));
   if(worst<(big?3:4.5))out.add(`${worst.toFixed(1)} ${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(x.innerText||el.getAttribute('aria-label')||'').trim().slice(0,40)}"`);}
 }
 return [...out];
}

// A person signed in, in a real browser: the coach, or options.user. open(language) returns a page with size(), go(),
// inspect() and shot(). options.data makes the database, options.route answers a request before the usual backend does.
async function stage({PGlite,bootstrap,migrations,root},html,{data=database,route:answer}={}){
 if(!process.env.CHROME_PATH&&process.env.PANDA_BROWSER)process.env.CHROME_PATH=process.env.PANDA_BROWSER;
 const cdp=pathToFileURL(path.join(root,'scripts/demo/cdp.mjs')).href;
 let {findChrome,launchChrome,openPage}=await import(cdp);
 if(!findChrome()){const edge=EDGE.find(p=>fs.existsSync(p));if(!edge)return null;process.env.CHROME_PATH=edge;({findChrome,launchChrome,openPage}=await import(cdp+'?edge'));}
 const db=await data({PGlite,bootstrap,migrations}),backends=new Map();
 // One database connection for everyone: one request at a time, whoever asks.
 let turn=Promise.resolve();const run=task=>{const p=turn.then(task);turn=p.catch(()=>{});return p;};
 const ask=(user,...request)=>run(async()=>await answer?.(db,user,...request)||(backends.get(user)||backends.set(user,backend(db,[],user)).get(user))(...request));
 const server=http.createServer((q,r)=>{const page=q.url.split('?')[0]==='/';r.writeHead(page?200:404,{'content-type':'text/html; charset=utf-8'});r.end(page?html:'');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const home=`http://127.0.0.1:${server.address().port}/`,conn=await launchChrome(),pages=[];
 async function open(language,{user=COACH,start='#/clients',ready="!!document.querySelector('[data-client-row]')&&PandaHealth.on",width=1290,height=900,mobile=false,scale=1}={}){
  const page=await openPage(conn,{width,height,scale,mobile});pages.push(page);
  await page.send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  // The database's day is UTC: the page's too, or the checks fail between midnight here and midnight UTC.
  await page.send('Emulation.setTimezoneOverride',{timezoneId:'UTC'});
  page.on('Fetch.requestPaused',async({requestId,request})=>{try{
   const u=new URL(request.url);if(request.url.startsWith(home)||/^(data|blob|about):/.test(u.protocol))return await page.send('Fetch.continueRequest',{requestId});
   if(u.origin!==API)return await page.send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'});
   const [status,data]=request.method==='OPTIONS'?[204]:await ask(user,u.pathname+u.search,request.postData?JSON.parse(request.postData):undefined);
   await page.send('Fetch.fulfillRequest',{requestId,responseCode:status,responseHeaders:[['access-control-allow-origin','*'],['access-control-allow-headers','*'],['access-control-allow-methods','*'],['content-type','application/json']].map(([name,value])=>({name,value})),...(data===undefined?{}:{body:Buffer.from(JSON.stringify(data)).toString('base64')})});
  }catch{/* The page was closed while answering. */}});
  const session={project:API,session:{access_token:'h.'+Buffer.from('{"iat":1}').toString('base64')+'.s',refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+36e3,user:{id:user}}};
  await page.send('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.origin==='${new URL(home).origin}'){localStorage.setItem('panda:connection:v1',${JSON.stringify(JSON.stringify({supabaseUrl:API,publishableKey:'sb_publishable_test',authDomain:'accounts.panda.invalid',mode:'online'}))});localStorage.setItem('panda.presentation.v1',${JSON.stringify(JSON.stringify({language,imagery:'male',confirmed:true}))});sessionStorage.setItem('panda:session:v1',${JSON.stringify(JSON.stringify(session))});}`});
  const until=async(test,label)=>{for(let i=0;i<600;i++){if(await page.eval(test).catch(()=>false))return;await sleep(50);}throw Error('Timed out: '+label+' · '+await page.eval('document.querySelector("#main")?.innerText.slice(0,300)').catch(()=>''));};
  await page.send('Page.navigate',{url:home+start});
  await until(ready,start+' in '+language);
  await page.eval("(()=>{const s=document.createElement('style');s.textContent='*,*::before,*::after{transition:none!important;animation:none!important}';document.head.append(s);return document.fonts.ready.then(()=>true);})()");
  return Object.assign(page,{until,
   size:async(width,height=900)=>{await page.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile});await page.eval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');},
   go:async(route,ready="!!document.querySelector('#main h1')")=>{await page.eval(`location.hash='#/${route}'`);await until(`PandaPortal.getRoute()==='${route.split('?')[0]}'&&(${ready})`,route);await sleep(150);},
   inspect:(scope='#main',noScroll='')=>page.eval(`(${inspect})(${JSON.stringify({scope,noScroll})})`),
   shot:async(file,clip)=>{const r=await page.send('Page.captureScreenshot',{format:'png',...(clip?{clip:{...clip,scale:1},captureBeyondViewport:true}:{})});fs.writeFileSync(file,Buffer.from(r.data,'base64'));}});
 }
 return {db,run,open,async close(){for(const p of pages)await p.close();await conn.close();await new Promise(r=>{server.closeAllConnections();server.close(r);});await db.close();}};
}

// On a phone everything the coach taps is at least 48 px and every text at least 14 px: each page, one client with every
// part open, the editors with every day open, and the dialogs. Arrows that mean "go on" and "back" follow the language.
const DIALOGS=[['clients','client-new'],['all-plans','plan-kind'],['foods','food-edit'],['packages','package-edit'],['invoices','invoice-edit'],['supplements','supplement-edit'],['all-plans','calculator'],['client?id='+id(1)+'&part=plans','client-plans'],['client?id='+id(1)+'&part=plans','plan-choose'],['client?id='+id(1)+'&part=plans','plan-copy-choose'],['client?id='+id(1)+'&part=plans','plan-own-new][data-kind=supplements'],['client?id='+id(1),'client-edit'],['client?id='+id(1),'account-access']];
async function sizes(page,language){
 const {helpers:{small}}=require('./phone.cjs'),ok=async(scope,where)=>{assert.deepEqual(await page.eval(`(${small})(${JSON.stringify(scope)})`),[],`${where}, ${language}, on a phone`);assert.deepEqual(await page.eval(`(${faint})(${JSON.stringify(scope)})`),[],`${where}, ${language}: every button can be read`);};
 const open=scope=>page.eval(`document.querySelectorAll('${scope} details').forEach(d=>{d.open=true;})`);
 const arrows=async where=>{const seen=await page.eval("[...document.querySelectorAll('#main .icon-flip,#modal .icon-flip')].filter(x=>x.checkVisibility()).map(x=>getComputedStyle(x).transform)");assert(seen.every(x=>x===(language==='ar'?'matrix(-1, 0, 0, 1, 0, 0)':'none')),where+': '+[...new Set(seen)]);return seen.length;};
 let turned=0;
 for(const route of PAGES){await page.go(route);turned+=await arrows(route);for(const width of [360,390]){await page.size(width);await ok('#main',route+' at '+width);}}
 assert(turned>5,'arrows were seen: '+turned);
 await page.go('client?id='+id(1),`!!document.querySelector('[data-client-page="${id(1)}"]')`);await open('#main');await page.until("[...document.querySelectorAll('[data-part-body]')].every(x=>x.innerHTML&&!/Loading…|جار/.test(x.textContent))",'every part open');await ok('#main','one client');
 for(const route of ['plans','cardio-plans','meal-plans']){
  await page.go(route,"!!document.querySelector('#main [data-action=plan-edit]')");await page.eval("document.querySelector('#main [data-action=plan-edit]').click()");await page.until("!!document.querySelector('[data-editor-day]')",'the editor');await open('#main');await ok('#main','editor of '+route);
  assert.equal(await page.eval("(()=>{scrollTo(0,document.documentElement.scrollHeight/2);const r=document.querySelector('[data-action=editor-save]').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;})()"),true,'Save plan is in view in the middle of '+route);
 }
 // A plan for one client: who it is for stays above, both ways to save stay below.
 {await page.go('client?id='+id(1)+'&part=plans',"!!document.querySelector('[data-action=plan-own-new][data-kind=training]')");await page.eval("document.querySelector('[data-action=plan-own-new][data-kind=training]').click()");await page.until("!!document.querySelector('[data-plan-client]')",'the editor for a client');await ok('#main','editor for a client');
  assert.deepEqual(await page.eval("(()=>{scrollTo(0,document.documentElement.scrollHeight/2);return ['[data-plan-client]','[data-action=editor-draft]','[data-action=editor-assign],[data-action=editor-draft]'].map(q=>{const r=document.querySelector(q).getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;});})()"),[true,true,true],'the client and the buttons stay in view');
  await page.eval("window.confirm=()=>true;true");}
 for(const [route,action] of DIALOGS){
  await page.go(route,`!!document.querySelector('[data-action=${action}]')`);await page.eval(`document.querySelector('[data-action=${action}]').click()`);await page.until("document.querySelector('#modal').open",action);await open('#modal');await ok('#modal','dialog '+action);// Closing goes one step back in the browser's history: wait for it before the next page.
  await page.eval('new Promise(done=>{addEventListener("popstate",()=>done(true),{once:true});setTimeout(()=>done(true),400);PandaUI.close();})');
 }
}
// Foods, Check-ins and Invoices are cards on a small screen: nothing scrolls sideways at any width, every value stands under
// its column's name in the reader's language, and the search still hides what does not match.
async function cards(page,language){
 for(const route of ['foods','reviews','invoices']){
  await page.go(route);for(const width of [360,390,480,600,768,900,960,961,1024])await page.size(width).then(async()=>assert.deepEqual(await page.inspect('#main','.table-wrap'),[],`${route}, ${language}, ${width} px`));
  if(route==='reviews'){assert.deepEqual(await page.eval("[document.querySelectorAll('#main table').length,document.querySelectorAll('#main [data-checkin-row]').length>1]"),[0,true]);continue;}
  const read=()=>page.eval("(()=>{const row=document.querySelector('#main .table-cards tbody tr');return {head:document.querySelector('#main .table-cards thead').checkVisibility(),row:getComputedStyle(row).display,names:[...document.querySelectorAll('#main .table-cards th')].map(x=>x.textContent.trim()).slice(1,-1),labels:[...row.querySelectorAll('td[data-label]')].map(x=>x.dataset.label),shown:[...row.querySelectorAll('td[data-label]')].map(x=>getComputedStyle(x,'::before').content.replace(/^\"|\"$/g,''))};})()");
  await page.size(390);let x=await read();assert.deepEqual([x.head,x.row],[false,'grid'],route);assert.equal(x.labels.length,route==='foods'?7:3);assert.deepEqual(x.shown,x.labels);assert.deepEqual(x.labels,x.names,'the names of the columns');
  if(language==='ar')assert.doesNotMatch(x.labels.join(' '),/[A-Za-z]/);else assert(x.labels.includes(route==='foods'?'Protein':'Amount'));
  await page.size(1290);x=await read();assert.deepEqual([x.head,x.row],[true,'table-row'],route+' on a wide screen');assert(x.shown.every(v=>v==='none'));
 }
 await page.go('foods');await page.size(390);
 const rows=find=>page.eval(`(()=>{const q=document.querySelector('[data-table-search="food-table"]');q.value=${JSON.stringify(find)};q.dispatchEvent(new Event('input',{bubbles:true}));const all=[...document.querySelectorAll('#food-table tbody tr')],seen=all.filter(r=>r.checkVisibility());return [all.length,seen.length,seen.every(r=>r.textContent.toLowerCase().includes(${JSON.stringify(find)}))];})()`);
 const [all,some,match]=await rows(language==='ar'?'توفو':'tofu');assert(some>0&&some<all&&match,`the search shows ${some} of ${all}`);assert.deepEqual((await rows('')).slice(0,2),[all,all]);
}
// A window that opens in the same moment as another one closes: the browser reports the closing later. The start password
// of a new client must still be there, and must be gone when its own window closes.
async function secret(page){
 const read="new Promise(done=>setTimeout(()=>{const x=document.querySelector('[name=\"issued_password\"]');done([document.querySelector('#modal').open,x?.value||'',document.body.classList.contains('modal-open')]);},300))";
 await page.eval("PandaUI.modal('Add a client','<form></form>');PandaUI.close();PandaPortal.render();PandaAccountUI.credentials('new.client','Start-Password-1');");
 assert.deepEqual(await page.eval(read),[true,'Start-Password-1',true]);await page.eval('PandaUI.close()');assert.deepEqual(await page.eval(read),[false,'',false]);
}
async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const s=await stage({PGlite,bootstrap,migrations,root},html);
 assert(s,'The layout check needs Google Chrome or Microsoft Edge. Install one, or set PANDA_BROWSER to a Chromium-based browser.');
 try{
  const windows=[];for(let w=360;w<=1920;w+=40)windows.push(w);windows.push(1024,1290,1366,1920);
  for(const language of ['en','ar']){
   const page=await s.open(language);
   assert.equal(await page.eval('document.documentElement.dir||document.body.dir||getComputedStyle(document.body).direction'),language==='ar'?'rtl':'ltr');
   assert.equal(await page.eval("document.querySelectorAll('[data-client-row]').length"),PEOPLE.length);
   for(const width of windows){await page.size(width);assert.deepEqual(await page.inspect('body','.client-rows'),[],`Clients, ${language}, ${width} px`);}
   for(const route of PAGES){await page.go(route);for(const width of [1024,1290,1440]){await page.size(width);assert.deepEqual(await page.inspect('body','.table-wrap'),[],`${route}, ${language}, ${width} px`);}}
   // Each of the five tabs at the bottom of the coach's phone opens the page it names ("Plans" opened Messages).
   await page.size(390);for(const [name,route] of [['Clients','clients'],['Messages','messages'],['Plans','all-plans'],['Library','sources'],['Overview','coach']]){const word={Clients:'العملاء',Messages:'الرسائل',Plans:'الخطط',Library:'المكتبة',Overview:'نظرة عامة'};
    await page.eval(`[...document.querySelectorAll('#mobile-nav a')].find(a=>a.innerText.trim()===${JSON.stringify(language==='ar'?word[name]:name)}).click()`);await page.until(`PandaPortal.getRoute()==='${route}'`,`the ${name} tab opens ${route}`);}
   await sizes(page,language);await cards(page,language);if(language==='en')await secret(page);
   // The coloured list, and one client's page with every part open, from a phone to a wide screen.
   const some=[360,390,600,768,900,1024,1290,1440,1920];
   await page.go('coach',"document.querySelectorAll('#main [data-client-row]').length===2");
   for(const width of some){await page.size(width);assert.deepEqual(await page.inspect('body',width<1024?'':'.table-wrap'),[],`overview, ${language}, ${width} px`);}
   for(const n of [1,2]){
    await page.go('client?id='+id(n),`!!document.querySelector('[data-client-page="${id(n)}"]')`);
    await page.eval("document.querySelectorAll('[data-client-part]').forEach(x=>{x.open=true;})");
    await page.until("document.querySelectorAll('[data-client-part]').length===6&&[...document.querySelectorAll('[data-part-body]')].every(x=>x.innerHTML&&!/Loading…|جار/.test(x.textContent))&&!!document.querySelector('.score-chart')",'every part open');
    for(const width of some){await page.size(width);assert.deepEqual(await page.inspect('body',width<1024?'':'.table-wrap'),[],`client page ${n}, ${language}, ${width} px`);}
   }
   // The same for the contrast check: a green button without its green.
   if(language==='en'){
    await page.go('supplements');assert.deepEqual(await page.eval(`(${faint})('#main')`),[]);await page.eval("(()=>{const s=document.createElement('style');s.id='pale';s.textContent='.panel-head>.btn.primary{background:transparent!important}';document.head.append(s);})()");
    const pale=await page.eval(`(${faint})('#main')`);assert(pale.some(x=>/New plan template/.test(x)),'the check must see it, found: '+JSON.stringify(pale));await page.eval("document.querySelector('#pale').remove()");
   }
   // The check itself: a button pushed over the name must be reported.
   if(language==='en'){
    await page.go('clients',"!!document.querySelector('[data-client-row]')");await page.size(390);
    await page.eval("(()=>{const s=document.createElement('style');s.id='old';s.textContent='.client-row>.btn{margin-inline-start:-160px!important}';document.head.append(s);})()");
    const old=await page.inspect('#main');assert(old.some(x=>/^overlap: /.test(x)),'the check must see the overlap, found: '+JSON.stringify(old));
   }
  }
  pass('In a real browser, English and Arabic: the words of every button and link of the coach stand out from what is behind them (4.5 to 1), on every page, in the editors, on a client\'s page and in the dialogs');
  pass('In a real browser, English and Arabic: on a phone the coach\'s five tabs open the page they name');
  pass('In a real browser, English and Arabic: Foods, Check-ins and Invoices never scroll sideways from 360 to 1024 px; up to 960 px each food and invoice is a card with its columns named, and the food search works on the cards');
  pass('In a real browser: the start password of a new client is shown when the form before it has just closed, and is wiped when its own window closes');
  pass('In a real browser on a phone, English and Arabic: every coach page, the page of one client, the plan editors and the dialogs have text of at least 14 px and controls of at least 48 px, Save plan stays in view, and arrows point the way the language reads');
  pass('In a real browser, English and Arabic: no client row overlaps, is cut off or widens the page from 360 to 1920 px');
  pass('In a real browser, English and Arabic: the Overview and a client\'s page with all six parts open have nothing overlapping or cut off from 360 to 1920 px');
  pass('In a real browser, English and Arabic: every coach page at 1024, 1290 and 1440 px has no overlapping or cut-off controls, no table that scrolls sideways, and a tooltip and a name on every icon button');
 }finally{await s.close();}
}
module.exports={ui,stage,faint,PAGES,COACH};
