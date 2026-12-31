/* The access of clients, for the coach (migration 050): orders and refunds that wait for a decision (a card on the Overview),
   and on the page of one client the history of the last day of access, with Undo, Add days, Change the last day and Move.
   Another package (migration 051): the database counts what each choice would give, and "Switch now" ends the wait for one.
   The day an access begins by itself (migration 053).
   The database decides and keeps the history; this file asks and shows. Asked for after the page is on screen, never with
   the portal's data, and it leaves this browser's memory at sign-out. A client's browser never asks for any of it. */
window.PandaAccess=(()=>{'use strict';
const C=PandaCloud,S=PandaServices,U=PandaUI,{esc:e,icon,date,num}=U;
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 'Orders and refunds waiting for you':'طلبات ومبالغ مستردة بانتظارك','Order':'الطلب','Refund':'استرداد','Lost dispute':'نزاع خاسر','Decide':'اتخاذ قرار','Waiting for the website to make the account. This takes about 10 minutes.':'بانتظار أن ينشئ الموقع الحساب. يستغرق ذلك نحو 10 دقائق.',
 'The email is only the contact email of a client. Is it the same person?':'البريد هو بريد التواصل لأحد العملاء فقط. هل هو الشخص نفسه؟','The email belongs to more than one client.':'البريد يخص أكثر من عميل.','This client is archived.':'هذا العميل مؤرشف.','This client has another package.':'لدى هذا العميل باقة أخرى.','This client has no end date.':'ليس لهذا العميل تاريخ انتهاء.','You took this order back. Where does it belong?':'لقد تراجعت عن هذا الطلب. إلى من ينتمي؟',
 'Name on the order':'الاسم في الطلب','Email on the order':'البريد في الطلب','Bought':'تم شراء','Paid':'المدفوع','Refunded so far':'المسترد حتى الآن','days':'أيام','of':'من',
 'What should happen?':'ماذا يجب أن يحدث؟','Add the days to a client':'إضافة الأيام إلى عميل','It is a new client':'إنه عميل جديد','The website makes the account and sends the setup email.':'ينشئ الموقع الحساب ويرسل بريد الإعداد.','Nothing to add':'لا شيء لإضافته','For example when you already added the days yourself.':'مثلاً إذا أضفت الأيام بنفسك.','Client':'العميل','Choose a client':'اختر عميلاً','Save':'حفظ',
 'Last day now':'آخر يوم الآن','Last day after this':'آخر يوم بعد ذلك','No end date':'بدون تاريخ انتهاء','Not started yet':'لم يبدأ بعد','The package stays':'تبقى الباقة','Change it on the client’s page if needed.':'غيّرها في صفحة العميل عند الحاجة.','This client stays paused.':'يبقى هذا العميل موقوفاً.','This client stays archived.':'يبقى هذا العميل مؤرشفاً.','This client had no end date. Adding the days sets one.':'لم يكن لهذا العميل تاريخ انتهاء. إضافة الأيام تحدد تاريخاً.',
 'Money back':'المبلغ المسترد','Days in this order':'أيام هذا الطلب','Days not used yet':'أيام لم تُستخدم بعد','Days to take back':'الأيام التي تُسترجع','The suggestion is the same share of the days as of the money.':'الاقتراح هو نفس نسبة المال من الأيام.','Access never ends before midnight today.':'لا ينتهي الوصول قبل منتصف ليل اليوم.','Take back the days':'استرجاع الأيام','Leave the access as it is':'ترك الوصول كما هو',
 'History of access':'سجل الوصول','Add days':'إضافة أيام','Change the last day':'تغيير آخر يوم','Undo the last change':'التراجع عن آخر تغيير','When':'متى','What':'ماذا','Days':'الأيام','Last day':'آخر يوم','Who':'من','Website':'الموقع','undone':'تم التراجع','Order added':'إضافة طلب','Refund: days taken back':'استرداد: أيام مسترجعة','Days added by you':'أيام أضفتها','Last day changed':'تغيير آخر يوم','Change undone':'تم التراجع عن تغيير','Order moved to another client':'نُقل الطلب إلى عميل آخر','Order moved here':'نُقل الطلب إلى هنا','No changes yet.':'لا توجد تغييرات بعد.','Nothing is erased here. Only you see this list.':'لا يُمحى شيء هنا. أنت وحدك ترى هذه القائمة.',
 'Orders of this client':'طلبات هذا العميل','Move to another client':'نقل إلى عميل آخر','Starts with the first password':'يبدأ مع أول كلمة مرور','The days this client has not used go, and the other client gets all days of the order.':'تُزال الأيام التي لم يستخدمها هذا العميل، ويحصل العميل الآخر على كل أيام الطلب.','Move the order':'نقل الطلب','How many days?':'كم يوماً؟',
 'Some days that are left have no recorded payment.':'بعض الأيام المتبقية ليس لها دفعة مسجلة.','The days that are left were paid in another currency.':'الأيام المتبقية دُفعت بعملة أخرى.','This order has no price.':'ليس لهذا الطلب سعر.','A refund of this client waits for you. Decide about it first.':'استرداد لهذا العميل بانتظارك. قرّر بشأنه أولاً.','That is more than ten years. Check the amount.':'هذا أكثر من عشر سنوات. تحقق من المبلغ.',
 'How should it start?':'كيف يجب أن تبدأ؟','Start today with credit':'البدء اليوم مع رصيد','What was paid for the days that are left becomes days of the new package.':'ما دُفع مقابل الأيام المتبقية يصبح أياماً في الباقة الجديدة.','Start after the days that are left':'البدء بعد الأيام المتبقية','Only add the days':'إضافة الأيام فقط','The package does not change.':'لا تتغير الباقة.','Paid for the days that are left':'المدفوع مقابل الأيام المتبقية','Type 0 for free or test days.':'اكتب 0 للأيام المجانية أو التجريبية.','Days that are left':'الأيام المتبقية','Credit':'الرصيد','Days for the credit':'أيام مقابل الرصيد','First day':'اليوم الأول','Package after this':'الباقة بعد ذلك','Type what the client paid for the days that are left.':'اكتب ما دفعه العميل مقابل الأيام المتبقية.','This could not be counted. Close this window and try again.':'تعذر الحساب. أغلق هذه النافذة وحاول مرة أخرى.',
 'Next package':'الباقة التالية','Switch now':'التبديل الآن','The next package starts today. What was paid for the days before it becomes days of that package.':'تبدأ الباقة التالية اليوم. ما دُفع مقابل الأيام التي قبلها يصبح أياماً في تلك الباقة.','Switched to the next package':'التبديل إلى الباقة التالية','The next package began':'بدأت الباقة التالية','credit':'رصيد','Automatic':'تلقائي','New last day of access':'آخر يوم جديد للوصول',
 'Starts by itself':'يبدأ تلقائياً','If this client has not chosen a password by then.':'إذا لم يختر هذا العميل كلمة مرور حتى ذلك اليوم.','Started by itself 14 days after the payment':'بدأ تلقائياً بعد 14 يوماً من الدفع',
 'Undo the last change? The last day goes back to what it was before.':'التراجع عن آخر تغيير؟ يعود آخر يوم إلى ما كان عليه.','Access saved.':'تم حفظ الوصول.','This changed in the meantime. Look again before you change it.':'تغيّر هذا في الأثناء. راجعه مرة أخرى قبل التغيير.','This client has no end date. Choose the last day of access first.':'ليس لهذا العميل تاريخ انتهاء. اختر آخر يوم للوصول أولاً.','Choose the other client.':'اختر العميل الآخر.','Another order of this client has not begun yet. Move that order first.':'هناك طلب آخر لهذا العميل لم يبدأ بعد. انقل ذلك الطلب أولاً.','Another order of this client has not begun yet. Take back fewer days, or move that order first.':'هناك طلب آخر لهذا العميل لم يبدأ بعد. استرجع أياماً أقل أو انقل ذلك الطلب أولاً.'
};
const arabic=()=>window.PandaExperience?.get().language==='ar',t=en=>arabic()?AR[en]||en:en;
const own=x=>`<bdi data-no-translate>${e(x)}</bdi>`,day=d=>arabic()?window.PandaI18n.translate(date(d)):date(d);
const money=(n,c)=>`<bdi>${e(num(Number(n),Number(n)%1?2:0))} ${e(c||'')}</bdi>`,many=n=>`<bdi>${e(n)}</bdi> ${e(t('days'))}`;
const info=items=>`<dl class="info-grid">${items.filter(Boolean).map(([a,b])=>`<div><dt>${e(t(a))}</dt><dd>${b}</dd></div>`).join('')}</dl>`;
const REASON={contact_email:'The email is only the contact email of a client. Is it the same person?',several:'The email belongs to more than one client.',archived:'This client is archived.',other_package:'This client has another package.',no_end_date:'This client has no end date.',undone:'You took this order back. Where does it belong?',free_days:'Some days that are left have no recorded payment.',currency:'The days that are left were paid in another currency.',no_amount:'This order has no price.',refund_open:'A refund of this client waits for you. Decide about it first.',too_long:'That is more than ten years. Check the amount.'};
const KIND={order:'Order added',refund:'Refund: days taken back',days:'Days added by you',date:'Last day changed',undo:'Change undone',moved_out:'Order moved to another client',moved_in:'Order moved here',switch:'Switched to the next package',package:'The next package began'};
const isCoach=()=>C.ready&&C.account?.role==='coach';
const clients=()=>S.get().clients,clientOf=id=>clients().find(c=>c.id===id),packageName=id=>S.get().packages.find(p=>p.id===id)?.name||id||'';

let list={orders:[],refunds:[]},at=0,ask=0,running=null;
function reset(){ask++;list={orders:[],refunds:[]};at=0;running=null;seen.clear();}
// Asked for only when the Overview is drawn. Without migration 050, or without a connection, the card is simply not there; the next visit asks again.
function load(maxAge=60000){
 if(!isCoach()||C.viewing||running||at&&Date.now()-at<maxAge)return running||Promise.resolve();
 const mine=++ask;
 return running=(async()=>{let next=null;try{next=await C.accessRPC('waiting');}catch{}
  if(mine!==ask)return;running=null;at=Date.now();
  if(next&&JSON.stringify(next)!==JSON.stringify(list)){list=next;window.PandaOverview?.paint();}
 })();
}
window.addEventListener('panda:cloud-status',event=>{
 if(['signed-out','password-required','setup','demo'].includes(event.detail))reset();
});

// --- The card on the Overview --------------------------------------------------------------------------------------------
const row=(title,sub,action)=>`<article class="client-row access-row"><div>${icon('crown')}<span><strong>${title}</strong><span class="client-why">${sub}</span></span></div>${action}</article>`;
const button=(what,label,attrs='',primary=false)=>`<button type="button" class="btn${primary?' primary':''}" data-access="${what}" ${attrs}>${e(t(label))}</button>`;
function card(){
 if(!isCoach())return '';load();
 const n=list.orders.length+list.refunds.length;if(!n)return '';
 return `<section class="need-list" data-access-waiting><h2>${e(t('Orders and refunds waiting for you'))} · ${n}</h2><div class="panel client-rows">${list.orders.map(o=>row(`${e(t('Order'))} · ${own(o.name||o.ref)}`,`${own(packageName(o.package_id))} · ${many(o.days)}<br>${e(t(o.state==='released'?'Waiting for the website to make the account. This takes about 10 minutes.':REASON[o.reason]||''))}`,o.state==='released'?'':button('order','Decide',`data-ref="${e(o.ref)}" aria-label="${e(t('Decide')+' · '+(o.name||o.ref))}"`))).join('')}${list.refunds.map(f=>{const c=clientOf(f.client_id);return row(`${e(t(f.kind==='dispute'?'Lost dispute':'Refund'))} · ${own(c?.name||f.ref)}`,`${money(f.refunded,f.currency)} ${e(t('of'))} ${money(f.total,f.currency)}`,button('refund','Decide',`data-id="${e(f.id)}" aria-label="${e(t('Decide')+' · '+(c?.name||f.ref))}"`));}).join('')}</div></section>`;
}

// --- The decisions -----------------------------------------------------------------------------------------------------------
const zone=c=>C.expiry.validZone(c?.timezone)?c.timezone:C.expiry.defaultZone(S.get().brand);
// The rule of the database (panda_extend_access): after the last day, or from today when that has passed.
function after(c,days){const today=C.expiry.localDay(zone(c)),end=c.access_expires_on;return C.expiry.addDays(end&&end>=today?end:C.expiry.addDays(today,-1),days);}
const endsNow=c=>c.access_expires_on?e(day(c.access_expires_on)):e(t('No end date'));
function outcome(id,days,pack){
 const c=clientOf(id);if(!c)return '';
 const notes=[!c.access_expires_on&&'This client had no end date. Adding the days sets one.',c.status==='paused'&&'This client stays paused.',c.status==='archived'&&'This client stays archived.'].filter(Boolean).map(x=>e(t(x)));
 if(pack&&pack!==c.package_id)notes.push(`${e(t('The package stays'))} ${own(packageName(c.package_id))}. ${e(t('Change it on the client’s page if needed.'))}`);
 return `${info([['Last day now',endsNow(c)],['Last day after this',`<strong>${e(day(after(c,days)))}</strong>`]])}${notes.map(x=>`<p class="notice warning">${x}</p>`).join('')}`;
}
function chooser(first,not=''){
 const order=clients().filter(c=>c.id!==not).sort((a,b)=>(first.includes(b.id)-first.includes(a.id))||a.name.localeCompare(b.name));
 return `<label class="field full"><span>${e(t('Client'))}</span><select name="client" data-access-client data-no-translate><option value="">${e(t('Choose a client'))}</option>${order.map(c=>`<option value="${e(c.id)}" ${first.length===1&&c.id===first[0]?'selected':''}>${e(c.name+' · '+packageName(c.package_id)+(c.email?' · '+c.email:''))}</option>`).join('')}</select></label><div class="full" data-access-outcome></div>`;
}
// Another package: what each way would give, counted by the database.
function choices(q){
 const pick=(value,label,help,on)=>`<label class="access-choice"><input type="radio" name="how" value="${value}" ${on?'checked':''}><span><strong>${label}</strong><small>${help}</small></span></label>`;
 const to=own(packageName(q.to)),last=x=>`${e(t('Last day after this'))}: ${e(day(x.end))}`,out=[];
 out.push(pick('now',`${to} · ${e(t('Start today with credit'))}`,e(t('What was paid for the days that are left becomes days of the new package.')),q.pick==='now')
  +`<div class="access-how" data-access-how="now"><div data-access-result>${result(q.now)}</div>${amount(q.now)}</div>`);
 if(!q.after.why)out.push(pick('after',`${to} · ${e(t('Start after the days that are left'))}`,`${e(t('First day'))}: ${e(day(q.after.starts_on))} · ${last(q.after)}`,q.pick==='after'));
 out.push(pick('days',e(t('Only add the days')),`${e(t('The package does not change.'))} ${last(q.days)}`,q.pick==='days'));
 return `<fieldset class="access-choices"><legend>${e(t('How should it start?'))}</legend>${out.join('')}</fieldset>`;
}
const amount=x=>`<label class="field"><span>${e(t('Paid for the days that are left'))}${x.currency?' · '+own(x.currency):''}</span><input type="number" name="credit" min="0" max="10000000" step="0.01" inputmode="decimal" value="${e(x.why&&!x.credit?'':x.credit??'')}" ${x.why?'':`data-known="${e(x.credit)}"`} data-access-credit required></label><p class="caption">${e(t('Type 0 for free or test days.'))}</p>`;
const result=x=>x.why?`<p class="notice warning">${e(t(REASON[x.why]||'This could not be counted. Close this window and try again.'))}</p>${x.unused?info([['Days that are left',many(x.unused)]]):''}`
 :info([x.unused&&['Days that are left',many(x.unused)],['Credit',money(x.credit,x.currency)],['Days for the credit',many(x.credit_days)],['Last day after this',`<strong>${e(day(x.end))}</strong>`]]);
const formOf=(kind,attrs,body,label)=>`<form data-form="access-${kind}" ${Object.entries(attrs).map(([k,v])=>`data-${k}="${e(v)}"`).join(' ')}>${body}<p class="form-error" role="alert"></p><div class="form-actions">${label}</div></form>`;
const submitButton=(label,extra='')=>`<button class="btn primary" type="submit" ${extra}>${e(t(label))}</button>`;
function openOrder(ref){
 const o=list.orders.find(x=>x.ref===ref);if(!o)return;
 const pick=(value,label,help,on)=>`<label class="access-choice"><input type="radio" name="decision" value="${value}" ${on?'checked':''}><span><strong>${e(t(label))}</strong>${help?`<small>${e(t(help))}</small>`:''}</span></label>`;
 U.modal(t('Order')+' '+o.ref,`<p>${e(t(REASON[o.reason]||''))}</p>${info([['Name on the order',own(o.name||'')],['Email on the order',own(o.email||'')],['Bought',own(packageName(o.package_id))+' · '+many(o.days)],['Paid',(o.amount==null?'':money(o.amount,o.currency)+' · ')+e(day(o.paid_at.slice(0,10)))],o.refunded&&['Refunded so far',money(o.refunded,o.currency)]])}`
  +formOf('order',{ref:o.ref,days:o.days,pack:o.package_id||''},`<fieldset class="access-choices"><legend>${e(t('What should happen?'))}</legend>${pick('add','Add the days to a client','',true)}<div class="form-grid" data-access-add>${chooser(o.clients)}</div>${o.reason==='undone'?'':pick('new','It is a new client','The website makes the account and sends the setup email.')}${pick('close','Nothing to add','For example when you already added the days yourself.')}</fieldset>`,submitButton('Save')));
 shown();
}
function openRefund(id){
 const f=list.refunds.find(x=>String(x.id)===String(id)),c=clientOf(f?.client_id);if(!f||!c)return;
 U.modal(t(f.kind==='dispute'?'Lost dispute':'Refund')+' · '+c.name,info([['Money back',`${money(f.refunded,f.currency)} ${e(t('of'))} ${money(f.total,f.currency)}`],['Order',own(f.ref)],['Days in this order',many(f.days)],f.unused!=null&&['Days not used yet',many(f.unused)],['Last day now',endsNow(c)]])
  +formOf('refund',{id:f.id},`<div class="form-grid section"><label class="field"><span>${e(t('Days to take back'))}</span><input type="number" name="days" min="1" max="${e(f.days)}" step="1" inputmode="numeric" value="${e(f.suggested||'')}" required></label></div><p class="caption">${e(t('The suggestion is the same share of the days as of the money.'))} ${e(t('Access never ends before midnight today.'))}</p>`,submitButton('Take back the days')+button('keep','Leave the access as it is',`data-id="${e(f.id)}"`)));
}
// What the choice would do, under it. The same package is counted here; for another one the database is asked.
let counting=0;
const modalForm=()=>document.querySelector('#modal form[data-form^="access-"]'),busy=(form,on)=>form.querySelector('[type="submit"]').toggleAttribute('disabled',on);
async function shown(){
 const form=modalForm(),out=form?.querySelector('[data-access-outcome]');if(!out)return;
 const add=form.querySelector('[name="decision"]:checked'),other=!!add&&add.value!=='add';form.querySelector('[data-access-add]')?.toggleAttribute('hidden',other);
 // Hidden fields are not part of the choice: the browser does not ask for an amount there.
 form.querySelector('[data-access-add]')?.querySelectorAll('[data-access-outcome] input').forEach(x=>{x.disabled=other;});
 const id=form.querySelector('[name="client"]').value,c=clientOf(id),mine=++counting,plain=()=>{out.dataset.for=id;out.innerHTML=outcome(id,Number(form.dataset.days),form.dataset.pack);};
 if(!c||!form.dataset.pack||form.dataset.pack===c.package_id){busy(form,false);return plain();}
 if(out.dataset.for===id&&out.querySelector('[name="how"]')){busy(form,false);if(!other)which(form);return;}
 out.innerHTML=`<p class="muted" role="status">${e(t('Loading…'))}</p>`;busy(form,!other);
 let q;try{q=await C.accessRPC('quote',{p_order_ref:form.dataset.ref,p_client:id,p_credit:null});}catch{q=null;}
 if(mine!==counting||!out.isConnected)return;
 if(!q){out.innerHTML=`<p class="notice danger" role="alert">${e(t('This could not be counted. Close this window and try again.'))}</p>`;return;}
 busy(form,false);if(!q.now)return plain();
 const notes=[c.status==='paused'&&'This client stays paused.',c.status==='archived'&&'This client stays archived.',!c.access_expires_on&&'This client had no end date. Adding the days sets one.'].filter(Boolean);
 out.dataset.for=id;out.innerHTML=info([['Last day now',endsNow(c)],['Package after this',`${own(packageName(q.package))} → ${own(packageName(q.to))}`]])+notes.map(x=>`<p class="notice warning">${e(t(x))}</p>`).join('')+choices(q);which(form);
}
// The amount belongs to "today with credit" only.
function which(form){const on=form.querySelector('[name="how"]:checked')?.value==='now',box=form.querySelector('[data-access-how="now"]');if(!box)return;box.toggleAttribute('hidden',!on);box.querySelectorAll('input').forEach(x=>{x.disabled=!on;});}
// The typed amount, counted again.
async function recount(input){
 const form=modalForm(),box=form?.querySelector('[data-access-result]');if(!box)return;const mine=++counting,value=input.value===''||!input.checkValidity()?null:Number(input.value);
 const order=form.dataset.form!=='access-switch',id=order?form.querySelector('[name="client"]').value:form.dataset.id;
 try{const q=await C.accessRPC('quote',{p_order_ref:order?form.dataset.ref:null,p_client:id,p_credit:value});if(mine===counting&&box.isConnected)box.innerHTML=result(q.now);}catch(err){if(mine===counting&&box.isConnected)box.innerHTML=`<p class="notice danger" role="alert">${e(err.message)}</p>`;}
}
document.addEventListener('change',event=>{
 const el=event.target;
 if(el.matches?.('[data-access-client],[data-form="access-order"] [name="decision"]'))shown();
 else if(el.matches?.('[data-form^="access-"] [name="how"]'))which(el.form);
 else if(el.matches?.('[data-access-credit]'))recount(el);
});
async function openSwitch(c){
 const last=seen.get(c.id)?.last;let q;try{q=await C.accessRPC('quote',{p_order_ref:null,p_client:c.id,p_credit:null});}catch(err){U.toast(err.message,'error');return;}
 const x=q.now,to=x.to&&packageName(x.to);if(!to||['no_amount','refund_open','nothing'].includes(x.why)){U.toast(t(REASON[x.why]||'This changed in the meantime. Look again before you change it.'),'error');return;}
 U.modal(t('Switch now')+' · '+c.name,`<p>${e(t('The next package starts today. What was paid for the days before it becomes days of that package.'))}</p>`+formOf('switch',{id:c.id,last},`${info([['Last day now',endsNow(c)],['Package after this',`${own(packageName(q.package))} → ${own(to)}`]])}<div data-access-result>${result(x)}</div><div class="form-grid section">${amount(x)}</div>`,submitButton('Switch now')));
}

// --- On the page of one client -----------------------------------------------------------------------------------------------
const seen=new Map();
// "Starter → Elite", and the credit or the first day.
const changed=x=>!x?'':x.how==='rule'?`<br>${e(t('Started by itself 14 days after the payment'))}`:`<br>${own(packageName(x.from))} → ${own(packageName(x.to))}${x.how==='now'&&x.credit?` · ${e(t('credit'))} ${money(x.credit,x.currency)} = ${many(x.credit_days)}`:x.how==='after'?` · ${e(t('First day'))}: ${e(day(x.starts_on))}`:''}`;
function history(x,c){
 seen.set(c.id,x);
 const ends=l=>l.after?e(day(l.after)):l.kind==='order'?'—':e(t('No end date'));
 return `<div class="actions">${x.expires_on?button('days','Add days',`data-id="${e(c.id)}"`):''}${button('date','Change the last day',`data-id="${e(c.id)}"`)}${x.undo?button('undo','Undo the last change',`data-id="${e(c.id)}"`):''}</div>`
  // The 14-day rule (migration 053): a buyer who has not chosen a password yet.
  +(x.starts_on?`<div class="list-row section" data-access-starts><div><strong>${e(t('Starts by itself'))}: ${e(day(x.starts_on))}</strong><p class="caption">${e(t('If this client has not chosen a password by then.'))}</p></div></div>`:'')
  +(x.next?`<div class="list-row section" data-access-next><div><strong>${e(t('Next package'))}: ${own(packageName(x.next.package))}</strong><p class="caption">${e(t('First day'))}: ${e(day(x.next.from))}</p></div>${button('switch','Switch now',`data-id="${e(c.id)}"`)}</div>`:'')
  +(x.lines.length?`<div class="table-wrap section" tabindex="0" role="region" aria-label="${e(t('History of access'))}"><table><thead><tr>${['What','Days','Last day'].map(h=>`<th scope="col">${e(t(h))}</th>`).join('')}</tr></thead><tbody>${x.lines.map(l=>`<tr${l.undone?' class="is-undone"':''}><td>${e(t(KIND[l.kind]))}${l.undone?` (${e(t('undone'))})`:''}${l.order_ref?`<br>${own(l.order_ref)}`:''}${changed(l.change)}<br><small>${e(day(l.at.slice(0,10)))} · ${l.by?own(l.by):e(t(l.kind==='package'?'Automatic':'Website'))}</small></td><td><bdi>${l.days==null?'—':l.days>0?'+'+l.days:l.days}</bdi></td><td>${ends(l)}</td></tr>`).join('')}</tbody></table></div>`:`<p class="muted section">${e(t('No changes yet.'))}</p>`)
  +`<p class="caption">${e(t('Nothing is erased here. Only you see this list.'))}</p>`
  +(x.orders.length?`<h3 class="section">${e(t('Orders of this client'))}</h3>${x.orders.map(o=>`<div class="list-row access-order"><div><strong>${own(o.ref)}</strong><p class="caption">${many(o.days)}${o.amount==null?'':' · '+money(o.amount,o.currency)} · ${e(day(o.paid_at.slice(0,10)))}${o.state==='queued'?' · '+e(t('Starts with the first password')):''}</p></div>${button('move','Move to another client',`data-id="${e(c.id)}" data-ref="${e(o.ref)}"`)}</div>`).join('')}`:'');
}
async function run(command,args,client){
 const answer=await C.accessRPC(command,args);
 U.close();U.toast(t('Access saved.'));
 // The client's record has a new date on the server: this browser's copy follows, so the next save does not collide.
 await C.refresh().catch(()=>{});at=0;await load();window.PandaClientPage?.again('history');
 return answer;
}
async function submit(f){
 const d=Object.fromEntries(new FormData(f)),{id,ref}=f.dataset,kind=f.dataset.form.slice(7);
 // Only with a choice on the screen: a plain order keeps the call of migration 050. The amount is sent when the coach typed one.
 const typed=f.querySelector('[data-access-credit]'),credit=typed&&!typed.disabled&&typed.value!==typed.dataset.known?Number(typed.value):null,way=d.how?{p_how:d.how,p_credit:d.how==='now'?credit:null}:{};
 if(kind==='order'){if(d.decision==='add'&&!d.client)throw Error(t('Choose a client'));return run('order',{p_order_ref:ref,p_decision:d.decision,p_client:d.decision==='add'?d.client:null,...(d.decision==='add'?way:{})});}
 if(kind==='refund')return run('refund',{p_id:Number(id),p_days:Number(d.days)});
 if(kind==='move'){if(!d.client)throw Error(t('Choose the other client.'));return run('move',{p_order_ref:ref,p_from:id,p_to:d.client,...way});}
 if(kind==='switch')return run('switch',{p_client:id,p_credit:credit,p_seen:Number(f.dataset.last)});
 const last=seen.get(id)?.last;if(last===undefined)throw Error(t('This changed in the meantime. Look again before you change it.'));
 if(kind==='days')return run('days',{p_client:id,p_days:Number(d.days),p_seen:last});
 if(kind==='date')return run('date',{p_client:id,p_date:d.date,p_seen:last});
}
document.addEventListener('click',async event=>{
 const el=event.target.closest?.('[data-access]');if(!el||!isCoach())return;
 const {access:a,id,ref}=el.dataset,c=clientOf(id);
 if(a==='order')return openOrder(ref);
 if(a==='refund')return openRefund(id);
 if(a==='days')return U.modal(t('Add days')+' · '+c.name,formOf('days',{id},`<div class="form-grid"><label class="field"><span>${e(t('How many days?'))}</span><input type="number" name="days" min="1" max="3660" step="1" inputmode="numeric" required></label></div>`,submitButton('Add days')));
 if(a==='date')return U.modal(t('Change the last day')+' · '+c.name,formOf('date',{id},`<div class="form-grid"><label class="field"><span>${e(t('New last day of access'))}</span><input type="date" name="date" min="2000-01-01" max="2100-12-31" value="${e(c.access_expires_on||'')}" required></label></div>`,submitButton('Save')));
 if(a==='move'){const o=seen.get(id)?.orders.find(x=>x.ref===ref);if(!o)return;U.modal(t('Move to another client')+' · '+ref,`<p>${e(t('The days this client has not used go, and the other client gets all days of the order.'))}</p>`+formOf('move',{id,ref,days:o.days,pack:o.package||''},`<div class="form-grid section">${chooser([],id)}</div>`,submitButton('Move the order')));return shown();}
 if(a==='switch'){el.disabled=true;try{await openSwitch(c);}finally{el.disabled=false;}return;}
 if(a==='undo'&&!confirm(t('Undo the last change? The last day goes back to what it was before.')))return;
 el.disabled=true;
 try{if(a==='undo')await run('undo',{p_client:id,p_id:seen.get(id).undo});else if(a==='keep')await run('refund',{p_id:Number(id),p_days:0});}
 catch(err){U.toast(err.message,'error');}finally{el.disabled=false;}
});
for(const [k,v] of Object.entries(AR))if(!Object.hasOwn(window.PandaI18n.dictionary,k))window.PandaI18n.dictionary[k]=v;
return {AR,card,history,submit,load};
})();
