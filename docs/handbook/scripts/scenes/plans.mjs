// Parts 2 and 3: plans from the client's page. Daniel (added by hand) gets a plan of his own before he has answered the
// intake; then copies, shared plans, filters, and what happens when the page closes or two devices are used.
import {main} from '../../../../scripts/demo/guard.mjs';
import {runScenes,sleep} from '../stage.mjs';
import {get} from '../state.mjs';
import {answer} from '../intake.mjs';
import {client,part} from './flow1.mjs';
const C='panda-coach',at=(q,where=.35)=>({at:q,where}),kind=(k,a)=>`[data-plan-kind=${k}] [data-action=${a}]`,bar=a=>`.editor-save [data-action=${a}]`;
const coach=(name,run,opt={})=>({name,...opt,async run(open,stage){const c=await open({user:C,route:'coach'});await run(c,open,stage);}});
const day1=c=>c.eval("(()=>{const d=document.querySelector('#main [data-path^=\"sessions.0.\"]')?.closest('details');if(d&&!d.open)d.querySelector('summary').click();})()");
const pick=async(c,word)=>{await day1(c);await c.tap('[data-action=pick-exercise][data-index="0"]',700);await c.fill('input[data-picker-search]',word);await c.settle(400);await c.tap('dialog [data-action=picker-add]',900);if(await c.has('dialog [data-action=close]'))await c.tap('dialog [data-action=close]');};
const scenes=[
coach('q-own',async(c,open)=>{await client(c,'Daniel');await c.shot('q-needs',[{q:'.client-reasons [data-action=plan-choose]',n:1}]);await part(c,'Plans');await c.shot('q-three',[{q:kind('training','plan-choose'),n:1},{q:kind('training','plan-copy-choose'),n:2},{q:kind('training','plan-own-new'),n:3}],at('[data-plan-kind=training]',.15));
 await c.tap(kind('training','plan-own-new'),1500);await c.fill('input[name=name]','Strength at home');await pick(c,'squat');await pick(c,'press');
 await c.shot('q-save',[{q:bar('editor-draft'),n:3},{q:bar('editor-assign'),n:4}],at(bar('editor-assign'),.8));await c.tap(bar('editor-draft'),3000);await part(c,'Plans');await c.shot('q-draft',[{q:'[data-plan-draft] [data-action=plan-edit]',n:5}],at('[data-plan-kind=training]',.15));
 await c.tap('[data-plan-draft] [data-action=plan-edit]',1500);await c.tap(bar('editor-assign'),3000);await c.top();await c.shot('q-assigned',[],{toast:true});
 const v=await open({user:get('daniel'),route:'dashboard'});await v.see('[data-intake-reminder]');await v.top();await v.shot('q-reminder',[{q:'[data-intake-reminder]',n:1}]);
 // Now the answers arrive, after the plan.
 await v.go('intake');await v.see('[data-intake]');for(let i=0;i<6;i++){await v.tap(`[data-action=intake-step][data-step="${i}"]`,500);if(i===1)await v.fill('input[name="condition.knee_pain"]',true);if(i===4)await v.choose('days_per_week','4').catch(()=>{});await answer(v);await v.tap(i<5?'::Save and continue':'[data-action=intake-save]',1800);}
 await v.tap('[data-action=intake-step][data-step="5"]',500);await v.tap('[data-action=intake-submit]',3500);
 await c.eval('PandaCloud.refresh()');await c.go('coach');const b='[data-action=client-activate]::Daniel';await c.see(b);await c.shot('q-check',[{q:b,n:1}],at(b,.55));await c.tap(b,1500);await c.shot('q-confirm',[{q:'dialog input[name=read]',n:2,pad:8},{q:'dialog button[type=submit]',n:3}],{});await c.tap('dialog input[name=read]',300);await c.tap('dialog button[type=submit]',2500);console.log(await c.eval("document.querySelector('#toast').innerText"));},{alone:true}),
// A client whose answers are in, so the summary has something to show. Nothing is saved.
coach('q-editor',async c=>{await client(c,'Sophie');await part(c,'Plans');await c.tap(kind('training','plan-own-new'),1500);await c.fill('input[name=name]','Strength at home');await c.top();await c.shot('q-editor',[{q:'[data-plan-client]',n:1},{q:'input[name=name]',n:2}],at('input[name=name]',.55));}),
coach('q-copy',async c=>{await client(c,'Omar');await part(c,'Plans');await c.tap(kind('nutrition','plan-copy-choose'),900);await c.shot('q-copy',[{q:'dialog [data-action=plan-take]',n:1}],at('dialog [data-plan-option]',.45));
 await c.eval("document.querySelector('dialog .plan-others').open=true");const o='dialog .plan-others [data-action=plan-take]';await c.shot('q-others',[{q:o,n:1}],at('dialog .plan-others',.15));await c.tap(o,1500);await c.top();await c.shot('q-clean',[{q:'[data-clean-copy]',n:2}],at('[data-plan-client]',.12));await c.tap('[data-action=editor-cancel]',900);
 await client(c,'Layla');await part(c,'Plans');await c.tap(kind('training','plan-edit'),1500);await c.top();await c.tap('[data-plan-client] summary',500);await c.shot('q-brief',[],at('[data-plan-client]',.05));await c.tap('[data-action=editor-cancel]',900);}),
coach('q-shared',async c=>{await c.go('plans');await c.shot('q-filters',[{q:'input[data-plan-search]',n:1},{q:['[data-plan-show=""]','[data-plan-show=drafts]'],n:2}],{});await c.fill('input[data-plan-search]','layla');await c.settle(400);await c.shot('q-found',[{q:'.plan-whose',n:3}],at('.plan-whose',.55));
 await c.fill('input[data-plan-search]','liam');await c.settle(400);await c.shot('q-mark',[{q:'[data-action=plan-link]',n:1}],at('[data-action=plan-link]',.5));await c.fill('input[data-plan-search]','nikau');await c.settle(400);await c.tap('[data-action=plan-delete]',700);await c.shot('q-delete',[{q:'dialog .btn.danger',n:1}]);await c.tap('dialog [data-action=close]',400);
 await c.fill('input[data-plan-search]','');await c.settle(300);await c.tap('[data-action=plan-edit][data-id=plan_strength]',1500);await c.shot('q-users',[{q:'[data-action=plan-copy-for]',n:1}],at('[data-plan-users]',.15));await c.tap('[data-action=editor-cancel]',900);
 await c.go('all-plans');await c.tap('[data-standard-plans] summary',400);await c.shot('q-standard',[{q:'[data-standard-plans] summary',n:1}],at('[data-standard-plans]',.3));}),
coach('q-kept',async(c,open)=>{
 const edit=async v=>{await client(v,'Layla');await part(v,'Plans');await v.tap(kind('training','plan-edit'),1500);await v.see('input[name=weeks]');};
 // The page closes while something is typed.
 await edit(c);await c.fill('input[name=weeks]','10');await sleep(1500);await c.reload();await c.go('all-plans');await c.see('[data-plan-kept]');await c.top();await c.shot('q-kept',[{q:'[data-action=kept-open]',n:1},{q:'[data-action=kept-drop]',n:2}]);await c.tap('[data-action=kept-drop]',900);
 // Another device saves the same plan first.
 await edit(c);await c.fill('input[name=weeks]','10');const d=await open({user:C,route:'coach'});await edit(d);await d.fill('input[name=weeks]','14');await d.tap('::=Save plan',3000);
 await c.tap('::=Save plan',3000);await c.see('[data-plan-conflict]');await c.shot('q-conflict',[{q:'[data-action=editor-split]',n:1},{q:'[data-action=editor-newer]',n:2}],at('[data-plan-conflict]',.2));await c.tap('[data-action=editor-newer]',1200);console.log('weeks now',await c.eval("document.querySelector('input[name=weeks]').value"));},{alone:true}),
];
export default scenes;
if(process.argv[1].endsWith('plans.mjs'))main(()=>runScenes(scenes));
