/* The weekly check-in (migration 048). The client's page is one short form: what the portal already knows is shown, and the
   client adds only a weight, photos, how they feel and a note. The coach reads and answers it on one page (#/review?id=…).
   Every number is kept once. The weight is a measurement and the photos are progress photos: the check-in only points at them.
   Meals, supplements, steps and workouts come from the daily log through PandaCloud.checkinWeek and are never copied.
   What nobody logged is "Not logged", never 0%.
   Check-ins of the first form (weight, ratings, long answers) have no `form`; they stay readable everywhere.
   VOICE REPLIES are planned for later: see the mark in review(). Nothing here records, stores or plays sound or video. */
window.PandaCheckin=(()=>{'use strict';
const C=PandaCloud,S=PandaServices,U=PandaUI,{esc:e,icon,btn,date,num,img}=U;
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 // The client's form
 'Weekly check-in':'المتابعة الأسبوعية','It takes about a minute.':'تستغرق نحو دقيقة.','Your last 7 days':'آخر 7 أيام لك','From what you logged. Nothing to fill in here.':'مما سجّلته. لا شيء تملؤه هنا.',
 'Meals':'الوجبات','Supplements':'المكملات','Average steps':'متوسط الخطوات','Workouts':'التمارين','Weight':'الوزن','Feeling':'الشعور','Not logged':'لم يُسجَّل','Not planned':'غير مخطط',
 '{a} of {b} meals logged':'الوجبات المسجلة: {a} من {b}','Logged on {n} of 7 days':'أيام التسجيل: {n} من 7','{a} of {b}':'{a} من {b}','{n} planned':'المخطط: {n}','kg':'كغ','{n} kg since the week before':'{n} كغ مقارنة بالأسبوع السابق','Same as the week before':'كما في الأسبوع السابق',
 'Loading your numbers…':'جار تحميل أرقامك…','The numbers could not be loaded. You can still send your check-in.':'تعذّر تحميل الأرقام. لا يزال بإمكانك إرسال متابعتك.','The numbers could not be loaded.':'تعذّر تحميل الأرقام.','Try again':'حاول مرة أخرى','Your numbers from the daily log are in your coaching portal.':'أرقامك من السجل اليومي متاحة في بوابتك التدريبية.',
 'How do you feel this week?':'كيف تشعر هذا الأسبوع؟','Great':'ممتاز','Good':'جيد','Okay':'لا بأس','Tired':'متعب','Struggling':'أواجه صعوبة',
 'Your weight today · kg · optional':'وزنك اليوم · كغ · اختياري','Photos · optional':'الصور · اختيارية','A photo is saved in Progress at once.':'تُحفظ الصورة في التقدم فوراً.','Front':'أمامية','Side':'جانبية','Back':'خلفية','Other':'أخرى','Add':'أضف','Change':'تغيير','Remove':'إزالة','Saving…':'جار الحفظ…',
 'Remove this photo? It also leaves Progress.':'هل تريد إزالة هذه الصورة؟ ستُزال من التقدم أيضاً.','Photo saved.':'حُفظت الصورة.','Photo removed.':'أُزيلت الصورة.','This photo could not be saved. Try again.':'تعذّر حفظ هذه الصورة. حاول مرة أخرى.',
 'Anything your coach should know? · optional':'هل هناك ما يجب أن يعرفه مدربك؟ · اختياري','Send check-in':'أرسل المتابعة','Check-in sent. Your coach will answer here.':'أُرسلت المتابعة. سيرد مدربك هنا.',
 'What you fill in is saved as you go.':'يُحفظ ما تملؤه أولاً بأول.','Saved':'تم الحفظ','Not saved yet. It is kept on this device.':'لم يُحفظ بعد. النسخة محفوظة على هذا الجهاز.','Your unfinished check-in is back.':'استعدنا متابعتك غير المكتملة.','Your earlier answers are in the note.':'إجاباتك السابقة موجودة في الملاحظة.',
 'Choose how you feel.':'اختر كيف تشعر.','Enter a weight from 20 to 400 kg.':'أدخل وزناً من 20 إلى 400 كغ.','You are viewing the client’s page. Only the client can send a check-in.':'أنت تعرض صفحة العميل. لا يمكن إرسال المتابعة إلا من العميل.',
 'Sent':'أُرسلت','Your coach has not answered yet.':'لم يرد مدربك بعد.','Your coach answered':'ردّ مدربك','What you sent':'ما أرسلته','Earlier check-ins':'المتابعات السابقة','Week of {d}':'أسبوع {d}','Answered':'تم الرد','Waiting for your coach':'بانتظار مدربك','Open':'فتح','Note':'ملاحظة','No note':'لا توجد ملاحظة','Photos':'الصور',
 // The coach's page
 'Check-ins':'المتابعات','Check-in not found':'لم يتم العثور على المتابعة','It may have been removed.':'ربما أُزيلت.','{a} of {b} waiting':'{a} من {b} بالانتظار','This week':'هذا الأسبوع','Last week':'الأسبوع الماضي','Loading the numbers…':'جار تحميل الأرقام…',
 'What the client wrote':'ما كتبه العميل','All answers':'كل الإجابات','No photos this week.':'لا توجد صور هذا الأسبوع.','No earlier photo':'لا توجد صورة سابقة','Before':'سابقاً',
 'Health changes':'التغيّرات الصحية','No health changes since the last check-in.':'لا تغيّرات صحية منذ المتابعة السابقة.','Loading the health log…':'جار تحميل السجل الصحي…','The health log could not be loaded. This does not mean it is empty.':'تعذّر تحميل السجل الصحي. لا يعني ذلك أنه فارغ.','Open the health log':'فتح السجل الصحي',
 'Last check-in and your reply':'المتابعة السابقة وردّك','Your reply':'ردّك','The client sees this.':'يراه العميل.','Private note · only you can see it':'ملاحظة خاصة · لا يراها غيرك','Send reply':'أرسل الرد','Save changes':'حفظ التغييرات','Write a reply first.':'اكتب رداً أولاً.',
 'Reply sent. This is the next check-in.':'أُرسل الرد. هذه هي المتابعة التالية.','Reply sent. No check-in is waiting.':'أُرسل الرد. لا توجد متابعات بالانتظار.','Your reply is changed.':'تم تعديل ردّك.',
 'Client':'العميل','Week':'الأسبوع','Status':'الحالة','Review':'مراجعة','View':'عرض','Waiting for you':'بانتظارك','No check-ins yet.':'لا توجد متابعات بعد.'
};
const arabic=()=>window.PandaExperience?.get().language==='ar',t=x=>arabic()?AR[x]||x:x,fill=(x,o)=>t(x).replace(/\{(\w)\}/g,(m,k)=>o[k]??m);
const word=x=>arabic()?PandaI18n.translate(x):x,day=x=>word(date(x));
const FEELINGS=[[5,'Great'],[4,'Good'],[3,'Okay'],[2,'Tired'],[1,'Struggling']],POSES=['Front','Side','Back'];
const isNew=c=>c?.form===2,feeling=n=>t(FEELINGS.find(x=>x[0]===n)?.[1]||'Not logged');
const add=(d,n)=>C.expiry.addDays(d,n),weight=n=>`<bdi>${num(n,1)} ${e(t('kg'))}</bdi>`;
const mine=(s,key,client)=>s[key].filter(x=>x.client_id===client).sort((a,b)=>b.date.localeCompare(a.date));

// --- The numbers of a week ------------------------------------------------------------------------------------------
// Asked for when the page opens, never on Home. One answer is kept per client and day for as long as the page lives.
const weeks=new Map(),key=(client,d)=>client+'|'+d;
function load(client,d){
 const k=key(client,d),was=weeks.get(k);if(!S.online||was?.status==='loading'||(was?.status==='ready'&&Date.now()-was.at<20000))return;
 weeks.set(k,{...(was||{}),status:was?.data?'ready':'loading',at:Date.now()});
 const who=C.account?.user_id;
 C.checkinWeek(client,d).then(data=>{if(data?.client_id!==client)throw Error();return {status:'ready',data,at:Date.now()};}).catch(()=>was?.data?{...was,at:Date.now()}:{status:'error'}).then(x=>{if(C.account?.user_id!==who)return;weeks.set(k,x);paint(k);});
}
function paint(k){for(const el of document.querySelectorAll('[data-week-numbers]'))if(el.dataset.weekNumbers===k)el.innerHTML=numbers(...k.split('|'),el.dataset.view);}
const none=()=>({value:t('Not logged'),sub:'',empty:true}),pct=(a,b)=>`<bdi>${Math.round(100*a/b)}%</bdi>`;
// [name, cell of a week]. A week in which the area was not planned at all gives null.
const AREAS=[
 ['Meals',w=>w.meals&&(w.meals.answered?{value:pct(w.meals.done,w.meals.answered),sub:e(fill('{a} of {b} meals logged',{a:w.meals.answered,b:w.meals.planned}))}:none())],
 ['Supplements',w=>w.supplements&&(w.supplements.days?{value:pct(w.supplements.taken,w.supplements.planned),sub:e(fill('Logged on {n} of 7 days',{n:w.supplements.days}))}:none())],
 ['Average steps',w=>w.steps&&(w.steps.days?{value:`<bdi>${num(w.steps.average)}</bdi>`,sub:e(fill('Logged on {n} of 7 days',{n:w.steps.days}))}:none())],
 ['Workouts',w=>w.workouts&&(w.workouts.done?{value:e(fill('{a} of {b}',{a:w.workouts.done,b:w.workouts.planned})),sub:''}:{...none(),sub:e(fill('{n} planned',{n:w.workouts.planned}))})]];
// The newest weight of these days: a measurement, or the weight in a check-in of the first form.
function weightIn(s,client,from,to){
 const all=[...s.measurements.filter(m=>m.client_id===client&&typeof m.values.weight==='number').map(m=>({date:m.date,weight:m.values.weight})),...s.checkins.filter(c=>c.client_id===client&&!isNew(c)&&typeof c.weight==='number').map(c=>({date:c.date,weight:c.weight}))];
 return all.filter(x=>x.date>=from&&x.date<=to).sort((a,b)=>b.date.localeCompare(a.date))[0]||null;
}
function weightCells(s,client,d){
 const now=weightIn(s,client,add(d,-6),d),was=weightIn(s,client,add(d,-13),add(d,-7)),diff=now&&was?Math.round((now.weight-was.weight)*10)/10:null;
 return [now?{value:weight(now.weight),sub:diff===null?e(day(now.date)):e(diff?fill('{n} kg since the week before',{n:(arabic()?'\u200e':'')+(diff>0?'+':'−')+Math.abs(diff)}):t('Same as the week before'))}:none(),was?{value:weight(was.weight),sub:e(day(was.date))}:none()];
}
const cell=x=>x?`<strong class="${x.empty?'is-empty':''}">${x.value}</strong>${x.sub?`<small>${x.sub}</small>`:''}`:`<strong class="is-empty">${e(t('Not planned'))}</strong>`;
function numbers(client,d,view){
 const w=weeks.get(key(client,d)),data=w?.data,s=S.get(),both=view==='coach';
 const failed=()=>`<div class="week-failed" role="alert"><p>${e(t(both?'The numbers could not be loaded.':'The numbers could not be loaded. You can still send your check-in.'))}</p>${btn('checkin-numbers',e(t('Try again')),false,`data-client="${e(client)}" data-day="${e(d)}"`)}</div>`;
 const wait=!S.online?`<p class="caption">${e(t('Your numbers from the daily log are in your coaching portal.'))}</p>`:w?.status==='error'?failed():data?'':`<p class="caption" role="status">${e(t(both?'Loading the numbers…':'Loading your numbers…'))}</p>`;
 const rows=[['Weight',...weightCells(s,client,d)]];if(data)for(const [name,of] of AREAS){const now=of(data.this),was=of(data.last);if(now||was)rows.push([name,now,was]);}
 if(!both)return `<dl class="week-numbers">${rows.filter(r=>r[1]).map(([name,now])=>`<div><dt>${e(t(name))}</dt><dd>${cell(now)}</dd></div>`).join('')}</dl>${wait}`;
 const c=s.checkins.find(x=>x.client_id===client&&x.date===d),before=c&&previous(s,c),felt=x=>isNew(x)?{value:e(feeling(x.feeling)),sub:''}:null;
 if(isNew(c))rows.unshift(['Feeling',felt(c),before&&before.date>=add(d,-13)&&felt(before)||none()]);
 const span=(a,b)=>`<small>${e(day(a))} – ${e(day(b))}</small>`;
 return `<table class="week-compare"><thead><tr><td></td><th scope="col">${e(t('This week'))}${span(add(d,-6),d)}</th><th scope="col">${e(t('Last week'))}${span(add(d,-13),add(d,-7))}</th></tr></thead><tbody>${rows.map(([name,a,b])=>`<tr><th scope="row">${e(t(name))}</th><td>${cell(a)}</td><td>${cell(b)}</td></tr>`).join('')}</tbody></table>${wait}`;
}
const numbersRoot=(client,d,view)=>{setTimeout(()=>load(client,d),0);return `<div data-week-numbers="${e(key(client,d))}" data-view="${view}">${numbers(client,d,view)}</div>`;};
const previous=(s,c)=>s.checkins.filter(x=>x.client_id===c.client_id&&x.id!==c.id&&x.week<c.week).sort((a,b)=>b.week.localeCompare(a.week))[0]||null;

// --- What was filled in and not sent yet ----------------------------------------------------------------------------
// Saved in the account as the client types (the drafts record), so another phone has it too. Until the server has it, a copy
// stays on this device. It is removed when it is saved, sent, or thrown away at sign-out.
const LOCAL='panda:checkin:v1',WAIT=1500;
let dirty=false,timer=null,saving=null,uploading=new Set();
const keep=x=>{try{x?localStorage.setItem(LOCAL,JSON.stringify(x)):localStorage.removeItem(LOCAL);}catch{}};
const kept=client=>{try{const x=JSON.parse(localStorage.getItem(LOCAL));return x?.client===client&&x.values&&typeof x.values==='object'?x.values:null;}catch{return null;}};
const formEl=()=>document.querySelector('#main [data-form="checkin"]');
const preview=()=>S.online&&C.account?.role==='coach';
function read(f){const d=new FormData(f);return {form:2,week:f.dataset.week,weight:String(d.get('weight')??'').trim(),feeling:String(d.get('feeling')??''),note:String(d.get('note')??'')};}
const blank=v=>!v.weight&&!v.feeling&&!v.note.trim();
// A draft of the first form: nothing the client wrote is thrown away, it goes into the note.
const OLD_TEXT=[['training','Training'],['nutrition','Nutrition'],['wins','Wins'],['challenges','Challenges'],['questions','Questions']],OLD_NUMBERS=[['energy','Energy','/5'],['sleep_hours','Sleep',' h'],['sleep_quality','Sleep quality','/5'],['digestion','Digestion','/5'],['hunger','Hunger','/5'],['stress','Stress','/5'],['training_days','Training days completed',''],['adherence','Adherence','%']];
function draftOf(s,client,week){
 const d=kept(client)||s.drafts[client];if(!d||!Object.keys(d).length)return null;
 // A weight belongs to its day: after a week it is asked for again.
 if(d.form===2)return {weight:d.week===week?d.weight||'':'',feeling:d.feeling||'',note:d.note||'',from:'draft'};
 const figures=OLD_NUMBERS.filter(([k])=>String(d[k]??'').trim()).map(([k,label,unit])=>word(label)+': '+d[k]+unit).join(' · '),note=[...OLD_TEXT.filter(([k])=>String(d[k]||'').trim()).map(([k,label])=>word(label)+': '+String(d[k]).trim()),figures].filter(Boolean).join('\n');
 return {weight:String(d.weight??''),feeling:'',note:note.slice(0,6000),from:note?'old':'draft'};
}
const say=text=>{const el=formEl()?.querySelector('[data-save-state]');if(el)el.textContent=t(text);};
function changed(f){if(preview())return;const values=read(f);dirty=true;keep({client:f.dataset.client,values});clearTimeout(timer);timer=setTimeout(store,WAIT);}
// One at a time. What is typed while a save is on its way is saved after it.
function store(){
 clearTimeout(timer);timer=null;if(saving)return saving.then(()=>dirty?store():undefined);
 const f=formEl(),client=C.account?.user_id||f?.dataset.client,values=f?read(f):kept(client);
 if(!dirty||!values||(S.online&&(!C.ready||C.account.role!=='client')))return Promise.resolve();
 const now=JSON.stringify(values),put=()=>S.commit(s=>{if(s.preferences.client_id!==client)throw Error();if(blank(values))delete s.drafts[client];else s.drafts[client]=values;},'Saved check-in draft');
 saving=(async()=>{
  try{await put();const later=formEl();if(!later||JSON.stringify(read(later))===now){dirty=false;keep(null);say('Saved');}else timer=setTimeout(store,WAIT);}
  // No connection, or another save on its way: the copy on this device stays, and it is tried again.
  catch{say('Not saved yet. It is kept on this device.');clearTimeout(timer);timer=setTimeout(store,8000);}
 })().finally(()=>{saving=null;});
 return saving;
}
// Before leaving the page or the portal: what is open is saved now, for at most ms.
async function settle(ms=2500){const now=dirty?store():null;await Promise.race([(async()=>{await now;await Promise.allSettled([...uploading]);if(dirty)await store();})(),new Promise(r=>setTimeout(r,ms))]);return !dirty;}
function forget(){clearTimeout(timer);timer=null;dirty=false;keep(null);}
window.addEventListener('online',()=>{if(dirty)store();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&dirty)store();});
window.addEventListener('panda:cloud-status',event=>{if(['signed-out','password-required'].includes(event.detail)){clearTimeout(timer);timer=null;dirty=false;weeks.clear();health={client:'',status:''};}});

// --- Photos ----------------------------------------------------------------------------------------------------------
// The photos of the last 7 days that no check-in has yet, the newest of each side: also one that was added in Progress.
function photosNow(s,client,today){
 const used=new Set(s.checkins.filter(isNew).flatMap(c=>c.photos)),old=mine(s,'checkins',client).find(c=>!isNew(c))?.date||'',rows=mine(s,'photos',client).filter(p=>p.date>=add(today,-6)&&p.date<=today&&p.date>old&&!used.has(p.id));
 return [...POSES,'Other'].map(pose=>[pose,rows.find(p=>p.pose===pose)||null]).filter(([pose,p])=>p||pose!=='Other');
}
const thumb=p=>img(p.path||p.data,t(p.pose)+' · '+day(p.date));
function tiles(kit){return photosNow(kit.state(),kit.client().id,kit.day()).map(([pose,p])=>`<div class="checkin-photo ${p?'has-photo':''}" data-pose="${pose}"><label>${p?thumb(p):icon('plus')}<span>${e(t(pose))}<small>${e(t(p?'Change':'Add'))}</small></span><input type="file" accept="image/jpeg,image/png,image/webp" data-checkin-photo="${pose}" aria-label="${e(t(pose)+' · '+t(p?'Change':'Add'))}" ${preview()?'disabled':''}></label>${p&&!preview()?`<button type="button" class="btn" data-action="checkin-photo-remove" data-id="${e(p.id)}" aria-label="${e(t('Remove')+' · '+t(pose))}">${e(t('Remove'))}</button>`:''}</div>`).join('');}
let kitNow=null;
const paintPhotos=()=>{const el=document.querySelector('#main [data-checkin-photos]');if(el&&kitNow)el.innerHTML=tiles(kitNow);};
function upload(input){
 const file=input.files[0],pose=input.dataset.checkinPhoto,tile=input.closest('.checkin-photo'),kit=kitNow;if(!file||!kit||preview())return;
 const owner=kit.client().id,today=kit.day(),was=photosNow(kit.state(),owner,today).find(x=>x[0]===pose)?.[1];
 tile.classList.add('is-saving');tile.querySelector('small').textContent=t('Saving…');input.disabled=true;
 const run=(async()=>{
  try{
   if(!PandaMedia.choosable(file))throw Error('Choose a JPG, PNG or WebP photo.');
   const path=await PandaMedia.upload('progress-photos',owner,file);
   if(C.account?.user_id!==owner)return;
   await quietly(()=>S.commit(s=>{if(s.preferences.client_id!==owner)throw Error('Choose this client first.');if(was)s.photos=s.photos.filter(p=>p.id!==was.id);s.photos.push({id:S.id('photo'),client_id:owner,date:today,pose,path,uploaded_by:'client'});},'Added progress photograph'));
   U.toast(t('Photo saved.'));
  }catch(err){U.toast(err?.message&&!/fetch|network/i.test(err.message)?word(err.message):t('This photo could not be saved. Try again.'),'error');}
  finally{paintPhotos();}
 })();
 uploading.add(run);run.finally(()=>uploading.delete(run));
}
// The draft and a photo can be saved in the same second: the portal takes one save at a time.
async function quietly(task,tries=20){for(;;){if(saving)await saving;try{return await task();}catch(err){if(!/already in progress/.test(err?.message)||!tries--)throw err;await new Promise(r=>setTimeout(r,400));}}}
async function removePhoto(id){
 if(preview()||!confirm(t('Remove this photo? It also leaves Progress.')))return;
 await quietly(()=>S.commit(s=>{s.photos=s.photos.filter(p=>p.id!==id);},'Removed photos'));paintPhotos();U.toast(t('Photo removed.'));
}

// --- The client's page ------------------------------------------------------------------------------------------------
// kit: {state(), client(), day(), week(), has(feature), old(checkin): the answers of the first form} from 26-portal.js.
const lastWeight=(s,client)=>mine(s,'measurements',client).find(m=>typeof m.values.weight==='number');
function page(kit){
 kitNow=kit;const s=kit.state(),c=kit.client(),sent=s.checkins.find(x=>x.client_id===c.id&&S.weekStart(x.week)===kit.week()),history=mine(s,'checkins',c.id).filter(x=>x.id!==sent?.id);
 return `<header class="page-top" data-no-translate><div><h1>${e(t('Weekly check-in'))}</h1><p>${e(fill('Week of {d}',{d:day(kit.week())}))}${sent?'':' · '+e(t('It takes about a minute.'))}</p></div></header><div class="checkin-page" data-no-translate>${sent?done(sent,kit):form(s,c,kit)}
${history.length?`<section class="panel section"><h2>${e(t('Earlier check-ins'))}</h2><div class="record-rows">${history.map(row).join('')}</div></section>`:''}</div>`;
}
const row=c=>`<article class="record-row" data-checkin-row="${e(c.id)}"><div><strong>${e(fill('Week of {d}',{d:day(c.week)}))}</strong><p>${isNew(c)?e(feeling(c.feeling))+' · ':typeof c.weight==='number'?weight(c.weight)+' · ':''}${e(t(c.status==='reviewed'?'Answered':'Waiting for your coach'))}</p></div>${btn('checkin-detail',e(t('Open')),false,`data-id="${e(c.id)}"`)}</article>`;
const reply=c=>c.coach_feedback?`<section class="panel checkin-reply"><h2>${icon('messages')} ${e(t('Your coach answered'))}</h2><p class="wrap-text" dir="auto">${e(c.coach_feedback)}</p></section>`:'';
function done(c,kit){return (c.coach_feedback?reply(c):`<p class="page-status" role="status">${icon('check')} ${e(t('Sent'))} · ${e(t('Your coach has not answered yet.'))}</p>`)+`<section class="panel section"><h2>${e(t('What you sent'))}</h2>${answers(c,kit)}</section><section class="panel section"><h2>${e(t('Your last 7 days'))}</h2>${numbersRoot(c.client_id,c.date,'client')}</section>`;}
function form(s,c,kit){
 const draft=draftOf(s,c.id,kit.week()),d=draft||{},today=s.measurements.find(m=>m.client_id===c.id&&m.date===kit.day()&&typeof m.values.weight==='number'),last=lastWeight(s,c.id),off=preview();
 if(draft&&kept(c.id)&&!off&&!dirty){dirty=true;clearTimeout(timer);timer=setTimeout(store,WAIT);}
 return `<section class="panel"><h2>${e(t('Your last 7 days'))}</h2><p class="caption">${e(t('From what you logged. Nothing to fill in here.'))}</p>${numbersRoot(c.id,kit.day(),'client')}</section>
<form data-form="checkin" data-client="${e(c.id)}" data-week="${e(kit.week())}" class="panel section checkin-form">${off?`<p class="notice">${e(t('You are viewing the client’s page. Only the client can send a check-in.'))}</p>`:''}
<fieldset class="chips" ${off?'disabled':''}><legend>${e(t('How do you feel this week?'))}</legend><div>${FEELINGS.map(([n,label])=>`<label class="tap-chip"><input type="radio" name="feeling" value="${n}" ${String(d.feeling)===String(n)?'checked':''}><span>${e(t(label))}</span></label>`).join('')}</div></fieldset>
${kit.has('progress')?`<label class="field"><span>${e(t('Your weight today · kg · optional'))}</span><input name="weight" type="number" inputmode="decimal" min="20" max="400" step="0.1" value="${e(d.weight||today?.values.weight||'')}" placeholder="${last?e(num(last.values.weight,1)):''}" ${off?'disabled':''}></label>
<div><h3>${e(t('Photos · optional'))}</h3>${S.online?`<div class="checkin-photos" data-checkin-photos>${tiles(kit)}</div><p class="caption">${e(t('A photo is saved in Progress at once.'))}</p>`:kit.photosOff()}</div>`:''}
<label class="field"><span>${e(t('Anything your coach should know? · optional'))}</span><textarea name="note" rows="3" maxlength="6000" dir="auto" ${off?'disabled':''}>${e(d.note||'')}</textarea></label>
${PandaHealth.checkinQuestion()}
<p class="form-save-state" data-save-state role="status">${e(t(draft?.from==='old'?'Your earlier answers are in the note.':draft?'Your unfinished check-in is back.':'What you fill in is saved as you go.'))}</p><p class="form-error" role="alert"></p>
<div class="page-sticky"><button type="submit" class="btn primary page-main" ${off?'disabled':''}>${e(t('Send check-in'))}</button></div></form>`;
}
async function send(f,kit){
 if(preview())throw Error(t('You are viewing the client’s page. Only the client can send a check-in.'));
 const v=read(f),kg=v.weight===''?null:Number(v.weight);
 if(!v.feeling)throw Error(t('Choose how you feel.'));
 if(kg!==null&&!(kg>=20&&kg<=400))throw Error(t('Enter a weight from 20 to 400 kg.'));
 // A photo that is still on its way belongs to this check-in.
 clearTimeout(timer);await Promise.allSettled([...uploading]);
 const client=kit.client().id,photos=photosNow(kit.state(),client,kit.day()).map(x=>x[1]?.id).filter(Boolean);
 await quietly(()=>S.submitCheckin({client_id:client,week:kit.week(),date:kit.day(),feeling:Number(v.feeling),note:v.note.trim(),photos},kg));
 forget();weeks.delete(key(client,kit.day()));
}
// The answers of one check-in, in both forms.
function answers(c,kit){
 if(!isNew(c))return kit.old(c);
 const s=kit.state(),m=s.measurements.find(x=>x.id===c.measurement_id&&x.client_id===c.client_id),photos=photosOf(s,c);
 return `<dl class="week-numbers"><div><dt>${e(t('Feeling'))}</dt><dd><strong>${e(feeling(c.feeling))}</strong></dd></div><div><dt>${e(t('Weight'))}</dt><dd>${typeof m?.values.weight==='number'?`<strong>${weight(m.values.weight)}</strong>`:cell(none())}</dd></div></dl><h3>${e(t('Note'))}</h3><p class="wrap-text" dir="auto">${c.note?e(c.note):e(t('No note'))}</p>${photos.length?`<h3>${e(t('Photos'))}</h3><div class="checkin-photos">${photos.map(p=>`<figure>${thumb(p)}<figcaption>${e(t(p.pose))}</figcaption></figure>`).join('')}</div>`:''}`;
}
const photosOf=(s,c)=>isNew(c)?c.photos.map(id=>s.photos.find(p=>p.id===id&&p.client_id===c.client_id)).filter(Boolean):s.photos.filter(p=>p.client_id===c.client_id&&p.date>=add(c.date,-6)&&p.date<=c.date);
function detail(c,kit){U.modal(fill('Week of {d}',{d:day(c.week)}),`<div class="checkin-page" data-no-translate>${reply(c)||`<p class="caption">${e(t('Waiting for your coach'))}</p>`}${answers(c,kit)}<h3>${e(t('Your last 7 days'))}</h3>${numbersRoot(c.client_id,c.date,'client')}</div>`);}

// --- The coach's side ---------------------------------------------------------------------------------------------------
// The oldest first, as on the attention list.
const waiting=s=>s.checkins.filter(c=>c.status==='submitted').sort((a,b)=>a.week.localeCompare(b.week)||a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
const next=s=>waiting(s)[0]?.id||'';
function list(s){
 const wait=waiting(s),rows=[...wait,...s.checkins.filter(c=>c.status!=='submitted').sort((a,b)=>b.date.localeCompare(a.date))],name=c=>s.clients.find(x=>x.id===c.client_id)?.name||t('Client');
 return `<header class="page-top" data-no-translate><div><h1>${e(t('Check-ins'))}</h1><p>${e(t('Waiting for you'))}: ${wait.length}</p></div></header><div class="panel" id="review-table" data-no-translate>${rows.length?`<div class="record-rows">${rows.map(c=>`<article class="record-row" data-checkin-row="${e(c.id)}"><div><strong><bdi>${e(name(c))}</bdi></strong><p>${e(fill('Week of {d}',{d:day(c.week)}))} · ${isNew(c)?e(feeling(c.feeling))+' · ':''}${e(t(c.status==='submitted'?'Waiting for you':'Answered'))}</p></div>${btn('review',e(t(c.status==='submitted'?'Review':'View')),c.status==='submitted',`data-id="${e(c.id)}" aria-label="${e(t(c.status==='submitted'?'Review':'View')+' · '+name(c))}"`)}</article>`).join('')}</div>`:`<p class="muted">${e(t('No check-ins yet.'))}</p>`}</div>`;
}
// Side by side: the photo of this check-in and the newest earlier one of the same side.
function compare(s,c){
 const now=photosOf(s,c),poses=[...new Set(now.map(p=>p.pose))];if(!poses.length)return `<p class="muted">${e(t('No photos this week.'))}</p>`;
 const shot=(p,label)=>p?`<figure><button type="button" data-action="photo-view" data-id="${e(p.id)}" aria-label="${e(t(p.pose)+' · '+day(p.date))}">${thumb(p)}</button><figcaption>${e(label)}<small>${e(day(p.date))}</small></figcaption></figure>`:`<figure class="is-empty"><div>${e(t('No earlier photo'))}</div></figure>`;
 return poses.map(pose=>{const p=now.filter(x=>x.pose===pose).at(-1),was=mine(s,'photos',c.client_id).find(x=>x.pose===pose&&x.date<p.date&&!now.includes(x));return `<h3>${e(t(pose))}</h3><div class="photo-pair">${shot(p,t('This week'))}${shot(was,was&&was.date>=add(c.date,-13)?t('Last week'):t('Before'))}</div>`;}).join('');
}
// Health: what changed since the check-in before this one. Read by its own call, and never "no changes" for a failed answer.
let health={client:'',status:''};
function loadHealth(client){const who=C.account?.user_id;health={client,status:'loading'};C.healthRPC('log',{p_client:client}).then(data=>{if(data?.client_id!==client||!Array.isArray(data.history))throw Error();return {client,status:'ready',data};}).catch(()=>({client,status:'error'})).then(x=>{if(C.account?.user_id!==who||health.client!==client)return;health=x;const el=document.querySelector('#main [data-checkin-health]');if(el?.dataset.client===client)el.innerHTML=healthBody(client,el.dataset.checkinHealth);});}
function healthBody(client,since){
 if(health.client!==client||health.status==='loading')return `<p class="caption" role="status">${e(t('Loading the health log…'))}</p>`;
 const open=btn('health-open',icon('health')+e(t('Open the health log')),false,`data-id="${e(client)}"`);
 if(health.status==='error')return `<p role="alert"><strong>${e(t('The health log could not be loaded. This does not mean it is empty.'))}</strong></p><div class="actions">${btn('checkin-health-retry',e(t('Try again')),false,`data-id="${e(client)}"`)}</div>`;
 return (PandaHealth.changes(health.data,since)||`<p class="muted">${e(t('No health changes since the last check-in.'))}</p>`)+`<div class="actions">${open}</div>`;
}
function healthPart(c,before){
 if(!PandaHealth.on)return '';
 const since=before?before.date:add(c.date,-6);setTimeout(()=>loadHealth(c.client_id),0);health={client:c.client_id,status:'loading'};
 return `<section class="panel section"><h2>${e(t('Health changes'))}</h2><div data-checkin-health="${e(since)}" data-client="${e(c.client_id)}">${healthBody(c.client_id,since)}</div></section>`;
}
function review(id,kit){
 const s=kit.state(),c=s.checkins.find(x=>x.id===id);if(!c)return U.empty(t('Check-in not found'),t('It may have been removed.'));
 const who=s.clients.find(x=>x.id===c.client_id),before=previous(s,c),wait=waiting(s),at=wait.findIndex(x=>x.id===id),open=c.status==='submitted',fold=(title,body,on='')=>`<details class="details page-fold" ${on}><summary>${e(t(title))}</summary><div class="section">${body}</div></details>`;
 return `<div class="review-page" data-no-translate><header class="page-top"><div><h1><a href="#/client?id=${e(encodeURIComponent(c.client_id))}"><bdi>${e(who?.name||t('Client'))}</bdi></a></h1><p>${e(fill('Week of {d}',{d:day(c.week)}))} · ${e(open?fill('{a} of {b} waiting',{a:at+1,b:wait.length}):t('Answered'))}</p></div></header>
<section class="panel">${numbersRoot(c.client_id,c.date,'coach')}</section>
${isNew(c)?`<section class="panel section"><h2>${e(t('What the client wrote'))}</h2><p class="wrap-text" dir="auto">${c.note?e(c.note):`<span class="muted">${e(t('No note'))}</span>`}</p></section>`:`<section class="panel section"><h2>${e(t('All answers'))}</h2>${kit.old(c)}</section>`}
<section class="panel section"><h2>${e(t('Photos'))}</h2>${compare(s,c)}</section>
${healthPart(c,before)}
${before?`<div class="section">${fold('Last check-in and your reply',answers(before,kit)+`<h3>${e(t('Your reply'))}</h3><p class="wrap-text" dir="auto">${e(before.coach_feedback||t('No note'))}</p>`)}</div>`:''}
<form data-form="review" data-id="${e(c.id)}" class="panel section review-reply"><label class="field"><span>${e(t('Your reply'))}</span><textarea name="coach_feedback" rows="4" maxlength="6000" dir="auto" required>${e(c.coach_feedback||'')}</textarea></label><p class="caption">${e(t('The client sees this.'))}</p>
${/* VOICE LATER: a voice reply gets its place here, under the text and above "Send reply". Text stays; a reply may have both. */''}
${fold('Private note · only you can see it',`<label class="field"><span class="sr-only">${e(t('Private note · only you can see it'))}</span><textarea name="coach_private" rows="3" maxlength="6000" dir="auto">${e(c.coach_private||'')}</textarea></label>`,c.coach_private?'open':'')}
<p class="form-error" role="alert"></p><div class="page-sticky"><button type="submit" class="btn primary page-main">${e(t(open?'Send reply':'Save changes'))}</button></div></form></div>`;
}
// Saves the reply. Returns the address that comes next.
async function answer(f,today){
 const id=f.dataset.id,d=new FormData(f),text=String(d.get('coach_feedback')||'').trim(),c=S.get().checkins.find(x=>x.id===id);if(!c)throw Error(t('Check-in not found'));
 if(!text)throw Error(t('Write a reply first.'));
 const was=c.status==='submitted';await S.entity('checkins',{...c,coach_feedback:text,coach_private:String(d.get('coach_private')||''),status:'reviewed',reviewed_at:was?today:c.reviewed_at||today});
 // Saved: leaving the page asks nothing.
 for(const el of f.querySelectorAll('textarea'))el.defaultValue=el.value;
 if(!was)return {route:'/review?id='+encodeURIComponent(id),text:t('Your reply is changed.')};
 const to=next(S.get());return to?{route:'/review?id='+encodeURIComponent(to),text:t('Reply sent. This is the next check-in.')}:{route:'/reviews',text:t('Reply sent. No check-in is waiting.')};
}
async function action(a,el,kit){
 if(a==='checkin-numbers'){const k=key(el.dataset.client,el.dataset.day);weeks.delete(k);load(el.dataset.client,el.dataset.day);paint(k);}
 else if(a==='checkin-photo-remove')await removePhoto(el.dataset.id);
 else if(a==='checkin-health-retry'){loadHealth(el.dataset.id);const root=el.closest('[data-checkin-health]');root.innerHTML=healthBody(el.dataset.id,root.dataset.checkinHealth);}
 else if(a==='checkin-detail'){const c=kit.state().checkins.find(x=>x.id===el.dataset.id);if(c)detail(c,kit);}
 else return false;
 return true;
}
document.addEventListener('input',event=>{const f=event.target.closest?.('[data-form="checkin"]');if(f&&event.target.type!=='file')changed(f);});
document.addEventListener('change',event=>{const el=event.target;if(el.matches?.('[data-checkin-photo]'))upload(el);});
return {AR,t,isNew,feeling,page,send,settle,forget,list,review,answer,action,next,waiting,weightIn,get dirty(){return dirty;}};
})();
