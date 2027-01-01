/* The coach's Overview (who needs the coach today, worst first, with one short reason) and the Clients page (everyone, one
   line each). The colours come from the daily scores of the last 7 finished days: the database works them out
   (panda_overview, migration 045) and this file shows the answer, in words and icons as well as colours. It is asked for
   after the page is on screen, never with the portal's data, and leaves this browser's memory at sign-out. What the portal
   already knows (check-ins, access that ends, health reports) is shown at once. Nothing here saves or sends anything. */
window.PandaOverview=(()=>{'use strict';
const C=PandaCloud,U=PandaUI,{esc:e,icon,btn,date}=U;
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 'Overview':'نظرة عامة','Needs you today':'يحتاجونك اليوم','Nobody needs you today.':'لا أحد يحتاجك اليوم.','See all clients':'عرض كل العملاء','Check-in reviews':'مراجعات المتابعة','Waiting for you':'بانتظارك','All reviewed':'تمت مراجعة الكل','More':'المزيد','Clients':'العملاء',
 'Health answer to check':'إجابة صحية تحتاج مراجعة','Health answer: check the plan':'إجابة صحية: راجع الخطة','Needs a nutrition plan':'يحتاج إلى خطة تغذية',
 'Read these before you continue':'اقرأ هذه قبل المتابعة','Health answers in the intake':'الإجابات الصحية في الاستبيان','All answers of the intake':'كل إجابات الاستبيان','I have read these answers.':'قرأت هذه الإجابات.','Assign and make active':'تخصيص وتفعيل العميل','The client already has a plan. Check it against these answers.':'لدى العميل خطة بالفعل. راجعها وفق هذه الإجابات.','No log for {n} days':'أيام بلا تسجيل: {n}','Behind: {n}% this week':'متأخر: {n}% هذا الأسبوع','Slipping: {n}% this week':'يتراجع: {n}% هذا الأسبوع','On track: {n}% this week':'على المسار: {n}% هذا الأسبوع','Check-in to review':'متابعة تنتظر المراجعة','Access has ended':'انتهى الوصول','Access ends today':'ينتهي الوصول اليوم','Access ends tomorrow':'ينتهي الوصول غداً','Access ends in {n} days':'أيام حتى انتهاء الوصول: {n}',
 'Red':'أحمر','Yellow':'أصفر','Green':'أخضر','Grey':'رمادي','ends':'تنتهي في','ended':'انتهت في','no end date':'بدون تاريخ انتهاء','Review':'مراجعة','Active':'نشط','Paused':'موقوف','Archived':'مؤرشف','Checking…':'جار التحقق…','Intake to check':'استبيان بانتظار المراجعة','Intake checked, make active':'راجعت الاستبيان، فعّل العميل','Make active':'تفعيل العميل','The client is active now.':'العميل نشط الآن.','Fill in what is missing. An active client needs these numbers.':'املأ ما ينقص. يحتاج العميل النشط إلى هذه الأرقام.','The client answered yes to a health question. Read the answers before you continue.':'أجاب العميل بنعم على سؤال صحي. اقرأ الإجابات قبل المتابعة.','Read the answers':'قراءة الإجابات','This client has no intake to check now.':'لا يوجد استبيان للمراجعة لهذا العميل الآن.','The intake and the profile differ':'الاستبيان والملف مختلفان','Intake not finished':'لم يكتمل الاستبيان','Checking the last 7 days…':'جار التحقق من آخر 7 أيام…',
 'All':'الكل','Needs you':'يحتاجونك','Show':'عرض','No clients yet.':'لا يوجد عملاء بعد.',
 'Not logging':'لا يسجّل','Logging, but behind':'يسجّل لكنه متأخر','Slipping':'يتراجع','On track':'على المسار','New':'جديد','Nothing planned':'لا شيء مخطط','The plans ask for nothing to log':'الخطط لا تطلب تسجيل شيء',
 'Has not signed in yet':'لم يسجّل الدخول بعد','Still being set up':'ما زال قيد الإعداد','Starts on':'يبدأ في','First 7 days':'أول 7 أيام','No log yet':'لا يوجد تسجيل بعد',
 'Days without a log':'أيام بلا تسجيل','No log yesterday':'لا يوجد تسجيل أمس','Last log':'آخر تسجيل','No log in the last 30 days':'لا يوجد تسجيل خلال آخر 30 يوماً','Average':'المتوسط','Days logged':'أيام مسجّلة',
 'Last 7 days':'آخر 7 أيام','no log':'بلا تسجيل','not counted':'غير محسوب',
 'Open':'فتح','Message':'رسالة','Add WhatsApp number':'إضافة رقم واتساب',
 'Search clients…':'ابحث عن عميل…','Search clients':'البحث عن العملاء','No clients match.':'لا يوجد عملاء مطابقون.','Show all':'عرض الكل',
 'paused':'موقوف','archived':'مؤرشف','expired':'منتهي',
 'The overview could not be loaded.':'تعذّر تحميل النظرة العامة.','Try again':'إعادة المحاولة','Could not be refreshed. Shown as of':'تعذّر التحديث. معروض كما كان في',
 'Say hello and see how they are doing.':'ألقِ التحية واطمئن عليه.','Checking who stopped logging…':'جار التحقق ممن توقف عن التسجيل…'
};
const arabic=()=>window.PandaExperience?.get().language==='ar',t=en=>arabic()?AR[en]||en:en;
// The groups, in the order shown: red first. Every one has its own word and its own icon.
const GROUPS=[['not_logging','red','close','Not logging'],['behind','red','info','Logging, but behind'],['slipping','yellow','minus','Slipping'],['on_track','green','check','On track'],['new','new','user','New'],['no_plan','none','more','Nothing planned']];
const groupOf=l=>l.colour==='new'?'new':l.why,groupInfo=l=>GROUPS.find(g=>g[0]===groupOf(l))||GROUPS[4];
const FIRST=30;
const blank=()=>({status:'idle',lights:new Map(),at:0,late:false,stale:false});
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
  try{const a=await C.overviewRPC('overview');if(!Array.isArray(a?.clients))throw Error();next={status:'ready',lights:new Map(a.clients.map(l=>[l.id,l])),at:Date.now(),late:false,stale:false};}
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
 if(l.why==='needs_plan')return PandaPlans.waiting(PandaServices.get(),c,l);
 if(l.why==='starts')return t('Starts on')+' '+date(c?.start_date);
 if(l.why==='no_plan')return t('The plans ask for nothing to log');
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

// --- Who needs the coach today -----------------------------------------------------------------------------------------
const fill=(text,n)=>t(text).replace('{n}',n);
const coached=c=>['active','onboarding'].includes(c.status),daysLeft=c=>window.PandaClientPage.daysLeft(c);
// The reasons, worst first: health before anything else, then who is lost, then what waits for the coach.
const RANK={health:1,flag:2,not_logging:3,behind:4,ended:5,review:6,intake:7,plan:8,food:9,slipping:10,ending:11};
function facts(){
 const s=last.state(),health=new Map(),review=new Map();
 for(const x of PandaHealth.attentionItems())if(x.client&&!health.has(x.client))health.set(x.client,x.short);
 for(const x of s.checkins)if(x.status==='submitted'&&(!review.has(x.client_id)||x.week<review.get(x.client_id).week))review.set(x.client_id,x);
 return {s,health,review};
}
// The answers are in and there is no plan to wait for. Without one, assigning the first plan makes the client active.
const ready=(s,c)=>c.status==='onboarding'&&PandaIntake.find(s,c.id)?.status==='submitted'&&!PandaPlans.missing(s,c);
const activate=c=>btn('client-activate',e(t('Intake checked, make active')),true,`data-id="${e(c.id)}" aria-label="${e(t('Intake checked, make active')+' · '+c.name)}"`);
// One client: the colour, one short reason, and what the button does. key: '' = nothing to do today.
function entry(c,f){
 const l=coached(c)?board.lights.get(c.id):null,d=daysLeft(c),out=[],add=(key,tone,text,more={})=>out.push({key,tone,text,...more});
 if(coached(c)){
  if(f.health.has(c.id))add('health','red',f.health.get(c.id),{part:'health'});
  const x=PandaIntake.find(f.s,c.id);
  // Until the coach has confirmed reading these answers (intake_read). While the client is set up and has a plan already, every health answer counts.
  const planned=PandaIntake.planned(c),fresh=c.status==='onboarding'||x?.submitted_at&&Date.now()-Date.parse(x.submitted_at)<7*864e5;
  if(x&&fresh&&!(x.submitted_at&&c.intake_read===x.submitted_at)&&(PandaIntake.flagged(x)||planned&&c.status==='onboarding'&&x.status==='submitted'&&PandaIntake.concerns(x).length))add('flag',PandaIntake.flagged(x)?'red':'yellow',t(planned?'Health answer: check the plan':'Health answer to check'),{part:'health'});
  if(l?.risk||l?.why==='not_logging')add('not_logging','red',l.quiet>=30&&!l.last_log?t('No log in the last 30 days'):fill('No log for {n} days',l.quiet),{part:'progress'});
  else if(l?.why==='behind')add('behind','red',fill('Behind: {n}% this week',l.average),{part:'progress'});
  else if(l?.why==='slipping')add('slipping','yellow',fill('Slipping: {n}% this week',l.average),{part:'progress'});
  if(f.review.has(c.id))add('review','yellow',t('Check-in to review'),{review:f.review.get(c.id).id});
  // No training plan yet (migration 056): until the coach assigns one.
  if(PandaPlans.missing(f.s,c))add('plan','yellow',PandaPlans.waiting(f.s,c,l),{part:'plans'});
  // A package with more in it, after an upgrade for example: training is there, something to eat by is not.
  if(PandaClientPlans.needsNutrition(f.s,c))add('food','yellow',t('Needs a nutrition plan'),{part:'plans'});
  // The answers are in: the client stays here until the coach has read them, and assigns a plan or makes the client active.
  if(c.status==='onboarding'&&x?.status==='submitted')add('intake','yellow',t('Intake to check'),{part:'health',ready:ready(f.s,c)});
  else if(PandaIntake.differences(x,c).length)add('intake','yellow',t('The intake and the profile differ'),{part:'health'});
  if(c.access_expires_on&&d<0)add('ended','red',t('Access has ended'),{part:'access'});
  else if(c.access_expires_on&&d<=7)add('ending','yellow',d===0?t('Access ends today'):d===1?t('Access ends tomorrow'):fill('Access ends in {n} days',d),{part:'access'});
 }
 out.sort((a,b)=>RANK[a.key]-RANK[b.key]);
 // The list shows one reason. That a client waits for a plan is always said, and whether the questions are still open.
 const plan=out.find(x=>x.key==='plan'),unfinished=!!plan&&PandaIntake.unfinished(PandaIntake.find(f.s,c.id),c);
 if(out.length)return {c,l,all:out,...out[0],unfinished,ready:out.some(x=>x.ready),also:[plan&&plan!==out[0]?plan.text:'',unfinished?t('Intake not finished'):''].filter(Boolean)};
 const rest=(tone,text,group='')=>({c,l,key:'',group,tone,text});
 if(!coached(c))return rest('none',t(c.status==='archived'?'Archived':'Paused'),c.status);
 const open=PandaIntake.unfinished(PandaIntake.find(f.s,c.id),c);
 if(open&&(!l||l.why!=='on_track'))return {...rest('new',t('Intake not finished'),l?.colour==='new'?'new':''),unfinished:true};
 if(!l)return rest('none',board.status==='ready'||board.status==='missing'||!isCoach()?t(c.status==='onboarding'?'Still being set up':'Active'):t('Checking…'));
 if(l.colour==='new')return rest('new',reason(l,c).split(' · ')[0],'new');
 if(l.why==='on_track')return rest('green',fill('On track: {n}% this week',l.average),'on_track');
 return rest('none',t('Nothing planned'));
}
function entries(){
 const f=facts(),worst=(a,b)=>(RANK[a.key]||12)-(RANK[b.key]||12)||(a.c.status==='paused'||a.c.status==='archived')-(b.c.status==='paused'||b.c.status==='archived')||(!a.key?0:a.key==='not_logging'?b.l.quiet-a.l.quiet:(a.l?.average??101)-(b.l?.average??101))||a.c.name.localeCompare(b.c.name);
 return f.s.clients.map(c=>entry(c,f)).sort(worst);
}
// Everything about one client that asks for the coach, or else the one line that the list shows.
const why=(c,kit)=>{last=kit;const x=entry(c,facts());return x.all||[x];};
const TONE={red:['close','Red'],yellow:['minus','Yellow'],green:['check','Green'],new:['user','New'],none:['more','Grey']};
const dot=tone=>`<span class="light light-${tone}" role="img" aria-label="${e(t(TONE[tone][1]))}">${icon(TONE[tone][0])}</span>`;
const page=(c,part)=>'#/client?id='+encodeURIComponent(c.id)+(part?'&amp;part='+part:'');
const ends=c=>c.access_expires_on?t(daysLeft(c)<0?'ended':'ends')+' '+(arabic()?window.PandaI18n.translate(date(c.access_expires_on)):date(c.access_expires_on)):'';
function row(x,full=false){
 const {c}=x,end=ends(c)||(full?t('no end date'):'');
 return `<article class="client-row${x.ready?' is-ready':''}" data-client-row="${e(c.id)}" data-why="${e(x.key||x.group)}"><a href="${page(c,x.part)}">${dot(x.tone)}<span><strong><bdi>${e(c.name)}</bdi></strong><span class="client-why">${e([x.text,...x.also||[]].join(' · '))}</span><small><bdi>${e(last.package(c))}</bdi>${end?' · '+e(end):''}</small></span></a>${x.review?btn('review',e(t('Review')),false,`data-id="${e(x.review)}" aria-label="${e(t('Review')+' · '+c.name)}"`):x.ready?'':`<a class="btn" href="${page(c,x.part)}" aria-label="${e(t('Open')+' · '+c.name)}">${e(t('Open'))}</a>`}${x.ready?activate(c):''}</article>`;
}
const retry=text=>`<div class="notice danger" role="alert"><p>${e(text)}</p><div class="actions section"><button type="button" class="btn" data-overview-retry>${e(t('Try again'))}</button></div></div>`;
// What could not be asked for, or is still on its way: the list may not be complete yet.
function state(){
 const lost=PandaHealth.attentionItems().find(x=>x.id==='health-log');
 return (lost?`<div class="notice danger" role="alert"><p><strong>${e(lost.title)}</strong> ${e(lost.detail)}</p><div class="actions section">${btn(lost.action,e(lost.cta),false,'data-id="board"')}</div></div>`:'')
  +(!isCoach()?'':board.status==='error'?retry(t('The overview could not be loaded.')):board.late?`<p class="notice warning" role="status">${e(t('Could not be refreshed. Shown as of'))} ${e(new Date(board.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}))} <button type="button" class="text-link" data-overview-retry>${e(t('Try again'))}</button></p>`:board.status==='loading'||board.status==='idle'||PandaHealth.checking()?`<p class="caption overview-wait" role="status">${e(t('Checking the last 7 days…'))}</p>`:'');
}

// --- The Overview page: only who needs the coach today, worst first ------------------------------------------------------
const amount=(n,one,many,ar)=>arabic()?AR[ar]+': '+n:n+' '+(n===1?one:many);
const more=(list,href)=>list.length>FIRST?`<a class="btn" href="${href}">${e(t('Show all'))} (${list.length})</a>`:'';
function inside(){
 const all=entries(),need=all.filter(x=>x.key),n=g=>all.filter(x=>x.group===g).length,waiting=last.state().checkins.filter(x=>x.status==='submitted').length,wait=state(),clients=k=>amount(k,'client','clients','Clients');
 const lines=[...[['on_track','On track','check'],['new','New','user']].filter(([g])=>n(g)).map(([g,label,ic])=>PandaTabs.row('clients?show='+g,t(label),clients(n(g)),ic)),PandaTabs.row('reviews',t('Check-in reviews'),waiting?t('Waiting for you')+': '+waiting:t('All reviewed'),'checkins')];
 return `${PandaAccess.card()}<section class="need-list"><h2>${e(t('Needs you today'))}<span data-need-count>${need.length?' · '+need.length:''}</span></h2>${wait}${need.length?`<div class="panel client-rows">${need.slice(0,FIRST).map(x=>row(x)).join('')}</div>${more(need,'#/clients?show=needs')}`:wait?'':`<p class="page-status" role="status">${icon('check')} ${e(t(all.length?'Nobody needs you today.':'No clients yet.'))}</p>`}</section>`
  +`<a class="btn primary page-main need-all" href="#/clients"><span><strong>${e(t('See all clients'))}</strong></span>${icon('arrow')}</a><nav class="panel tab-rows" aria-label="${e(t('More'))}">${lines.join('')}</nav>`;
}
// kit: {state(), package(c)} from 26-portal.js.
function home(kit){last=kit;if(isCoach())load();return `<div class="page-top"><div><h1 data-no-translate>${e(t('Overview'))}</h1></div></div><div data-overview data-no-translate>${inside()}</div>`;}

// --- The Clients page: everyone, one line each. Nothing here saves anything. ------------------------------------------------
const SHOW=[['','All'],['needs','Needs you'],['on_track','On track'],['new','New'],['paused','Paused'],['archived','Archived']];
const inGroup=(x,g)=>g==='needs'?!!x.key:g?x.group===g:x.group!=='archived';
function listed(){
 const q=query.trim().toLowerCase(),/* A search in "All" also finds who is archived. */found=entries().filter(x=>q&&!filter||inGroup(x,filter)).filter(x=>!q||(x.c.name+' '+last.package(x.c)+' '+(x.c.goal||'')).toLowerCase().includes(q)),shown=whole?found:found.slice(0,FIRST);
 if(!found.length)return `<p class="muted" role="status">${e(t(last.state().clients.length?'No clients match.':'No clients yet.'))}</p>`;
 return `<div class="panel client-rows">${shown.map(x=>row(x,true)).join('')}</div>${shown.length<found.length?`<div class="actions"><button type="button" class="btn" data-overview-all>${e(t('Show all'))} (${found.length})</button></div>`:''}`;
}
function chips(){const all=entries();return SHOW.map(([g,label])=>[g,label,all.filter(x=>inGroup(x,g)).length]).filter(([g,,n])=>n||!g||g===filter).map(([g,label,n])=>`<button type="button" class="tab ${filter===g?'active':''}" data-overview-filter="${g}" aria-pressed="${filter===g}">${e(t(label))} (${n})</button>`).join('');}
function clients(kit,{show='',fresh=false,add=''}={}){
 last=kit;if(isCoach())load();if(fresh){filter=SHOW.some(x=>x[0]===show)?show:'';query='';whole=false;}
 return `<div class="page-top"><div><h1 data-no-translate>${e(t('Clients'))}</h1></div>${add}</div><div data-client-list data-no-translate><input type="search" data-overview-search value="${e(query)}" placeholder="${e(t('Search clients…'))}" aria-label="${e(t('Search clients'))}"><div class="tabs client-chips" role="group" aria-label="${e(t('Show'))}">${chips()}</div><div data-list-state>${state()}</div><div data-overview-list>${listed()}</div></div>`;
}
// Drawn again in place: a new answer, a search or another filter. What is typed in the search box stays.
function paint(){
 if(!last)return;const root=document.querySelector('#main [data-overview]'),list=document.querySelector('#main [data-client-list]');
 if(root){root.innerHTML=inside();U.enhance(root);}
 if(list){list.querySelector('.client-chips').innerHTML=chips();list.querySelector('[data-list-state]').innerHTML=state();list.querySelector('[data-overview-list]').innerHTML=listed();}
}
document.addEventListener('input',event=>{const el=event.target;if(!el.matches?.('[data-overview-search]'))return;query=el.value;whole=false;el.defaultValue=el.value;paint();});
document.addEventListener('click',event=>{
 const el=event.target.closest?.('[data-overview-filter],[data-overview-all],[data-overview-retry]');if(!el)return;
 if(el.hasAttribute('data-overview-retry')){board.stale=true;if(board.status==='error')board=blank();const run=load();paint();run?.then(()=>paint());return;}
 const key=el.dataset.overviewFilter;if(key===undefined)whole=true;else{filter=key;whole=false;}
 paint();if(key!==undefined)document.querySelector(`#main [data-overview-filter="${key}"]`)?.focus({preventScroll:true});
});

// --- The coach's attention list ------------------------------------------------------------------------------------------
function attentionItems(state){
 if(!isCoach()||board.status!=='ready')return [];
 return [...board.lights.values()].filter(l=>l.risk).map(l=>[l,state.clients.find(c=>c.id===l.id)]).filter(([,c])=>c&&['active','onboarding'].includes(c.status)).sort(([a],[b])=>b.quiet-a.quiet)
  .map(([l,c])=>({id:'quiet:'+c.id,kind:'action',icon:'clock',title:t('Not logging')+' · '+c.name,detail:reason(l,c)+'. '+t('Say hello and see how they are doing.'),cta:t('Message'),route:'messages?peer='+encodeURIComponent(c.id),more:whatsapp(c)||addNumber(c)}));
}
const checking=()=>isCoach()&&['idle','loading'].includes(board.status);
for(const [k,v] of Object.entries(AR))if(!Object.hasOwn(window.PandaI18n.dictionary,k))window.PandaI18n.dictionary[k]=v;
return {AR,t,load,home,clients,paint,why,ready,activate,dot,ends,mark,reason,week,dayName,said,whatsapp,addNumber,message,attentionItems,checking,light:id=>board.lights.get(id)||null,get status(){return board.status;}};
})();
