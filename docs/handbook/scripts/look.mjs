// Looks at portal pages while writing: prints what is on them and saves a tall picture in .work (not in the repo).
//   node docs/handbook/scripts/run.mjs look.mjs <user, admin or site> <phone|laptop|web> "<route>[ > tap | tap]" ...
import fs from 'node:fs';
import path from 'node:path';
import {main} from '../../../scripts/demo/guard.mjs';
import {Stage} from './stage.mjs';
import {BOOK} from './lib.mjs';
import {openAdmin} from './websign.mjs';
import {URL_} from './site.mjs';
main(async()=>{
 const [user,size,...jobs]=process.argv.slice(2),s=await Stage.start(),out=path.join(BOOK,'.work/look');fs.mkdirSync(out,{recursive:true});
 const texts=jobs.map(()=>''),queue=jobs.map((j,i)=>[j,i]);
 try{await Promise.all(Array.from({length:Math.min(6,jobs.length)},async()=>{while(queue.length){const [job,i]=queue.shift(),[route,...taps]=job.split(' > ');let v;
  try{v=user==='admin'?await openAdmin(s,route==='-'?'':route,{size}):user==='site'?await s.open({url:URL_+'/'+(route==='-'?'':route),size}):await s.open({user:user==='-'?null:user,size,route:route==='-'?'':route});for(const t of taps)await v.tap(t);
   const o=await v.outline();const h=await v.eval('Math.min(5200,Math.max(document.documentElement.scrollHeight,innerHeight))');
   const name=(user+'-'+size+'-'+job).replace(/[^\w]+/g,'-').slice(0,80);
   if(!(await v.eval("!!document.querySelector('dialog[open]')")))await v.page.send('Emulation.setDeviceMetricsOverride',{width:v.dev.width,height:h,deviceScaleFactor:1,mobile:v.dev.mobile});await v.settle(500);
   const {data}=await v.page.send('Page.captureScreenshot',{format:'jpeg',quality:70});fs.writeFileSync(path.join(out,name+'.jpg'),Buffer.from(data,'base64'));
   texts[i]=`\n##### ${job}  (${name}.jpg, height ${h})\n${o}\n${v.errors.length?'ERRORS '+v.errors.join('|'):''}`;
  }catch(e){texts[i]=`\n##### ${job}\nFAILED ${e.message}`;}
  await v?.close();}}));}finally{await s.stop();}
 console.log(texts.join('\n'));
});
