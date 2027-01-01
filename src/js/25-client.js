/* The coach's page of one client (#/client?id=…): why they need the coach, "Message", and everything about them in six
   parts that open one by one (#/client?id=…&part=progress opens one at once).
   A part is drawn, and what it needs from the server is asked for, only when it is opened: the scores and the plan history
   (migration 045), the recovery email, the health log and the messages. Those answers stay out of PandaServices and leave
   this browser's memory at sign-out. Only the coach has this page; a client's own page is "My profile" (26-portal.js). */
window.PandaClientPage=(()=>{'use strict';
const C=PandaCloud,S=PandaServices,U=PandaUI,O=PandaOverview,{esc:e,icon,btn,tag,date,num,img,area}=U;
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 'Choose a plan':'اختيار خطة',
 'Client page':'صفحة العميل','Choose a client':'اختر عميلاً','Open a client from the Overview or the Clients page.':'افتح عميلاً من النظرة العامة أو صفحة العملاء.','Clients':'العملاء',
 'Plans':'الخطط','Check-ins and progress':'المتابعات والتقدم','Health and intake':'الصحة والاستبيان','Package and access':'الباقة والوصول','More':'المزيد','Contact, messages, invoices and login':'التواصل والرسائل والفواتير وتسجيل الدخول','Only you see these':'أنت وحدك تراها','Last check-in':'آخر متابعة','No plan yet':'لا توجد خطة بعد','Edit':'تعديل','Edit profile':'تعديل الملف','Targets and check-in day':'الأهداف ويوم المتابعة','Edit targets':'تعديل الأهداف',
 'Profile':'الملف','Age':'العمر','Sex':'الجنس','Height':'الطول','Goal weight':'الوزن المستهدف','Goal':'الهدف','Occupation':'المهنة','Activity level':'مستوى النشاط','Food preferences':'تفضيلات الطعام','Allergies':'الحساسية','Limitations':'القيود','Training days per week':'أيام التدريب في الأسبوع','Daily steps':'الخطوات اليومية','Sleep · hours':'النوم · ساعات','Cardio minutes':'دقائق الكارديو','Cardio days per week':'أيام الكارديو في الأسبوع',
 'Contact':'التواصل','Scores':'النتائج','Intake':'الاستبيان','Health issues':'المشكلات الصحية','Check-ins':'المتابعات','Progress':'التقدم','Photos':'الصور','Messages':'الرسائل','Invoices':'الفواتير','Private notes':'ملاحظات خاصة',
 'Loading…':'جار التحميل…','This part could not be loaded.':'تعذّر تحميل هذا الجزء.','Try again':'إعادة المحاولة','Only available for online accounts.':'متاح للحسابات المتصلة فقط.',
 'See the portal as this client':'عرض البوابة كما يراها العميل','Login and recovery email':'تسجيل الدخول وبريد الاسترداد',
 'Contact email':'بريد التواصل','Recovery email':'بريد الاسترداد','WhatsApp number':'رقم واتساب','Location':'الموقع','Time zone':'المنطقة الزمنية','Not set':'غير محدد','None: this client cannot reset a password by email':'لا يوجد: لا يمكن لهذا العميل إعادة تعيين كلمة المرور بالبريد',
 'Package':'الباقة','Next package':'الباقة التالية','Starts on':'يبدأ في','Includes':'تشمل','Status':'الحالة','Coaching dates':'فترة التدريب','Access ends on':'ينتهي الوصول في','No end date':'بدون تاريخ انتهاء','Days left':'الأيام المتبقية','Last day of access':'آخر يوم للوصول','Access has ended':'انتهى الوصول','Check-in day':'يوم المتابعة',
 'Training plans':'خطط التدريب','Cardio':'الكارديو','Nutrition plan':'خطة التغذية','Recipes':'الوصفات','Supplement plan':'خطة المكملات','Weekly check-in with your coach':'متابعة أسبوعية مع المدرب','Measurements and progress photos':'القياسات وصور التقدم','Activity and habits':'النشاط والعادات','Education hub':'مركز التعلم','Coaching roadmap':'خارطة التدريب','Exercise library':'مكتبة التمارين','Messages with your coach':'الرسائل مع المدرب',
 'Average, 7 days':'متوسط 7 أيام','Average, 30 days':'متوسط 30 يوماً','Days logged':'أيام مسجّلة','Last 30 days, by day':'آخر 30 يوماً، يوماً بيوم','Every day as a table':'كل يوم في جدول','Day':'اليوم','Score':'النتيجة','Busy Day':'يوم مزدحم','Nothing to show yet. Scores start with the first finished day.':'لا شيء لعرضه بعد. تبدأ النتائج مع أول يوم مكتمل.','A day without a log counts as 0%. Days on which the plans ask for nothing are left out.':'اليوم بلا تسجيل يُحسب 0%. الأيام التي لا تطلب فيها الخطط شيئاً لا تُحسب.',
 'Now':'الآن','History':'السجل السابق','Training':'التدريب','Nutrition':'التغذية','Supplements':'المكملات','Plan':'الخطة','From':'من','Until':'حتى','Current':'الحالية','Not recorded':'غير مسجّل','None':'لا يوجد','Edit plan':'تعديل الخطة','Change plans':'تغيير الخطط','Edit supplements for this client':'تعديل مكملات هذا العميل','Calories and macros':'السعرات والمغذيات','Individual plan':'خطة فردية','Dates are kept from the day this page was added.':'تُحفظ التواريخ منذ إضافة هذه الصفحة.',
 'Week':'الأسبوع','Weight':'الوزن','Feeling':'الشعور','Not logged':'لم يُسجَّل','No check-ins yet.':'لا توجد متابعات بعد.','Review':'مراجعة','View':'عرض','reviewed':'تمت المراجعة','submitted':'مُرسلة',
 'Date':'التاريخ','Measurements':'القياسات','No measurements yet.':'لا توجد قياسات بعد.','No progress photos yet.':'لا توجد صور تقدم بعد.','The newest 12 are shown. See the portal as this client for all of them.':'تظهر أحدث 12 صورة. افتح البوابة لرؤيتها كلها.',
 'You are viewing the portal of':'أنت تعرض بوابة','You can look at everything. Nothing can be changed here.':'يمكنك رؤية كل شيء. لا يمكن تغيير أي شيء هنا.','Back to coach':'العودة إلى المدرب','Add a measurement':'إضافة قياس','Add a photo':'إضافة صورة','Remove':'إزالة',
 'Viewed as this client':'مرات عرض البوابة كهذا العميل','Not opened yet.':'لم تُفتح بعد.','When':'متى','Who':'من','Only you see this list.':'أنت وحدك ترى هذه القائمة.',
 'No messages yet.':'لا توجد رسائل بعد.','Open the conversation':'فتح المحادثة','The newest messages. Opening this page does not mark them as read.':'أحدث الرسائل. فتح هذه الصفحة لا يجعلها مقروءة.','You':'أنت','Client':'العميل',
 'No invoices yet.':'لا توجد فواتير بعد.','Invoice':'الفاتورة','Amount':'المبلغ','Print / PDF':'طباعة / PDF',
 'Only you can see these notes. They are never sent to the client.':'أنت وحدك ترى هذه الملاحظات. لا تُرسل إلى العميل أبداً.','Notes about this client':'ملاحظات عن هذا العميل','Save private notes':'حفظ الملاحظات الخاصة','Private notes saved.':'تم حفظ الملاحظات الخاصة.','Notes from check-in reviews':'ملاحظات من مراجعات المتابعة'
};
const t=en=>window.PandaExperience?.get().language==='ar'?AR[en]||en:en;
// A stored value (a status, a day) in the coach's language.
const word=x=>window.PandaExperience?.get().language==='ar'?window.PandaI18n.translate(x):x;
// The six parts, and what is in each. A single section needs no heading of its own.
const PARTS=[['plans','Plans','workouts',['plans','targets']],['progress','Check-ins and progress','progress',['checkins','scores','measurements','photos']],['health','Health and intake','health',['health','intake','profile']],['access','Package and access','crown',['access','history']],['notes','Private notes','shield',['notes']],['more','More','more',['contact','messages','invoices','views']]];
const HEAD={history:'History of access',targets:'Targets and check-in day',checkins:'Check-ins',scores:'Scores',measurements:'Progress',photos:'Photos',health:'Health issues',intake:'Intake',profile:'Profile',contact:'Contact',messages:'Messages',invoices:'Invoices',views:'Viewed as this client'};
const sections=part=>PARTS.find(x=>x[0]===part)[3].filter(k=>k!=='health'||PandaHealth.on);
const holder=section=>PARTS.find(x=>x[3].includes(section))[0];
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
 views:id=>C.overviewRPC('client_views',{p_client:id}),
 history:id=>C.accessRPC('history',{p_client:id}),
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
const checkinWeight=c=>{const w=PandaCheckin.isNew(c)?kit.state().measurements.find(m=>m.id===c.measurement_id&&m.client_id===c.client_id)?.values.weight:c.weight;return typeof w==='number'?`<bdi>${num(w,1)} kg</bdi>`:e(t('Not logged'));};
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
const change=(id,part,label,primary=false)=>btn('client-edit',icon('edit')+e(t(label)),primary,`data-id="${e(id)}" data-part="${part}"`);
const BODY={
 targets(){const c=client();return info([['Check-in day',c.checkin_day&&word(c.checkin_day)],['Training days per week',String(c.training_days??'')],['Daily steps',num(c.steps_target)],['Sleep · hours',String(c.sleep_target??'')],['Cardio minutes',String(c.cardio_minutes??'')],['Cardio days per week',String(c.cardio_days??'')]])+`<div class="actions section">${change(c.id,'targets','Edit targets')}</div>`;},
 profile(){const c=client(),unit=(v,u)=>v==null||v===''?'':v+' '+u;return info([['Age',c.age==null?'':String(c.age)],['Sex',c.sex&&word(c.sex)],['Height',unit(c.height,'cm')],['Weight',unit(c.weight,'kg')],['Goal weight',unit(c.goal_weight,'kg')],...[['Goal','goal'],['Occupation','occupation'],['Activity level','activity_level'],['Food preferences','preferences'],['Allergies','allergies'],['Limitations','limitations']].map(([label,k])=>[label,c[k]?own(c[k]):'',!!c[k]])])+`<div class="actions section">${change(c.id,'profile','Edit profile')}</div>`;},
 contact(){const c=client();return info([['Contact email',c.email&&own(c.email),!!c.email],['WhatsApp number',c.phone?`<bdi>${e(c.phone)}</bdi>`:'',!!c.phone],['Location',c.location],['Time zone',C.expiry.zoneLabel(zone(c),c.country)]])
  +`<div class="section">${remote('contact',r=>info([['Recovery email',r?.email?own(r.email):e(t('None: this client cannot reset a password by email')),true]]))}</div>`
  +`<div class="actions section">${change(c.id,'contact','Edit')}${O.whatsapp(c)||O.addNumber(c)}${S.online?btn('account-access',icon('shield')+e(t('Login and recovery email')),false,`data-id="${e(c.id)}"`):''}${btn('view-client',icon('eye')+e(t('See the portal as this client')),false,`data-id="${e(c.id)}"`)}</div>`;},
 access(){const c=client(),pack=state().packages.find(p=>p.id===c.package_id),d=daysLeft(c);
  return info([['Package',own(pack?.name||''),true],['Status',tag(c.status,c.status==='active'?'success':'warning'),true],['Coaching dates',date(c.start_date)+' – '+date(c.end_date)],['Access ends on',c.access_expires_on?date(c.access_expires_on)+' · '+leftText(d):t('No end date')],])
   +`<div class="actions section">${change(c.id,'access','Edit',true)}</div><h3 class="section">${e(t('Includes'))}</h3><ul class="client-includes">${includes(pack).map(x=>`<li>${icon('check')}<span>${e(x)}</span></li>`).join('')}</ul>`;},
 history(){return remote('history',x=>PandaAccess.history(x,client()));},
 scores(){return remote('scores',x=>{const c=client();return `<p class="overview-why">${O.mark(x)}<span>${e(O.reason(x,c))}</span></p>${x.counted&&x.week?O.week(x):''}${!x.counted30?none('Nothing to show yet. Scores start with the first finished day.'):`<div class="grid two score-tiles">${tile('Average, 7 days',x.average==null?'—':x.average+'%',t('Days logged')+': '+x.logged+' / '+x.counted)}${tile('Average, 30 days',x.average30+'%',t('Days logged')+': '+x.logged30+' / '+x.counted30)}</div>${chart(x)}`}<p class="caption">${e(t('A day without a log counts as 0%. Days on which the plans ask for nothing are left out.'))}</p>`;});},
 intake(){return kit.intake(client());},
 health(){return PandaHealth.embed(shown);},
 plans(){
  const c=client(),s=state(),named=(rows,id)=>rows.find(x=>x.id===id),line=(label,p,type)=>`<tr><th scope="row">${e(t(label))}</th><td>${p?own(p.name)+(p.status==='draft'?' '+tag('draft','warning'):''):e(t('None'))}</td><td class="table-actions">${p&&type?btn('plan-edit',icon('edit')+e(t('Edit plan')),false,`data-id="${e(p.id)}" data-type="${type}"`):''}</td></tr>`;
  const template=named(s.supplement_templates,c.supplement_template_id),label={package:'Package',training:'Training',cardio:'Cardio',nutrition:'Nutrition',supplements:'Supplements'},when=x=>x?e(date(x.slice(0,10))):e(t('Not recorded'));
  return `<h3>${e(t('Now'))}</h3>${table(['Plan','',''],[line('Package',named(s.packages,c.package_id)),line('Training',named(s.programs,c.program_id),'programs'),line('Cardio',named(s.programs,c.cardio_id),'programs'),line('Nutrition',named(s.nutrition_plans,c.nutrition_id),'nutrition_plans'),line('Supplements',template||(c.supplements.length?{name:c.supplement_plan_name||t('Individual plan')}:null))])}
<div class="actions section">${btn('client-plans',icon('edit')+e(t('Change plans')),true,`data-id="${e(c.id)}"`)}${btn('supplement-edit',e(t('Edit supplements for this client')),false,`data-id="${e(c.id)}"`)}${btn('calculator',icon('ruler')+e(t('Calories and macros')),false,`data-id="${e(c.id)}"`)}</div><h3 class="section">${e(t('History'))}</h3>${remote('plans',rows=>rows.length?table(['Plan','','From','Until'],rows.map(r=>`<tr><th scope="row">${e(t(label[r.part]))}</th><td>${own(r.name||r.plan_id)}</td><td>${when(r.from)}</td><td>${r.until?when(r.until):tag(t('Current'),'success')}</td></tr>`))+`<p class="caption">${e(t('Dates are kept from the day this page was added.'))}</p>`:none('None'))}`;},
 checkins(){const rows=mine('checkins');return rows.length?table(['Week','Weight','Feeling','Status',''],rows.map(c=>`<tr><td>${e(date(c.week))}</td><td>${checkinWeight(c)}</td><td>${PandaCheckin.isNew(c)?e(PandaCheckin.feeling(c.feeling)):'—'}</td><td>${tag(t(c.status),c.status==='reviewed'?'success':'warning')}</td><td class="table-actions">${btn('review',e(t(c.status==='submitted'?'Review':'View')),c.status==='submitted',`data-id="${e(c.id)}"`)}</td></tr>`)):none('No check-ins yet.');},
 measurements(){const c=client(),rows=mine('measurements'),defs=new Map(state().measurement_defs.map(d=>[d.id,d])),weights=rows.filter(m=>typeof m.values.weight==='number').reverse();
  return (rows.length?(weights.length?U.progressChart(weights,'weight',c.goal_weight,true):'')+table(['Date','Measurements',''],rows.map(m=>`<tr><td>${e(date(m.date))}</td><td>${Object.entries(m.values).map(([k,v])=>`<span class="client-value">${e(defs.get(k)?.name||k)} <strong>${e(v)} ${e(defs.get(k)?.unit||'')}</strong></span>`).join(' ')}</td><td class="table-actions">${btn('measurement',e(t('Edit')),false,`data-id="${e(m.id)}"`)}${btn('delete-record',e(t('Remove')),false,`data-type="measurements" data-id="${e(m.id)}"`)}</td></tr>`)):none('No measurements yet.'))+`<div class="actions section">${btn('measurement',icon('plus')+e(t('Add a measurement')),false,`data-client="${e(c.id)}"`)}</div>`;},
 photos(){const rows=mine('photos');return (rows.length?`<div class="photo-grid">${rows.slice(0,12).map(p=>`<article class="photo-card">${img(p.path||p.data,p.pose+' progress reference')}<div><strong>${e(p.pose)} · ${e(date(p.date))}</strong><div class="actions">${btn('photo-view',e(t('View')),false,`data-id="${e(p.id)}" aria-label="${e(t('View')+' · '+p.pose+' · '+date(p.date))}"`)}${btn('delete-record',e(t('Remove')),false,`data-type="photos" data-id="${e(p.id)}" aria-label="${e(t('Remove')+' · '+p.pose+' · '+date(p.date))}"`)}</div></div></article>`).join('')}</div>${rows.length>12?`<p class="caption">${e(t('The newest 12 are shown. See the portal as this client for all of them.'))}</p>`:''}`:none('No progress photos yet.'))+(S.online?`<div class="actions section">${btn('photo',icon('plus')+e(t('Add a photo')),false,`data-client="${e(shown)}"`)}</div>`:'');},
 messages(){return remote('messages',rows=>`${rows.length?`<ol class="client-messages">${rows.map(m=>`<li class="${m.sender_id===shown?'is-client':'is-coach'}"><p class="caption">${e(t(m.sender_id===shown?'Client':'You'))} · <time datetime="${e(m.created_at)}">${e(new Date(m.created_at).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))}</time></p><p data-no-translate dir="auto">${e(m.body)}</p></li>`).join('')}</ol><p class="caption">${e(t('The newest messages. Opening this page does not mark them as read.'))}</p>`:none('No messages yet.')}<div class="actions section"><a class="btn" href="#/messages?peer=${encodeURIComponent(shown)}">${icon('messages')}${e(t('Open the conversation'))}</a></div>`);},
 invoices(){const rows=mine('invoices');return rows.length?table(['Invoice','Date','Amount',''],rows.map(i=>`<tr><td>${own(i.number)}</td><td>${e(date(i.date))}</td><td>${e(num(kit.total(i),2))} ${e(i.currency)}</td><td class="table-actions">${btn('invoice-edit',e(t('Edit')),false,`data-id="${e(i.id)}"`)}${btn('invoice-print',e(t('Print / PDF')),false,`data-id="${e(i.id)}"`)}</td></tr>`)):none('No invoices yet.');},
 views(){return remote('views',rows=>(rows.length?table(['When','Who'],rows.map(r=>`<tr><td><time datetime="${e(r.at)}">${e(new Date(r.at).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}))}</time></td><td>${own(r.by)}</td></tr>`)):none('Not opened yet.'))+`<p class="caption">${e(t('Only you see this list.'))}</p>`);},
 notes(){const c=client(),reviews=mine('checkins').filter(x=>x.coach_private);return `<p class="caption">${icon('shield')} ${e(t('Only you can see these notes. They are never sent to the client.'))}</p><form data-form="client-notes" data-id="${e(c.id)}">${area(t('Notes about this client'),'coach_notes',c.coach_notes,'maxlength="6000" dir="auto" data-no-translate')}<p class="form-error" role="alert"></p><div class="form-actions"><button class="btn primary" type="submit">${e(t('Save private notes'))}</button></div></form>${reviews.length?`<h3 class="section">${e(t('Notes from check-in reviews'))}</h3>${reviews.map(x=>`<div class="list-row"><div><p class="caption">${e(date(x.week))}</p><p class="wrap-text" data-no-translate dir="auto">${e(x.coach_private)}</p></div></div>`).join('')}`:''}`;}
};
const draw=part=>{const list=sections(part);return list.map(k=>`<section class="client-section" data-client-section="${k}">${HEAD[k]&&k!==part||HEAD[k]&&list.length>1?`<h3>${e(t(HEAD[k]))}</h3>`:''}<div data-section-body>${BODY[k]()}</div></section>`).join('');};
// Opened: its answers are asked for if there are none, or old ones. An earlier answer stays until the new one is here.
function start(part){
 if(!S.online)return;
 for(const k of sections(part))if(k==='health')PandaHealth.loadLog(shown);else if(ASK[k])ask(k);
}
function paint(section){
 const root=document.querySelector(`#main [data-client-section="${section}"] [data-section-body]`);if(!root||!open.has(holder(section))||!client()||U.editing(root))return;
 root.innerHTML=BODY[section]();U.enhance(root);
}
document.addEventListener('toggle',event=>{
 const el=event.target,part=el.dataset?.clientPart;if(!part||!el.isConnected||!kit)return;
 if(!el.open){open.delete(part);return;}
 if(open.has(part))return;open.add(part);const root=el.querySelector('[data-part-body]');root.innerHTML=draw(part);U.enhance(root);start(part);
},true);
document.addEventListener('click',event=>{const el=event.target.closest?.('[data-client-retry]');if(!el)return;const k=el.dataset.clientRetry;got.delete(k);ask(k);paint(k);});

// --- The page ----------------------------------------------------------------------------------------------------------------------
// tools: {state(), head(), zone(c), package(c), intake(c), total(invoice), intakeState(c), intakeLabel(c)} from 26-portal.js. part: opened at once.
function page(id,tools,part=''){
 kit=tools;const c=kit.state().clients.find(x=>x.id===id);
 if(!c){shown='';return kit.head(t('Client page'))+U.empty(t('Choose a client'),t('Open a client from the Overview or the Clients page.'),`<a class="btn" href="#/clients">${e(t('Clients'))}</a>`);}
 if(shown!==id){epoch++;shown=id;open=new Set();got=new Map();}
 if(PARTS.some(x=>x[0]===part)&&!open.has(part)){open.add(part);setTimeout(()=>document.querySelector(`#main [data-client-part="${part}"]`)?.scrollIntoView?.({block:'nearest'}),0);}
 O.load();
 const pack=kit.state().packages.find(p=>p.id===c.package_id),last=mine('checkins')[0],names=[['program_id','programs'],['nutrition_id','nutrition_plans']].map(([k,list],i)=>pack?.features.includes(i?'nutrition':'training')&&kit.state()[list].find(p=>p.id===c[k])?.name).filter(Boolean);
 const sub={plans:names.join(' · ')||t('No plan yet'),progress:last?t('Last check-in')+': '+word(date(last.week)):t('No check-ins yet.'),health:word(kit.intakeLabel(c)),access:(pack?.name||'')+' · '+(O.ends(c)||t('No end date')),notes:t('Only you see these'),more:t('Contact, messages, invoices and login')};
 // "Intake not finished" is in the line under the reasons already.
 // After a refresh of the page, the parts that are open are asked for again.
 setTimeout(()=>{if(shown===id&&document.querySelector('#main [data-client-page]'))for(const x of open)start(x);},0);
 return `<div class="client-page" data-client-page="${e(id)}"><div class="page-top"><div><h1 data-no-translate dir="auto">${e(c.name)}</h1><p data-no-translate><bdi>${e(pack?.name||'')}</bdi> · ${e(word(c.status))}</p></div></div>
<ul class="client-reasons" data-no-translate>${O.why(c,kit).filter(x=>!x.unfinished).map(x=>`<li data-why="${e(x.key||x.group||'')}">${O.dot(x.tone)}<span>${e(x.text)}</span>${x.review?btn('review',e(t('Review')),false,`data-id="${e(x.review)}"`):x.key==='plan'?btn('client-plans',e(t('Choose a plan')),false,`data-id="${e(id)}"`):x.ready?O.activate(c):''}</li>`).join('')}</ul><div class="client-status">${kit.intakeState(c)}${PandaHealth.warning([id],'row')}</div>
<div class="client-actions" data-no-translate>${O.message(c,true)}${O.whatsapp(c)}</div>${PARTS.map(([k,title,ic])=>`<details class="panel client-part" data-client-part="${k}" ${open.has(k)?'open':''}><summary><span class="summary-symbol" aria-hidden="true">${icon(ic)}</span><span class="summary-copy" data-no-translate><strong>${e(t(title))}</strong><small>${e(sub[k])}</small></span></summary><div class="client-part-body" data-part-body>${open.has(k)?draw(k):''}</div></details>`).join('')}</div>`;
}
// Something changed on the server that this section shows (25-access.js).
function again(section){const x=got.get(section);if(x)x.at=0;if(open.has(holder(section)))ask(section);}
async function saveNotes(form,id,text){
 const c=S.client(id);if(!c)throw Error('Choose an existing client.');
 await S.entity('clients',{...c,coach_notes:text});
 const box=form.querySelector('[name="coach_notes"]');if(box.value===text)box.defaultValue=text;U.toast(t('Private notes saved.'));
}
for(const [k,v] of Object.entries(AR))if(!Object.hasOwn(window.PandaI18n.dictionary,k))window.PandaI18n.dictionary[k]=v;
return {AR,t,page,again,saveNotes,includes,daysLeft,leftText,get shown(){return shown;}};
})();
