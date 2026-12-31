/* The coach's menu: Overview, Clients, Messages, Plans and Library, at the bottom of a phone and at the side of a wide
   screen. Everything else is one row further: under Plans, under Library, or behind the profile picture. Every address the
   portal ever had stays the same. This file draws the menu, the way back and the two pages that only list other pages
   (#/all-plans and #/sources). The pages themselves are in 26-portal.js, 25-overview.js and 25-client.js. */
window.PandaCoach=(()=>{'use strict';
const U=PandaUI,{esc:e,icon}=U;
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 'Overview':'نظرة عامة','Clients':'العملاء','Messages':'الرسائل','Plans':'الخطط','Library':'المكتبة',
 'Create plan':'إنشاء خطة','What kind of plan?':'ما نوع الخطة؟','Training plan':'خطة تدريب','Cardio plan':'خطة كارديو','Nutrition plan':'خطة تغذية','Supplement template':'قالب مكملات',
 'Training':'التدريب','Cardio':'الكارديو','Nutrition':'التغذية','Supplements':'المكملات','Client plans and templates':'خطط العملاء والقوالب','Calorie calculator':'حاسبة السعرات','Calories and macros for a client':'السعرات والمغذيات لعميل','Drafts':'مسودات',
 'Exercises':'التمارين','Cardio exercises':'تمارين الكارديو','Recipes':'الوصفات','Foods':'الأطعمة','Guides and content':'الأدلة والمحتوى','Articles':'المقالات','Need a fiber value':'تحتاج قيمة الألياف','Supplement references':'مراجع المكملات','What each supplement is for':'الغرض من كل مكمل',
 'Profile and settings':'الملف الشخصي والإعدادات','Coach account':'حساب المدرب','Packages':'الباقات','What each package includes':'ما تشمله كل باقة','Invoices':'الفواتير','Create, edit and print':'إنشاء وتعديل وطباعة','Contact details':'بيانات التواصل','What your clients see':'ما يراه عملاؤك','Settings':'الإعدادات','Account, notifications and data':'الحساب والإشعارات والبيانات',
 'Add a client':'إضافة عميل','Full name':'الاسم الكامل','Username for signing in':'اسم المستخدم لتسجيل الدخول','Letters and numbers, no spaces.':'حروف إنجليزية وأرقام بلا مسافات.','Package':'الباقة','Access ends on':'ينتهي الوصول في','No end date':'بدون تاريخ انتهاء','1 month':'شهر واحد','3 months':'3 أشهر','6 months':'6 أشهر','12 months':'12 شهراً','The length of the package, from today. Empty means no end.':'مدة الباقة بدءاً من اليوم. اتركه فارغاً لعدم وجود نهاية.',
 'Email · optional':'البريد الإلكتروني · اختياري','If they forget the password, the link for a new one goes to this address.':'إذا نسي العميل كلمة المرور، يُرسل رابط كلمة المرور الجديدة إلى هذا العنوان.','WhatsApp number · optional':'رقم واتساب · اختياري','With the country code. It gives you a WhatsApp button for this client.':'مع رمز الدولة. يظهر لك زر واتساب لهذا العميل.',
 'The client answers the rest in the intake: age, height, weight, goal and health. Plans and targets are on the client page.':'يجيب العميل عن الباقي في الاستبيان: العمر والطول والوزن والهدف والصحة. الخطط والأهداف في صفحة العميل.','Add client':'إضافة العميل','Changes are saved when you select Save plan.':'تُحفظ التغييرات عند اختيار «حفظ الخطة».','The client was added, but the email for password links was not saved. Set it on the client page under More.':'تمت إضافة العميل، لكن لم يُحفظ بريد روابط كلمة المرور. أضفه في صفحة العميل ضمن المزيد.','Choose the date on which access ends.':'اختر تاريخ انتهاء الوصول.','Publish one training plan and one nutrition plan first.':'انشر خطة تدريب وخطة تغذية أولاً.',
 // The plan editor, the review of a check-in and the window for access: these texts were still English on the coach's Arabic pages.
 'Build a training programme':'إنشاء برنامج تدريبي','Build a nutrition strategy':'إنشاء خطة تغذية','Back to plans':'العودة إلى الخطط','Plan name':'اسم الخطة','Coach guidance / notes':'إرشادات المدرب / ملاحظات','Changes to a shared plan affect every assigned client when saved. Duplicate the plan first for an individual version.':'عند الحفظ، تنطبق التغييرات في خطة مشتركة على كل عميل مخصصة له. أنشئ نسخة من الخطة أولاً إذا أردت نسخة لعميل واحد.',
 'Session name':'اسم الجلسة','Weekday':'يوم الأسبوع','Load guidance':'إرشادات الوزن','Coach cue':'توجيه المدرب','Effort scale':'مقياس الجهد','Effort target':'مستوى الجهد المطلوب','RIR · reps in reserve':'RIR · تكرارات متبقية','What do RIR / RPE mean?':'ما معنى RIR / RPE؟','Add training day':'إضافة يوم تدريب','Remove day':'إزالة اليوم','Move day up':'نقل اليوم إلى أعلى','Move day down':'نقل اليوم إلى أسفل',
 'Coach targets':'أهداف المدرب','Variant name':'اسم القائمة','Meal':'وجبة','Meal name':'اسم الوجبة','Preparation / guidance':'التحضير / الإرشادات','Add day variant':'إضافة قائمة يوم','Remove variant':'إزالة القائمة','Save a draft or publish a version. Clients see their assigned published plan.':'احفظ مسودة أو انشر نسخة. يرى العملاء الخطة المنشورة المخصصة لهم.','Programme duration':'مدة البرنامج','seconds':'ثوانٍ','Reference':'المرجع','Flexible':'مرن',
 'Wins':'الإنجازات','Challenges':'التحديات','Questions':'الأسئلة','No note':'لا توجد ملاحظة','Feedback visible to the client':'ملاحظات يراها العميل','Internal coach note':'ملاحظة داخلية للمدرب','View / update':'عرض / تعديل',
 'Timezone':'المنطقة الزمنية','default':'افتراضية','Days left':'الأيام المتبقية','Access has ended.':'انتهى الوصول.','Last day of access today.':'اليوم هو آخر يوم وصول.','Pause or reactivate access using the client’s status in Manage profile. Set, extend or renew the access expiry date there as well. Issue a new start password if the client cannot sign in.':'أوقف الوصول مؤقتاً أو أعد تفعيله من حالة العميل في «إدارة الملف». ومن هناك أيضاً حدّد تاريخ انتهاء الوصول أو مدّده أو جدّده. أصدر كلمة مرور بداية جديدة إذا تعذّر على العميل تسجيل الدخول.',
 'Delete client and all data':'حذف العميل وكل بياناته','Permanently deletes':'يحذف نهائياً','their sign-in, profile, intake, check-ins, measurements, progress photos, messages and history. This cannot be undone.':'تسجيل الدخول والملف الشخصي والاستبيان والمتابعات والقياسات وصور التقدم والرسائل والسجل. لا يمكن التراجع عن ذلك.','their sign-in, profile, intake, health log, check-ins, measurements, progress photos, messages and history. This cannot be undone.':'تسجيل الدخول والملف الشخصي والاستبيان والسجل الصحي والمتابعات والقياسات وصور التقدم والرسائل والسجل. لا يمكن التراجع عن ذلك.',
 'Invoices are kept, read-only, with the client’s name and email. Website orders are not affected. The deletion is recorded in your activity log.':'تُحفظ الفواتير للقراءة فقط مع اسم العميل وبريده الإلكتروني. لا تتأثر طلبات الموقع. يُسجَّل الحذف في سجل نشاطك.','Type {name} to confirm':'اكتب {name} للتأكيد','Checkins':'المتابعات',
};
const arabic=()=>window.PandaExperience?.get().language==='ar',t=x=>arabic()?AR[x]||x:x;
const TABS=[['coach','Overview','home'],['clients','Clients','user'],['messages','Messages','messages'],['all-plans','Plans','workouts'],['sources','Library','library']];
// The tab each page belongs to. What is behind the profile picture belongs to none.
const TAB={reviews:'coach',review:'coach',client:'clients',plans:'all-plans','cardio-plans':'all-plans','meal-plans':'all-plans',supplements:'all-plans',editor:'all-plans',library:'sources','cardio-library':'sources',recipes:'sources','recipe-editor':'sources',foods:'sources',content:'sources',education:'sources'};
const tabOf=route=>TABS.some(x=>x[0]===route)?route:TAB[route]||'';
const badge='<b class="nav-chat-unread" data-chat-unread hidden>0</b>';
const links=(cls='')=>TABS.map(([route,label,ic])=>`<a href="#/${route}" ${cls?`class="${cls}"`:''} data-tab="${route}" aria-label="${e(t(label))}" title="${e(t(label))}">${icon(ic)}<span>${e(t(label))}</span>${route==='messages'?badge:''}</a>`).join('');
// The editors ask about unsaved changes and have their own way out.
function back(route){
 if(['editor','recipe-editor'].includes(route)||tabOf(route)===route)return '';
 if(route==='review')return `<nav class="tab-back" data-no-translate><a href="#/reviews">${icon('back')}<span>${e(PandaCheckin.t('Check-ins'))}</span></a></nav>`;
 const to=tabOf(route)||'coach',label=TABS.find(x=>x[0]===to)[1];
 return `<nav class="tab-back" data-no-translate><a href="#/${to}">${icon('back')}<span>${e(t(label))}</span></a></nav>`;
}
const count=(n,one,many,ar)=>arabic()?ar+': '+n:n+' '+(n===1?one:many);
const drafts=rows=>{const n=rows.filter(p=>p.status==='draft').length;return n?count(n,'draft','drafts',AR.Drafts):'';};
const row=(route,label,sub,ic,mark='')=>PandaTabs.row(route,t(label),sub,ic,mark);
const button=(action,label,sub,ic,data='')=>`<button type="button" class="tab-row" data-action="${action}" ${data}>${icon(ic)}<span><strong>${e(t(label))}</strong><small>${e(sub)}</small></span>${icon('arrow')}</button>`;
const list=(label,rows)=>`<nav class="panel tab-rows" data-no-translate aria-label="${e(t(label))}">${rows.join('')}</nav>`;
const top=(label,action='')=>`<div class="page-top"><div><h1 data-no-translate>${e(t(label))}</h1></div>${action}</div>`;
const PLAN=[['programs','','Training plan','workouts'],['programs','cardio','Cardio plan','energy'],['nutrition_plans','','Nutrition plan','nutrition']];

// Unfinished plans are a number here. They are no longer something the bell asks for.
function plans(s){
 const training=s.programs.filter(p=>p.plan_type!=='cardio'),cardio=s.programs.filter(p=>p.plan_type==='cardio');
 const sub=rows=>[count(rows.length,'plan','plans',AR.Plans),drafts(rows)].filter(Boolean).join(' · ');
 return top('Plans',`<button type="button" class="btn primary" data-action="plan-kind">${icon('plus')} <span data-no-translate>${e(t('Create plan'))}</span></button>`)+list('Plans',[row('plans','Training',sub(training),'workouts'),row('cardio-plans','Cardio',sub(cardio),'energy'),row('meal-plans','Nutrition',sub(s.nutrition_plans),'nutrition'),row('supplements','Supplements',[t('Client plans and templates'),drafts(s.supplement_templates)].filter(Boolean).join(' · '),'water'),button('calculator','Calorie calculator',t('Calories and macros for a client'),'ruler')]);
}
function choose(){U.modal(t('What kind of plan?'),`<nav class="tab-rows menu-rows" data-no-translate>${PLAN.map(([type,plan,label,ic])=>button('plan-new',label,'',ic,`data-type="${type}" data-plan="${plan}"`)).join('')}${button('supplement-template-new','Supplement template','','water')}</nav>`);}
function library(s,exercises){
 const cardio=exercises.filter(x=>['Cardio','HIIT'].includes(x.category)).length,fibre=s.foods.filter(f=>f.fiber==null).length;
 return top('Library')+list('Library',[row('library','Exercises',count(exercises.length,'illustrated exercise','illustrated exercises',AR.Exercises),'library'),row('cardio-library','Cardio exercises',count(cardio,'cardio and HIIT exercise','cardio and HIIT exercises',AR['Cardio exercises']),'flame'),row('recipes','Recipes',count(s.recipes.length,'reusable recipe','reusable recipes',AR.Recipes),'nutrition'),row('foods','Foods',[count(s.foods.length,'ingredient record','ingredient records',AR.Foods),fibre?count(fibre,'needs a fiber value','need a fiber value',AR['Need a fiber value']):''].filter(Boolean).join(' · '),'grid'),row('content','Guides and content',count(s.articles.length,'educational article','educational articles',AR.Articles),'education'),button('supplement-catalogue','Supplement references',t('What each supplement is for'),'water')]);
}
// Behind the profile picture. x: {first, account} as for a client (25-tabs.js).
function menu(x){
 PandaTabs.menu({...x,initials:'',name:'',title:()=>t('Coach account'),list:()=>[['packages','Packages','What each package includes','crown'],['invoices','Invoices','Create, edit and print','download'],['contact','Contact details','What your clients see','info'],['settings','Settings','Account, notifications and data','settings']].map(([r,label,sub,ic])=>[r,t(label),t(sub),ic])});
}

// --- "Add client": only what the client cannot answer ---------------------------------------------------------------------------
// Everything else is in the intake or on the client page (25-client.js), and stays editable there.
const X=()=>window.PandaCloud.expiry,zone=()=>X().defaultZone(PandaServices.get().brand);
// The last day of access, as for a client from the website: 4 weeks are 28 days, today included.
const lengthOf=pack=>pack?X().addDays(X().localDay(zone()),pack.weeks*7-1):'';
function addClient(){
 const s=PandaServices.get(),packs=s.packages.filter(p=>!p.archived),online=PandaServices.online,hint=x=>`<p class="caption full">${e(t(x))}</p>`,f=(label,name,type,extra,value='')=>U.field(t(label),name,value,type,extra);
 U.modal(t('Add a client'),`<form data-form="client-new" class="client-new" data-no-translate><div class="form-grid">${f('Full name','name','text','required maxlength="80" autocomplete="off" dir="auto"')}
${online?f('Username for signing in','login_username','text','required minlength="3" maxlength="32" pattern="[a-zA-Z0-9][a-zA-Z0-9._\\-]{2,31}" autocomplete="off" autocapitalize="none" spellcheck="false" dir="ltr"')+hint('Letters and numbers, no spaces.'):''}
${U.select(t('Package'),'package_id',packs[0]?.id,packs.map(p=>[p.id,p.name]))}<div class="full" data-access-expiry>${f('Access ends on','access_expires_on','date',`min="${X().localDay(zone())}" max="2100-12-31" data-from-package="${lengthOf(packs[0])}"`,lengthOf(packs[0]))}<div class="actions">${[[1,'1 month'],[3,'3 months'],[6,'6 months'],[12,'12 months']].map(([m,label])=>U.btn('access-months',e(t(label)),false,`data-months="${m}" data-saved=""`)).join('')}${U.btn('access-clear',e(t('No end date')))}</div></div>${hint('The length of the package, from today. Empty means no end.')}
${f('Email · optional','email','email','maxlength="160" autocomplete="off" dir="ltr"')}${hint('If they forget the password, the link for a new one goes to this address.')}${f('WhatsApp number · optional','phone','tel','maxlength="24" placeholder="+971 50 123 4567" autocomplete="off" dir="ltr"')}${hint('With the country code. It gives you a WhatsApp button for this client.')}</div>
<p class="caption section">${e(t('The client answers the rest in the intake: age, height, weight, goal and health. Plans and targets are on the client page.'))}</p><p class="form-error" role="alert"></p><div class="form-actions"><button class="btn primary" type="submit">${e(t('Add client'))}</button></div></form>`);
}
// Another package, another length: only while the coach has not chosen a date.
document.addEventListener('change',event=>{
 const el=event.target;if(el.name!=='package_id'||!el.closest('[data-form="client-new"]'))return;
 const box=el.form.elements.namedItem('access_expires_on'),next=lengthOf(PandaServices.get().packages.find(p=>p.id===el.value));if(box.value===box.dataset.fromPackage)box.value=next;box.dataset.fromPackage=next;
});
// The first plans are the standard ones, as for a client from the website. Without them: a published plan nobody follows, so
// that a new client is not given a plan (and a name in it) that was written for someone else.
function firstPlan(rows,usual,field,clients){const out=rows.filter(p=>p.status==='published');return (out.find(p=>p.id===usual)||out.find(p=>!clients.some(c=>c[field]===p.id))||out[0])?.id;}
// The new client starts without measurements; the intake fills them in (migration 046). phone: already checked.
async function saveClient(d,phone){
 const s=PandaServices.get(),C=window.PandaCloud,usual=C.blankProfile(),program=firstPlan(s.programs.filter(p=>p.plan_type!=='cardio'),usual.program_id,'program_id',s.clients),nutrition=firstPlan(s.nutrition_plans,usual.nutrition_id,'nutrition_id',s.clients),today=PandaSeed.day();
 if(!program||!nutrition)throw Error(t('Publish one training plan and one nutrition plan first.'));
 const end=d.access_expires_on||'';if(end&&!PandaServices.validDate(end))throw Error(t('Choose the date on which access ends.'));
 const c={...usual,id:PandaServices.id('client'),name:d.name.trim(),email:(d.email||'').trim(),age:null,height:null,weight:null,goal_weight:null,package_id:d.package_id,program_id:program,nutrition_id:nutrition,start_date:today,end_date:end>today?end:PandaSeed.day(84),...(end?{access_expires_on:end}:{}),...(phone?{phone}:{})};
 if(!PandaServices.online){await PandaServices.entity('clients',c);return {id:c.id};}
 const password=C.generatePassword(),made=await C.createClient(c,d.login_username,password);let warning='';
 if(c.email)try{await C.setRecoveryEmail(made.user_id,c.email);}catch{warning=t('The client was added, but the email for password links was not saved. Set it on the client page under More.');}
 return {id:made.user_id,username:made.username,password,warning};
}
for(const [k,v] of Object.entries(AR))if(!Object.hasOwn(window.PandaI18n.dictionary,k))window.PandaI18n.dictionary[k]=v;
return {AR,t,tabOf,links,back,plans,choose,library,menu,top,list,button,count,addClient,saveClient,firstPlan};
})();
