/* The coach's page of one client (#/client?id=…): everything about them in one place, in parts that open one by one.
   A part is drawn, and what it needs from the server is asked for, only when it is opened: the scores and the plan history
   (migration 045), the recovery email, the health log and the messages. Those answers stay out of PandaServices and leave
   this browser's memory at sign-out. Only the coach has this page; a client's own page is "My profile" (26-portal.js). */
window.PandaClientPage=(()=>{'use strict';
const C=PandaCloud,S=PandaServices,U=PandaUI,O=PandaOverview,{esc:e,icon,btn,tag,date,num,img,area}=U;
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 'Client page':'صفحة العميل','Choose a client':'اختر عميلاً','Open a client from the Overview or the Clients page.':'افتح عميلاً من النظرة العامة أو صفحة العملاء.','Clients':'العملاء',
 'Contact':'التواصل','Package and access':'الباقة والوصول','Scores':'النتائج','Intake':'الاستبيان','Health issues':'المشكلات الصحية','Plans and their history':'الخطط وسجلها','Check-ins':'المتابعات','Progress':'التقدم','Photos':'الصور','Messages':'الرسائل','Invoices':'الفواتير','Private notes':'ملاحظات خاصة',
 'Loading…':'جار التحميل…','This part could not be loaded.':'تعذّر تحميل هذا الجزء.','Try again':'إعادة المحاولة','Only available for online accounts.':'متاح للحسابات المتصلة فقط.',
 'Not shown in the overview':'لا يظهر في النظرة العامة','Manage':'إدارة','Open portal':'فتح البوابة','Login and recovery email':'تسجيل الدخول وبريد الاسترداد',
 'Contact email':'بريد التواصل','Recovery email':'بريد الاسترداد','WhatsApp number':'رقم واتساب','Location':'الموقع','Time zone':'المنطقة الزمنية','Not set':'غير محدد','None: this client cannot reset a password by email':'لا يوجد: لا يمكن لهذا العميل إعادة تعيين كلمة المرور بالبريد',
 'Package':'الباقة','Includes':'تشمل','Status':'الحالة','Coaching dates':'فترة التدريب','Access ends on':'ينتهي الوصول في','No end date':'بدون تاريخ انتهاء','Days left':'الأيام المتبقية','Last day of access':'آخر يوم للوصول','Access has ended':'انتهى الوصول','Check-in day':'يوم المتابعة',
 'Training plans':'خطط التدريب','Cardio':'الكارديو','Nutrition plan':'خطة التغذية','Recipes':'الوصفات','Supplement plan':'خطة المكملات','Weekly check-in with your coach':'متابعة أسبوعية مع المدرب','Measurements and progress photos':'القياسات وصور التقدم','Activity and habits':'النشاط والعادات','Education hub':'مركز التعلم','Coaching roadmap':'خارطة التدريب','Exercise library':'مكتبة التمارين','Messages with your coach':'الرسائل مع المدرب',
 'Average, 7 days':'متوسط 7 أيام','Average, 30 days':'متوسط 30 يوماً','Days logged':'أيام مسجّلة','Last 30 days, by day':'آخر 30 يوماً، يوماً بيوم','Every day as a table':'كل يوم في جدول','Day':'اليوم','Score':'النتيجة','Busy Day':'يوم مزدحم','Nothing to show yet. Scores start with the first finished day.':'لا شيء لعرضه بعد. تبدأ النتائج مع أول يوم مكتمل.','A day without a log counts as 0%. Days on which the plans ask for nothing are left out.':'اليوم بلا تسجيل يُحسب 0%. الأيام التي لا تطلب فيها الخطط شيئاً لا تُحسب.',
 'Now':'الآن','History':'السجل السابق','Training':'التدريب','Nutrition':'التغذية','Supplements':'المكملات','Plan':'الخطة','From':'من','Until':'حتى','Current':'الحالية','Not recorded':'غير مسجّل','None':'لا يوجد','Edit plan':'تعديل الخطة','Change plans':'تغيير الخطط','Edit supplements for this client':'تعديل مكملات هذا العميل','Calories and macros':'السعرات والمغذيات','Individual plan':'خطة فردية','Dates are kept from the day this page was added.':'تُحفظ التواريخ منذ إضافة هذه الصفحة.',
 'Week':'الأسبوع','Weight':'الوزن','Adherence':'الالتزام','No check-ins yet.':'لا توجد متابعات بعد.','Review':'مراجعة','View':'عرض','reviewed':'تمت المراجعة','submitted':'مُرسلة',
 'Date':'التاريخ','Measurements':'القياسات','No measurements yet.':'لا توجد قياسات بعد.','No progress photos yet.':'لا توجد صور تقدم بعد.','The newest 12 are shown. Open the portal to see all.':'تظهر أحدث 12 صورة. افتح البوابة لرؤيتها كلها.',
 'No messages yet.':'لا توجد رسائل بعد.','Open the conversation':'فتح المحادثة','The newest messages. Opening this page does not mark them as read.':'أحدث الرسائل. فتح هذه الصفحة لا يجعلها مقروءة.','You':'أنت','Client':'العميل',
 'No invoices yet.':'لا توجد فواتير بعد.','Invoice':'الفاتورة','Amount':'المبلغ','Edit':'تعديل','Print / PDF':'طباعة / PDF',
 'Only you can see these notes. They are never sent to the client.':'أنت وحدك ترى هذه الملاحظات. لا تُرسل إلى العميل أبداً.','Notes about this client':'ملاحظات عن هذا العميل','Save private notes':'حفظ الملاحظات الخاصة','Private notes saved.':'تم حفظ الملاحظات الخاصة.','Notes from check-in reviews':'ملاحظات من مراجعات المتابعة'
};
const t=en=>window.PandaExperience?.get().language==='ar'?AR[en]||en:en;
const PARTS=[['contact','Contact'],['access','Package and access'],['scores','Scores'],['intake','Intake'],['health','Health issues'],['plans','Plans and their history'],['checkins','Check-ins'],['progress','Progress'],['photos','Photos'],['messages','Messages'],['invoices','Invoices'],['notes','Private notes']];
// What each package feature gives, in words. Also on the client's own profile.
const FEATURES=[['training','Training plans'],['training','Cardio'],['nutrition','Nutrition plan'],['nutrition','Recipes'],['supplements','Supplement plan'],['checkins','Weekly check-in with your coach'],['progress','Measurements and progress photos'],['activity','Activity and habits'],['education','Education hub'],['roadmap','Coaching roadmap'],['','Exercise library'],['','Messages with your coach']];
const includes=pack=>FEATURES.filter(([k])=>!k||pack?.features.includes(k)).map(([,label])=>t(label));
const info=items=>`<dl class="info-grid">${items.map(([a,b,raw])=>`<div><dt>${e(t(a))}</dt><dd>${raw?b:e(b||t('Not set'))}</dd></div>`).join('')}</dl>`;
const own=text=>`<span data-no-translate dir="auto">${e(text)}</span>`;
const table=(heads,rows)=>`<div class="table-wrap" tabindex="0" role="region" aria-label="${e(t(heads[0]))}"><table><thead><tr>${heads.map(h=>`<th scope="col">${e(h&&t(h))}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const none=text=>`<p class="muted">${e(t(text))}</p>`;

// --- What the server is asked for, per part --------------------------------------------------------------------------------
const ASK={
 contact:id=>C.recoveryEmail(id),
 scores:id=>C.overviewRPC('client_scores',{p_client:id}),
 plans:id=>C.overviewRPC('client_plans',{p_client:id}),
 messages:async id=>{const thread=(await C.chatRPC('inbox')).find(x=>x.peer_id===id);return thread?C.chatRPC('history',{thread:thread.id,page_size:10}):[];}
};
let shown='',open=new Set(),got=new Map(),epoch=0,kit=null;
function reset(){epoch++;shown='';open=new Set();got=new Map();kit=null;}
window.addEventListener('panda:cloud-status',event=>{if(['signed-out','password-required','setup','demo'].includes(event.detail))reset();else if(event.detail==='saved')for(const x of got.values())x.at=0;});
async function ask(part){
 const id=shown,now=got.get(part);if(now?.status==='loading'||now?.at&&Date.now()-now.at<15000)return;
 const mine=epoch,entry={status:'loading',value:now?.value,at:0};got.set(part,entry);
 try{entry.value=await ASK[part](id);entry.status='ready';entry.at=Date.now();}catch{entry.status='error';entry.value=undefined;}
 if(mine===epoch&&shown===id)paint(part);
}
function remote(part,draw){
 if(!S.online)return none('Only available for online accounts.');
 const x=got.get(part);
 if(x?.value!==undefined)return draw(x.value);
 return x?.status==='error'?`<div class="notice danger" role="alert"><p>${e(t('This part could not be loaded.'))}</p><div class="actions section"><button type="button" class="btn" data-client-retry="${part}">${e(t('Try again'))}</button></div></div>`:`<p class="muted" role="status">${e(t('Loading…'))}</p>`;
}

// --- The parts ------------------------------------------------------------------------------------------------------------------
const state=()=>kit.state(),client=()=>state().clients.find(c=>c.id===shown);
const mine=key=>state()[key].filter(x=>x.client_id===shown).sort((a,b)=>b.date.localeCompare(a.date));
// Also used by the client's own profile, where this page was never opened.
const zone=c=>C.expiry.validZone(c?.timezone)?c.timezone:C.expiry.defaultZone(PandaServices.get().brand);
const daysLeft=c=>c.access_expires_on?C.expiry.daysUntil(c.access_expires_on,zone(c)):null;
const leftText=d=>d<0?t('Access has ended'):d===0?t('Last day of access'):t('Days left')+': '+d;
const tile=(label,value,note)=>`<div class="stat"><div class="stat-label">${e(t(label))}</div><div class="stat-value">${e(value)}</div><div class="stat-note">${e(note)}</div></div>`;
function chart(x){
 const by=new Map(x.days.map(d=>[d.day,d])),days=Array.from({length:30},(_,i)=>{const day=C.expiry.addDays(x.today,i-30);return [day,by.get(day)];});
 const words=d=>O.said(d?d.logged?d.score:-1:null)+(d?.busy?' · '+t('Busy Day'):'');
 return `<figure class="score-chart"><figcaption>${e(t('Last 30 days, by day'))}</figcaption><div class="score-plot"><div class="score-axis" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div><div class="score-bars" role="img" aria-label="${e(t('Last 30 days, by day')+'. '+t('Average, 30 days')+': '+(x.average30??'—')+'%. '+t('Days logged')+': '+x.logged30+' / '+x.counted30)}">${days.map(([day,d])=>`<span title="${e(O.dayName(day,{weekday:'short',day:'numeric',month:'short'})+' · '+words(d))}">${!d?'<b class="is-out"></b>':d.logged?`<b style="height:${Math.max(2,d.score)}%"></b>`:'<b class="is-none"></b>'}</span>`).join('')}</div></div><div class="score-ends" aria-hidden="true"><span>${e(date(days[0][0]))}</span><span>${e(date(days[29][0]))}</span></div></figure>
<details class="score-table"><summary>${e(t('Every day as a table'))}</summary><div class="section">${table(['Day','Score',''],x.days.slice().reverse().map(d=>`<tr><td>${e(date(d.day))}</td><td>${e(O.said(d.logged?d.score:-1))}</td><td>${d.busy?e(t('Busy Day')):''}</td></tr>`))}</div></details>`;
}
const BODY={
 contact(){const c=client();return info([['Contact email',c.email&&own(c.email),!!c.email],['WhatsApp number',c.phone?`<bdi>${e(c.phone)}</bdi>`:'',!!c.phone],['Location',c.location],['Time zone',C.expiry.zoneLabel(zone(c),c.country)]])
  +`<div class="section">${remote('contact',r=>info([['Recovery email',r?.email?own(r.email):e(t('None: this client cannot reset a password by email')),true]]))}</div>`
  +`<div class="actions section">${O.message(c)}${O.whatsapp(c)||O.addNumber(c)}${S.online?btn('account-access',icon('shield')+e(t('Login and recovery email')),false,`data-id="${e(c.id)}"`):''}</div>`;},
 access(){const c=client(),pack=state().packages.find(p=>p.id===c.package_id),d=daysLeft(c);
  return info([['Package',own(pack?.name||''),true],['Status',tag(c.status,c.status==='active'?'success':'warning'),true],['Coaching dates',date(c.start_date)+' – '+date(c.end_date)],['Access ends on',c.access_expires_on?date(c.access_expires_on)+' · '+leftText(d):t('No end date')],['Check-in day',c.checkin_day&&window.PandaI18n.translate(c.checkin_day)]])
   +`<h3 class="section">${e(t('Includes'))}</h3><ul class="client-includes">${includes(pack).map(x=>`<li>${icon('check')}<span>${e(x)}</span></li>`).join('')}</ul><div class="actions section">${btn('client-edit',icon('edit')+e(t('Manage')),false,`data-id="${e(c.id)}"`)}</div>`;},
 scores(){return remote('scores',x=>{const c=client();return `<p class="overview-why">${O.mark(x)}<span>${e(O.reason(x,c))}</span></p>${!x.counted30?none('Nothing to show yet. Scores start with the first finished day.'):`<div class="grid two score-tiles">${tile('Average, 7 days',x.average==null?'—':x.average+'%',t('Days logged')+': '+x.logged+' / '+x.counted)}${tile('Average, 30 days',x.average30+'%',t('Days logged')+': '+x.logged30+' / '+x.counted30)}</div>${chart(x)}`}<p class="caption">${e(t('A day without a log counts as 0%. Days on which the plans ask for nothing are left out.'))}</p>`;});},
 intake(){return kit.intake(client());},
 health(){return PandaHealth.embed(shown);},
 plans(){
  const c=client(),s=state(),named=(rows,id)=>rows.find(x=>x.id===id),line=(label,p,type)=>`<tr><th scope="row">${e(t(label))}</th><td>${p?own(p.name)+(p.status==='draft'?' '+tag('draft','warning'):''):e(t('None'))}</td><td class="table-actions">${p&&type?btn('plan-edit',icon('edit')+e(t('Edit plan')),false,`data-id="${e(p.id)}" data-type="${type}"`):''}</td></tr>`;
  const template=named(s.supplement_templates,c.supplement_template_id),label={package:'Package',training:'Training',cardio:'Cardio',nutrition:'Nutrition',supplements:'Supplements'},when=x=>x?e(date(x.slice(0,10))):e(t('Not recorded'));
  return `<h3>${e(t('Now'))}</h3>${table(['Plan','',''],[line('Package',named(s.packages,c.package_id)),line('Training',named(s.programs,c.program_id),'programs'),line('Cardio',named(s.programs,c.cardio_id),'programs'),line('Nutrition',named(s.nutrition_plans,c.nutrition_id),'nutrition_plans'),line('Supplements',template||(c.supplements.length?{name:c.supplement_plan_name||t('Individual plan')}:null))])}
<div class="actions section">${btn('client-plans',icon('edit')+e(t('Change plans')),true,`data-id="${e(c.id)}"`)}${btn('supplement-edit',e(t('Edit supplements for this client')),false,`data-id="${e(c.id)}"`)}${btn('calculator',icon('ruler')+e(t('Calories and macros')),false,`data-id="${e(c.id)}"`)}</div><h3 class="section">${e(t('History'))}</h3>${remote('plans',rows=>rows.length?table(['Plan','','From','Until'],rows.map(r=>`<tr><th scope="row">${e(t(label[r.part]))}</th><td>${own(r.name||r.plan_id)}</td><td>${when(r.from)}</td><td>${r.until?when(r.until):tag(t('Current'),'success')}</td></tr>`))+`<p class="caption">${e(t('Dates are kept from the day this page was added.'))}</p>`:none('None'))}`;},
 checkins(){const rows=mine('checkins');return rows.length?table(['Week','Weight','Adherence','Status',''],rows.map(c=>`<tr><td>${e(date(c.week))}</td><td>${e(c.weight)} kg</td><td>${e(c.adherence)}%</td><td>${tag(t(c.status),c.status==='reviewed'?'success':'warning')}</td><td class="table-actions">${btn('review',e(t(c.status==='submitted'?'Review':'View')),c.status==='submitted',`data-id="${e(c.id)}"`)}</td></tr>`)):none('No check-ins yet.');},
 progress(){const c=client(),rows=mine('measurements'),defs=new Map(state().measurement_defs.map(d=>[d.id,d])),weights=rows.filter(m=>typeof m.values.weight==='number').reverse();
  return rows.length?(weights.length?U.progressChart(weights,'weight',c.goal_weight,true):'')+table(['Date','Measurements'],rows.map(m=>`<tr><td>${e(date(m.date))}</td><td>${Object.entries(m.values).map(([k,v])=>`<span class="client-value">${e(defs.get(k)?.name||k)} <strong>${e(v)} ${e(defs.get(k)?.unit||'')}</strong></span>`).join(' ')}</td></tr>`)):none('No measurements yet.');},
 photos(){const rows=mine('photos');return rows.length?`<div class="photo-grid">${rows.slice(0,12).map(p=>`<article class="photo-card">${img(p.path||p.data,p.pose+' progress reference')}<div><strong>${e(p.pose)} · ${e(date(p.date))}</strong><div class="actions">${btn('photo-view',e(t('View')),false,`data-id="${e(p.id)}" aria-label="${e(t('View')+' · '+p.pose+' · '+date(p.date))}"`)}</div></div></article>`).join('')}</div>${rows.length>12?`<p class="caption">${e(t('The newest 12 are shown. Open the portal to see all.'))}</p>`:''}`:none('No progress photos yet.');},
 messages(){return remote('messages',rows=>`${rows.length?`<ol class="client-messages">${rows.map(m=>`<li class="${m.sender_id===shown?'is-client':'is-coach'}"><p class="caption">${e(t(m.sender_id===shown?'Client':'You'))} · <time datetime="${e(m.created_at)}">${e(new Date(m.created_at).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))}</time></p><p data-no-translate dir="auto">${e(m.body)}</p></li>`).join('')}</ol><p class="caption">${e(t('The newest messages. Opening this page does not mark them as read.'))}</p>`:none('No messages yet.')}<div class="actions section"><a class="btn" href="#/messages?peer=${encodeURIComponent(shown)}">${icon('messages')}${e(t('Open the conversation'))}</a></div>`);},
 invoices(){const rows=mine('invoices');return rows.length?table(['Invoice','Date','Amount',''],rows.map(i=>`<tr><td>${own(i.number)}</td><td>${e(date(i.date))}</td><td>${e(num(kit.total(i),2))} ${e(i.currency)}</td><td class="table-actions">${btn('invoice-edit',e(t('Edit')),false,`data-id="${e(i.id)}"`)}${btn('invoice-print',e(t('Print / PDF')),false,`data-id="${e(i.id)}"`)}</td></tr>`)):none('No invoices yet.');},
 notes(){const c=client(),reviews=mine('checkins').filter(x=>x.coach_private);return `<p class="caption">${icon('shield')} ${e(t('Only you can see these notes. They are never sent to the client.'))}</p><form data-form="client-notes" data-id="${e(c.id)}">${area(t('Notes about this client'),'coach_notes',c.coach_notes,'maxlength="6000" dir="auto" data-no-translate')}<p class="form-error" role="alert"></p><div class="form-actions"><button class="btn primary" type="submit">${e(t('Save private notes'))}</button></div></form>${reviews.length?`<h3 class="section">${e(t('Notes from check-in reviews'))}</h3>${reviews.map(x=>`<div class="list-row"><div><p class="caption">${e(date(x.week))}</p><p class="wrap-text" data-no-translate dir="auto">${e(x.coach_private)}</p></div></div>`).join('')}`:''}`;}
};
// Opened: its answer is asked for if there is none, or an old one. The earlier answer stays until the new one is here.
function start(part){
 if(!S.online)return;
 if(part==='health')PandaHealth.loadLog(shown);else if(ASK[part])ask(part);
}
function paint(part){
 const root=document.querySelector(`#main [data-client-part="${part}"] [data-part-body]`);if(!root||!open.has(part)||!client()||U.editing(root))return;
 root.innerHTML=BODY[part]();U.enhance(root);
}
document.addEventListener('toggle',event=>{
 const el=event.target,part=el.dataset?.clientPart;if(!part||!el.isConnected||!kit)return;
 if(!el.open){open.delete(part);return;}
 if(open.has(part))return;open.add(part);paint(part);start(part);
},true);
document.addEventListener('click',event=>{const el=event.target.closest?.('[data-client-retry]');if(!el)return;got.delete(el.dataset.clientRetry);start(el.dataset.clientRetry);paint(el.dataset.clientRetry);});

// --- The page ----------------------------------------------------------------------------------------------------------------------
// tools: {state(), head(), zone(c), intake(c), total(invoice), intakeState(c)} from 26-portal.js.
function page(id,tools){
 kit=tools;const c=kit.state().clients.find(x=>x.id===id);
 if(!c){shown='';return kit.head(t('Client page'))+U.empty(t('Choose a client'),t('Open a client from the Overview or the Clients page.'),`<a class="btn" href="#/clients">${e(t('Clients'))}</a>`);}
 if(shown!==id){epoch++;shown=id;open=new Set();got=new Map();}
 O.load();
 const light=O.light(id),pack=kit.state().packages.find(p=>p.id===c.package_id),count={checkins:mine('checkins').length,photos:mine('photos').length,invoices:mine('invoices').length};
 const status=light?`<p class="overview-why">${O.mark(light)}<span>${e(O.reason(light,c))}</span></p>`:c.status==='paused'||c.status==='archived'||daysLeft(c)<0&&c.access_expires_on?`<p class="caption">${e(t('Not shown in the overview'))} · ${e(O.t(c.status==='active'||c.status==='onboarding'?'expired':c.status))}</p>`:'';
 // After a refresh of the page, the parts that are open are asked for again.
 setTimeout(()=>{if(shown===id&&document.querySelector('#main [data-client-page]'))for(const part of open)start(part);},0);
 return kit.head(c.name,(pack?.name||'')+(c.goal?' · '+c.goal:''),O.message(c,true)+(O.whatsapp(c)||O.addNumber(c))+btn('client-edit',icon('edit')+e(t('Manage')),false,`data-id="${e(id)}"`)+btn('view-client',icon('eye')+e(t('Open portal')),false,`data-id="${e(id)}"`))
  +`<div class="client-page" data-client-page="${e(id)}"><div class="client-status">${status}${kit.intakeState(c)}${PandaHealth.warning([id],'row')}</div>${PARTS.filter(([k])=>k!=='health'||PandaHealth.on).map(([k,title])=>`<details class="panel client-part" data-client-part="${k}" ${open.has(k)?'open':''}><summary><strong>${e(t(title))}</strong>${count[k]?`<span class="client-count">${count[k]}</span>`:''}</summary><div class="client-part-body" data-part-body>${open.has(k)?BODY[k]():''}</div></details>`).join('')}</div>`;
}
async function saveNotes(form,id,text){
 const c=S.client(id);if(!c)throw Error('Choose an existing client.');
 await S.entity('clients',{...c,coach_notes:text});
 const box=form.querySelector('[name="coach_notes"]');if(box.value===text)box.defaultValue=text;U.toast(t('Private notes saved.'));
}
for(const [k,v] of Object.entries(AR))if(!Object.hasOwn(window.PandaI18n.dictionary,k))window.PandaI18n.dictionary[k]=v;
return {AR,t,page,saveNotes,includes,daysLeft,leftText,get shown(){return shown;}};
})();
