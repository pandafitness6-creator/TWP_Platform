// How photographs and the sign-in film are loaded in the published page (scripts/build.mjs): cards ask for the
// 'm' copy, pickers for the 's' copy, opened guides and printing for the full photograph; switching between the
// male and female photographs keeps the size; the film is a file that waits for the page.
// The page here has the published kind of lookup (addresses instead of embedded media). scripts/check.mjs
// compares the published files themselves with their originals on every build.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {JSDOM,VirtualConsole}=require('jsdom');
const {browser:{until,tick}}=require('./access-expiry.cjs');

async function ui({root},html,pass){
 // 1. Every photograph has copies made from the file that is in the package now.
 const thumbs=JSON.parse(fs.readFileSync(path.join(root,'src/thumbs/manifest.json'),'utf8')),hash=f=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,f))).digest('hex');
 const photos=[...JSON.parse(fs.readFileSync(path.join(root,'src/media/manifest.json'),'utf8')).map(f=>'src/media/'+f),...fs.readdirSync(path.join(root,'assets/articles')).map(f=>'assets/articles/'+f)].filter(f=>/\.(avif|webp|png)$/.test(f));
 assert.deepEqual(Object.values(thumbs).map(x=>x.original).sort(),[...photos].sort());
 for(const x of Object.values(thumbs))assert.equal(hash(x.original),x.source,x.original+' changed: run npm run media:thumbs');
 pass(`All ${photos.length} photographs are listed with smaller copies made from the current originals`);

 // 2. The page with addresses, as build.mjs writes them.
 const {readMediaIndex}=await import(require('node:url').pathToFileURL(path.join(root,'scripts/media-index.mjs')).href);
 const at=readMediaIndex(html),index={};let i=0;
 for(const [key,[id]] of Object.entries(at.index))index[key]=['','',`/media/${id}.webp`,++i%3?'m000001':'','s000002'];
 index['panda-login-video-male']=['','','/media/male.mp4'];index['panda-login-video-female']=['','','/media/female.mp4'];
 const live=html.slice(0,at.start)+JSON.stringify(index)+html.slice(at.end);
 const tabs=[];const open=async({line,width=390}={})=>{
  const errors=[],films=[],vc=new VirtualConsole();vc.on('jsdomError',e=>{if(!/Not implemented/.test(e.message))errors.push(e.message);});
  const dom=new JSDOM(live,{url:'https://panda.test/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
   w.localStorage.setItem('panda.presentation.v1',JSON.stringify({language:'en',imagery:'male',confirmed:true}));w.innerWidth=width;
   if(line)Object.defineProperty(w.navigator,'connection',{value:line});
   const Observer=w.MutationObserver;w.PANDA_TEST_OBSERVERS=[];w.MutationObserver=class extends Observer{constructor(cb){super(cb);w.PANDA_TEST_OBSERVERS.push(this);}};
   w.structuredClone=structuredClone;w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.scrollTo=()=>{};
   w.HTMLMediaElement.prototype.load=()=>{};w.HTMLMediaElement.prototype.pause=()=>{};w.HTMLMediaElement.prototype.play=async()=>{};w.URL.createObjectURL=()=>'blob:film';w.URL.revokeObjectURL=()=>{};
   w.fetch=(url,o={})=>{const f={url:String(url),signal:o.signal,ready:w.document.readyState};films.push(f);return new Promise((resolve,reject)=>{f.answer=()=>resolve({ok:true,blob:async()=>new w.Blob(['film'])});o.signal?.addEventListener('abort',()=>reject(Object.assign(Error('stopped'),{name:'AbortError'})));});};
  }});
  const w=dom.window;const tab={w,d:w.document,films,errors,close(){for(const o of w.PANDA_TEST_OBSERVERS)o.disconnect();w.close();}};tabs.push(tab);return tab;
 };
 try{
 let t=await open();const one=markup=>{const n=t.d.createElement('div');n.innerHTML=markup;return n.firstElementChild;};
 const exercises=t.w.PANDA_CATALOGUE.filter(x=>x.image_url),recipes=t.w.PANDA_RECIPE_SEED.filter(x=>x.image);assert(exercises.length>700&&recipes.length>=40);
 const kinds=[['m',x=>t.w.PandaUI.img(x,'a')],['s',x=>t.w.PandaUI.img(x,'a','',false,'s')],['',x=>t.w.PandaUI.img(x,'a','exercise-detail-photo')],['',x=>t.w.PandaUI.img(x,'a','',true)]];
 let looked=0;const missing=[];
 for(const language of ['en','ar'])for(const imagery of ['male','female']){
  t.w.PandaExperience.set('language',language);t.w.PandaExperience.set('imagery',imagery);
  for(const key of [...exercises.map(x=>x.image_url),...recipes.map(x=>x.image)]){
   // The photograph this preference stands for, from the source data alone.
   const wanted=t.w.PANDA_CAST.paths[key]?.[imagery]||key,record=index[wanted];if(!record){missing.push(wanted);continue;}
   for(const [size,make] of kinds){const tag=size==='s'?record[4]:size==='m'?record[3]:'',img=one(make(key));
    assert.equal(img.getAttribute('src'),tag?record[2].replace('.webp','.'+tag+'.webp'):record[2],key+' '+size);
    assert(Number(img.getAttribute('width'))>0&&Number(img.getAttribute('height'))>0,key+' has its space reserved');looked++;}
   }
 }
 assert.deepEqual([...new Set(missing)],[]);
 pass(`Every exercise (${exercises.length}) and recipe (${recipes.length}) asks for its own photograph, male and female, English and Arabic: the card copy in lists, the small copy in pickers, the full one when opened or printed (${looked} checks), with its space reserved`);

 // 3. A photograph already on the page keeps its size when the preference changes.
 const pair=exercises.find(x=>{const p=t.w.PANDA_CAST.paths[x.image_url];return p&&p.male!==p.female;}).image_url;
 t.w.PandaExperience.set('imagery','male');const holder=t.d.createElement('div');holder.innerHTML=t.w.PandaUI.img(pair,'a','',false,'s')+t.w.PandaUI.img(pair,'a','exercise-detail-photo');t.d.body.append(holder);
 t.w.PandaExperience.set('imagery','female');const [small,large]=holder.children,female=index[t.w.PANDA_CAST.paths[pair].female][2];
 assert.equal(small.getAttribute('src'),female.replace('.webp','.s000002.webp'));assert.equal(large.getAttribute('src'),female);
 assert.equal(small.getAttribute('loading'),'lazy');t.w.PandaExperience.set('imagery','male');t.w.PandaExperience.set('language','en');
 pass('Switching between male and female photographs keeps small copies small and full photographs full');
 assert.deepEqual(t.errors,[]);await tick(100);t.close();

 // 4. The sign-in film: a file, asked for once the page has loaded; leaving the sign-in page stops it.
 t=await open();assert(t.d.querySelector('[data-login-film]'),'sign-in page');assert.equal(t.films.length,0);
 await until(()=>t.films.length===1,'film asked for');assert.equal(t.films[0].url,'/media/male.mp4');assert.equal(t.films[0].ready,'complete');
 t.d.body.classList.remove('auth-gate');await until(()=>t.films[0].signal.aborted,'download stopped');await tick(100);t.close();
 t=await open();await until(()=>t.films.length===1,'film asked for again');t.films[0].answer();await until(()=>t.d.querySelector('.auth-video').getAttribute('src')==='blob:film','film shown');await tick(100);t.close();
 t=await open({line:{saveData:true,effectiveType:'4g'}});await tick(1300);assert.equal(t.films.length,0);const button=t.d.querySelector('[data-login-video-toggle]');assert.equal(button.hidden,false);assert.match(button.textContent,/Play video/);
 button.click();await until(()=>t.films.length===1,'film after a tap');await tick(100);t.close();
 pass('The sign-in film loads after the page, stops when the person signs in, and on a data-saving connection waits for "Play video"');
 }finally{for(const x of tabs)try{x.close();}catch{}}
}
module.exports={ui};
