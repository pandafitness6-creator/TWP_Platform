/* The coach's overview (migration 045): every client who is coached now, by colour, from the daily scores of the last 7
   finished days, and who stopped logging. The database works all of it out (panda_overview); this file only shows the
   answer, in words and icons as well as colours. It is asked for after the page is on screen, never with the portal's data,
   and leaves this browser's memory at sign-out. Nothing here sends a message: the WhatsApp button is a normal link. */
window.PandaOverview=(()=>{'use strict';
const C=PandaCloud,U=PandaUI,{esc:e,icon,btn,date}=U;
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 'Your clients':'عملاؤك','All clients':'كل العملاء','All':'الكل',
 'Not logging':'لا يسجّل','Logging, but behind':'يسجّل لكنه متأخر','Slipping':'يتراجع','On track':'على المسار','New':'جديد','Nothing planned':'لا شيء مخطط',
 'Red · 3 days or more in a row without a log':'أحمر · 3 أيام متتالية أو أكثر بلا تسجيل','Red · under 50% over the last 7 days':'أحمر · أقل من 50% خلال آخر 7 أيام','Yellow · 50 to 79%':'أصفر · من 50 إلى 79%','Green · 80% or more':'أخضر · 80% أو أكثر','Grey · the first 7 days, or not started yet':'رمادي · أول 7 أيام أو لم يبدأ بعد','Grey · the plans ask for nothing to log':'رمادي · الخطط لا تطلب تسجيل شيء',
 'Has not signed in yet':'لم يسجّل الدخول بعد','Still being set up':'ما زال قيد الإعداد','Starts on':'يبدأ في','First 7 days':'أول 7 أيام','No log yet':'لا يوجد تسجيل بعد',
 'Days without a log':'أيام بلا تسجيل','No log yesterday':'لا يوجد تسجيل أمس','Last log':'آخر تسجيل','No log in the last 30 days':'لا يوجد تسجيل خلال آخر 30 يوماً','Average':'المتوسط','Days logged':'أيام مسجّلة',
 'Last 7 days':'آخر 7 أيام','no log':'بلا تسجيل','not counted':'غير محسوب',
 'Open':'فتح','Message':'رسالة','Add WhatsApp number':'إضافة رقم واتساب','Check-in to review':'متابعة تنتظر المراجعة',
 'Search clients…':'ابحث عن عميل…','Search clients':'البحث عن العملاء','Filter by colour':'التصفية حسب اللون','No clients match.':'لا يوجد عملاء مطابقون.','Show all':'عرض الكل',
 'Not shown here':'غير معروض هنا','paused':'موقوف','archived':'مؤرشف','expired':'منتهي','No active clients yet.':'لا يوجد عملاء نشطون بعد.',
 'Loading the last 7 days…':'جار تحميل آخر 7 أيام…','The overview could not be loaded.':'تعذّر تحميل النظرة العامة.','Try again':'إعادة المحاولة','Could not be refreshed. Shown as of':'تعذّر التحديث. معروض كما كان في',
 'Say hello and see how they are doing.':'ألقِ التحية واطمئن عليه.','Checking who stopped logging…':'جار التحقق ممن توقف عن التسجيل…','Clients who stopped logging':'عملاء توقفوا عن التسجيل'
};
const arabic=()=>window.PandaExperience?.get().language==='ar',t=en=>arabic()?AR[en]||en:en;
// The groups, in the order shown: red first. Every one has its own word and its own icon.
const GROUPS=[['not_logging','red','close','Not logging','Red · 3 days or more in a row without a log'],['behind','red','info','Logging, but behind','Red · under 50% over the last 7 days'],['slipping','yellow','minus','Slipping','Yellow · 50 to 79%'],
 ['on_track','green','check','On track','Green · 80% or more'],['new','new','user','New','Grey · the first 7 days, or not started yet'],['no_plan','none','more','Nothing planned','Grey · the plans ask for nothing to log']];
const groupOf=l=>l.colour==='new'?'new':l.why,groupInfo=l=>GROUPS.find(g=>g[0]===groupOf(l))||GROUPS[4];
const FIRST=30;
const blank=()=>({status:'idle',lights:new Map(),out:null,at:0,late:false,stale:false});
let board=blank(),ask=0,running=null,filter='',query='',whole=false,last=null;
const isCoach=()=>C.ready&&C.account?.role==='coach';
function reset(){ask++;board=blank();running=null;filter='';query='';whole=false;last=null;}
// An answer for a session that has ended is thrown away. Without migration 045 the page keeps its earlier list.
function load(maxAge=60000){
 if(!isCoach())return Promise.resolve();
 if(running)return running;
 if(board.at&&!board.stale&&Date.now()-board.at<maxAge)return Promise.resolve();
 const mine=++ask;if(!board.lights.size)board={...blank(),status:board.status==='missing'?'missing':'loading'};
 const run=(async()=>{let next;
  try{const a=await C.overviewRPC('overview');if(!Array.isArray(a?.clients))throw Error();next={status:'ready',lights:new Map(a.clients.map(l=>[l.id,l])),out:a.left_out||{},at:Date.now(),late:false,stale:false};}
  catch(err){next=err.status===404||err.code==='PGRST202'?{...blank(),status:'missing',at:Date.now()}:board.lights.size?{...board,late:true}:{...blank(),status:'error'};}
  if(mine!==ask)return;board=next;running=null;window.dispatchEvent(new CustomEvent('panda:overview'));
 })();
 return running=run;
}
window.addEventListener('panda:cloud-status',event=>{
 if(['signed-out','password-required','setup','demo'].includes(event.detail))reset();
 // After the page is on screen, so Home never waits for it.
 else if(event.detail==='ready'&&isCoach())setTimeout(()=>load(),50);
 // A plan or a status that changed can change a colour: asked for again with the next refresh.
 else if(event.detail==='saved')board.stale=true;
});

// --- One client -----------------------------------------------------------------------------------------------------
const mark=l=>{const [,colour,ic,name]=groupInfo(l);return `<span class="light light-${colour}">${icon(ic)}<span>${e(t(name))}</span></span>`;};
const colon=(label,value)=>t(label)+': '+value;
// Why this colour, in numbers.
function reason(l,c){
 const parts=[];
 if(l.why==='signin')return t('Has not signed in yet');
 if(l.why==='setup')return t('Still being set up');
 if(l.why==='starts')return t('Starts on')+' '+date(c?.start_date);
 if(l.why==='no_plan')return t('Grey · the plans ask for nothing to log').split(' · ')[1];
 if(l.why==='first_week')parts.push(t('First 7 days'));
 if(l.quiet>=30&&!l.last_log)parts.push(t('No log in the last 30 days'));
 else if(l.quiet>1)parts.push(colon('Days without a log',l.quiet));
 else if(l.quiet===1)parts.push(t('No log yesterday'));
 if(l.quiet>1&&l.last_log)parts.push(t('Last log')+' '+date(l.last_log));
 if(l.why!=='not_logging'&&l.counted)parts.push(colon('Average',l.average+'%'),colon('Days logged',l.logged+' / '+l.counted));
 return parts.join(' · ')||t('No log yet');
}
const dayName=(iso,style)=>new Date(iso+'T12:00:00Z').toLocaleDateString(arabic()?'ar':'en-GB',{timeZone:'UTC',...style});
const said=s=>s==null?t('not counted'):s<0?t('no log'):s+'%';
// The last 7 finished days, oldest first. One hue: the length says how much, a cross says "no log".
function week(l){
 const days=l.week.map((s,i)=>[C.expiry.addDays(l.today,i-7),s]);
 return `<div class="light-week" role="img" aria-label="${e(t('Last 7 days')+': '+days.map(([d,s])=>dayName(d,{weekday:'short'})+' '+said(s)).join(', '))}">${days.map(([d,s])=>`<span class="light-day" title="${e(dayName(d,{weekday:'long',day:'numeric',month:'short'})+' · '+said(s))}"><span class="light-bar">${s==null?'<b class="is-out"></b>':s<0?`<b class="is-none">${icon('close')}</b>`:`<b style="height:${Math.max(3,s)}%"></b>`}</span><small>${e(dayName(d,{weekday:'narrow'}))}</small></span>`).join('')}</div>`;
}
const number=c=>String(c?.phone||'').replace(/\D/g,'');
// A normal link: it opens WhatsApp with this client's chat and an empty message.
const whatsapp=c=>number(c)?`<a class="btn" href="https://wa.me/${number(c)}" target="_blank" rel="noopener noreferrer" data-whatsapp>${icon('messages')}WhatsApp</a>`:'';
const addNumber=c=>btn('client-edit',e(t('Add WhatsApp number')),false,`data-id="${e(c.id)}"`);
const message=(c,primary=false)=>`<a class="btn ${primary?'primary':''}" href="#/messages?peer=${encodeURIComponent(c.id)}">${icon('messages')}${e(t('Message'))}</a>`;

// --- The list on the Overview page -------------------------------------------------------------------------------------
function rows(){
 const mine=new Map(last.clients.map(c=>[c.id,c])),order=new Map(GROUPS.map((g,i)=>[g[0],i]));
 // Paused or archived a moment ago: gone at once, before the next answer.
 return [...board.lights.values()].map(l=>[l,mine.get(l.id)]).filter(([,c])=>c&&['active','onboarding'].includes(c.status))
  .sort(([a,x],[b,y])=>order.get(groupOf(a))-order.get(groupOf(b))||(a.why==='not_logging'&&b.why==='not_logging'?b.quiet-a.quiet:(a.average??101)-(b.average??101))||x.name.localeCompare(y.name));
}
function card(l,c){
 const flag=last.flag(c),[,colour]=groupInfo(l);
 return `<article class="overview-client overview-light light-edge-${colour}" data-overview-client="${e(c.id)}" data-light="${e(groupOf(l))}">
<div class="overview-light-top"><div class="overview-client-identity"><span class="overview-avatar" aria-hidden="true" data-no-translate>${e(c.name.trim().split(/\s+/).map(x=>x[0]).slice(0,2).join(''))}</span><div><strong><a href="#/client?id=${encodeURIComponent(c.id)}" data-no-translate dir="auto">${e(c.name)}</a></strong><p class="caption">${e(last.package(c))}</p>${flag}</div></div>${l.counted?week(l):''}</div>
<p class="overview-why">${mark(l)}<span>${e(reason(l,c))}</span></p>
<div class="overview-client-bottom"><span class="caption">${last.pending(c)?e(t('Check-in to review')):''}</span><div class="actions"><a class="btn" href="#/client?id=${encodeURIComponent(c.id)}">${icon('user')}${e(t('Open'))}</a>${message(c)}${whatsapp(c)}</div></div></article>`;
}
function list(){
 const q=query.trim().toLowerCase(),found=rows().filter(([l,c])=>(!filter||groupOf(l)===filter)&&(!q||(c.name+' '+last.package(c)+' '+(c.goal||'')).toLowerCase().includes(q))),shown=whole?found:found.slice(0,FIRST);
 if(!found.length)return `<p class="muted" role="status">${e(t(board.lights.size?'No clients match.':'No active clients yet.'))}</p>`;
 return GROUPS.map(([key,colour,ic,name,rule])=>{const own=shown.filter(([l])=>groupOf(l)===key),all=found.filter(([l])=>groupOf(l)===key).length;return !own.length?'':`<section class="overview-group" data-overview-group="${key}"><div class="overview-group-head"><h3 class="light light-${colour}">${icon(ic)}<span>${e(t(name))} (${all})</span></h3><p class="caption">${e(t(rule))}</p></div><div class="overview-clients">${own.map(([l,c])=>card(l,c)).join('')}</div></section>`;}).join('')
  +(shown.length<found.length?`<div class="actions"><button type="button" class="btn" data-overview-all>${e(t('Show all'))} (${found.length})</button></div>`:'');
}
function filters(){
 const all=rows(),n=key=>all.filter(([l])=>groupOf(l)===key).length,chip=(key,label,count,extra='')=>`<button type="button" class="tab ${filter===key?'active':''}" data-overview-filter="${key}" aria-pressed="${filter===key}">${extra}<span>${e(label)} (${count})</span></button>`;
 return chip('',t('All'),all.length)+GROUPS.filter(([key])=>n(key)||filter===key).map(([key,colour,ic,name])=>chip(key,t(name),n(key),`<span class="light light-${colour}">${icon(ic)}</span>`)).join('');
}
function inside(){
 if(board.status==='error')return `<div class="notice danger" role="alert"><p>${e(t('The overview could not be loaded.'))}</p><div class="actions section"><button type="button" class="btn" data-overview-retry>${e(t('Try again'))}</button></div></div>`;
 if(board.status!=='ready')return `<p class="muted overview-wait" role="status">${e(t('Loading the last 7 days…'))}</p>`;
 const out=['paused','archived','expired'].filter(k=>board.out[k]).map(k=>t(k)+': '+board.out[k]);
 return (board.late?`<p class="notice warning" role="status">${e(t('Could not be refreshed. Shown as of'))} ${e(new Date(board.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}))} <button type="button" class="text-link" data-overview-retry>${e(t('Try again'))}</button></p>`:'')
  +`<div class="overview-tools"><input type="search" data-overview-search value="${e(query)}" placeholder="${e(t('Search clients…'))}" aria-label="${e(t('Search clients'))}"><div class="tabs" role="group" aria-label="${e(t('Filter by colour'))}">${filters()}</div></div><div data-overview-list>${list()}</div>`
  +(out.length?`<p class="caption overview-out">${e(t('Not shown here')+' · '+out.join(' · '))}</p>`:'');
}
// kit: the clients, and what a card shows from the portal's own data (26-portal.js). '' = show the earlier list.
function panel(kit){
 if(!isCoach()||board.status==='missing')return '';last=kit;load();
 return `<section class="panel overview-board"><div class="panel-head"><h2>${e(t('Your clients'))}</h2><a class="text-link" href="#/clients">${e(t('All clients'))} ${icon('arrow')}</a></div><div data-overview>${inside()}</div></section>`;
}
function paint(only=false){
 const root=document.querySelector('#main [data-overview]');if(!root||!last)return;
 if(!only){root.innerHTML=inside();U.enhance(root);return;}
 root.querySelector('[data-overview-list]').innerHTML=list();
 for(const b of root.querySelectorAll('[data-overview-filter]')){const on=b.dataset.overviewFilter===filter;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));}
}
document.addEventListener('input',event=>{const el=event.target;if(!el.matches?.('[data-overview-search]'))return;query=el.value;whole=false;el.defaultValue=el.value;paint(true);});
document.addEventListener('click',event=>{
 const el=event.target.closest?.('[data-overview-filter],[data-overview-all],[data-overview-retry]');if(!el)return;
 if(el.hasAttribute('data-overview-retry')){board.stale=true;if(board.status==='error')board=blank();const run=load();paint();run.then(()=>paint());return;}
 if(el.hasAttribute('data-overview-all'))whole=true;else{filter=el.dataset.overviewFilter;whole=false;}
 paint(true);
});

// --- The coach's attention list ------------------------------------------------------------------------------------------
function attentionItems(state){
 if(!isCoach()||board.status!=='ready')return [];
 return [...board.lights.values()].filter(l=>l.risk).map(l=>[l,state.clients.find(c=>c.id===l.id)]).filter(([,c])=>c&&['active','onboarding'].includes(c.status)).sort(([a],[b])=>b.quiet-a.quiet)
  .map(([l,c])=>({id:'quiet:'+c.id,kind:'action',icon:'clock',title:t('Not logging')+' · '+c.name,detail:reason(l,c)+'. '+t('Say hello and see how they are doing.'),cta:t('Message'),route:'messages?peer='+encodeURIComponent(c.id),more:whatsapp(c)||addNumber(c)}));
}
const checking=()=>isCoach()&&['idle','loading'].includes(board.status);
for(const [k,v] of Object.entries(AR))if(!Object.hasOwn(window.PandaI18n.dictionary,k))window.PandaI18n.dictionary[k]=v;
return {AR,t,load,panel,paint,mark,reason,week,dayName,said,whatsapp,addNumber,message,attentionItems,checking,light:id=>board.lights.get(id)||null,get status(){return board.status;}};
})();
