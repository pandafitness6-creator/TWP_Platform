/* Reminders (migrations 044 and 055): the client chooses in Settings > Notifications what to be reminded of and when, meal by
   meal if a nutrition plan is assigned, and can pause.
   They are offered once on Home, in the Today card. The database decides what is sent and checks again just before sending;
   this file only shows and saves the settings, which belong to the account, not to the device. They are read when Settings
   opens, never on Home: whether to offer them comes with the answer the Today card already gets. */
window.PandaReminders=(()=>{'use strict';
const C=PandaCloud,U=PandaUI,{esc:e,icon,select,field}=U;
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 'After two quiet days you may get one friendly hello.':'بعد يومين هادئين قد تصلك تحية لطيفة واحدة.',
 'Reminders':'التذكيرات','Supplements':'المكملات','Steps':'الخطوات','Finish today’s log':'إكمال سجل اليوم','Weekly check-in':'المتابعة الأسبوعية','On your check-in day':'في يوم متابعتك',
 'Choose what you would like a friendly reminder for, and when.':'اختر ما تود أن نذكّرك به بلطف، ومتى.',
 'At most 2 a day, never between 22:00 and 07:00, and none for what is already done.':'تذكيران في اليوم كحد أقصى، ولا شيء بين 22:00 و07:00، ولا تذكير بما أنجزته.',
 'Meals':'الوجبات','Meal':'الوجبة','The times come from your plan. Choose others if you eat earlier or later.':'الأوقات مأخوذة من خطتك. اختر غيرها إن كنت تأكل أبكر أو لاحقاً.',
 'At most 2 a day, and 3 more for meals. Never between 22:00 and 07:00, and none for what is already done. If a meal reminder and another one fall within 30 minutes, you get one.':'تذكيران في اليوم كحد أقصى، و3 تذكيرات أخرى للوجبات. لا شيء بين 22:00 و07:00، ولا تذكير بما أنجزته. وإذا حان تذكير وجبة وتذكير آخر خلال 30 دقيقة يصلك واحد فقط.',
 'Meal reminders':'تذكيرات الوجبات','Choose your times, or pause for Ramadan':'اختر أوقاتك، أو أوقفها في رمضان',
 'Time':'الوقت','Your time zone:':'منطقتك الزمنية:',
 'Turn on notifications on this device first. Then you can choose friendly reminders here.':'فعّل الإشعارات على هذا الجهاز أولاً، ثم يمكنك اختيار تذكيرات لطيفة هنا.',
 'Reminders arrive only on devices where notifications are on.':'تصل التذكيرات فقط إلى الأجهزة التي فُعّلت عليها الإشعارات.',
 'Take a break':'خذ استراحة','Ill or travelling? Pause your reminders. They start again by themselves.':'مريض أو مسافر؟ أوقف التذكيرات مؤقتاً، وستعود تلقائياً.',
 'Pause for Ramadan':'إيقاف التذكيرات في رمضان','All your reminders rest and start again by themselves.':'تتوقف كل تذكيراتك ثم تعود تلقائياً.','Expected dates:':'التواريخ المتوقعة:','You can change them.':'يمكنك تغييرها.',
 'Paused for Ramadan. Reminders start again on':'التذكيرات متوقفة في رمضان. تعود في','Your reminders pause for Ramadan from':'تتوقف تذكيراتك في رمضان من','They start again on':'تعود في',
 'Change the dates':'تغيير التواريخ','Cancel this pause':'إلغاء هذا الإيقاف','First day':'اليوم الأول','Save the dates':'حفظ التواريخ',
 'Check the two dates. There can be at most 40 days between them.':'راجع التاريخين. يمكن أن يكون بينهما 40 يوماً كحد أقصى.',
 'Pause for 1 day':'إيقاف ليوم واحد','Pause for 1 week':'إيقاف لأسبوع','Start again on':'تعود في','Pause until this date':'إيقاف حتى هذا التاريخ',
 'Paused. Reminders start again on':'التذكيرات متوقفة مؤقتاً. تعود في','Start again now':'استئناف الآن',
 'Choose a date from tomorrow up to a year from now.':'اختر تاريخاً من الغد وحتى سنة من الآن.',
 'Loading your reminders…':'جار تحميل تذكيراتك…','Your reminders could not be loaded.':'تعذّر تحميل تذكيراتك.','Try again':'إعادة المحاولة','Saved':'تم الحفظ',
 'That could not be saved. Please try again.':'تعذّر الحفظ. حاول مرة أخرى.',
 'Would a friendly reminder help?':'هل يفيدك تذكير لطيف؟','You choose what and when. A few a day at most, never at night.':'أنت تختار ماذا ومتى. بضعة تذكيرات في اليوم كحد أقصى، ولا شيء ليلاً.',
 'Choose reminders':'اختيار التذكيرات','No thanks':'لا، شكراً','All right. You can turn reminders on in Settings at any time.':'حسناً. يمكنك تفعيل التذكيرات من الإعدادات في أي وقت.'
};
const arabic=()=>window.PandaExperience?.get().language==='ar',t=x=>arabic()?AR[x]||x:x;
const KINDS={supplements:['Supplements','09:00'],steps:['Steps','17:00'],log:['Finish today’s log','20:30'],checkin:['Weekly check-in','10:00']};
const TIMES=[];for(let m=7*60;m<=21*60+30;m+=30)TIMES.push(String(m/60|0).padStart(2,'0')+':'+(m%60?'30':'00'));

let data=null,who='',missing=false,problem=false,error='',note='',asking=false,here=false,dates=false,saving=Promise.resolve(),waiting=0;
const mine=()=>C.account?.role==='client'&&!!window.PandaServices.online;
function reset(){data=null;who='';missing=problem=asking=here=dates=false;error=note='';waiting=0;}
const shift=(day,by)=>new Date(Date.parse(day+'T12:00:00Z')+by*864e5).toISOString().slice(0,10);
const dated=day=>new Date(day+'T12:00:00Z').toLocaleDateString(arabic()?'ar-AE':'en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
const button=(act,label,primary)=>`<button type="button" class="btn ${primary?'primary':''}" data-remind="${act}">${label}</button>`;

async function load(){
 if(!mine()||missing||asking)return;
 const me=C.account.user_id;if(who!==me){reset();who=me;}
 if(waiting)return;asking=true;
 try{const r=await C.remindersRPC();if(who!==me||waiting)return;data=r;problem=false;}
 catch(err){if(who!==me)return;if(err.status===404||err.code==='PGRST202')missing=true;else problem=true;}
 finally{if(who===me)asking=false;}
 paint();
}
// Shown at once; saved one after another. If one cannot be saved, the page shows again what the database has.
function save(changes){
 const me=who;note=error='';waiting++;
 for(const [k,v] of Object.entries(changes))if(k==='resume_on'||k==='ramadan')data[k]=v;else if(k==='meals'){for(const m of data.meals)if(m.slot in v)m.at=v[m.slot];}else data.times[k]=v;
 paint();
 saving=saving.then(async()=>{
  if(who!==me)return;
  try{const r=await C.remindersRPC(changes);if(who!==me)return;if(waiting===1)data=r;note='Saved';}
  catch(err){if(who!==me)return;note='';error='That could not be saved. Please try again.';if(err.status===401||err.status===403)C.checkAccess();}
  finally{if(who===me)waiting--;}
  paint();if(error&&!waiting)load();
 });
 return saving;
}

// The next Ramadan, or what is left of this one, by the Umm al-Qura calendar every browser has: {from, until}. Until is the day
// after it. Where the new moon decides, it may start a day earlier or later. Null: this browser does not know the calendar.
let moon={};
function ramadan(today){
 if(moon.today===today)return moon.dates;
 const f=new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn',{month:'numeric',day:'numeric',timeZone:'UTC'}),ninth=day=>f.formatToParts(new Date(day+'T12:00:00Z')).find(x=>x.type==='month')?.value==='9';
 let from='',until='';
 if(f.resolvedOptions().calendar==='islamic-umalqura')for(let i=0,day=today;i<400&&!until;i++,day=shift(today,i)){if(!from){if(ninth(day))from=day;}else if(!ninth(day))until=day;}
 moon={today,dates:until?{from,until}:null};return moon.dates;
}

// --- Settings ------------------------------------------------------------------------------------------------------------------
function inside(){
 if(missing)return '';
 const head=`<h3>${icon('clock')}${e(t('Reminders'))}</h3>`;
 if(!data)return head+(problem?`<p class="muted" role="status">${e(t('Your reminders could not be loaded.'))}</p>${button('retry',e(t('Try again')))}`:`<p class="muted" role="status">${e(t('Loading your reminders…'))}</p>`);
 if(!data.kinds.length)return '';
 const meals=data.meals||[],chosen=data.kinds.some(k=>data.times[k])||meals.some(m=>m.at);
 if(!here&&!chosen)return head+`<p class="muted">${e(t('Turn on notifications on this device first. Then you can choose friendly reminders here.'))}</p>`;
 const rows=data.kinds.map(k=>{const [name,usual]=KINDS[k],at=data.times[k];return `<div class="remind-row" data-remind-row="${k}"><label class="check-label"><input type="checkbox" data-remind-kind="${k}" ${at?'checked':''}><span>${e(t(name))}${k==='checkin'?`<small>${e(t('On your check-in day'))}</small>`:''}</span></label>${at?`<div class="remind-time">${select(t(name)+' · '+t('Time'),'remind_'+k,at,TIMES.map(x=>[x,x]),`data-remind-time="${k}"`)}</div>`:`<span class="caption"><bdi>${usual}</bdi></span>`}</div>`;}).join('');
 // One line for each meal time of the plan. Its names are the meals of every day menu at that time. The plan's own time is one of the choices.
 const mealRows=meals.map((m,i)=>{const name=t('Meal')+' '+(i+1),times=[...new Set([...TIMES,m.usual,...(m.at?[m.at]:[])])].sort();return `<div class="remind-row" data-remind-row="meal-${e(m.slot)}"><label class="check-label"><input type="checkbox" data-remind-meal="${e(m.slot)}" ${m.at?'checked':''}><span>${e(name)}<small>${m.names.map(x=>`<bdi>${e(arabic()?x.name_ar||window.PandaI18n.translate(x.name||''):x.name||'')}</bdi>`).join(' / ')}</small></span></label>${m.at?`<div class="remind-time">${select(name+' · '+t('Time'),'remind_meal_'+m.slot,m.at,times.map(x=>[x,x]),`data-remind-meal-time="${e(m.slot)}"`)}</div>`:`<span class="caption"><bdi>${e(m.usual)}</bdi></span>`}</div>`;}).join('');
 const pause=!chosen?'':data.resume_on?`<div class="notice remind-paused"><p>${e(t('Paused. Reminders start again on'))} <strong>${e(dated(data.resume_on))}</strong></p>${button('resume',e(t('Start again now')))}</div>`
  :`<div class="remind-pause"><h4>${e(t('Take a break'))}</h4><p class="caption">${e(t('Ill or travelling? Pause your reminders. They start again by themselves.'))}</p><div class="actions">${button('day',e(t('Pause for 1 day')))}${button('week',e(t('Pause for 1 week')))}</div><form class="remind-until" data-remind-until novalidate>${field(t('Start again on'),'resume_on','','date',`min="${shift(data.today,1)}" max="${shift(data.today,366)}"`)}<button type="submit" class="btn">${e(t('Pause until this date'))}</button><p class="form-error" role="alert"></p></form></div>`;
 return head+`<p class="muted">${e(t('Choose what you would like a friendly reminder for, and when.'))}</p><div class="remind-rows">${rows}</div>${meals.length?`<div data-remind-meals><h4>${e(t('Meals'))}</h4><p class="caption">${e(t('The times come from your plan. Choose others if you eat earlier or later.'))}</p><div class="remind-rows">${mealRows}</div></div>`:''}<p class="caption">${e(t(meals.length?'At most 2 a day, and 3 more for meals. Never between 22:00 and 07:00, and none for what is already done. If a meal reminder and another one fall within 30 minutes, you get one.':'At most 2 a day, never between 22:00 and 07:00, and none for what is already done.'))} ${chosen?e(t('After two quiet days you may get one friendly hello.')):''} ${e(t('Your time zone:'))} <bdi>${e(data.timezone)}</bdi></p>${here?'':`<p class="caption">${e(t('Reminders arrive only on devices where notifications are on.'))}</p>`}${chosen&&data.ramadan!==undefined?fast():''}${pause}${error?`<p class="form-error" role="alert">${e(t(error))}</p>`:`<p class="caption remind-status" role="status">${note&&!waiting?e(t(note)):''}</p>`}`;
}
// Pause for Ramadan: one tap takes the expected dates, and they can be changed. It is kept apart from the pause below it.
function fast(){
 const set=data.ramadan,next=set||ramadan(data.today),on=set&&set.from<=data.today,day=x=>`<strong>${e(dated(x))}</strong>`;
 const form=`<form class="remind-until remind-dates" data-remind-ramadan novalidate>${field(t('First day'),'from',next?.from||'','date',`max="${shift(data.today,399)}"`)}${field(t('Start again on'),'until',next?.until||'','date',`min="${shift(data.today,1)}" max="${shift(data.today,400)}"`)}<button type="submit" class="btn">${e(t('Save the dates'))}</button><p class="form-error" role="alert"></p></form>`;
 return `<div class="remind-pause remind-ramadan"><h4>${icon('moon')}${e(t('Pause for Ramadan'))}</h4>${set?`<p>${on?`${e(t('Paused for Ramadan. Reminders start again on'))} ${day(set.until)}`:`${e(t('Your reminders pause for Ramadan from'))} ${day(set.from)}. ${e(t('They start again on'))} ${day(set.until)}`}</p>`
  :`<p class="caption">${e(t('All your reminders rest and start again by themselves.'))}${next?` ${e(t('Expected dates:'))} <bdi>${e(dated(next.from))}</bdi> – <bdi>${e(dated(shift(next.until,-1)))}</bdi>. ${e(t('You can change them.'))}`:''}</p>`}${dates?form:`<div class="actions">${set?button('dates',e(t('Change the dates')))+button('no-ramadan',e(t('Cancel this pause'))):button('ramadan',e(t('Pause for Ramadan')))}</div>`}</div>`;
}
// Part of the Notifications panel (23-push.js). on: this device gets notifications.
function body(on){here=on;return mine()&&!missing?`<div class="reminders" data-reminders data-no-translate>${inside()}</div>`:'';}
function paint(){
 document.querySelectorAll('[data-reminders]').forEach(root=>{
  // The control in use keeps the focus: a tick box, a time or a button.
  const at=root.contains(document.activeElement)?document.activeElement:null,row=at?.closest('[data-remind-row]')?.dataset.remindRow,box=at?.matches('input[type=checkbox]');
  root.innerHTML=inside();U.enhance?.(root);
  if(!at)return;
  const next=row?root.querySelector(`[data-remind-row="${row}"]`):null;
  (next?box?next.querySelector('input'):next.querySelector('.select-trigger,select'):root.querySelector('[data-remind]'))?.focus({preventScroll:true});
 });
}

// --- Home, once ------------------------------------------------------------------------------------------------------------------
const offer=()=>missing||['none','unsupported','ios-old'].includes(window.PandaPush?.support()??'none')?'':`<div class="remind-offer"><h3>${icon('clock')}${e(t('Would a friendly reminder help?'))}</h3><p class="caption">${e(t('You choose what and when. A few a day at most, never at night.'))}</p><div class="actions">${button('yes',e(t('Choose reminders')))}${button('no',e(t('No thanks')))}</div></div>`;
function answer(yes){
 window.PandaToday.offered();
 // Not saved (no connection): it is offered again another time.
 C.remindersRPC({}).catch(()=>{});
 if(!yes){U.toast(t('All right. You can turn reminders on in Settings at any time.'),'info');return;}
 settings();
}
// Settings > Notifications, in view; with first, down to that part as soon as it is there.
function settings(first=''){
 location.hash='#/settings';
 let tries=50;(function find(){
  const el=document.querySelector('[data-push-panel]'),pane=el?.closest('[role="tabpanel"]');
  // Settings opens at the section seen last: go to Notifications.
  if(pane?.hidden)document.getElementById(pane.getAttribute('aria-labelledby'))?.click();
  if(!el||pane?.hidden){if(tries-->0)setTimeout(find,100);return;}
  setTimeout(()=>document.querySelector('[data-push-panel]')?.scrollIntoView({block:'start'}),60);
  if(first){let more=30;(function part(){const x=document.querySelector(first);if(x)setTimeout(()=>document.querySelector(first)?.scrollIntoView({block:'start'}),80);else if(more-->0)setTimeout(part,100);})();}
 })();
}
// On Eat: the way to the meal reminders and to the pause. It asks the server for nothing.
const eatRow=()=>!mine()||missing||['none','unsupported','ios-old'].includes(window.PandaPush?.support()??'none')?'':`<div class="panel tab-rows" data-no-translate><button type="button" class="tab-row" data-remind="meals">${icon('clock')}<span><strong>${e(t('Meal reminders'))}</strong><small>${e(t('Choose your times, or pause for Ramadan'))}</small></span>${icon('arrow')}</button></div>`;

document.addEventListener('click',event=>{
 const el=event.target.closest?.('[data-remind]');if(!el||el.disabled)return;event.preventDefault();const a=el.dataset.remind;
 if(a==='yes'||a==='no')answer(a==='yes');
 else if(a==='meals')settings('[data-remind-meals]');
 else if(a==='retry'){problem=false;paint();load();}
 else if(!data)return;
 else if(a==='dates'||(a==='ramadan'&&!ramadan(data.today))){dates=true;paint();document.querySelector('[data-remind-ramadan] input')?.focus();}
 else if(a==='ramadan'||a==='no-ramadan')save({ramadan:a==='ramadan'?{...ramadan(data.today)}:null});
 else save({resume_on:a==='resume'?null:shift(data.today,a==='day'?1:7)});
});
document.addEventListener('change',event=>{
 const el=event.target,{remindMeal:meal,remindMealTime:mealTime}=el.dataset||{};if(!data||!el.matches?.('[data-remind-kind],[data-remind-time],[data-remind-meal],[data-remind-meal-time]'))return;
 if(meal)save({meals:{[meal]:el.checked?data.meals.find(m=>m.slot===meal).usual:null}});else if(mealTime)save({meals:{[mealTime]:el.value}});
 else if(el.dataset.remindKind)save({[el.dataset.remindKind]:el.checked?KINDS[el.dataset.remindKind][1]:null});else save({[el.dataset.remindTime]:el.value});
});
document.addEventListener('submit',event=>{
 const f=event.target.closest?.('[data-remind-until]');if(!f)return;event.preventDefault();event.stopImmediatePropagation();
 const input=f.elements.namedItem('resume_on'),v=input.value;
 if(!data||!v||v<shift(data.today,1)||v>shift(data.today,366)){f.querySelector('.form-error').textContent=t('Choose a date from tomorrow up to a year from now.');input.focus();return;}
 save({resume_on:v});
},true);
document.addEventListener('submit',event=>{
 const f=event.target.closest?.('[data-remind-ramadan]');if(!f)return;event.preventDefault();event.stopImmediatePropagation();
 const [from,until]=['from','until'].map(k=>f.elements.namedItem(k).value);if(!data)return;
 if(!from||!until||until<=data.today||until>shift(data.today,400)||until<=from||until>shift(from,40)){f.querySelector('.form-error').textContent=t('Check the two dates. There can be at most 40 days between them.');f.elements.namedItem(from?'until':'from').focus();return;}
 dates=false;save({ramadan:{from,until}});
},true);
window.addEventListener('panda:experience',paint);
window.addEventListener('panda:cloud-status',event=>{if(['signed-out','password-required','setup','demo'].includes(event.detail))reset();});
return {AR,t,load,body,offer,eatRow};
})();
