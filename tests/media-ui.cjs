// Stored images in the portal (src/js/16-media.js and its callers), driven through the assembled page
// against PGlite with every migration and a stand-in for the Storage API that applies the real storage
// rules (migration 033) as the signed-in user. Called from verify.cjs; each check reports through pass().
//
// jsdom has no canvas, so PandaMedia.prepare (resize, JPEG, metadata check) is replaced here by one that
// returns two small JPEG blobs; tests/browser-media.mjs checks the real prepare() in Edge or Chrome.
// IntersectionObserver is under the test's control: reveal() marks every watched image as visible.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {browser:{portal,until,tick}}=require('./access-expiry.cjs');
const {helpers:{install,accounts,ids,uuid,thumb}}=require('./media-storage.cjs');

const P='progress-photos',C='coach-media';
const one=async(db,sql,args)=>(await db.query(sql,args)).rows[0];
// The smallest well-formed JPEG header: SOI, an APP0 JFIF segment, EOI.
const JPEG=Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9','hex');
// A real HEIC photo (480 x 360, with EXIF GPS), made with libheif; see tests/fixtures/README.md.
const HEIC=fs.readFileSync(path.join(__dirname,'fixtures/photo.heic'));
const HEIC_MESSAGE='This photo is in HEIC format (the iPhone camera format), which this browser cannot open. Save it as a JPG and choose it again, or add it from your iPhone.';

// One backend per browser: REST, RPC and Storage, all as `user`, one request at a time.
function backend(db,user,log){
 let chain=Promise.resolve();
 const run=task=>{const p=chain.then(async()=>{await db.exec(`set role authenticated;set request.jwt.claim.sub='${user}'`);try{return await task();}finally{await db.exec('reset role;reset request.jwt.claim.sub');}});chain=p.catch(()=>{});return p;};
 let token=0;
 return async(method,path,body,headers)=>{
  const u=new URL(path,'https://test.supabase.co'),p=decodeURIComponent(u.pathname);
  if(p==='/auth/v1/token')return [200,{access_token:'h.'+Buffer.from('{"iat":1}').toString('base64')+'.s',refresh_token:'r',expires_in:3600,user:{id:user}}];
  if(p==='/auth/v1/logout')return [204];
  if(p==='/rest/v1/panda_accounts'&&u.searchParams.has('user_id'))return [200,(await run(()=>db.query('select * from panda_accounts where user_id=$1',[user]))).rows];
  if(p==='/rest/v1/panda_accounts')return [200,(await run(()=>db.query('select * from panda_accounts order by created_at'))).rows];
  if(p==='/rest/v1/panda_records'){const limit=Number(u.searchParams.get('limit')||500),offset=Number(u.searchParams.get('offset')||0);
   return [200,(await run(()=>db.query('select kind,id,owner_id,data,revision::int revision from panda_records order by kind,id limit $1 offset $2',[limit,offset]))).rows];}
  if(p==='/rest/v1/panda_events'||p.startsWith('/rest/v1/rpc/panda_chat_')||p==='/rest/v1/rpc/panda_health_board')return [200,[]];
  if(p==='/rest/v1/rpc/panda_access_status')return [200,(await run(()=>one(db,'select panda_access_status() s'))).s];
  if(p==='/rest/v1/rpc/panda_save'){log.saves.push(body.changes);
   try{return [200,(await run(()=>one(db,'select panda_save($1::jsonb,$2) r',[JSON.stringify(body.changes),body.label]))).r];}
   catch(e){return [400,{code:e.code,message:e.message}];}}
  if(p==='/rest/v1/rpc/panda_media_unused'){log.unused.push([...body.p_paths]);
   try{return [200,(await run(()=>one(db,'select panda_media_unused($1::text[]) r',[body.p_paths]))).r];}catch(e){return [400,{code:e.code,message:e.message}];}}
  if(p==='/rest/v1/rpc/panda_delete_client'){log.deleteClient.push(body);
   try{return [200,(await run(()=>one(db,'select panda_delete_client($1,$2) r',[body.p_user,body.p_name]))).r];}catch(e){return [400,{code:e.code,message:e.message}];}}
  // Storage delete, as the user: the storage rules decide which of the named objects go.
  let m=/^\/storage\/v1\/object\/([a-z-]+)$/.exec(p);
  if(m&&method==='DELETE'){log.deletes.push({bucket:m[1],names:[...body.prefixes]});
   const gone=await run(async()=>{await db.exec("set storage.allow_delete_query='true'");try{return (await db.query('delete from storage.objects where bucket_id=$1 and name=any($2) returning name',[m[1],body.prefixes])).rows;}finally{await db.exec('reset storage.allow_delete_query');}});
   return [200,gone.map(r=>({name:r.name,bucket_id:m[1]}))];}
  m=/^\/storage\/v1\/object\/sign\/([a-z-]+)$/.exec(p);
  if(m&&method==='POST'){
   log.signs.push({bucket:m[1],expiresIn:body.expiresIn,paths:[...body.paths]});
   const visible=new Set((await run(()=>db.query('select name from storage.objects where bucket_id=$1 and name = any($2::text[])',[m[1],body.paths]))).rows.map(r=>r.name));
   return [200,body.paths.map(path=>visible.has(path)?{path,error:null,signedURL:`/object/sign/${m[1]}/${path}?token=t${++token}`}:{path,error:'Either the object does not exist or you do not have access to it',signedURL:null})];
  }
  m=/^\/storage\/v1\/object\/([a-z-]+)\/(.+)$/.exec(p);
  if(m&&method==='POST'){
   log.uploads.push({bucket:m[1],name:m[2],type:headers['Content-Type'],size:body.size,upsert:headers['x-upsert']});
   const bucket=await one(db,'select file_size_limit,allowed_mime_types from storage.buckets where id=$1',[m[1]]);
   if(!bucket)return [400,{statusCode:'404',error:'Bucket not found',message:'Bucket not found'}];
   if(body.size>Number(bucket.file_size_limit))return [400,{statusCode:'413',error:'Payload too large',message:'The object exceeded the maximum allowed size'}];
   if(!bucket.allowed_mime_types.includes(headers['Content-Type']))return [400,{statusCode:'415',error:'invalid_mime_type',message:'mime type not supported'}];
   try{await run(()=>db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)',[m[1],m[2],JSON.stringify({size:body.size,mimetype:headers['Content-Type']})]));}
   catch(e){return /duplicate/.test(e.message)?[400,{statusCode:'409',error:'Duplicate',message:'The resource already exists'}]:[400,{statusCode:'403',error:'Unauthorized',message:'new row violates row-level security policy'}];}
   return [200,{Key:m[1]+'/'+m[2]}];
  }
  return [404,{message:'Not in test backend: '+method+' '+path}];
 };
}

// A browser signed in as `uid`.
async function session(html,db,uid,login){
 const t=portal(html),log={saves:[],signs:[],uploads:[],deletes:[],unused:[],deleteClient:[]},route=backend(db,uid,log);await tick(150);
 const watched=new Set();
 t.w.IntersectionObserver=class{constructor(cb){this.cb=cb;this.els=new Set();}observe(el){this.els.add(el);watched.add(this);}unobserve(el){this.els.delete(el);}disconnect(){this.els.clear();}};
 t.w.fetch=async(url,options={})=>{
  const u=new URL(url),raw=options.body,blob=raw&&typeof raw==='object'&&typeof raw.arrayBuffer==='function';
  const body=blob?{size:raw.size}:raw?JSON.parse(raw):undefined;
  const [status,data]=await route(options.method||'GET',u.pathname+u.search,body,options.headers||{});
  return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};
 };
 // Instead of resizing: a full image and a thumbnail as small JPEG blobs. The real one is kept for the HEIC checks.
 t.realPrepare=t.w.PandaMedia.prepare;
 t.w.PandaMedia.prepare=async()=>({full:{blob:new t.w.Blob([JPEG],{type:'image/jpeg'}),width:1600,height:1200},thumb:{blob:new t.w.Blob([JPEG],{type:'image/jpeg'}),width:400,height:300}});
 await until(()=>t.w.document.querySelector('[data-auth-form="login"]'),'login form');
 const f=t.w.document.querySelector('[data-auth-form="login"]');f.querySelector('[name="username"]').value=login;f.querySelector('[name="password"]').value='correct-password';
 f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
 const d=t.w.document;
 await until(()=>t.w.PandaServices.online&&t.w.PandaCloud.ready,'signed in as '+login);
 return Object.assign(t,{log,d,$:sel=>d.querySelector(sel),$$:sel=>[...d.querySelectorAll(sel)],
  go:async(hash,test,label)=>{t.w.location.hash=hash;await until(test,label);},
  modal:()=>d.querySelector('#modal').open?d.querySelector('#modal-content'):null,
  // Every watched image that is in the page scrolls into view.
  reveal:async()=>{for(const o of watched)for(const el of [...o.els])if(el.isConnected){o.els.delete(el);o.cb([{isIntersecting:true,target:el}]);}await tick(40);},
  async addPhoto(pose='Front'){
   t.$('[data-action="photo"]').click();await until(()=>t.modal()?.querySelector('[data-form="photo"]'),'photo form');
   const form=t.modal().querySelector('[data-form="photo"]'),input=form.querySelector('[name="file"]');
   Object.defineProperty(input,'files',{value:[new t.w.File([JPEG],'phone.jpg',{type:'image/jpeg'})]});form.querySelector('[name="pose"]').value=pose;
   const before=t.log.saves.length;form.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
   await until(()=>t.log.saves.length>before&&!t.modal(),'photo saved');await tick(60);
   return t.log.saves.at(-1).find(c=>c.kind==='photos').data;
  }});
}
const card=(t,id)=>t.$(`[data-photo-id="${id}"]`);
const cardImg=(t,id)=>card(t,id)?.querySelector('img[data-panda-media]');

async function ui({PGlite,bootstrap,migrations},html,pass){
 const db=await install(PGlite,bootstrap,migrations);await accounts(db);
 const windows=[];
 try{
  // --- Client A adds a photo --------------------------------------------------------------------------
  const a=await session(html,db,ids.a,'client.a');windows.push(a);
  await a.go('#/progress',()=>a.$('[data-action="photo"]'),'progress page');
  assert.equal(a.log.signs.length,0,'nothing is signed before an image is shown');
  const added=await a.addPhoto('Front');
  assert.deepEqual(a.log.uploads.map(u=>u.name),[thumb(added.path),added.path],'thumbnail first, then the photo');
  assert(a.log.uploads.every(u=>u.bucket===P&&u.type==='image/jpeg'&&u.upsert==='false'));
  assert.match(added.path,new RegExp('^'+ids.a+'/[0-9a-f-]{36}\\.jpg$'));assert.equal(added.data,undefined);
  const stored=await one(db,"select data from panda_records where kind='photos' and id=$1",[added.id]);
  assert.equal(stored.data.path,added.path);assert.equal(stored.data.uploaded_by,'client');assert.equal(stored.data.data,undefined);
  pass('A client adds a progress photo: the thumbnail and the photo are uploaded to their own folder as JPEG without overwrite, then the record is saved with the path only; the server records "client"');

  // --- Shown only when visible, as a thumbnail, through one signed link -----------------------------------
  await until(()=>cardImg(a,added.id),'photo card');
  let el=cardImg(a,added.id);
  assert.equal(el.dataset.mediaName,thumb(added.path));assert.match(el.src,/^data:image\/svg\+xml/);assert.equal(a.log.signs.length,0);
  await a.reveal();await until(()=>el.dataset.mediaState==='shown','thumbnail shown');
  assert.deepEqual(a.log.signs,[{bucket:P,expiresIn:300,paths:[thumb(added.path)]}]);
  assert.match(el.src,new RegExp('^https://test\\.supabase\\.co/storage/v1/object/sign/progress-photos/'+thumb(added.path).replace(/\./g,'\\.')+'\\?token=t\\d+$'));
  assert.equal(card(a,added.id).querySelector('[data-photo-uploader]'),null,'the client does not see the uploader label');
  a.$(`[data-action="photo-view"][data-id="${added.id}"]`).click();await until(()=>a.modal()?.querySelector('img[data-panda-media]'),'full photo');
  const full=a.modal().querySelector('img[data-panda-media]');assert.equal(full.dataset.mediaName,added.path);
  await a.reveal();await until(()=>full.dataset.mediaState==='shown','full photo shown');
  assert.deepEqual(a.log.signs.at(-1),{bucket:P,expiresIn:300,paths:[added.path]});
  a.w.PandaUI?.close?.();a.$('#modal').close();
  pass('Photos load only when they become visible: the card shows a placeholder, then the 400 px thumbnail through a 5-minute signed link; opening a photo signs the full-size image');

  // --- Signed links: reused while valid, signed again once expired, never a broken image ------------------
  const signs=()=>a.log.signs.length,rerender=async()=>{await a.go('#/dashboard',()=>!a.$('[data-action="photo"]'),'away');await a.go('#/progress',()=>cardImg(a,added.id),'back');await a.reveal();};
  let before=signs();await rerender();el=cardImg(a,added.id);await until(()=>el.dataset.mediaState==='shown','shown again');
  assert.equal(signs(),before,'a valid link is reused');
  const realNow=a.w.Date.now.bind(a.w.Date);a.w.Date.now=()=>realNow()+301000;
  const oldSrc=el.src;before=signs();await rerender();el=cardImg(a,added.id);await until(()=>el.dataset.mediaState==='shown','re-signed');
  assert.equal(signs(),before+1,'an expired link is signed again when the image is shown again');assert.notEqual(el.src,oldSrc);
  a.w.Date.now=realNow;
  // The browser fails to load the link (for example it expired on the way): signed once more, then given up.
  before=signs();el.dispatchEvent(new a.w.Event('error'));await until(()=>el.dataset.mediaState==='shown'&&signs()===before+1,'retry after a load error');
  el.dispatchEvent(new a.w.Event('error'));await until(()=>el.dataset.mediaState==='unavailable','unavailable after a second error');
  assert.match(decodeURIComponent(el.src),/^data:image\/svg\+xml,.*Image unavailable/);assert(el.classList.contains('media-unavailable'));
  // A record whose file is gone shows the "unavailable" picture, not a broken image.
  const second=await a.addPhoto('Side');
  await db.exec("set storage.allow_delete_query='true'");await db.query('delete from storage.objects where bucket_id=$1 and name=$2',[P,thumb(second.path)]);await db.exec('reset storage.allow_delete_query');
  await until(()=>cardImg(a,second.id),'second card');await a.reveal();const gone=cardImg(a,second.id);
  await until(()=>gone.dataset.mediaState==='unavailable','missing file');
  assert.match(decodeURIComponent(gone.src),/Image unavailable/);
  pass('Signed links are kept in memory and reused while valid; an expired link is signed again when the image is shown again; a failed load is signed once more; a file that cannot be loaded shows "Image unavailable", never a broken image');

  // --- Coach: sees who added each photo, adds one into the client's folder ----------------------------------
  const coach=await session(html,db,ids.coach,'coach');windows.push(coach);
  await until(()=>coach.$('main'),'coach page');await tick(100);
  assert.equal(coach.log.signs.length,0,'the coach dashboard loads no image');assert.equal(coach.log.uploads.length,0);
  const S=coach.w.PandaServices;await S.commit(s=>{s.preferences.client_id=ids.a;},'Select client');
  await coach.go('#/progress',()=>card(coach,added.id),'client progress (coach)');
  assert.equal(card(coach,added.id).querySelector('[data-photo-uploader]').dataset.photoUploader,'client');
  assert.match(card(coach,added.id).querySelector('[data-photo-uploader]').textContent,/Added by the client/);
  const byCoach=await coach.addPhoto('Back');
  assert(coach.log.uploads.every(u=>u.bucket===P&&u.name.startsWith(ids.a+'/')),'into the client folder');
  assert.equal((await one(db,"select data->>'uploaded_by' u from panda_records where kind='photos' and id=$1",[byCoach.id])).u,'coach');
  await until(()=>card(coach,byCoach.id)?.querySelector('[data-photo-uploader]'),'coach card');
  assert.match(card(coach,byCoach.id).querySelector('[data-photo-uploader]').textContent,/Added by the coach/);
  await coach.reveal();await until(()=>cardImg(coach,added.id).dataset.mediaState==='shown','coach sees the client photo');
  pass('The coach dashboard downloads no image; on a client\'s progress page the coach sees "Added by the client" or "Added by the coach" on each photo, and a photo the coach adds goes into the client\'s folder and is recorded as "coach"');

  // --- Client B: no access to client A's photos --------------------------------------------------------
  const b=await session(html,db,ids.b,'client.b');windows.push(b);
  assert.equal(b.w.PandaServices.get().photos.length,0,'B loads none of A\'s photo records');
  await assert.rejects(()=>b.w.PandaMedia.link(P,added.path),/Image unavailable/);
  await assert.rejects(()=>b.w.PandaMedia.upload(P,ids.a,new b.w.File([JPEG],'x.jpg',{type:'image/jpeg'})),/permission/);
  pass("Another client sees none of the first client's photo records, cannot get a signed link for one, and cannot upload into their folder");

  // --- Coach media: coach uploads, clients read for an hour, clients cannot upload --------------------------
  const recipe=await coach.w.PandaMedia.upload(C,'recipes',new coach.w.File([JPEG],'meal.jpg',{type:'image/jpeg'}));
  assert.match(recipe,/^recipes\/[0-9a-f-]{36}\.jpg$/);
  await coach.w.PandaServices.commit(s=>{s.recipe_images['recipe-image:media_ui']=recipe;},'Uploaded meal photograph');
  assert.equal((await one(db,"select data->>'image' i from panda_records where kind='recipe_images' and id='recipe-image:media_ui'")).i,recipe);
  b.log.signs.length=0;await b.w.PandaMedia.link(C,thumb(recipe));
  assert.deepEqual(b.log.signs,[{bucket:C,expiresIn:3600,paths:[thumb(recipe)]}]);
  await assert.rejects(()=>b.w.PandaMedia.upload(C,'recipes',new b.w.File([JPEG],'x.jpg',{type:'image/jpeg'})),/permission/);
  await assert.rejects(async()=>coach.w.PandaServices.commit(s=>{s.recipe_images['recipe-image:bad']='data:image/jpeg;base64,/9j/AAAA';},'Bad'),/Invalid recipe image payload/);
  pass('Coach media: the coach uploads under recipes/ and the record keeps the path; a client reads it through a 1-hour signed link but cannot upload; inline image data is refused online');

  // --- Deleting files ----------------------------------------------------------------------------------
  const isStored=async(bucket,name)=>(await one(db,'select count(*)::int n from storage.objects where bucket_id=$1 and name=$2',[bucket,name])).n===1;
  // The client removes a photo: the record is saved first, then both files are deleted.
  await a.go('#/progress',()=>card(a,second.id),'progress page for removal');
  a.log.deletes.length=0;card(a,second.id).querySelector('[data-action="delete-record"]').click();
  await until(()=>!card(a,second.id)&&a.log.unused.length,'photo removed');await a.w.PandaCloud.cleaning;
  assert.equal((await one(db,"select count(*)::int n from panda_records where kind='photos' and id=$1",[second.id])).n,0);
  assert.deepEqual(a.log.deletes,[{bucket:P,names:[second.path,thumb(second.path)]}]);assert.equal(await isStored(P,second.path),false);
  // The coach removes a photo from the client's page (the coach clause of the delete rule).
  coach.log.deletes.length=0;await coach.go('#/progress',()=>card(coach,byCoach.id),'client progress for removal (coach)');
  card(coach,byCoach.id).querySelector('[data-action="delete-record"]').click();
  await until(()=>!card(coach,byCoach.id)&&coach.log.deletes.length,'coach removed the photo');await coach.w.PandaCloud.cleaning;
  assert.equal(await isStored(P,byCoach.path),false);assert.equal(await isStored(P,thumb(byCoach.path)),false);assert.equal(await isStored(P,added.path),true,'other photos stay');
  // The coach replaces the recipe image: the old files go, the new ones stay.
  const recipe2=await coach.w.PandaMedia.upload(C,'recipes',new coach.w.File([JPEG],'meal2.jpg',{type:'image/jpeg'}));
  coach.log.deletes.length=0;await coach.w.PandaServices.commit(s=>{s.recipe_images['recipe-image:media_ui']=recipe2;},'Replaced meal photograph');await coach.w.PandaCloud.cleaning;
  assert.deepEqual(coach.log.deletes,[{bucket:C,names:[recipe,thumb(recipe)]}]);assert.equal(await isStored(C,recipe),false);assert.equal(await isStored(C,recipe2),true);
  // A file another record still uses is not deleted.
  await coach.w.PandaServices.commit(s=>{s.recipe_images['recipe-image:media_ui_copy']=recipe2;},'Same photograph on a second recipe');
  coach.log.deletes.length=0;coach.log.unused.length=0;
  await coach.w.PandaServices.commit(s=>{delete s.recipe_images['recipe-image:media_ui'];},'Removed meal photograph');await coach.w.PandaCloud.cleaning;
  assert.deepEqual(coach.log.unused,[[recipe2]]);assert.deepEqual(coach.log.deletes,[],'still used by the second recipe');assert.equal(await isStored(C,recipe2),true);
  pass('Deleting: when a client or the coach removes a progress photo, or the coach replaces an image, the record is saved first and then the file and its thumbnail are deleted straight away; a file that another record still uses is kept');

  // --- Delete client and all data ---------------------------------------------------------------------------
  await b.go('#/progress',()=>b.$('[data-action="photo"]'),'progress page (client B)');
  const bPhoto=await b.addPhoto('Front'),bLost=`${ids.b}/${uuid()}.jpg`;
  await db.query('insert into storage.objects(bucket_id,name) values($1,$2)',[P,bLost]);
  const inv={id:'invoice_b1',client_id:ids.b,number:'TWP-2026-900',date:'2026-12-01',currency:'AED',lines:[{name:'Coaching',quantity:1,price:400}],discount:0,tax:5,notes:''};
  await db.query("insert into panda_records(kind,id,owner_id,data) values('invoices',$1,$2,$3)",[inv.id,ids.b,JSON.stringify(inv)]);
  await coach.w.PandaCloud.refresh();await coach.go('#/clients',()=>coach.$(`[data-action="account-access"][data-id="${ids.b}"]`),'clients page');
  coach.$(`[data-action="account-access"][data-id="${ids.b}"]`).click();await until(()=>coach.modal()?.querySelector('[data-auth-form="delete-client"]'),'delete section');
  const section=coach.modal().querySelector('[data-delete-client]'),dform=section.querySelector('form');
  assert.match(section.textContent,/Client 03.*client\.b/s);assert.match(section.textContent,/cannot be undone/);assert.match(section.textContent,/Invoices are kept/);assert.match(section.textContent,/Website orders are not affected/);
  assert.match(dform.querySelector('label').textContent,/Type Client 03 to confirm/);
  const typeAndSubmit=name=>{dform.querySelector('[name="confirm_name"]').value=name;dform.dispatchEvent(new coach.w.Event('submit',{bubbles:true,cancelable:true}));};
  typeAndSubmit('client 03');await until(()=>dform.querySelector('.form-error').textContent,'name check');
  assert.equal(dform.querySelector('.form-error').textContent,'Type the client’s name exactly as shown to confirm.');assert.equal(coach.log.deleteClient.length,0,'nothing is sent');
  typeAndSubmit(' Client 03 ');await until(()=>!coach.modal()&&coach.log.deleteClient.length,'client deleted');await tick(80);
  assert.equal((await one(db,'select count(*)::int n from panda_accounts where user_id=$1',[ids.b])).n,0);
  assert.equal((await one(db,"select count(*)::int n from storage.objects where bucket_id=$1 and name like $2",[P,ids.b+'/%'])).n,0,'the client\'s files are deleted straight away');
  assert.deepEqual(coach.log.deletes.at(-1),{bucket:P,names:[bLost,bPhoto.path,thumb(bPhoto.path)].sort()});
  assert.match([...coach.d.querySelectorAll('.toast')].map(x=>x.textContent).join('|'),/Client client\.b and all their data were deleted\. 1 invoice was kept\./);
  assert.equal(coach.w.PandaServices.get().clients.some(c=>c.id===ids.b),false);
  await coach.go('#/invoices',()=>coach.$('[data-deleted-client]'),'invoices page');
  const row=coach.$('[data-deleted-client]').closest('tr');
  assert.match(row.textContent,/TWP-2026-900.*Client 03.*deleted client/s);assert.equal(row.querySelector('[data-action="invoice-edit"]'),null,'read-only');assert(row.querySelector('[data-action="invoice-print"]'));
  pass('Delete client and all data: the coach finds it under the client\'s access settings, sees what is deleted and what is kept, must type the client\'s name (a wrong name sends nothing); the account and the client\'s files are gone at once, the invoice stays (read-only, printable, marked "deleted client")');

  // --- Sizes, paths and the metadata check -------------------------------------------------------------
  const M=a.w.PandaMedia;
  assert.match(M.slot(added.path,'x','photo-card-img'),/data-media-name="[^"]+\.thumb\.jpg"/);
  for(const cls of ['progress-photo-full','article-image','exercise-detail-photo','meal-detail-image'])assert.match(M.slot(added.path,'x',cls),new RegExp('data-media-name="'+added.path+'"'),cls);
  assert.equal(M.bucketOf(added.path),P);assert.equal(M.bucketOf(recipe),C);assert.equal(M.bucketOf('assets/recipes/01.webp'),null);assert.equal(M.bucketOf('data:image/jpeg;base64,AAAA'),null);
  assert.deepEqual({...M.fit(4032,3024,1600)},{width:1600,height:1200});assert.deepEqual({...M.fit(3024,4032,400)},{width:300,height:400});assert.deepEqual({...M.fit(800,600,1600)},{width:800,height:600});
  const exif=Buffer.concat([Buffer.from('ffd8','hex'),Buffer.from('ffe10010','hex'),Buffer.from('Exif\0\0II*\0\x08\0\0\0','latin1'),Buffer.from('ffd9','hex')]);
  const xmp=Buffer.concat([Buffer.from('ffd8','hex'),Buffer.from([0xff,0xe1,0,32]),Buffer.from('http://ns.adobe.com/xap/1.0/\0x','latin1'),Buffer.from('ffd9','hex')]);
  assert.deepEqual([...M.metadata(new Uint8Array(exif))],['exif']);assert.deepEqual([...M.metadata(new Uint8Array(xmp))],['xmp']);assert.deepEqual([...M.metadata(new Uint8Array(JPEG))],[]);
  assert.throws(()=>M.metadata(new Uint8Array([0x89,0x50,0x4e,0x47])),/not a JPEG/);
  pass('Large views ask for the full image and everything else for the thumbnail; only bucket paths are treated as stored files; sizes fit 1600 px / 400 px without enlarging; the metadata check finds EXIF and XMP blocks and passes a clean JPEG');

  // --- HEIC ------------------------------------------------------------------------------------------------
  // What Chrome 159 and Edge 159 on Windows do with an iPhone HEIC photo (measured with tests/fixtures/photo.heic):
  // the file has no type, createImageBitmap rejects and <img> fires error.
  const w=a.w,stubs={prepare:M.prepare,createImageBitmap:w.createImageBitmap,Image:w.Image,getContext:w.HTMLCanvasElement.prototype.getContext,toBlob:w.HTMLCanvasElement.prototype.toBlob};
  try{
   w.PandaMedia.prepare=a.realPrepare;
   w.createImageBitmap=()=>Promise.reject(new w.DOMException('The source image could not be decoded.','InvalidStateError'));
   w.Image=class{set src(v){setTimeout(()=>this.onerror?.(),0);}};
   assert.equal(await M.heic(new w.File([HEIC],'IMG_0001',{type:''})),true,'recognised from the header alone');
   assert.equal(await M.heic(new w.File([JPEG],'phone.jpg',{type:'image/jpeg'})),false);
   assert.equal(await M.heic(new w.File([Buffer.from('0000001c667479706176696600000000617669666d696631','hex')],'x',{type:''})),false,'AVIF is not HEIC');
   assert.equal(M.choosable(new w.File([HEIC],'IMG_0001.HEIC',{type:''})),true);assert.equal(M.choosable(new w.File(['x'],'notes.pdf',{type:'application/pdf'})),false);
   await a.go('#/progress',()=>a.$('[data-action=photo]'),'progress page again');
   for(const file of [new w.File([HEIC],'IMG_0001.HEIC',{type:''}),new w.File([HEIC],'IMG_0001.jpg',{type:'image/jpeg'})]){
    const uploads=a.log.uploads.length,saves=a.log.saves.length;
    a.$('[data-action=photo]').click();await until(()=>a.modal()?.querySelector('[data-form=photo]'),'photo form');
    const form=a.modal().querySelector('[data-form=photo]');Object.defineProperty(form.querySelector('[name=file]'),'files',{value:[file]});
    form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    const shown=()=>[...a.d.querySelectorAll('#modal .form-error,.toast,[role=alert]')].map(x=>x.textContent).find(x=>x.includes('HEIC'));
    await until(shown,'HEIC message for '+file.name);assert.equal(shown(),HEIC_MESSAGE,file.name);
    assert.equal(a.log.uploads.length,uploads,'nothing is uploaded');assert.equal(a.log.saves.length,saves,'nothing is saved');
    a.d.querySelector('#modal').close();await tick(40);
   }
   // Safari opens HEIC: there the photo is converted like any other, to a 1600 px JPEG and a 400 px thumbnail.
   w.createImageBitmap=async()=>({width:3024,height:4032,close(){}});
   w.HTMLCanvasElement.prototype.getContext=function(){return {fillRect(){},drawImage(){},fillStyle:''};};
   w.HTMLCanvasElement.prototype.toBlob=function(cb){setTimeout(()=>cb(new w.Blob([JPEG],{type:'image/jpeg'})),0);};
   const out=await M.prepare(new w.File([HEIC],'IMG_0001.HEIC',{type:'image/heic'}));
   assert.deepEqual([out.full.blob.type,out.full.width,out.full.height,out.thumb.width,out.thumb.height],['image/jpeg',1200,1600,300,400]);
  }finally{w.PandaMedia.prepare=stubs.prepare;w.createImageBitmap=stubs.createImageBitmap;w.Image=stubs.Image;w.HTMLCanvasElement.prototype.getContext=stubs.getContext;w.HTMLCanvasElement.prototype.toBlob=stubs.toBlob;}
  pass('HEIC: a photo Chrome or Edge cannot open (no type, or renamed .jpg) is recognised from its header and refused with a message that says so, with nothing uploaded or saved; where the browser opens HEIC (Safari) it is converted to JPEG like any photo');

  // --- Demo: no uploads ----------------------------------------------------------------------------------
  const demo=portal(html);windows.push(demo);await tick(150);demo.w.PandaCloud.demo();
  await assert.rejects(()=>demo.w.PandaMedia.upload(P,ids.a,new demo.w.File([JPEG],'x.jpg',{type:'image/jpeg'})),/Photos are available in your coaching portal/);
  demo.w.location.hash='#/progress';await until(()=>demo.w.document.querySelector('[data-photos-off]'),'demo progress page');
  assert.equal(demo.w.document.querySelector('[data-action="photo"]'),null,'no Add photograph button in the demo');
  assert.equal(demo.w.document.querySelector('[data-photos-off]').textContent,'Photos are available in your coaching portal.');
  assert.equal(demo.w.document.querySelectorAll('input[type="file"][accept^="image/"]').length,0);
  await demo.w.PandaServices.commit(s=>{s.preferences.role='coach';},'Coach demo');demo.w.location.hash='#/content';await tick(300);
  assert.equal(demo.w.document.querySelectorAll('input[type="file"][accept^="image/"]').length,0,'no image upload control anywhere in the coach demo content page');
  pass('In the local demo, photo uploads are off: no Add photograph button or image file input, the note "Photos are available in your coaching portal." instead, and an upload is refused with the same message');
 }finally{for(const w of windows)w.close();await db.close();}
}
module.exports={ui};
