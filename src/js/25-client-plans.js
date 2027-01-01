/* Plans from the client's page. A training, cardio, nutrition or supplement plan can belong to one client (client_id in its
   record, migration 057); without that it is a template. This file knows whose plan it is and draws: the plans on the client's
   page, the window to choose one, the client's name with a short summary of the intake above an editor, the filters of the plan
   lists, and the window before a plan is deleted. It also keeps what was typed in a plan editor on this device until it is
   saved, so a lost connection or a closed page takes nothing away. The saving itself is in 26-portal.js. */
window.PandaClientPlans=(()=>{'use strict';
const S=PandaServices,U=PandaUI,P=PandaPlans,{esc:e,icon,btn,tag}=U,copy=x=>structuredClone(x);
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 'Training':'التدريب','Cardio':'الكارديو','Nutrition':'التغذية','Supplements':'المكملات','For':'لـ','Template':'قالب','Templates':'القوالب','Client plans':'خطط العملاء','Drafts':'المسودات','All':'الكل','Draft':'مسودة','Show':'عرض',
 'Search by plan or client':'ابحث باسم الخطة أو العميل','No plans match.':'لا توجد خطط مطابقة.','Choose a plan':'اختيار خطة','Copy and change':'نسخ وتعديل','Create new plan':'إنشاء خطة جديدة','Assign':'تخصيص','Current':'الحالية','None':'لا يوجد','Edit plan':'تعديل الخطة','Continue':'متابعة','Package':'الباقة','Not in package':'غير مشمول بالباقة',
 'Choose a training plan':'اختيار خطة تدريب','Choose a cardio plan':'اختيار خطة كارديو','Choose a nutrition plan':'اختيار خطة تغذية','Choose a supplement plan':'اختيار خطة مكملات',
 'Copy a training plan':'نسخ خطة تدريب','Copy a cardio plan':'نسخ خطة كارديو','Copy a nutrition plan':'نسخ خطة تغذية','Copy a supplement plan':'نسخ خطة مكملات',
 'No published plan yet. Create one, or copy one and change it.':'لا توجد خطة منشورة بعد. أنشئ خطة أو انسخ خطة وعدّلها.','No plan to copy yet.':'لا توجد خطة لنسخها بعد.','Plans of other clients':'خطط عملاء آخرين','They cannot be assigned. A clean copy leaves out names, notes and numbers.':'لا يمكن تخصيصها. النسخة النظيفة تستبعد الأسماء والملاحظات والأرقام.','Make a clean copy':'إنشاء نسخة نظيفة','A supplement plan replaces the supplements this client has now.':'تستبدل خطة المكملات المكملات الحالية لهذا العميل.',
 'Only {name} uses this plan.':'{name} فقط يستخدم هذه الخطة.','Mark as client plan':'تحديد كخطة عميل','Marked as a client plan. It is deleted together with the client.':'تم التحديد كخطة عميل. تُحذف مع العميل.',
 'Plan for':'خطة لـ','Intake not finished':'لم يكتمل الاستبيان','Goal weight':'الوزن المستهدف','Not set':'غير محدد','Goal':'الهدف','Age':'العمر','Height':'الطول','Weight':'الوزن','Training time':'وقت التدريب','days':'أيام','min':'دقيقة','Focus':'التركيز','Equipment':'المعدات','Health answers':'الإجابات الصحية','None reported':'لم يُذكر شيء','Allergies':'الحساسية','Food preferences':'تفضيلات الطعام','Limitations':'القيود','Everything from the intake':'كل ما ورد في الاستبيان',
 'Save as draft':'حفظ كمسودة','Save and assign':'حفظ وتخصيص','Save plan':'حفظ الخطة','Also save as a template':'حفظ كقالب أيضاً','Saved as a template under Plans, as a draft and without the client’s name, notes and numbers.':'حُفظت كقالب ضمن الخطط، كمسودة ومن دون اسم العميل وملاحظاته وأرقامه.','Back to client':'العودة إلى العميل','Draft saved. The client does not see it.':'حُفظت المسودة. لا يراها العميل.','Plan saved.':'حُفظت الخطة.',
 'This kind of plan is not in the package of this client. You can save a draft.':'هذا النوع من الخطط غير مشمول بباقة هذا العميل. يمكنك حفظ مسودة.','The client sees this plan. Your changes are visible when you save.':'يرى العميل هذه الخطة. تظهر تغييراتك عند الحفظ.','The client sees this plan after “Save and assign”.':'يرى العميل هذه الخطة بعد «حفظ وتخصيص».',
 'Plan assigned. The client is active now:':'تم تخصيص الخطة. العميل نشط الآن:','Plan assigned. The client becomes active when the intake is in and you choose “Make active”:':'تم تخصيص الخطة. يصبح العميل نشطاً عند وصول الاستبيان واختيارك «تفعيل العميل»:','Plan assigned:':'تم تخصيص الخطة:',
 'This plan belongs to another client. Make a clean copy instead.':'هذه الخطة تخص عميلاً آخر. أنشئ نسخة نظيفة بدلاً من ذلك.','Other clients use this plan. Make a clean copy instead.':'يستخدم عملاء آخرون هذه الخطة. أنشئ نسخة نظيفة بدلاً من ذلك.',
 'Unsaved plan changes on this device':'تغييرات خطط غير محفوظة على هذا الجهاز','They were kept when the page was closed or the connection was lost.':'حُفظت هنا عندما أُغلقت الصفحة أو انقطع الاتصال.','Discard':'تجاهل','Discard these unsaved changes?':'هل تريد تجاهل هذه التغييرات غير المحفوظة؟','Your unsaved changes are back. Save the plan to keep them.':'عادت تغييراتك غير المحفوظة. احفظ الخطة للاحتفاظ بها.','Discard my changes':'تجاهل تغييراتي','Signing out removes the unsaved plan changes on this device. Sign out?':'يؤدي تسجيل الخروج إلى إزالة تغييرات الخطط غير المحفوظة على هذا الجهاز. هل تريد الخروج؟',
 'This plan was changed on another device. Nothing was overwritten, and your changes are still here.':'تم تغيير هذه الخطة على جهاز آخر. لم يُستبدل شيء، وتغييراتك ما زالت هنا.','Keep mine as a separate draft':'الاحتفاظ بنسختي كمسودة منفصلة','Open the newer plan':'فتح الخطة الأحدث','Your changes are now a separate draft. The newer plan is unchanged.':'أصبحت تغييراتك مسودة منفصلة. لم تتغير الخطة الأحدث.','Something else was changed on another device. It is loaded now. Save again.':'تم تغيير شيء آخر على جهاز آخر. تم تحميله الآن. احفظ مرة أخرى.',
 'Delete plan':'حذف الخطة','Delete this plan?':'هل تريد حذف هذه الخطة؟','Nobody uses this plan.':'لا أحد يستخدم هذه الخطة.','This plan is used by':'هذه الخطة يستخدمها','They have no plan of this kind until you assign another one.':'لن تكون لديهم خطة من هذا النوع حتى تخصص خطة أخرى.','They keep the supplements they have now.':'يحتفظون بالمكملات الحالية.','Its earlier versions are deleted too. This cannot be undone.':'تُحذف إصداراتها السابقة أيضاً. لا يمكن التراجع عن ذلك.','Plan deleted.':'تم حذف الخطة.','Cancel':'إلغاء',
 'Plans made for this client are deleted too:':'تُحذف أيضاً الخطط المخصصة لهذا العميل:','These plans look personal but are not marked as a client plan. They stay:':'تبدو هذه الخطط شخصية لكنها غير محددة كخطة عميل. ستبقى:',
 'Your coach still needs a few answers from you.':'ما زال مدربك يحتاج إلى بعض إجاباتك.','Finish the questions':'أكمل الأسئلة',
 'Nutrition targets':'أهداف التغذية','Supplement plan':'خطة المكملات','Draft opened. Check it, then choose “Save and assign”.':'فُتحت المسودة. راجعها ثم اختر «حفظ وتخصيص».'
};
const arabic=()=>window.PandaExperience?.get().language==='ar',t=x=>arabic()?AR[x]||x:x;
const name=x=>`<bdi data-no-translate>${e(x)}</bdi>`,comma=()=>arabic()?'، ':', ';

// --- Kinds of plan, and whose a plan is -------------------------------------------------------------------------------------------
const KINDS={training:{type:'programs',plan:'',field:'program_id',feature:'training',label:'Training',choose:'Choose a training plan',copy:'Copy a training plan'},
 cardio:{type:'programs',plan:'cardio',field:'cardio_id',feature:'training',label:'Cardio',choose:'Choose a cardio plan',copy:'Copy a cardio plan'},
 nutrition:{type:'nutrition_plans',plan:'',field:'nutrition_id',feature:'nutrition',label:'Nutrition',choose:'Choose a nutrition plan',copy:'Copy a nutrition plan'},
 supplements:{type:'supplement_templates',plan:'',field:'supplement_template_id',feature:'supplements',label:'Supplements',choose:'Choose a supplement plan',copy:'Copy a supplement plan'}};
const kindOf=(type,p)=>type==='nutrition_plans'?'nutrition':type==='supplement_templates'?'supplements':p?.plan_type==='cardio'?'cardio':'training';
const rowsOf=(s,kind)=>s[KINDS[kind].type].filter(p=>!p._restricted&&kindOf(KINDS[kind].type,p)===kind);
const ownerOf=(s,p)=>p?.client_id?s.clients.find(c=>c.id===p.client_id)||null:null;
const title=(p,kind)=>kind==='supplements'&&arabic()&&p.name_ar||p.name;
const usersOf=(s,type,id)=>s.clients.filter(c=>Object.values(KINDS).some(k=>k.type===type&&c[k.field]===id));
const inPackage=(s,c,kind)=>!!s.packages.find(p=>p.id===c.package_id)?.features.includes(KINDS[kind].feature);
// A plan that came with the portal. It is never one client's own and cannot be deleted, only set to draft.
let portal=null;
function fromPortal(id){
 if(!portal)portal=new Set([PANDA_PLAN_LIBRARY.programs,PANDA_PLAN_LIBRARY.nutrition_plans,PANDA_CARDIO_TEMPLATES,PANDA_SUPPLEMENT_PLANS,PANDA_SEED_BASE.programs,PANDA_SEED_BASE.nutrition_plans].flatMap(x=>Array.isArray(x)?x.map(p=>p.id):[]));
 return portal.has(id);
}
// The one client who uses a plan that nobody marked yet: a suggestion for the coach, never done by itself.
function suggestion(s,type,p){const used=p.client_id||p._restricted||fromPortal(p.id)?[]:usersOf(s,type,p.id);return used.length===1?used[0]:null;}
const suggest=(s,type,p)=>{const c=suggestion(s,type,p);return c?`<div class="plan-suggest" data-plan-suggest data-no-translate><p class="caption">${e(t('Only {name} uses this plan.')).replace('{name}',()=>`<bdi>${e(c.name)}</bdi>`)}</p>${btn('plan-link',e(t('Mark as client plan')),false,`data-type="${type}" data-id="${e(p.id)}" data-client="${e(c.id)}"`)}</div>`:'';};
// "For: Ada", or "Template".
const whose=(s,p)=>{const c=ownerOf(s,p);return c?`<p class="plan-whose" data-plan-for="${e(c.id)}" data-no-translate><strong>${e(t('For'))}: <bdi>${e(c.name)}</bdi></strong></p>`:`<p class="plan-whose" data-plan-for="" data-no-translate>${e(t('Template'))}</p>`;};
// Would these plans be the first ones of a client who is still being set up? Then the client becomes active with them.
const first=(s,c,after)=>c.status==='onboarding'&&!!P.missing(s,c)&&!P.missing(s,{...c,...after});
// The package has nutrition, the client trains already, and there is nothing to eat by: after an upgrade, for example.
const needsNutrition=(s,c)=>inPackage(s,c,'nutrition')&&inPackage(s,c,'training')&&!!c.program_id&&!c.nutrition_id;
// A copy to change for one client. Of somebody else's plan it is the clean copy, as for anybody.
function copyFor(s,type,source,c){
 const mine=source.client_id===c.id||usersOf(s,type,source.id).some(x=>x.id===c.id),clean=!mine&&(!!source.client_id||P.personal(s,source,c));
 const p=clean?P.duplicate(s,type,source):P.forClient(s,type,source,c);
 if(clean){p.name=p.name.replace(/ · copy$/,'');if(p.name_ar)p.name_ar=p.name_ar.replace(/ · نسخة$/,'');}
 return {data:{...p,client_id:c.id,status:'draft',version:0,...(type==='supplement_templates'?{}:{versions:[]})},clean};
}
// The same plan for anybody: a template, as a draft.
function asTemplate(s,type,source){const p=P.duplicate(s,type,source);p.name=p.name.replace(/ · copy$/,'');if(p.name_ar)p.name_ar=p.name_ar.replace(/ · نسخة$/,'');return p;}

// --- The client above the editor: the name and the intake in short ------------------------------------------------------------------
function brief(s,c){
 const I=window.PandaIntake,x=I.find(s,c.id),unit=(v,u)=>v==null||v===''?t('Not set'):v+u,health=I.concerns(x),open=I.unfinished(x,c);
 const time=x?.schedule?.days_per_week?x.schedule.days_per_week+' '+t('days')+(x.schedule.minutes_per_session?' × '+x.schedule.minutes_per_session+' '+t('min'):''):'';
 const short=[t('Age')+': '+unit(c.age,''),unit(c.height,' cm'),unit(c.weight,' kg'),t('Goal weight')+': '+unit(c.goal_weight,' kg')].map(x=>`<bdi>${e(x)}</bdi>`).join(' · '),second=[open?t('Intake not finished'):'',health.length?t('Health answers')+': '+health.map(h=>h.name).join(comma()):'',time,c.goal].filter(Boolean).join(' · ');
 const gym=x?I.EQUIPMENT.filter(([k])=>x.equipment.items[k].available).map(([,label])=>I.word(label)).join(comma()):'';
 const rows=[['Age',unit(c.age,'')],['Height',unit(c.height,' cm')],['Weight',unit(c.weight,' kg')],['Goal weight',unit(c.goal_weight,' kg')],['Goal',c.goal],['Training time',time],['Focus',(x?.goals.focus_muscles||[]).map(I.word).join(comma())],['Equipment',gym],['Health answers',health.map(h=>h.name+(h.details?' ('+h.details+')':'')).join(comma())||(x?.status==='submitted'?t('None reported'):'')],['Limitations',c.limitations],['Allergies',c.allergies],['Food preferences',c.preferences]];
 return `<details class="plan-client" data-plan-client="${e(c.id)}" data-no-translate><summary><span class="plan-client-text"><strong>${e(t('Plan for'))} <bdi>${e(c.name)}</bdi></strong><small>${short}</small>${second?`<small class="plan-client-more">${e(second)}</small>`:''}</span></summary><dl class="info-grid" aria-label="${e(t('Everything from the intake'))}">${rows.map(([a,b])=>`<div><dt>${e(t(a))}</dt><dd dir="auto">${e(b||t('Not set'))}</dd></div>`).join('')}</dl></details>`;
}

// --- The plans on the client's page --------------------------------------------------------------------------------------------------
function section(s,c){
 let asked=false; // one green button: for the first kind that is still missing
 return Object.entries(KINDS).map(([kind,k])=>{
  const now=rowsOf(s,kind).find(p=>p.id===c[k.field])||s[k.type].find(p=>p.id===c[k.field]),has=inPackage(s,c,kind),loose=kind==='supplements'&&!now&&c.supplements.length?c.supplement_plan_name||P.t('Individual plan'):'';
  if(!has&&!now&&!loose)return '';
  const wanted=has&&!now&&!loose&&!asked;if(wanted)asked=true;
  const drafts=rowsOf(s,kind).filter(p=>p.client_id===c.id&&p.status==='draft'&&p.id!==now?.id),act=(action,label,primary=false)=>btn(action,e(t(label)),primary,`data-kind="${kind}" data-client="${e(c.id)}" aria-label="${e(t(label)+' · '+t(k.label))}"`);
  const edit=(p,label)=>btn(kind==='supplements'?'supplement-template-edit':'plan-edit',e(t(label)),false,`data-id="${e(p.id)}" data-type="${k.type}" aria-label="${e(t(label)+' · '+p.name)}"`);
  return `<section class="plan-kind" data-plan-kind="${kind}" data-no-translate><h4>${e(t(k.label))}</h4><div class="plan-now"><p>${now?`<strong><bdi>${e(title(now,kind))}</bdi></strong>${now.status==='draft'?' '+tag(t('Draft'),'warning'):''}`:loose?`<strong><bdi>${e(loose)}</bdi></strong>`:`<span class="muted">${e(t('None'))}</span>`}${has?'':` <span class="caption">· ${e(t('Not in package'))}</span>`}</p>${kind==='supplements'?now||loose?btn('supplement-edit',e(t('Edit plan')),false,`data-id="${e(c.id)}" aria-label="${e(t('Edit plan')+' · '+t(k.label))}"`):'':now?edit(now,'Edit plan'):''}</div>${now?suggest(s,k.type,now):''}${drafts.map(p=>`<div class="plan-now" data-plan-draft="${e(p.id)}"><p>${tag(t('Draft'),'warning')} <bdi>${e(title(p,kind))}</bdi></p>${edit(p,'Continue')}</div>`).join('')}${has?`<div class="actions plan-actions">${act('plan-choose','Choose a plan',wanted)}${act('plan-copy-choose','Copy and change')}${act('plan-own-new','Create new plan')}</div>`:''}</section>`;
 }).join('');
}

// --- The window to choose a plan ---------------------------------------------------------------------------------------------------------
function facts(p,kind){
 const n=(x,one,many)=>x+' '+I18n(x===1?one:many);
 return kind==='supplements'?p.items.map(x=>arabic()&&x.name_ar||x.name).join(comma()):kind==='nutrition'?U.num(p.targets.calories)+' kcal · '+n(p.variants.length,'day variant','day variants'):n(p.weeks,'week','weeks')+' · '+n(p.sessions.length,kind==='cardio'?'session':'training day',kind==='cardio'?'sessions':'training days');
}
const WORDS={week:'أسبوع',weeks:'أسابيع','training day':'يوم تدريب','training days':'أيام تدريب',session:'جلسة',sessions:'جلسات','day variant':'قائمة يوم','day variants':'قوائم أيام'},I18n=x=>arabic()?WORDS[x]||x:x;
function chooser(s,kind,c,copying=false){
 const k=KINDS[kind],all=rowsOf(s,kind),now=c[k.field]||'',other=all.filter(p=>p.client_id&&p.client_id!==c.id),rank=p=>p.id===now?0:p.client_id?1:2;
 const mine=all.filter(p=>!other.includes(p)&&(copying||p.status==='published')).sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name)),data=p=>`data-kind="${kind}" data-id="${e(p.id)}" data-client="${e(c.id)}"`;
 const words=p=>[p.name,p.name_ar,ownerOf(s,p)?.name].filter(Boolean).join(' ').toLowerCase();
 const row=(p,buttons)=>`<article class="plan-option" data-plan-option="${e(p.id)}" data-words="${e(words(p))}"><div><strong><bdi>${e(title(p,kind))}</bdi></strong> ${p.id===now?tag(t('Current'),'success'):''}${p.status==='draft'?tag(t('Draft'),'warning'):''}<p class="caption">${p.client_id?`${e(t('For'))}: <bdi>${e(ownerOf(s,p)?.name||'')}</bdi>`:e(t('Template'))} · ${e(facts(p,kind))}</p></div><div class="actions">${buttons}</div></article>`;
 const list=mine.map(p=>row(p,(copying||p.id===now?'':btn('plan-give',e(t('Assign')),true,`${data(p)} aria-label="${e(t('Assign')+' · '+p.name)}"`))+btn('plan-take',e(t('Copy and change')),copying,`${data(p)} aria-label="${e(t('Copy and change')+' · '+p.name)}"`))).join('');
 return `<div class="plan-chooser" data-plan-chooser="${kind}" data-no-translate>${brief(s,c)}${window.PandaHealth.warning([c.id],'dialog')}${copying?'':window.PandaIntake.planWarning(s,[c.id])}${kind==='supplements'&&!copying&&c.supplements.length?`<p class="caption">${e(t('A supplement plan replaces the supplements this client has now.'))}</p>`:''}<div class="plan-chooser-top">${mine.length>4?`<input type="search" data-plan-options placeholder="${e(t('Search by plan or client'))}" aria-label="${e(t('Search by plan or client'))}">`:''}${copying?'':btn('plan-own-new',icon('plus')+' '+e(t('Create new plan')),false,`data-kind="${kind}" data-client="${e(c.id)}"`)}</div>${list||`<p class="muted">${e(t(copying?'No plan to copy yet.':'No published plan yet. Create one, or copy one and change it.'))}</p>`}${other.length?`<details class="section plan-others"><summary>${e(t('Plans of other clients'))} (${other.length})</summary><p class="caption">${e(t('They cannot be assigned. A clean copy leaves out names, notes and numbers.'))}</p>${other.map(p=>row(p,btn('plan-take',e(t('Make a clean copy')),false,`${data(p)} aria-label="${e(t('Make a clean copy')+' · '+p.name)}"`))).join('')}</details>`:''}<p class="form-error" role="alert"></p></div>`;
}
document.addEventListener('input',event=>{
 const el=event.target;if(!el.matches?.('[data-plan-options]'))return;const q=el.value.trim().toLowerCase(),root=el.closest('[data-plan-chooser]');el.defaultValue=el.value;
 for(const x of root.querySelectorAll('[data-plan-option]'))x.hidden=!x.dataset.words.includes(q);if(q)for(const d of root.querySelectorAll('.plan-others'))d.open=!!d.querySelector('[data-plan-option]:not([hidden])');
});

// --- The plan lists: filters and a search ------------------------------------------------------------------------------------------------
const SHOW=[['','All'],['templates','Templates'],['clients','Client plans'],['drafts','Drafts']],inShow=(p,g)=>g==='templates'?!p.client_id:g==='clients'?!!p.client_id:g==='drafts'?p.status==='draft':true;
const view={};let drawn=null;
// Who uses a plan is found as well: "Ada" also finds the shared plan she has.
const found=(s,kind,p,q)=>!q||[p.name,p.name_ar,ownerOf(s,p)?.name,...usersOf(s,KINDS[kind].type,p.id).map(c=>c.name)].filter(Boolean).join(' ').toLowerCase().includes(q);
const chips=(s,kind)=>SHOW.map(([g,label])=>{const on=view[kind].show===g;return `<button type="button" class="tab ${on?'active':''}" data-plan-show="${g}" aria-pressed="${on}">${e(t(label))} (${rowsOf(s,kind).filter(p=>inShow(p,g)).length})</button>`;}).join('');
function cards(s,kind,card){const v=view[kind],list=rowsOf(s,kind).filter(p=>inShow(p,v.show)&&found(s,kind,p,v.q.trim().toLowerCase()));return list.map(card).join('')||`<p class="muted" role="status">${e(t('No plans match.'))}</p>`;}
// state(): always the current data, also after the page was drawn. fresh: the page was opened now, so nothing is filtered.
function list(state,kind,card,cls,fresh){
 if(fresh||!view[kind])view[kind]={show:'',q:''};drawn={state,kind,card};const s=state();
 return `<div data-plan-list="${kind}"><div class="plan-filter" data-no-translate><input type="search" data-plan-search value="${e(view[kind].q)}" placeholder="${e(t('Search by plan or client'))}" aria-label="${e(t('Search by plan or client'))}"><div class="tabs client-chips" role="group" aria-label="${e(t('Show'))}">${chips(s,kind)}</div></div><div class="${cls}" data-plan-cards>${cards(s,kind,card)}</div></div>`;
}
function paint(){const root=document.querySelector(`[data-plan-list="${drawn?.kind}"]`);if(!root)return;const s=drawn.state();root.querySelector('.client-chips').innerHTML=chips(s,drawn.kind);const box=root.querySelector('[data-plan-cards]');box.innerHTML=cards(s,drawn.kind,drawn.card);U.enhance(box);}
document.addEventListener('input',event=>{const el=event.target;if(!el.matches?.('[data-plan-search]')||!drawn)return;view[drawn.kind].q=el.value;el.defaultValue=el.value;paint();});
document.addEventListener('click',event=>{const el=event.target.closest?.('[data-plan-show]');if(!el||!drawn)return;view[drawn.kind].show=el.dataset.planShow;paint();document.querySelector(`[data-plan-show="${el.dataset.planShow}"]`)?.focus({preventScroll:true});});

// --- Before a plan is deleted ---------------------------------------------------------------------------------------------------------------
const remover=(type,p)=>p._restricted||fromPortal(p.id)?'':btn('plan-delete',e(t('Delete plan')),false,`data-type="${type}" data-id="${e(p.id)}" aria-label="${e(t('Delete plan')+' · '+p.name)}"`);
function askDelete(s,type,p){
 const used=usersOf(s,type,p.id);
 return `<form data-form="plan-delete" data-id="${e(p.id)}" data-type="${type}" data-clients="${e(JSON.stringify(used.map(c=>c.id)))}" data-no-translate><p><strong><bdi>${e(p.name)}</bdi></strong></p>${used.length?`<div class="notice warning section" data-plan-users><p><strong>${e(t('This plan is used by'))} (${used.length}): ${used.map(c=>`<bdi>${e(c.name)}</bdi>`).join(comma())}</strong></p><p>${e(t(type==='supplement_templates'?'They keep the supplements they have now.':'They have no plan of this kind until you assign another one.'))}</p></div>`:`<p class="section">${e(t('Nobody uses this plan.'))}</p>`}<p class="caption section">${e(t('Its earlier versions are deleted too. This cannot be undone.'))}</p><p class="form-error" role="alert"></p><div class="form-actions">${btn('close',e(t('Cancel')))}<button class="btn danger" type="submit">${e(t('Delete plan'))}</button></div></form>`;
}
// In the window that deletes a client: which plans go too, and which look personal and stay.
function leaving(s,c){
 if(!c)return '';const all=Object.values(KINDS).filter((k,i)=>i!==1).flatMap(k=>s[k.type].filter(p=>!p._restricted).map(p=>[k.type,p])),own=all.filter(([,p])=>p.client_id===c.id),loose=all.filter(([type,p])=>!p.client_id&&!fromPortal(p.id)&&(suggestion(s,type,p)?.id===c.id||usersOf(s,type,p.id).every(x=>x.id===c.id)&&P.names(p,c)));
 const line=(text,list,key)=>list.length?`<p data-plans-${key} data-no-translate>${e(t(text))} ${list.map(([,p])=>name(p.name)).join(comma())}.</p>`:'';
 return line('Plans made for this client are deleted too:',own,'gone')+line('These plans look personal but are not marked as a client plan. They stay:',loose,'stay');
}

// --- What was typed stays on this device until it is saved -----------------------------------------------------------------------------------
// One entry per plan, per account: {id,type,data,base,at}. base: what was saved when it was opened, its version or -1 for a new plan. Gone when the
// plan is saved or the changes are discarded, at sign-out, and after 30 days.
const DAYS=30,box=()=>'panda:plan-drafts:v1:'+(S.online?window.PandaCloud.account?.user_id||'':'demo'),memory=new Map();
const isEntry=x=>x&&typeof x.id==='string'&&x.data&&typeof x.data==='object'&&['programs','nutrition_plans','supplement_templates','client_supplements'].includes(x.type)&&Date.now()-x.at<DAYS*864e5;
function kept(){try{const list=JSON.parse(localStorage.getItem(box())||'[]');return Array.isArray(list)?list.filter(isEntry):[];}catch{return memory.get(box())||[];}}
function write(list){memory.set(box(),list);try{if(list.length)localStorage.setItem(box(),JSON.stringify(list));else localStorage.removeItem(box());}catch{/* no storage: kept in this tab only */}}
const keep=entry=>write([{...copy(entry),at:Date.now()},...kept().filter(x=>x.id!==entry.id)].slice(0,10)),drop=id=>{if(kept().some(x=>x.id===id))write(kept().filter(x=>x.id!==id));},forget=()=>write([]);
function keptCard(s,cid=''){
 const list=kept().filter(x=>!cid||x.data.client_id===cid);if(!list.length)return '';
 return `<section class="notice plan-kept" data-plan-kept data-no-translate><h3>${e(t('Unsaved plan changes on this device'))}</h3><p class="caption">${e(t('They were kept when the page was closed or the connection was lost.'))}</p>${list.map(x=>{const c=ownerOf(s,x.data);return `<div class="plan-now"><p><strong><bdi>${e(x.data.name||t('Supplement plan'))}</bdi></strong>${c?` · ${e(t('For'))}: <bdi>${e(c.name)}</bdi>`:''}<br><small class="caption">${e(new Date(x.at).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))}</small></p><div class="actions">${btn('kept-open',e(t('Continue')),true,`data-id="${e(x.id)}"`)}${btn('kept-drop',e(t('Discard')),false,`data-id="${e(x.id)}"`)}</div></div>`;}).join('')}</section>`;
}
// Two plans with the same content, whatever the order of their fields: the database returns them in its own.
const sorted=x=>Array.isArray(x)?x.map(sorted):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sorted(x[k])])):x;
const same=(a,b)=>{const plain=x=>{const y={...x};for(const k of ['version','versions','status'])delete y[k];return JSON.stringify(sorted(y));};return !!a&&!!b&&plain(a)===plain(b);};
for(const [k,v] of Object.entries(AR))if(!Object.hasOwn(window.PandaI18n.dictionary,k))window.PandaI18n.dictionary[k]=v;
return {AR,t,KINDS,kindOf,ownerOf,usersOf,inPackage,fromPortal,suggestion,suggest,whose,first,needsNutrition,copyFor,asTemplate,brief,section,chooser,list,remover,askDelete,leaving,keep,kept,drop,forget,keptCard,same};
})();
