/* Today card on Home (migration 043): the client logs the day with taps. The database keeps the answers and works out the
   score; this file shows them, and shows a tap at once while it is on its way.
   Steps and water are the day's activity record, the one the Activity and Nutrition pages change. Names, amounts and meal
   times come from the plans the portal already has; the server sends only ids and targets.
   A tap waits in a queue in this browser until the server has answered, so a weak connection, a reload or a closed portal
   does not lose it. Its id makes the server count it once, however often it is sent. The queue holds ids and numbers only,
   per account, and is empty as soon as everything is saved. */
window.PandaToday=(()=>{'use strict';
const C=PandaCloud,U=PandaUI,{esc:e,icon,field,select,num:n}=U;
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 'Today':'اليوم','Yesterday':'أمس','Daily score':'نتيجة اليوم','Which day':'أي يوم',
 'Ready when you are.':'ابدأ متى شئت.','A good start.':'بداية جيدة.','Nice work so far.':'عمل جميل حتى الآن.','A strong day.':'يوم قوي.','Everything done. Enjoy it.':'أنجزت كل شيء. استمتع بيومك.',
 'Nothing planned today. Enjoy your day.':'لا شيء مخطط لليوم. استمتع بيومك.','Nothing was planned for this day.':'لم يكن هناك شيء مخطط لهذا اليوم.',
 'Reach 80% to start a streak.':'صل إلى 80% لتبدأ سلسلة أيام.','You can still fill in yesterday until midnight.':'ما زال بإمكانك إكمال يوم أمس حتى منتصف الليل.',
 'Busy Day':'يوم مزدحم','Short on time? Use smaller targets.':'وقتك ضيق؟ استخدم أهدافاً أصغر.','Smaller targets. 80% keeps your streak.':'أهداف أصغر. تحافظ على سلسلتك عند 80%.',
 '2 left this week.':'متبقٍ يومان هذا الأسبوع.','1 left this week.':'متبقٍ يوم واحد هذا الأسبوع.','Both Busy Days are used this week. New ones start on Monday.':'استخدمت يومي الازدحام هذا الأسبوع. تتجدد يوم الاثنين.',
 'Supplements':'المكملات','All taken':'أخذت الكل','Morning':'الصباح','Pre-workout':'قبل التمرين','Post-workout':'بعد التمرين','Evening':'المساء','Supplement':'مكمل',
 'Meals':'الوجبات','Meal':'وجبة','Followed':'التزمت','Swapped':'استبدلت','Missed':'لم أتناولها','Not logged':'غير مسجلة','Menu':'القائمة','Swapped counts fully.':'الاستبدال يُحتسب كاملاً.',
 'Steps':'الخطوات','Water':'الماء','L':'لتر','+1,000 steps':'+1,000 خطوة','+500 ml':'+500 مل','Type the number':'اكتب الرقم','Total steps':'إجمالي الخطوات','Total water · litres':'إجمالي الماء · لتر','Save':'حفظ','Cancel':'إلغاء',
 'Enter steps from 0 to 100,000.':'أدخل عدد خطوات من 0 إلى 100,000.','Enter water from 0 to 15 litres.':'أدخل كمية ماء من 0 إلى 15 لتراً.',
 'Workout':'التمرين','Done':'تم','Mark done':'أنجزته','All followed':'التزمت بالكل','Mark workout done':'أنجزت التمرين','Use this menu today':'استخدم هذه القائمة اليوم','meals logged today':'وجبات مسجلة اليوم','Add':'إضافة','Sleep, cardio and notes':'النوم والكارديو والملاحظات','h':'س','min':'د','Optional on a Busy Day':'اختياري في اليوم المزدحم',
 'Undo':'تراجع','Saving…':'جارٍ الحفظ…','Saved':'تم الحفظ','No connection. Your taps are kept on this device and saved when you are back online.':'لا يوجد اتصال. ضغطاتك محفوظة على هذا الجهاز وستُحفظ عند عودة الاتصال.',
 'Loading your day…':'جارٍ تحميل يومك…','Your day could not be loaded.':'تعذر تحميل يومك.','Try again':'حاول مرة أخرى','You are viewing the client’s day. Only the client can log it.':'أنت تعرض يوم العميل. العميل وحده يمكنه تسجيله.',
 'That day is closed now. You can log today and yesterday.':'أُغلق ذلك اليوم. يمكنك تسجيل اليوم وأمس.','Your plan has changed. The card now shows the new plan.':'تغيرت خطتك. تعرض البطاقة الآن الخطة الجديدة.','Something could not be saved. Please check your day.':'تعذر حفظ شيء ما. يرجى مراجعة يومك.',
 'A new day has started.':'بدأ يوم جديد.','Your last taps are still being saved. Try again in a moment.':'ما زالت ضغطاتك الأخيرة قيد الحفظ. حاول مرة أخرى بعد لحظة.',
 // The coach
 'Busy Day · steps':'يوم مزدحم · الخطوات','Busy Day · water (litres)':'يوم مزدحم · الماء (لتر)','Busy Day · meals to follow':'يوم مزدحم · عدد الوجبات','Busy Day · workout':'يوم مزدحم · التمرين','Optional that day':'اختياري ذلك اليوم','Still counts':'يبقى محتسباً',
 'Busy Day has smaller targets and protects the streak. The client can use it twice a week. Leave a field empty to use about half of the normal target.':'لليوم المزدحم أهداف أصغر وهو يحمي سلسلة الأيام. يمكن للعميل استخدامه مرتين في الأسبوع. اترك الحقل فارغاً لاستخدام نحو نصف الهدف المعتاد.',
 'When on the Today card':'الوقت في بطاقة اليوم','Automatic, from the timing text':'تلقائي من نص التوقيت','Only when needed · not in the score':'عند الحاجة فقط · خارج النتيجة'
};
const arabic=()=>window.PandaExperience?.get().language==='ar',t=x=>arabic()?AR[x]||x:x;
const SLOT={morning:'Morning',pre_workout:'Pre-workout',post_workout:'Post-workout',evening:'Evening'},MEAL={followed:'Followed',swapped:'Swapped',missed:'Missed'};
const LIMIT={steps:100000,water:15},GOAL=80;

// --- The score, as panda_private.day_score works it out -----------------------------------------------------------------
const trains=s=>!!s.plan.workout&&(!s.busy||s.plan.busy?.workout===true);
const target=(s,k)=>s.busy&&s.plan.busy?.[k]!==undefined?s.plan.busy[k]:k==='meals'?s.plan.meals.length:s.plan[k];
const asked=s=>(s.plan.supplements||[]).filter(x=>!(s.busy&&s.plan.workout&&!trains(s)&&['pre_workout','post_workout'].includes(x.slot)));
const eaten=s=>s.plan.meals.filter(k=>['followed','swapped'].includes(s.meals[k])).length;
function score(s){
 if(!['workout','steps','water','meals','supplements'].some(k=>s.plan[k]!==undefined))return null;
 const parts=[],list=asked(s);
 if(list.length)parts.push(list.filter(x=>s.supplements[x.k]).length/list.length);
 if(s.plan.meals&&target(s,'meals')>0)parts.push(Math.min(1,eaten(s)/target(s,'meals')));
 for(const k of ['steps','water'])if(s.plan[k]!==undefined&&target(s,k)>0)parts.push(Math.min(1,(s[k]||0)/target(s,k)));
 if(trains(s))parts.push(s.workout?1:0);
 return parts.length?Math.floor(Math.round(100*parts.reduce((a,b)=>a+b,0)/parts.length*1e6)/1e6):100;
}

// --- Names, from the plans the portal already has ---------------------------------------------------------------------------
// The keys of a list, as panda_private.day_keys makes them.
function keyed(list){const seen={};return (Array.isArray(list)?list:[]).map(x=>{const k=(x.id||'n:'+(x.name||'')).slice(0,100);seen[k]=(seen[k]||0)+1;return [k+(seen[k]>1?'#'+seen[k]:''),x];});}
const own=(type,field,client=base?.client)=>window.PandaServices.read(s=>{const c=s?.clients.find(x=>x.id===client);return c&&s[type]?.find(x=>x.id===c[field]);});
const words=(x,k='name')=>arabic()?x?.[k+'_ar']||window.PandaI18n.translate(x?.[k]||''):x?.[k]||'';
const menus=client=>keyed(own('nutrition_plans','nutrition_id',client)?.variants),menuMeals=k=>keyed(menus().find(([x])=>x===k)?.[1]?.meals);
const supplementOf=k=>keyed(window.PandaServices.read(s=>s?.clients.find(x=>x.id===base?.client)?.supplements)).find(([x])=>x===k)?.[1];

// --- What the server said, and the taps it has not answered yet ------------------------------------------------------------
// The lines that are unfolded, and whether the package has the rest of the day (sleep, cardio, habits, a note).
const opened=new Set();let extra=false;
let base=null,queue=[],who='',view='today',undo={},typing='',problem=false,missing=false,fails=0,run=null,timer=null,sender=null,ask=0,answers=0,stale=false,loadedOn='',savedOnce=false;
const box=()=>'panda:today:v1:'+who;
const isTap=x=>x&&typeof x==='object'&&typeof x.id==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x.day)&&typeof x.item==='string';
function stored(){try{const list=JSON.parse(localStorage.getItem(box())||'[]');return Array.isArray(list)?list.filter(isTap):[];}catch{return null;}}
// Read again before each change: another tab of the same account shares the queue.
function change(edit){queue=edit(stored()??queue);try{if(queue.length)localStorage.setItem(box(),JSON.stringify(queue));else localStorage.removeItem(box());}catch{/* no storage: the taps stay in this tab's memory */}}
const localDay=()=>C.expiry.localDay(C.access?.timezone);
const mine=()=>C.account?.role==='client';
function me(){const id=mine()?C.account.user_id:'';if(id!==who){who=id;queue=id?stored()||[]:[];}return id;}
function reset(){opened.clear();base=null;queue=[];who='';view='today';undo={};typing='';problem=missing=stale=savedOnce=false;fails=0;ask++;clearTimeout(timer);clearTimeout(sender);timer=sender=null;}

const between=(v,k)=>Math.min(LIMIT[k],Math.max(0,k==='steps'?Math.round(v):Math.round(v*100)/100));
function put(s,x){
 if(x.item==='supplement'){if(x.value)s.supplements[x.key]=true;else delete s.supplements[x.key];}
 else if(x.item==='meal'){if(x.value)s.meals[x.key]=x.value;else delete s.meals[x.key];}
 else if(x.item==='workout'||x.item==='busy')s[x.item]=x.value;
 else if(x.item==='variant'){const meals=menuMeals(x.value).map(([k])=>k);if(meals.length)s.plan={...s.plan,variant:x.value,meals,busy:{...s.plan.busy,meals:Math.min(s.plan.busy?.meals??meals.length,meals.length)}};}
 else if(x.item==='steps'||x.item==='water')s[x.item]=x.value===null?null:between(x.value,x.item);
 else if(x.item==='steps_add'||x.item==='water_add'){const k=x.item.split('_')[0];s[k]=between((s[k]||0)+x.value,k);}
}
// The two days with every waiting tap applied.
function days(){
 const d=structuredClone(base.data),met=d.today.score>=GOAL;
 for(const s of [d.today,d.yesterday]){const taps=mine()?queue.filter(x=>x.day===s.day):[];if(taps.length){taps.forEach(x=>put(s,x));s.score=score(s);}}
 d.streak+=(d.today.score>=GOAL?1:0)-(met?1:0);return d;
}

// --- Sending -----------------------------------------------------------------------------------------------------------------
function accept(r){base={client:r.client_id,data:{today:r.today,yesterday:r.yesterday,streak:r.streak,remind:r.remind===true}};answers++;problem=false;stale=false;loadedOn=localDay();}
const REASON={closed:'That day is closed now. You can log today and yesterday.',plan:'Your plan has changed. The card now shows the new plan.',busy_limit:'Both Busy Days are used this week. New ones start on Monday.'};
function flush(){
 if(run)return run;if(!me()||!queue.length)return Promise.resolve();
 clearTimeout(timer);clearTimeout(sender);timer=sender=null;const account=who;
 return run=(async()=>{
  while(who===account&&queue.length){
   const batch=queue.slice(0,100),ids=new Set(batch.map(x=>x.id)),done=()=>change(list=>list.filter(x=>!ids.has(x.id)));
   try{
    const r=await C.todayRPC('save',{p_taps:batch.map(({id,day,item,key,value})=>({id,day,item,key,value}))});
    if(who!==account)return;done();accept(r);fails=0;savedOnce=true;
    if(r.refused?.length){undo={};U.toast(t(REASON[r.refused[0].reason]||'Something could not be saved. Please check your day.'),'info');}
   }catch(err){
    if(who!==account)return;
    // The server read the taps and can never take them. Anything else (no connection, a timeout, a server error, a session
    // that ended) keeps them, and they are sent again.
    if([400,413,422].includes(err.status)){done();undo={};U.toast(t('Something could not be saved. Please check your day.'),'error');run=null;return refresh();}
    fails++;if(err.status===401||err.status===403){C.checkAccess();if(fails>2)return;}
    timer=setTimeout(flush,Math.min(60000,1000*2**fails));return;
   }
   paint();
  }
 })().finally(()=>{run=null;paint();});
}
// Everything saved? Used before another page changes the same record, and before signing out.
async function settle(ms){if(!me()||!queue.length)return true;await Promise.race([flush(),new Promise(r=>setTimeout(r,ms))]);return !queue.length;}
async function refresh(client=me()||base?.client){
 if(!client||missing)return;
 // Waiting taps go first: their answer is the newest state.
 if(me()&&queue.length){await flush();if(!queue.length||base)return;problem=true;paint();return;}
 const my=++ask,before=answers;
 try{
  const data=await C.todayRPC('load',{p_client:client});
  if(my!==ask||data?.client_id!==client||(mine()&&client!==who))return;
  // A tap was saved, or is waiting, since this was asked. A waiting tap may be in this answer already (its own answer got
  // lost) and would be shown twice, so only the answer to the save counts.
  if(answers!==before||run||(me()&&queue.length))return;
  if(base?.client!==client||base.data.today.day!==data.today.day){view='today';undo={};typing='';}
  accept(data);
 }catch(err){if(my!==ask)return;if(err.status===404||err.code==='PGRST202')missing=true;else problem=true;}
 paint();
}
function tap(day,taps,back,label){
 if(!me()||!base)return;
 if(localDay()!==loadedOn){U.toast(t('A new day has started.'),'info');refresh();return;}
 const make=x=>({key:null,...x,id:crypto.randomUUID(),day});
 change(list=>[...list,...taps.map(make)]);
 if(back)(undo[day]??=[]).push({taps:back,label});
 paint();
 // Taps made together travel together.
 if(!sender)sender=setTimeout(()=>{sender=null;flush();},250);
}

// --- The card ------------------------------------------------------------------------------------------------------------------
const arDays=k=>k===1?'يوم واحد':k===2?'يومان متتاليان':k<=10?k+' أيام متتالية':k+' يوماً متتالياً';
const streakText=k=>k<1?t('Reach 80% to start a streak.'):arabic()?'سلسلتك: '+arDays(k):k+'-day streak';
const cheer=(s,isToday)=>s.score===null?t(isToday?'Nothing planned today. Enjoy your day.':'Nothing was planned for this day.'):t(s.score>=100?'Everything done. Enjoy it.':s.score>=GOAL?'A strong day.':s.score>=40?'Nice work so far.':s.score>0?'A good start.':'Ready when you are.');
const button=(act,label,{on,key='',value='',cls='',off=false,name=''}={})=>`<button type="button" class="${cls||'btn'}" data-today="${act}" data-key="${e(key)}" data-value="${e(value)}" ${on===undefined?'':`aria-pressed="${on}"`} ${name?`aria-label="${e(name)}"`:''} ${off||!mine()?'disabled':''}>${label}</button>`;
// A line of the day: what it is, how far it is, and one button. A tap on the line shows the details, or opens the page.
const line=(k,ic,label,count,quick,{href='',detail=''}={})=>{const on=opened.has(k)||typing===k,body=`${icon(ic)}<span><strong>${e(t(label))}</strong><small>${count}</small></span>${icon(href?'arrow':'down')}`;
 return `<div class="today-line">${href?`<a class="today-open" href="${href}">${body}</a>`:`<button type="button" class="today-open" data-today="open" data-key="${k}" aria-expanded="${on}">${body}</button>`}${quick}</div>${detail?`<div class="today-detail" ${on?'':'hidden'}>${detail}</div>`:''}`;};
const done=()=>icon('check')+e(t('Done'));
function parts(){
 const d=days(),isToday=view==='today',s=d[view],p=s.plan,out={};
 const dated=new Date(s.day+'T12:00:00Z').toLocaleDateString(arabic()?'ar-AE':'en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
 out.head=`<div class="today-tabs" role="group" aria-label="${e(t('Which day'))}">${['today','yesterday'].map(k=>`<button type="button" data-today="view" data-key="${k}" aria-pressed="${view===k}">${e(t(k==='today'?'Today':'Yesterday'))}</button>`).join('')}</div>
<p class="caption">${e(dated)}</p><h2>${e(cheer(s,isToday))}</h2><p class="today-streak">${icon('flame')}<span>${e(isToday?streakText(d.streak):t('You can still fill in yesterday until midnight.'))}</span></p>${mine()?'':`<p class="caption">${e(t('You are viewing the client’s day. Only the client can log it.'))}</p>`}`;
 const sessions=own('programs','program_id')?.sessions||[],planned=(p.workout||[]).map(id=>sessions.findIndex(x=>(x.id||'')===id)).filter(i=>i>=0);
 out.workout=!p.workout?'':line('workout','workouts','Workout',e([planned.map(i=>words(sessions[i])).join(' + '),s.busy&&!trains(s)?t('Optional on a Busy Day'):''].filter(Boolean).join(' · ')),button('workout',s.workout?done():e(t('Mark done')),{on:s.workout,cls:'btn '+(s.workout?'is-done':'')}),{href:'#/training'+(planned.length?'?day='+planned[0]:'')});
 // The counters show what the score counts: on a Busy Day fewer meals, and no supplements around an optional workout.
 const known=p.meals?new Map(menuMeals(p.variant)):null,choices=menus().filter(([k])=>p.variants?.includes(k)),open=(p.meals||[]).filter(k=>!s.meals[k]).length;
 out.meals=!p.meals?'':line('meals','nutrition','Meals',`${n(Math.min(eaten(s),target(s,'meals')))}/${n(target(s,'meals'))}`,button('meals-all',open?e(t('All followed')):done(),{off:!open,cls:'btn '+(open?'':'is-done')}),{detail:`${choices.length>1&&mine()?`<label class="today-menu"><span>${e(t('Menu'))}</span><select data-today-menu>${choices.map(([k,v])=>`<option value="${e(k)}" ${k===p.variant?'selected':''}>${e(words(v))}</option>`).join('')}</select></label>`:''}${p.meals.map((k,i)=>{const m=known.get(k),name=words(m)||t('Meal')+' '+(i+1),state=s.meals[k];return `<div class="today-meal"><p><strong>${e(name)}</strong><small>${m?.time?`<bdi>${e(m.time)}</bdi> · `:''}${e(t(MEAL[state]||'Not logged'))}</small></p>${choice(k,name,state)}</div>`;}).join('')}<p class="caption">${e(t('Swapped counts fully.'))}</p>`});
 const pills=p.supplements||[],counted=asked(s),taken=pills.filter(x=>s.supplements[x.k]).length;
 out.supplements=!pills.length?'':line('supplements','checkins','Supplements',counted.length?`${n(counted.filter(x=>s.supplements[x.k]).length)}/${n(counted.length)}`:'',button('all',taken===pills.length?done():e(t('All taken')),{off:taken===pills.length,cls:'btn '+(taken===pills.length?'is-done':'')}),{detail:Object.keys(SLOT).map(slot=>{const list=pills.filter(x=>x.slot===slot);return list.length?`<div class="today-slot"><h4>${e(t(SLOT[slot]))}</h4><div class="today-pills">${list.map(x=>{const y=supplementOf(x.k),on=!!s.supplements[x.k];return button('pill',`<i aria-hidden="true">${icon(on?'check':'plus')}</i><span><strong><bdi>${e(words(y)||t('Supplement'))}</bdi></strong>${y?.dose?`<small><bdi>${e(words(y,'dose'))}</bdi></small>`:''}</span>`,{on,key:x.k,cls:'today-pill'});}).join('')}</div></div>`:'';}).join('')});
 for(const [k,label,more,step] of [['steps','Steps','+1,000 steps',1000],['water','Water','+500 ml',.5]]){
  const goal=p[k]===undefined?0:target(s,k),now=s[k]||0,unit=k==='water'?' '+t('L'):'',digits=k==='water'?2:0,add=button('add',e(t(more)),{key:k,value:step,off:now>=LIMIT[k]});
  out[k]=p[k]===undefined?'':line(k,k==='steps'?'energy':'water',label,`${n(now,digits)} / ${n(goal,digits)}${e(unit)}`,k==='water'?add:button('type',e(t('Add')),{key:k,name:t('Total steps')}),{detail:`<div class="today-bar" role="progressbar" aria-label="${e(t(label))}" aria-valuemin="0" aria-valuemax="${goal}" aria-valuenow="${Math.min(goal,now)}" aria-valuetext="${n(now,digits)} / ${n(goal,digits)}${e(unit)}"><i style="width:${goal>0?Math.min(100,now/goal*100):100}%"></i></div>${typing===k?`<form class="today-type" data-today-form="${k}" novalidate>${field(t(k==='steps'?'Total steps':'Total water · litres'),'amount',s[k]||'','number',`min="0" max="${LIMIT[k]}" step="${k==='steps'?1:.05}" inputmode="${k==='steps'?'numeric':'decimal'}"`)}<p class="form-error" role="alert"></p><div class="today-buttons"><button type="submit" class="btn">${e(t('Save'))}</button>${button('type-close',e(t('Cancel')),{key:k})}</div></form>`:`<div class="today-buttons">${k==='steps'?add:''}${button('type',e(t('Type the number')),{key:k})}</div>`}`});
 }
 out.busy=!p.busy?'':`<div class="today-line today-busy ${s.busy?'is-on':''}">${icon('moon')}<div><strong>${e(t('Busy Day'))}</strong><small>${e(s.busy?t('Smaller targets. 80% keeps your streak.'):s.busy_left<1?t('Both Busy Days are used this week. New ones start on Monday.'):t('Short on time? Use smaller targets.')+' '+t(s.busy_left>1?'2 left this week.':'1 left this week.'))}</small></div>${button('busy','<span aria-hidden="true"></span>',{on:s.busy,cls:'today-switch',off:!s.busy&&s.busy_left<1,name:t('Busy Day')})}</div>`;
 // Sleep, cardio minutes, habits and a note: a small form of the portal (26-portal.js), for packages with activity.
 const rest=!extra?null:window.PandaServices.read(x=>x?.activity.find(a=>a.client_id===base.client&&a.date===s.day));
 out.extra=!extra?'':`<div class="today-line"><button type="button" class="today-open" data-action="day-extra" data-date="${e(s.day)}">${icon('list')}<span><strong>${e(t('Sleep, cardio and notes'))}</strong><small>${[rest?.sleep==null?'':n(rest.sleep,1)+' '+e(t('h')),rest?.cardio==null?'':n(rest.cardio)+' '+e(t('min'))].filter(Boolean).join(' · ')||e(t('Not logged'))}</small></span>${icon('arrow')}</button></div>`;
 // Reminders are offered once, with the first day after one that was logged (25-reminders.js).
 out.offer=mine()&&isToday&&base.data.remind?window.PandaReminders?.offer()||'':'';
 const last=undo[s.day]?.at(-1),waiting=queue.length>0;
 out.foot=!mine()||!p.busy?'':`<p class="today-status caption" role="status">${e(waiting?t(fails?'No connection. Your taps are kept on this device and saved when you are back online.':'Saving…'):savedOnce?t('Saved'):'')}</p>${last?button('undo',icon('restore')+e(t('Undo'))+`<small>${e(last.label())}</small>`,{cls:'btn today-undo'}):''}`;
 return {s,out};
}
const choice=(k,name,state)=>`<div class="today-choice" role="group" aria-label="${e(name)}">${Object.keys(MEAL).map(v=>button('meal',e(t(MEAL[v])),{on:state===v,key:k,value:v,cls:'is-'+v})).join('')}</div>`;
// Pieces of today on other pages: the workout's own page and Eat log the same day, through the same taps.
//  workout {key: the session's id}, meals {variant}, meal {variant,key}, foot (saved, and Undo).
const PIECES={
 workout:(s,x)=>!s.plan.workout?.includes(x.key)?'':button('workout',s.workout?done():e(t('Mark workout done')),{on:s.workout,cls:'btn page-main '+(s.workout?'is-done':'primary')}),
 meals:(s,x)=>{const p=s.plan;if(!p.meals)return '';const open=p.meals.filter(k=>!s.meals[k]).length,count=`${n(p.meals.filter(k=>s.meals[k]).length)}/${n(p.meals.length)}`;
  if(p.variant!==x.variant)return p.variants?.includes(x.variant)?button('variant',e(t('Use this menu today')),{value:x.variant,cls:'btn primary page-main'}):'';
  return button('meals-all',`<span><strong>${open?e(t('All followed')):icon('check')+e(t('Done'))}</strong><small>${count} ${e(t('meals logged today'))}</small></span>${open?icon('check'):''}`,{off:!open,cls:'btn page-main '+(open?'primary':'is-done')});},
 meal:(s,x)=>s.plan.variant===x.variant&&s.plan.meals?.includes(x.key)?choice(x.key,words(new Map(menuMeals(x.variant)).get(x.key))||t('Meal'),s.meals[x.key]):'',
 foot:()=>parts().out.foot};
const pieceHTML=(client,kind,x)=>base&&base.client===client&&!missing?PIECES[kind](days().today,x):'';
function piece(client,kind,x={}){
 if(!usable())return '';me();
 if(base?.client!==client&&!mine()){base=null;problem=false;setTimeout(()=>refresh(client),0);}
 else if(stale||problem||(base&&localDay()!==loadedOn))setTimeout(()=>refresh(client),0);
 if(kind==='foot')view='today';
 return `<div class="${kind==='foot'?'today-foot today-piece-foot':'today-piece'}" data-today-piece="${kind}" data-client="${e(client)}" data-variant="${e(x.variant||'')}" data-key="${e(x.key||'')}" data-no-translate>${pieceHTML(client,kind,x)}</div>`;
}
function paintPieces(){
 for(const el of document.querySelectorAll('#main [data-today-piece]')){
  const next=document.createElement('div');next.innerHTML=pieceHTML(el.dataset.client,el.dataset.todayPiece,{variant:el.dataset.variant,key:el.dataset.key});if(next.innerHTML===el.innerHTML)continue;
  const at=el.contains(document.activeElement)?document.activeElement.dataset:null;el.innerHTML=next.innerHTML;
  if(at?.today)[...el.querySelectorAll('[data-today]')].find(x=>x.dataset.today===at.today&&x.dataset.value===at.value)?.focus({preventScroll:true});
 }
}
function ringOf(v){const x=v??0;return `<div class="ring today-ring" ${v===null?'hidden':''} role="img" aria-label="${e(t('Daily score'))}: ${x}%"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50"/><circle class="value" cx="60" cy="60" r="50" stroke-dasharray="314.16" stroke-dashoffset="${314.16*(1-x/100)}"/></svg><div class="ring-label" aria-hidden="true"><strong>${x}%</strong><small>${e(t('Daily score'))}</small></div></div>`;}
const PARTS=['workout','meals','supplements','steps','water','busy','extra','offer','foot'];
function inside(){
 if(!base||base.client!==shownClient)return problem?`<div class="today-wait"><p role="status">${e(t(queue.length?'No connection. Your taps are kept on this device and saved when you are back online.':'Your day could not be loaded.'))}</p><button type="button" class="btn" data-today="retry">${e(t('Try again'))}</button></div>`:`<div class="today-wait"><p role="status">${e(t('Loading your day…'))}</p></div>`;
 const {s,out}=parts();
 return `<div class="today-top">${ringOf(s.score)}<div class="today-head" data-part="head">${out.head}</div></div>${PARTS.map(k=>`<div class="today-part today-${k}" data-part="${k}" ${out[k]?'':'hidden'}>${out[k]}</div>`).join('')}`;
}
// Client signed in (or the coach looking at a client's Home), and the database has migration 043.
let shownClient='';
const usable=()=>!!window.PandaServices.online&&!!C.account&&!missing;
function card(client,options={}){
 if(!usable())return '';shownClient=client;extra=!!options.extra;me();
 if(base?.client!==client&&!mine()){base=null;problem=false;setTimeout(()=>refresh(client),0);}
 else if(stale||problem||(base&&localDay()!==loadedOn))setTimeout(()=>refresh(client),0);
 return `<section class="panel today" data-today-root data-no-translate aria-label="${e(t('Today'))}">${inside()}</section>`;
}
// Only what changed is redrawn, so the ring moves, focus stays and a number being typed is left alone.
function paint(){
 if(usable()){paintPieces();window.dispatchEvent(new CustomEvent('panda:today'));}
 const root=document.querySelector('#main [data-today-root]');if(!root)return;
 if(!usable()){root.remove();window.PandaPortal?.render();return;}
 if(!base||base.client!==shownClient||!root.querySelector('[data-part]')){root.innerHTML=inside();return;}
 const {s,out}=parts(),ring=root.querySelector('.today-ring'),v=s.score??0;
 ring.hidden=s.score===null;ring.setAttribute('aria-label',t('Daily score')+': '+v+'%');ring.querySelector('.value').setAttribute('stroke-dashoffset',314.16*(1-v/100));ring.querySelector('strong').textContent=v+'%';ring.querySelector('small').textContent=t('Daily score');
 for(const k of ['head',...PARTS]){
  const el=root.querySelector(`[data-part="${k}"]`),next=document.createElement('div');next.innerHTML=out[k];
  if(el.innerHTML===next.innerHTML||(el.querySelector('form')&&typing===k))continue;
  const at=el.contains(document.activeElement)?document.activeElement.dataset:null;
  el.innerHTML=out[k];el.hidden=!out[k];
  if(at?.today)[...el.querySelectorAll('[data-today]')].find(x=>x.dataset.today===at.today&&x.dataset.key===at.key&&x.dataset.value===at.value)?.focus({preventScroll:true});
 }
}

// A reminder was tapped: Home opens at the card, as soon as it is drawn.
function show(tries=100){
 const root=document.querySelector('#main [data-today-root] [data-part]')&&document.querySelector('#main [data-today-root]');
 if(root)setTimeout(()=>root.scrollIntoView({block:'start'}),60);else if(tries>0)setTimeout(()=>show(tries-1),100);
}

// --- Taps -------------------------------------------------------------------------------------------------------------------------
function act(el){
 const a=el.dataset.today,key=el.dataset.key;
 if(el.closest('[data-today-piece]'))view='today';
 if(a==='retry'){problem=false;paint();refresh(shownClient);return;}
 if(!base)return;
 if(a==='view'){view=key;typing='';paint();return;}
 if(a==='open'){if(!opened.delete(key))opened.add(key);if(typing===key){typing='';opened.delete(key);}paint();return;}
 if(!mine())return;
 const s=days()[view],p=s.plan,label=x=>()=>x();
 if(a==='pill'){const on=!s.supplements[key];tap(s.day,[{item:'supplement',key,value:on}],[{item:'supplement',key,value:!on}],label(()=>words(supplementOf(key))||t('Supplement')));}
 else if(a==='all'){const left=p.supplements.filter(x=>!s.supplements[x.k]).map(x=>x.k);if(left.length)tap(s.day,left.map(k=>({item:'supplement',key:k,value:true})),left.map(k=>({item:'supplement',key:k,value:false})),label(()=>t('All taken')));}
 else if(a==='variant'){if(p.variants?.includes(el.dataset.value))tap(s.day,[{item:'variant',value:el.dataset.value}],[{item:'variant',value:p.variant}],label(()=>t('Menu')));}
 else if(a==='meals-all'){const left=p.meals.filter(k=>!s.meals[k]);if(left.length)tap(s.day,left.map(k=>({item:'meal',key:k,value:'followed'})),left.map(k=>({item:'meal',key:k,value:null})),label(()=>t('All followed')));}
 else if(a==='meal'){const was=s.meals[key]||null,v=el.dataset.value,next=was===v?null:v;tap(s.day,[{item:'meal',key,value:next}],[{item:'meal',key,value:was}],label(()=>words(new Map(menuMeals(p.variant)).get(key))||t('Meal')));}
 else if(a==='workout'||a==='busy')tap(s.day,[{item:a,value:!s[a]}],[{item:a,value:s[a]}],label(()=>t(a==='busy'?'Busy Day':'Workout')));
 else if(a==='add'){const step=Number(el.dataset.value),more=between((s[key]||0)+step,key)-(s[key]||0);if(more>0)tap(s.day,[{item:key+'_add',value:step}],[{item:key+'_add',value:-Math.round(more*100)/100}],label(()=>t(key==='steps'?'+1,000 steps':'+500 ml')));}
 else if(a==='type'){typing=key;paint();const input=document.querySelector(`[data-today-form="${key}"] input`);input?.focus();input?.select?.();}
 else if(a==='type-close'){typing='';paint();}
 else if(a==='undo'){const last=undo[s.day]?.pop();if(last)tap(s.day,last.taps);}
}
document.addEventListener('click',event=>{const el=event.target.closest?.('[data-today-root] [data-today],[data-today-piece] [data-today]');if(!el||el.disabled)return;event.preventDefault();act(el);});
document.addEventListener('change',event=>{
 const el=event.target;if(!el.matches?.('[data-today-menu]')||!base)return;
 const s=days()[view];tap(s.day,[{item:'variant',value:el.value}],[{item:'variant',value:s.plan.variant}],()=>t('Menu'));
});
document.addEventListener('submit',event=>{
 const f=event.target.closest?.('[data-today-form]');if(!f)return;event.preventDefault();event.stopImmediatePropagation();
 const k=f.dataset.todayForm,input=f.elements.namedItem('amount'),v=Number(input.value);
 if(!input.value.trim()||!Number.isFinite(v)||v<0||v>LIMIT[k]||(k==='steps'&&!Number.isInteger(v))){f.querySelector('.form-error').textContent=t(k==='steps'?'Enter steps from 0 to 100,000.':'Enter water from 0 to 15 litres.');input.focus();return;}
 const s=days()[view];typing='';input.value=input.defaultValue;tap(s.day,[{item:k,value:v}],[{item:k,value:s[k]}],()=>t(k==='steps'?'Steps':'Water'));
},true);

// --- When to send and when to look again ----------------------------------------------------------------------------------------------
const away=()=>document.visibilityState==='hidden';
document.addEventListener('visibilitychange',()=>{if(me()&&queue.length)flush();if(!away()&&base&&localDay()!==loadedOn)refresh();});
// Undo belongs to the page the tap was made on.
window.addEventListener('hashchange',()=>{undo={};savedOnce=false;});
window.addEventListener('pagehide',()=>{if(me()&&queue.length)flush();});
window.addEventListener('online',()=>{if(me()&&queue.length){fails=0;flush();}});
window.addEventListener('storage',event=>{if(who&&event.key===box()){queue=stored()||[];paint();}});
setInterval(()=>{if(base&&!away()&&localDay()!==loadedOn)refresh();},60000);
window.addEventListener('panda:experience',()=>{const root=document.querySelector('#main [data-today-root]');if(root&&usable())root.innerHTML=inside();if(usable())paintPieces();});
window.addEventListener('panda:cloud-status',event=>{
 if(['signed-out','password-required','setup','demo'].includes(event.detail))reset();
 // Another page may have changed the steps, the water or (the coach) a plan.
 else if(event.detail==='saved'){stale=true;if(document.querySelector('#main [data-today-root]'))refresh(shownClient);}
});

// --- The coach's fields --------------------------------------------------------------------------------------------------------------------
const slotOptions=()=>[['',t('Automatic, from the timing text')],...Object.entries(SLOT).map(([k,v])=>[k,t(v)]),['as_needed',t('Only when needed · not in the score')]];
const busyFields=c=>{const b=c.busy_day||{};return `<p class="caption full" data-no-translate>${e(t('Busy Day has smaller targets and protects the streak. The client can use it twice a week. Leave a field empty to use about half of the normal target.'))}</p>${field(t('Busy Day · steps'),'busy_steps',b.steps??'','number','min="0" max="100000" step="1"')}${field(t('Busy Day · water (litres)'),'busy_water',b.water??'','number','min="0" max="15" step="0.1"')}${field(t('Busy Day · meals to follow'),'busy_meals',b.meals??'','number','min="0" max="12" step="1"')}${select(t('Busy Day · workout'),'busy_workout',b.workout?'yes':'no',[['no',t('Optional that day')],['yes',t('Still counts')]])}`;};
function busyRead(c,d){
 if(d.busy_steps===undefined)return;const b={};
 for(const k of ['steps','water','meals'])if(String(d['busy_'+k]).trim()!=='')b[k]=Number(d['busy_'+k]);
 if(d.busy_workout==='yes')b.workout=true;
 if(Object.keys(b).length)c.busy_day=b;else delete c.busy_day;
}
for(const [k,v] of Object.entries(AR))if(!Object.hasOwn(window.PandaI18n.dictionary,k))window.PandaI18n.dictionary[k]=v;
return {AR,t,card,show,
 // Today with the taps that are still on their way, for the button above the card. Null until it is loaded.
 piece,
 // A menu of the client's plan by its place in the list: its key and the keys of its meals.
 menu:(client,i)=>{const [key,v]=menus(client)[i]||[];return key===undefined?null:{key,meals:keyed(v?.meals).map(([k])=>k)};},
 day:client=>base&&base.client===client&&!missing?days().today:null,
 // Whether anything was ever logged, as far as this answer tells. Null until it is loaded. (Not the score: a day with nothing
 // planned is 100%.)
 logged:client=>{if(base?.client!==client||missing)return null;const d=days(),any=s=>!!s.workout||s.steps>0||s.water>0||[s.meals,s.supplements].some(x=>Object.values(x||{}).some(Boolean));return any(d.today)||any(d.yesterday)||base.data.remind;},
 offered(){if(base){base.data.remind=false;paint();}},refresh,settle,score,slotOptions,busyFields,busyRead,asksMeals:client=>!missing&&base?.client===client&&!!base.data.today.plan.meals,get waiting(){return queue.length;}};
})();
