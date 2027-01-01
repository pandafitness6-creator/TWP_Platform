// Takes every picture of the handbook again, from new demo people and an empty local website. About 15 minutes.
//   node docs/handbook/scripts/run.mjs all.mjs
// The order matters: the later flows need the orders and people of the earlier ones. The website keeps running afterwards
// (the line "Website on ..." in .work/site.log has its process number).
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {main} from '../../../scripts/demo/guard.mjs';
import {SHOTS} from './lib.mjs';
const here=path.dirname(fileURLToPath(import.meta.url)),work=path.join(here,'../.work'),bad=[];
const run=(file,...args)=>new Promise(done=>{const t=Date.now(),p=spawn(process.execPath,[path.join(here,file),...args],{stdio:['ignore','pipe','pipe']});let out='';const add=d=>out+=d;p.stdout.on('data',add);p.stderr.on('data',add);p.on('exit',c=>{fs.appendFileSync(path.join(work,'all.log'),`\n=== ${file} ${args.join(' ')} (${Math.round((Date.now()-t)/1000)} s, exit ${c})\n${out}`);console.log(`${c?'FAILED':'done  '} ${file} ${args.join(' ')} ${Math.round((Date.now()-t)/1000)} s`);if(c)bad.push(file+' '+args.join(' '));done(c);});});
main(async()=>{
 fs.mkdirSync(work,{recursive:true});fs.writeFileSync(path.join(work,'all.log'),'');fs.rmSync(SHOTS,{recursive:true,force:true});
 const log=fs.openSync(path.join(work,'site.log'),'w');spawn(process.execPath,[path.join(here,'site.mjs'),'--fresh'],{stdio:['ignore',log,log],detached:true}).unref();
 // Seeding clears its own people first, so after a dropped connection it can simply run again.
 if(await run('seed.mjs')&&await run('seed.mjs'))return;
 for(let i=0;i<60&&!/Website on/.test(fs.readFileSync(path.join(work,'site.log'),'utf8'));i++)await new Promise(r=>setTimeout(r,1000));
 if(await run('site-fill.mjs'))return;
 await run('scenes/website.mjs','^w-menu$');
 for(const s of ['a-','b-','c-'])await run('scenes/flow1.mjs','^'+s);
 await run('scenes/flow2.mjs');
 await run('scenes/plans.mjs');
 for(const s of ['g-ending|f-renew','f-up|f-down|f-hand','f-wait|f-refund','g-start|g-begun','h-'])await run('scenes/flow3.mjs','^('+s+')');
 // The website's own pages do not touch the coach's account, so they can run next to the portal's pages.
 await Promise.all([(async()=>{await run('scenes/coach.mjs');await run('scenes/coach2.mjs');})(),(async()=>{await run('scenes/website.mjs','^w-(?!menu|reset|daily)');await run('scenes/website.mjs','^w-(reset|daily)$');})()]);
 await run('scenes/client.mjs');
 console.log(bad.length?'Look at .work/all.log for: '+bad.join('; '):'Every picture was taken.');
});
