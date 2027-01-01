// Part 2 a to c: a client buys on the website, the coach adds a client by hand, the first week.
import {main} from '../../../../scripts/demo/guard.mjs';
import {runScenes,sleep} from '../stage.mjs';
import {buy} from '../buy.mjs';
import {mail,links,shootMail} from '../mailbox.mjs';
import {get,put,username} from '../state.mjs';
import {answer} from '../intake.mjs';
import {openAdmin,visit} from '../websign.mjs';
import {URL_} from '../site.mjs';
export const YUSUF={name:'Yusuf Rahman',email:'yusuf.rahman@example.com',phone:'+971 50 000 0002'},PASS='Demo-start-2027!';
export const portal=stage=>stage.t.portal;
export async function client(v,name){await v.go('clients');await v.tap(await v.has('a::Open · '+name)?'a::Open · '+name:'a::'+name,900);await v.top();}
export async function part(v,title){const q='summary::'+title;if(!(await v.eval(`__hb.find(${JSON.stringify(q)}).closest('details').open`)))await v.tap(q,500);await v.at(q,.02);}
// On a new device the portal asks for the language and the photographs first.
export async function firstScreen(v,name){await v.see('::Continue to');if(name)await v.shot(name,['::=English','::Continue to']);await v.tap('::Continue to',900);}
const scenes=[
{name:'a-buy',alone:true,async run(open,stage){
 const web=await open({url:URL_+'/coaching',size:'phone'});
 const {v,ref}=await buy(stage,'starter-1-month',YUSUF,{shot:async(n,v)=>{
  if(n==='package')await v.shot('a-package',['button::Buy now'],{at:'button::Buy now',where:.6});
  if(n==='checkout'){await v.shot('a-details',[{q:['input[name=name]','input[name=phone]'],n:2}],{at:'input[name=name]',where:.25});await v.shot('a-agree',[{q:'#accept-terms',n:3,pad:8}],{at:'#accept-terms',where:.45});await v.shot('a-place',[{q:'button::Place order',n:4}],{at:'button::Place order',where:.7});}
  if(n==='stripe'){await v.eval('scrollTo(0,0)');await v.shot('a-stripe',[]);}
  if(n==='done')await v.shot('a-thanks',[]);
 }});await v.close();put({yusufOrder:ref});}},
{name:'a-mail',alone:true,async run(open,stage){
 const to=YUSUF.email;await shootMail(stage,await mail(to,'receipt'),'a-mail-receipt');await shootMail(stage,await mail('coach@','New sale'),'a-mail-sale');
 const m=await mail(to,'Set up');const l=links(m).find(x=>/setup/.test(x));put({yusufSetup:l});
 await shootMail(stage,m,'a-mail-setup',[{q:'a::Set',n:6}],{at:'a::Set',where:.6});
 const v=await open({url:l,size:'phone'});await v.settle(900);await firstScreen(v,'a-language');
 await v.see('input[name=password]');await v.fill('input[name=password]',PASS);await v.fill('input[name=confirm]',PASS);
 await v.shot('a-password',[{q:['input[name=password]','input[name=confirm]'],n:7},{q:'main button[type=submit]',n:8}],{at:'input[name=password]',where:.4});
 await v.tap('main button[type=submit]',2500);await v.wait("document.querySelector('[data-intake]')",30000);await v.top();await v.shot('a-inside',[],{toast:true});
 put({yusuf:await username(stage.api,to)});}},
{name:'a-coach',alone:true,async run(open){
 const c=await open({user:'panda-coach',route:'coach'});await c.shot('a-coach-new',['a::Open · Yusuf'],{at:'a::Open · Yusuf',where:.5});
 await c.go('clients');await c.shot('a-coach-client',['a::Open · Yusuf'],{at:'a::Open · Yusuf',where:.5});}},
{name:'b-add',alone:true,async run(open,stage){
 const c=await open({user:'panda-coach',route:'clients'});await c.shot('b-clients',['::Add client']);
 await c.tap('::Add client');await c.fill('input[name=name]','Daniel Reed');await c.fill('input[name=login_username]','daniel.reed');await c.choose('package_id','Pro');await c.tap('[data-action=access-months][data-months="3"]');
 await c.top();await c.shot('b-form1',[{q:'input[name=name]',n:2},{q:'input[name=login_username]',n:3},{q:'button[data-select-key^="package_id|"]',n:4}]);
 await c.fill('input[name=email]','daniel.reed@example.com');await c.fill('input[name=phone]','+971 50 000 0004');
 await c.shot('b-form2',[{q:['[data-action=access-months][data-months="1"]','[data-action=access-months][data-months="6"]','[data-action=access-clear]'],n:5},{q:'input[name=email]',n:6}],{at:'input[name=access_expires_on]',where:.12});
 await c.shot('b-form3',[{q:'dialog button[type=submit]',n:7}],{at:'dialog button[type=submit]',where:.8});
 await c.tap('dialog button[type=submit]',2500);await c.see('input[name=issued_password]',30000);const pass=await c.eval("document.querySelector('[name=issued_password]').value"),user=await c.eval("document.querySelector('[name=issued_username]').value");put({daniel:user,danielStart:pass});
 await c.top();await c.shot('b-details',[{q:'::Copy access details',n:8}],{blur:['input[name=issued_password]']});await c.tap('dialog [data-auth-action=close]');
 const v=await open({url:portal(stage)+'/',size:'phone'});await firstScreen(v);await v.see('input[name=username]');await v.fill('input[name=username]',user);await v.fill('input[name=password]',pass);
 await v.shot('b-signin',[{q:['input[name=username]','input[name=password]'],n:9},{q:'main button[type=submit]',n:10}],{at:'input[name=username]',where:.3});
 await v.tap('main button[type=submit]',2500);await v.see('input[name=current_password]',30000);await v.fill('input[name=current_password]',pass);await v.fill('input[name=password]',PASS);await v.fill('input[name=confirm]',PASS);
 await v.shot('b-own-password',[{q:['input[name=current_password]','input[name=confirm]'],n:11},{q:'main button[type=submit]',n:12}],{at:'input[name=current_password]',where:.22});
 await v.tap('main button[type=submit]',3000);await v.wait("document.querySelector('[data-intake]')",30000);await v.top();await v.shot('b-inside');}},
{name:'c-intake',alone:true,async run(open){
 const v=await open({user:get('yusuf'),route:'intake'});await v.see('[data-intake]');
 for(let i=0;i<6;i++){await v.tap(`[data-action=intake-step][data-step="${i}"]`,600);
  if(i===3){for(const m of ['Back','Shoulders'])await v.eval(`(()=>{const e=[...document.querySelectorAll('[name=focus_muscles]')].find(x=>x.value==='${m}');if(!e.checked)e.click()})()`);}
  if(i===4)await v.choose('days_per_week','4').catch(()=>{});
  if(i===0)await v.shot('c-goal',['input[name=goal_weight]'],{at:'input[name=goal_weight]',where:.5});
  // One health answer, so that the coach has something to read before the first plan.
  if(i===1)await v.fill('input[name="condition.back_pain"]',true);
  await answer(v);await v.top();await v.shot('c-intake'+(i+1),i===0?['::Save and continue']:[],i===0?{at:'::Save and continue',where:.7}:{at:'[data-intake] h2, [data-intake] h3',where:.05});
  await v.tap(i<5?'::Save and continue':'[data-action=intake-save]',2200);}
 await v.tap('[data-action=intake-step][data-step="5"]',600);await v.shot('c-submit',[{q:'input[name=consent]',n:2,pad:8},{q:'[data-action=intake-submit]',n:3}],{at:'[data-action=intake-submit]',where:.72});
 await v.tap('[data-action=intake-submit]',3500);await v.top();await v.shot('c-submitted',[],{toast:true});await v.go('dashboard');await v.top();await v.shot('c-wait');console.log((await v.outline()).slice(0,900));}},
];
export default scenes;
if(process.argv[1].endsWith('flow1.mjs'))main(()=>runScenes(scenes));
