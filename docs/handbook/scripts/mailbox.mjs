// The emails that the local website sent, from the mail catcher, and pictures of them.
import fs from 'node:fs';
import path from 'node:path';
import {MAILS,URL_} from './site.mjs';
import {sleep} from './stage.mjs';
export const mails=()=>fs.existsSync(MAILS)?fs.readdirSync(MAILS).sort().map(f=>JSON.parse(fs.readFileSync(path.join(MAILS,f),'utf8'))):[];
// The newest email to this address whose subject contains the text; waits for it.
export async function mail(to,subject,{since=0,ms=60000}={}){const end=Date.now()+ms;for(;;){const m=mails().filter(m=>m.to.toLowerCase().includes(to.toLowerCase())&&m.subject.toLowerCase().includes(subject.toLowerCase())&&Date.parse(m.at)>=since).at(-1);if(m)return m;if(Date.now()>end)throw Error(`No email "${subject}" to ${to}. There are: ${mails().filter(m=>m.to.includes(to)).map(m=>m.subject).join(' | ')}`);await sleep(1000);}}
export const links=m=>[...m.html.matchAll(/href="([^"]+)"/g)].map(x=>x[1].replaceAll('&amp;','&'));
export async function shootMail(stage,m,name,marks=[],opt={}){
 const v=await stage.open({url:URL_+'/robots.txt',size:'phone',height:opt.height});
 // Writing the email empties the page, so the style of the red rings is put back.
 await v.eval(`(()=>{const css=document.getElementById('hb-style').textContent;document.open();document.write(${JSON.stringify(m.html)});document.close();const s=document.createElement('style');s.id='hb-style';s.textContent=css;document.head.append(s);})()`);
 await v.eval(`(${reInit})(${JSON.stringify({from:'Train With Panda',subject:m.subject})})`);await v.settle(500);
 await v.shot(name,marks,opt);await v.close();
}
// A plain head as a mail app shows it, and long addresses (they hold private links) taken out of view.
function reInit(h){const d=document.createElement('div');d.style.cssText='background:#fff;color:#111;font:14px/1.4 Arial;padding:12px 16px;border-bottom:1px solid #ccc';d.innerHTML='<b>'+h.from+'</b><br>'+h.subject;document.body.prepend(d);document.body.style.margin=0;for(const e of document.querySelectorAll('a,p,td,span'))if(!e.children.length&&/https?:\/\/\S{40,}/.test(e.textContent))e.textContent='(your private link)';}
