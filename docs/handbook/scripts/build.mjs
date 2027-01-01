// Makes the two PDFs, the Coach Handbook and the Quick Start, from content/*.md and shots/*.jpg.
//   node docs/handbook/scripts/build.mjs --pages    the PDFs, and every page as a picture in .work/pages to look at
// It stops with a list when a picture is missing or not used, a link goes nowhere, a page is too full or has too many
// words, a PDF is too big, or a line of content/coverage.txt has no section. README.md explains how the text is written.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {openPage} from '../../../scripts/demo/cdp.mjs';
import {launchChrome} from './chrome.mjs';
const here=path.dirname(fileURLToPath(import.meta.url)),BOOK=path.resolve(here,'..'),ROOT=path.resolve(BOOK,'../..'),WORK=path.join(BOOK,'.work'),SHOTS=path.join(BOOK,'shots');
const OUT=process.env.HANDBOOK_OUT||path.join(os.homedir(),'Desktop/TWP-Guides'),MAX_MB=20,MAX_WORDS=230,EDITION=fs.readFileSync(path.join(BOOK,'content/edition.txt'),'utf8').trim();
const draft=process.argv.includes('--draft'),problems=[],used=new Set(),ids=new Map(),wanted=[];
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const inline=s=>esc(s).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>').replace(/`(.+?)`/g,'<span class="mono">$1</span>').replace(/\[([^\]]+)\]\(#([a-z0-9-]+)\)/g,(_,t,id)=>{wanted.push(id);return `<a href="#${id}">${t}<span class="ref" data-ref="${id}"> (page 000)</span></a>`;}).replace(/@portal/g,'<span class="badge">Changes the portal</span>');
const sizes=new Map();for(const f of fs.existsSync(SHOTS)?fs.readdirSync(SHOTS):[]){const m=await sharp(path.join(SHOTS,f)).metadata();sizes.set(f.replace(/\.jpg$/,''),m);}
const kind=n=>{const m=sizes.get(n);if(!m)return 'phone';const r=m.width/m.height;return r<.95?'phone':r<1.4?'web':'laptop';};
function figures(line){
 const list=line.split(';').map(s=>s.trim()).filter(Boolean).map(s=>{const [n,...c]=s.split('|').map(x=>x.trim());return {n,c:c.join('|')};});
 for(const {n} of list){used.add(n);if(!sizes.has(n)&&!draft)problems.push('No picture: '+n);}
 const html=list.map(({n,c})=>{const m=sizes.get(n)||{width:780,height:1320};return `<figure class="${kind(n)}"><img src="${pathToFileURL(path.join(SMALL,n+'.jpg'))}" width="${m.width}" height="${m.height}" alt="${esc(c)}">${c?`<figcaption>${inline(c)}</figcaption>`:''}</figure>`;}).join('');
 return {html,kinds:list.map(x=>kind(x.n))};
}
// Smaller copies for the PDF: about 270 dots per inch at the size they are shown, so the text in them stays sharp.
const SMALL=path.join(WORK,'small');fs.mkdirSync(SMALL,{recursive:true});
await Promise.all([...sizes].map(async([n,m])=>{const from=path.join(SHOTS,n+'.jpg'),to=path.join(SMALL,n+'.jpg');if(fs.existsSync(to)&&fs.statSync(to).mtimeMs>fs.statSync(from).mtimeMs)return;await sharp(from).resize({width:Math.round(m.width*.74)}).jpeg({quality:70,mozjpeg:true}).toFile(to);}));
// One block of text: lines that belong together on a page. A last line that starts with "::" holds its pictures.
function block(lines){
 const shots=lines.filter(l=>l.startsWith('::')).map(l=>figures(l.slice(2))),text=lines.filter(l=>!l.startsWith('::'));let out='',list=null;
 const end=()=>{if(list){out+=`</${list}>`;list=null;}},open=t=>{if(list!==t){end();out+=t==='ul'?'<ul>':'<ol class="steps">';list=t;}};
 for(let i=0;i<text.length;i++){const l=text[i];let m;
  if((m=l.match(/^(\d+)\. (.*)/))){open('ol');out+=`<li><span class="no">${m[1]}</span><div>${inline(m[2])}</div></li>`;}
  else if((m=l.match(/^- (.*)/))){open('ul');out+=`<li>${inline(m[1])}</li>`;}
  else if((m=l.match(/^! (.*)/))){end();out+=`<p class="note warn"><b>Take care.</b> ${inline(m[1])}</p>`;}
  else if((m=l.match(/^i (.*)/))){end();out+=`<p class="note tip"><b>Good to know.</b> ${inline(m[1])}</p>`;}
  else if((m=l.match(/^> (.*)/))){end();out+=`<p class="where"><b>Where:</b> ${inline(m[1])}</p>`;}
  else if(l.startsWith('|')){end();const rows=[];while(text[i]?.startsWith('|'))rows.push(text[i++]);i--;const cell=r=>r.replace(/^\||\|$/g,'').split('|').map(c=>c.trim());const head=cell(rows[0]),body=rows.slice(1).filter(r=>!/^\|[\s:|-]+\|$/.test(r));out+=`<table class="c${head.length}"><thead><tr>${head.map(c=>`<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map(r=>`<tr>${cell(r).map(c=>`<td>${inline(c).replace(/ \/\/ /g,'<br>')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;}
  else{end();out+=`<p>${inline(l)}</p>`;}}
 end();
 if(!shots.length)return `<div class="blk${/^<table/.test(out)&&!/<\/table>./.test(out)?' tbl':''}">${out}</div>`;
 const kinds=shots.flatMap(s=>s.kinds),side=out&&shots.length===1&&(kinds.every(k=>k==='phone')&&kinds.length<=2||kinds.length===1&&kinds[0]==='web');
 return `<div class="blk grp ${side?'side n'+kinds.length:'stack'}"><div class="txt">${out}</div>${shots.map(s=>`<div class="figs k${s.kinds.length} ${s.kinds.every(k=>k==='phone')?'phones':''}">${s.html}</div>`).join('')}</div>`;
}
let flow='',toc=[],part=0,sec=0,partTitle='';
for(const f of fs.readdirSync(path.join(BOOK,'content')).filter(f=>/^\d.*\.md$/.test(f)).sort()){
 const src=fs.readFileSync(path.join(BOOK,'content',f),'utf8').replace(/\r/g,'').replace(/<!--[\s\S]*?-->/g,'');
 for(const chunk of src.split(/\n\s*\n/)){const lines=chunk.split('\n').map(l=>l.trimEnd()).filter(Boolean);if(!lines.length)continue;let m;
  if((m=lines[0].match(/^# (.+?) \{#([a-z0-9-]+)\}$/))){part++;sec=0;partTitle=m[1];ids.set(m[2],{no:'Part '+part,title:m[1]});toc.push({part,title:m[1],id:m[2],secs:[]});flow+=`<div class="part" id="${m[2]}" data-part="Part ${part}: ${esc(m[1])}"><span>Part ${part}</span><h1>${inline(m[1])}</h1>${lines.slice(1).map(l=>`<p>${inline(l)}</p>`).join('')}</div>`;continue;}
  if((m=lines[0].match(/^## (.+?) \{#([a-z0-9-]+)\}( @portal)?$/))){sec++;const no=part===2?'2'+' abcdefghijkl'[sec]:part+'.'+sec;if(ids.has(m[2]))problems.push('Twice: #'+m[2]);ids.set(m[2],{no,title:m[1]});toc.at(-1).secs.push({no,title:m[1],id:m[2]});flow+=`<h2 class="keep" id="${m[2]}"><span>${no}</span>${inline(m[1])}${m[3]?'<span class="badge">Changes the portal</span>':''}</h2>`;if(lines.length>1)flow+=block(lines.slice(1)).replace('class="blk','class="blk'+(lines.slice(1).some(l=>l.startsWith('::'))?'':' keep'));continue;}
  if((m=lines[0].match(/^### (.+)$/))){flow+=`<h3 class="keep">${inline(m[1])}</h3>`;if(lines.length>1)flow+=block(lines.slice(1));continue;}
  if(lines[0]==='==='){flow+='<div class="brk"></div>';continue;}
  if(lines[0].startsWith('<')){flow+=`<div class="blk raw">${lines.join('\n')}</div>`;continue;}
  flow+=block(lines);}
}
for(const id of wanted)if(!ids.has(id))problems.push('A link goes nowhere: #'+id);
const cover=[];for(const l of fs.readFileSync(path.join(BOOK,'content/coverage.txt'),'utf8').replace(/\r/g,'').split('\n')){if(!l.trim()||l.startsWith('//'))continue;if(l.startsWith('#')){cover.push({head:l.replace(/^#+ /,'')});continue;}const [what,id]=l.split('=>').map(s=>s.trim());if(!id||!ids.has(id))(draft?console.log.bind(0,'  not written yet:'):x=>problems.push('Not covered: '+x))(what+' => '+id);cover.push({what,id});}
// The Quick Start: four pages, one for each ## of quick-start.md.
const quick=fs.readFileSync(path.join(BOOK,'content/quick-start.md'),'utf8').replace(/\r/g,'').split(/^(?=## )/m).filter(s=>s.startsWith('## ')).map((s,i)=>{const [head,...rest]=s.split('\n'),body=rest.join('\n').split(/\n\s*\n/).map(c=>c.split('\n').map(l=>l.trimEnd()).filter(Boolean)).filter(c=>c.length);return (i?'<div class="brk"></div>':'')+`<div class="qh"><span>${i+1}</span><div><p>Train With Panda · Quick Start</p><h1>${inline(head.slice(3))}</h1></div></div>`+body.map(block).join('');}).join('');
for(const n of sizes.keys())if(!used.has(n)&&!draft)problems.push('Not used: '+n);
const font=f=>`url(data:font/woff;base64,${fs.readFileSync(path.join(ROOT,'src/fonts',f)).toString('base64')}) format("woff")`;
const mark=pathToFileURL(path.join(ROOT,'src/media/panda-embedded-asset-671.svg'));
const page=(title,body)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Train With Panda - ${title}</title><style>
@font-face{font-family:Disp;src:${font('panda-display.woff')}}@font-face{font-family:Sans;src:${font('panda-sans.woff')};font-weight:100 900}
${fs.readFileSync(path.join(BOOK,'content/style.css'),'utf8')}</style></head><body>${body}</body></html>`;
const html=page('Coach Handbook',`<section class="sheet cover"><img src="${mark}" alt="Panda"><div class="ct"><p>Train With Panda</p><h1>Coach<br>Handbook</h1><i></i><p class="sub">Everything you do on the website and in the coaching portal, step by step.</p></div><p class="ed">${esc(EDITION)}</p></section>
<div id="toc"></div><div id="flow">${flow}</div>`);
const quickHtml=page('Quick Start',`<div id="flow">${quick}</div>`);
const BOOKS=[{name:'Train-With-Panda-Coach-Handbook.pdf',file:'handbook.html',html,toc,pics:'p'},{name:'Train-With-Panda-Quick-Start.pdf',file:'quick-start.html',html:quickHtml,toc:null,pages:4,pics:'q'}];

// Runs in the page: puts the blocks on A4 sheets, one after the other.
function paginate(toc,parts){
 const flow=document.querySelector('#flow'),tocBox=document.querySelector('#toc'),bad=[];let sheet,body,running=toc?'':'Quick Start. Everything else is in the Coach Handbook',n=1;const where=new Map();
 const fresh=(before,cls='')=>{sheet=document.createElement('section');sheet.className='sheet '+cls;sheet.innerHTML='<div class="body"></div><footer><span></span><span class="pn"></span></footer>';before?before.before(sheet):document.body.append(sheet);body=sheet.firstChild;return sheet;};
 const over=()=>body.scrollHeight>body.clientHeight+1;
 const seal=()=>{sheet.querySelector('footer span').textContent=running;};
 for(const h of flow.querySelectorAll('h2,h3'))for(let x=h.nextElementSibling,k=0;k<3&&x?.classList.contains('blk')&&!x.querySelector('img,table,.note,.steps,ul')&&!x.classList.contains('raw')&&x.innerText.length<330;k++,x=x.nextElementSibling)x.classList.add('keep');
 const queue=[...flow.children];flow.remove();let first=true;
 if(!toc){fresh();seal();}
 while(queue.length){const b=queue.shift();
  if(b.classList.contains('part')){if(sheet)seal();running=b.dataset.part;fresh();body.append(b);seal();first=true;continue;}
  if(b.classList.contains('brk')){seal();fresh();seal();first=true;continue;}
  body.append(b);
  if(!over())continue;
  b.remove();
  if(b.classList.contains('tbl')&&(body.append(b),b.offsetHeight>body.clientHeight*.45||(b.remove(),false))){b.remove();const t=b.querySelector('table'),rows=[...t.tBodies[0].rows];const part=b.cloneNode(true),pr=part.querySelector('tbody');pr.innerHTML='';body.append(part);let i=0;for(;i<rows.length;i++){pr.append(rows[i]);if(over()){rows[i].remove();break;}}
   while(rows.length-i<3&&i>2){rows[--i].remove();}
   if(i>=2&&rows.length-i>=1){const rest=b.cloneNode(true);rest.querySelector('tbody').replaceChildren(...rows.slice(i));queue.unshift(rest);seal();fresh();seal();continue;}
   part.remove();t.tBodies[0].replaceChildren(...rows);}
  const carry=[];while(body.lastElementChild?.classList.contains('keep')&&body.children.length>1){carry.unshift(body.lastElementChild);body.lastElementChild.remove();}
  if(!body.children.length&&!carry.length){body.append(b);bad.push('Too tall for a page: '+b.innerText.slice(0,80));continue;}
  seal();fresh();seal();body.append(...carry,b);if(over())bad.push('Too tall for a page: '+(carry[0]||b).innerText.slice(0,80));}
 seal();
 // Contents, in front of part 1.
 if(toc){const firstSheet=document.querySelectorAll('.sheet')[1];running='Contents';fresh(firstSheet,'toc');body.innerHTML='<h1 class="toch">Contents</h1>';
 const cols=()=>{const c=document.createElement('div');c.className='cols';body.append(c);return c;};
 let made=[];const line=(html,cls)=>{const d=document.createElement('div');d.className=cls;d.innerHTML=html;return d;};
 for(const p of toc){const items=[line(`<a href="#${p.id}"><b>Part ${p.part}</b> ${p.title}<i></i><em data-to="${p.id}"></em></a>`,'tp')];for(const s of p.secs)items.push(line(`<a href="#${s.id}"><b>${s.no}</b> ${s.title}<i></i><em data-to="${s.id}"></em></a>`,'ts'));
  for(const [k,it] of items.entries()){body.append(it);if(over()){const keep=[];it.remove();if(k===1){keep.push(items[0]);items[0].remove();}seal();fresh(firstSheet,'toc');body.append(...keep,it);}}}
 seal();tocBox.remove();}
 document.querySelectorAll('.sheet').forEach((s,i)=>{const p=s.querySelector('.pn');if(p)p.textContent=i+1;for(const e of s.querySelectorAll('[id]'))where.set(e.id,i+1);});
 document.querySelectorAll('[data-to]').forEach(e=>e.textContent=where.get(e.dataset.to)||'?');
 document.querySelectorAll('[data-ref]').forEach(e=>e.textContent=` (page ${where.get(e.dataset.ref)||'?'})`);
 document.querySelectorAll('.sheet').forEach((s,i)=>{const bd=s.querySelector('.body');if(bd&&(bd.scrollHeight>bd.clientHeight+1||bd.scrollWidth>bd.clientWidth+1))bad.push('Page '+(i+1)+' is too full');
  for(const e of s.querySelectorAll('td,th,li,p,figcaption,h2,h3'))if(e.scrollWidth>e.clientWidth+2)bad.push('Page '+(i+1)+': text is cut off: '+e.innerText.slice(0,60));
  if(bd){const r=bd.lastElementChild?.getBoundingClientRect(),t=bd.getBoundingClientRect();s.dataset.fill=r?Math.round((r.bottom-t.top)/t.height*100):0;}});
 const words=[...document.querySelectorAll('.sheet')].map(s=>s.classList.contains('toc')||s.classList.contains('cover')?0:[...s.querySelectorAll('.body>*')].reduce((n,e)=>n+(e.innerText.match(/[\p{L}\p{N}]+/gu)||[]).length,0));
 return {bad,words,pages:document.querySelectorAll('.sheet').length,where:[...where],fill:[...document.querySelectorAll('.sheet')].map(s=>s.dataset.fill||'')};
}
fs.mkdirSync(WORK,{recursive:true});for(const b of BOOKS)fs.writeFileSync(path.join(WORK,b.file),b.html);
const conn=await launchChrome();
try{
 for(const book of BOOKS){const view=await openPage(conn,{width:794,height:1123,scale:1.5,mobile:false,timezone:'Asia/Dubai'});
 await view.send('Page.navigate',{url:String(pathToFileURL(path.join(WORK,book.file)))});for(let i=0;i<300;i++){await new Promise(r=>setTimeout(r,200));if(await view.eval("document.readyState==='complete'&&document.fonts.status==='loaded'").catch(()=>false))break;}
 await view.eval("Promise.all([document.fonts.load('20px Disp'),document.fonts.load('20px Sans')])");
 const r=await view.eval(`(${paginate})(${JSON.stringify(book.toc&&toc.map(p=>({...p,title:esc(p.title),secs:p.secs.map(s=>({...s,title:esc(s.title)}))})))})`);problems.push(...r.bad);if(book.pages&&r.pages!==book.pages)problems.push(`${book.name} has ${r.pages} pages, not ${book.pages}`);
 const heavy=r.words.map((n,i)=>[n,i+1]).sort((a,b)=>b[0]-a[0]);console.log(`${book.name}: most words on a page: ${heavy.slice(0,12).map(([n,i])=>`${i} (${n})`).join(', ')}`);for(const [n,i] of heavy)if(n>MAX_WORDS)problems.push(`Page ${i} has too many words: ${n}`);
 const at=new Map(r.where);console.log(`${r.pages} pages, ${used.size} pictures, ${ids.size} sections. Filled less than half: ${r.fill.map((f,i)=>f&&+f<50?i+1+' ('+f+'%)':'').filter(Boolean).join(', ')||'none'}`);
 if(!draft&&book.toc){let md=`# Coverage checklist\n\nEvery page and action of both systems, and the section of the handbook that explains it. The list itself is\n[content/coverage.txt](content/coverage.txt); this file is written by \`scripts/build.mjs\`, which stops when a line has no section.\n`;let count=0;for(const c of cover){if(c.head){md+=`\n## ${c.head}\n\n`;continue;}const s=ids.get(c.id);if(s)count++;md+=`- [${s?'x':' '}] ${c.what} (${s?s.no+', page '+at.get(c.id):'MISSING'})\n`;}fs.writeFileSync(path.join(BOOK,'COVERAGE.md'),md);console.log(`${count} of ${cover.filter(c=>c.what).length} pages and actions are covered.`);}
 if(problems.length){console.log(problems.length+' problems:\n - '+[...new Set(problems)].join('\n - '));process.exitCode=1;}
 await view.eval("Promise.all([...document.images].map(i=>i.decode().catch(()=>0)))");
 const {data}=await view.send('Page.printToPDF',{printBackground:true,preferCSSPageSize:true,generateDocumentOutline:true,generateTaggedPDF:true,transferMode:'ReturnAsBase64'});
 const pdf=Buffer.from(data,'base64'),dir=problems.length||draft?WORK:OUT;fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,book.name),pdf);console.log(`${path.join(dir,book.name)} (${(pdf.length/1e6).toFixed(1)} MB)`);if(pdf.length/1e6>=MAX_MB){console.log('The PDF is too big.');process.exitCode=1;}
 if(process.argv.includes('--pages')){const d=path.join(WORK,'pages');if(book.toc)fs.rmSync(d,{recursive:true,force:true});fs.mkdirSync(d,{recursive:true});
  for(let i=0;i<r.pages;i+=8){const cells=[];for(let k=i;k<Math.min(i+8,r.pages);k++){const b=await view.eval(`(()=>{const e=document.querySelectorAll('.sheet')[${k}].getBoundingClientRect();return {x:e.x+scrollX,y:e.y+scrollY};})()`);const s=await view.send('Page.captureScreenshot',{format:'jpeg',quality:80,captureBeyondViewport:true,clip:{x:b.x,y:b.y,width:794,height:1123,scale:1}});const img=Buffer.from(s.data,'base64');fs.writeFileSync(path.join(d,book.pics+String(k+1).padStart(3,'0')+'.jpg'),img);cells.push({input:await sharp(img).resize({width:490}).toBuffer(),left:((k-i)%4)*498,top:Math.floor((k-i)/4)*702});}
   await sharp({create:{width:4*498,height:2*702,channels:3,background:'#777'}}).composite(cells).jpeg({quality:82}).toFile(path.join(d,(book.toc?'sheet':'quick')+String(i/8+1).padStart(2,'0')+'.jpg'));}
  console.log('Pictures of the pages: '+d);}
 await view.close();}
}finally{await conn.close();}
