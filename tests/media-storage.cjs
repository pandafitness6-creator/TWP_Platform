// Media storage (migration 033): buckets, access rules on storage.objects, record validation in
// panda_save, the "file must already be stored" check and the queue of removed paths.
// Called from verify.cjs; each check reports through pass().
//
// storage.* here is a stand-in for Supabase's storage schema: the columns the migration uses, the
// real storage.foldername(), and Supabase's protect_delete trigger (SQL deletes are refused unless
// the Storage API sets storage.allow_delete_query). The Storage API's operations map to SQL on
// storage.objects as the signed-in user: upload = INSERT; download, signed link and listing = SELECT;
// delete = DELETE with the API's flag set; overwrite or move = UPDATE. The bucket size and type limits
// are enforced by the Storage API itself and are checked in the live test on dev.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');

const storageStandIn=`create schema storage;
create table storage.buckets(id text primary key,name text not null unique,public boolean not null default false,file_size_limit bigint,allowed_mime_types text[],versioning_status text not null default 'DISABLED',created_at timestamptz not null default now());
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text not null,owner_id text default nullif(current_setting('request.jwt.claim.sub',true),''),metadata jsonb,created_at timestamptz not null default now(),unique(bucket_id,name));
create function storage.foldername(name text) returns text[] language sql immutable as $$select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1]$$;
create function storage.protect_delete() returns trigger language plpgsql as $$begin if coalesce(current_setting('storage.allow_delete_query',true),'false')<>'true' then raise exception 'Direct deletion from storage tables is not allowed. Use the Storage API instead.' using errcode='42501'; end if; return null; end$$;
create trigger protect_objects_delete before delete on storage.objects for each statement execute function storage.protect_delete();
alter table storage.objects enable row level security;
grant usage on schema storage to anon,authenticated,service_role;
grant select,insert,update,delete on storage.objects to anon,authenticated,service_role;
grant select on storage.buckets to anon,authenticated,service_role;`;

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ids={coach:id(1),a:id(2),b:id(3),noprog:id(4),paused:id(5),expired:id(6)};
const uuid=()=>crypto.randomUUID();
const thumb=name=>name.replace(/\.(jpg|webp)$/,'.thumb.$1');
const P='progress-photos',C='coach-media';

const one=async(db,sql,args)=>(await db.query(sql,args)).rows[0];
async function as(db,uid,task){
 await db.exec(uid?`set role authenticated;set request.jwt.claim.sub='${uid}'`:'set role anon');
 try{return await task();}finally{await db.exec('reset role;reset request.jwt.claim.sub');}
}
// Storage API operations, as the current role.
const ok=async promise=>{try{await promise;return true;}catch{return false;}};
const upload=(db,uid,bucket,name)=>as(db,uid,()=>ok(db.query('insert into storage.objects(bucket_id,name) values($1,$2)',[bucket,name])));
const read=(db,uid,bucket,name)=>as(db,uid,async()=>(await one(db,'select count(*)::int n from storage.objects where bucket_id=$1 and name=$2',[bucket,name])).n===1);
const list=(db,uid,bucket,folder)=>as(db,uid,async()=>(await db.query("select name from storage.objects where bucket_id=$1 and name like $2||'/%' order by name",[bucket,folder])).rows.map(r=>r.name));
const remove=(db,uid,bucket,name)=>as(db,uid,async()=>{await db.exec("set storage.allow_delete_query='true'");try{return (await db.query('delete from storage.objects where bucket_id=$1 and name=$2 returning name',[bucket,name])).rows.length===1;}finally{await db.exec('reset storage.allow_delete_query');}});
const overwrite=(db,uid,bucket,name)=>as(db,uid,async()=>(await db.query("update storage.objects set name=name where bucket_id=$1 and name=$2 returning name",[bucket,name])).rows.length===1);
const exists=async(db,bucket,name)=>(await one(db,'select count(*)::int n from storage.objects where bucket_id=$1 and name=$2',[bucket,name])).n===1;
// A file and its thumbnail, stored as the Storage API would (no rules: set-up only).
async function stored(db,bucket,name){await db.query('insert into storage.objects(bucket_id,name) values($1,$2),($1,$3)',[bucket,name,thumb(name)]);return name;}

async function plans(db){
 return {
  prog:(await one(db,"select id from panda_records where kind='programs' and data->>'status'='published' and coalesce(data->>'plan_type','')<>'cardio' order by id limit 1")).id,
  nut:(await one(db,"select id from panda_records where kind='nutrition_plans' and data->>'status'='published' order by id limit 1")).id,
 };
}
const profile=(uid,pkg,p)=>({id:uid,name:'Client '+uid.slice(-2),email:'',location:'',goal:'Strength',occupation:'',activity_level:'',preferences:'',allergies:'',limitations:'',sex:'Not specified',age:30,height:170,weight:70,goal_weight:70,package_id:pkg,program_id:p.prog,nutrition_id:p.nut,status:'active',start_date:'2026-01-01',end_date:'2026-12-31',checkin_day:'Sunday',training_days:3,steps_target:8000,sleep_target:8,cardio_minutes:0,cardio_days:0,favorites:[],read_articles:[],onboarding:{profile:true,guidelines:true,plans:true}});
async function accounts(db){
 await db.query('insert into auth.users(id) values($1)',[ids.coach]);
 await db.query("insert into panda_accounts(user_id,username,role,active,must_change_password) values($1,'coach','coach',true,false)",[ids.coach]);
 // A package without the progress feature.
 await db.query(`insert into panda_records(kind,id,data) values('packages','no_progress','{"id":"no_progress","name":"Training only","weeks":12,"price":null,"currency":"AED","features":["training","library"]}'::jsonb)`);
 const p=await plans(db);
 for(const [key,pkg] of [['a','coaching'],['b','coaching'],['noprog','no_progress'],['paused','coaching'],['expired','coaching']]){
  await db.query('insert into auth.users(id) values($1)',[ids[key]]);
  await db.query('select panda_register_client($1,$2,$3)',[ids[key],'client.'+key,JSON.stringify(profile(ids[key],pkg,p))]);
  await db.query('update panda_accounts set must_change_password=false where user_id=$1',[ids[key]]);
 }
 await db.query('update panda_accounts set active=false where user_id=$1',[ids.paused]);
 await db.query("update panda_accounts set access_expires_on='2000-01-01' where user_id=$1",[ids.expired]);
}
const save=(db,uid,changes,label='Saved changes')=>as(db,uid,()=>db.query('select panda_save($1::jsonb,$2) r',[JSON.stringify(changes),label]));
const rev=async(db,kind,rid)=>Number((await one(db,'select revision from panda_records where kind=$1 and id=$2',[kind,rid]))?.revision||0);
const photo=(owner,path,extra={})=>({id:'photo_'+uuid().slice(0,8),client_id:owner,date:'2026-12-01',pose:'Front',path,...extra});
const trash=async db=>(await db.query('select bucket||\':\'||name k from panda_private.media_trash order by 1')).rows.map(r=>r.k);
const clearTrash=db=>db.exec('delete from panda_private.media_trash');

async function install(PGlite,bootstrap,migrations,upTo){
 const db=new PGlite();await db.exec(bootstrap);
 for(const [f,text] of migrations){if(upTo&&f>=upTo)break;await db.exec(text);}
 return db;
}

async function sql({PGlite,bootstrap,migrations},pass){
 const db=await install(PGlite,bootstrap,migrations);
 await accounts(db);

 // --- Buckets -----------------------------------------------------------------------------------
 const buckets=(await db.query("select id,public,file_size_limit::int lim,allowed_mime_types::text types from storage.buckets order by id")).rows;
 assert.deepEqual(buckets.map(b=>({...b})),[
  {id:C,public:false,lim:1048576,types:'{image/jpeg,image/webp}'},
  {id:P,public:false,lim:1048576,types:'{image/jpeg,image/webp}'}]);
 pass('Migration 033 creates two private buckets, progress-photos and coach-media, each 1 MiB, image/jpeg and image/webp only');

 // --- Progress photos: own folder ---------------------------------------------------------------
 const a=ids.a,b=ids.b,coach=ids.coach;
 const aMain=`${a}/${uuid()}.jpg`;
 assert.equal(await upload(db,a,P,aMain),true);assert.equal(await upload(db,a,P,thumb(aMain)),true);
 assert.equal(await read(db,a,P,aMain),true);
 assert.deepEqual(await list(db,a,P,a),[aMain,thumb(aMain)].sort());
 const aSpare=await stored(db,P,`${a}/${uuid()}.jpg`);
 assert.equal(await remove(db,a,P,aSpare),true);assert.equal(await remove(db,a,P,thumb(aSpare)),true);assert.equal(await exists(db,P,aSpare),false);
 assert.equal(await overwrite(db,a,P,aMain),false);
 pass('A client uploads, reads, lists and deletes inside their own progress folder; overwriting or moving a file is refused');

 // --- Progress photos: another client's folder ----------------------------------------------------
 const bMain=await stored(db,P,`${b}/${uuid()}.jpg`);
 assert.equal(await read(db,a,P,bMain),false,'A reads B');
 assert.deepEqual(await list(db,a,P,b),[],'A lists B');
 assert.equal(await remove(db,a,P,bMain),false,'A deletes B');assert.equal(await exists(db,P,bMain),true);
 assert.equal(await upload(db,a,P,`${b}/${uuid()}.jpg`),false,'A uploads into B');
 assert.equal(await overwrite(db,a,P,bMain),false,'A overwrites B');
 assert.equal(await read(db,b,P,aMain),false,'B reads A');
 assert.deepEqual(await list(db,b,P,a),[],'B lists A');
 assert.equal(await remove(db,b,P,aMain),false,'B deletes A');assert.equal(await exists(db,P,aMain),true);
 pass("One client cannot read, sign a link for, list, delete, overwrite or upload into another client's progress folder");

 // --- Progress photos: the coach ------------------------------------------------------------------
 assert.equal(await read(db,coach,P,aMain),true);assert.equal(await read(db,coach,P,bMain),true);
 assert.deepEqual(await list(db,coach,P,a),[aMain,thumb(aMain)].sort());
 const coachForA=`${a}/${uuid()}.jpg`;
 assert.equal(await upload(db,coach,P,coachForA),true);assert.equal(await upload(db,coach,P,thumb(coachForA)),true);
 assert.equal(await upload(db,coach,P,`${coach}/${uuid()}.jpg`),false,'coach folder is not a client');
 assert.equal(await upload(db,coach,P,`${uuid()}/${uuid()}.jpg`),false,'unknown folder');
 const bSpare=await stored(db,P,`${b}/${uuid()}.jpg`);
 assert.equal(await remove(db,coach,P,bSpare),true);assert.equal(await exists(db,P,bSpare),false);
 assert.equal(await overwrite(db,coach,P,bMain),false);
 pass("The coach reads and lists every client's progress folder, uploads into a client's folder only, and can delete a client's progress photo");

 // --- Progress photos: no progress feature, paused, expired, signed out ---------------------------
 const n=ids.noprog,nMain=await stored(db,P,`${n}/${uuid()}.jpg`);
 assert.equal(await upload(db,n,P,`${n}/${uuid()}.jpg`),false);assert.equal(await read(db,n,P,nMain),false);
 assert.equal(await remove(db,n,P,nMain),false);assert.equal(await exists(db,P,nMain),true);
 for(const key of ['paused','expired']){
  const uid=ids[key],main=await stored(db,P,`${uid}/${uuid()}.jpg`);
  assert.equal(await upload(db,uid,P,`${uid}/${uuid()}.jpg`),false,key+' upload');
  assert.equal(await read(db,uid,P,main),false,key+' read');assert.deepEqual(await list(db,uid,P,uid),[],key+' list');
  assert.equal(await remove(db,uid,P,main),false,key+' delete');assert.equal(await exists(db,P,main),true);
 }
 assert.equal(await read(db,null,P,aMain),false);assert.deepEqual(await list(db,null,P,a),[]);
 assert.equal(await upload(db,null,P,`${a}/${uuid()}.jpg`),false);
 assert.equal(await remove(db,null,P,aMain),false);assert.equal(await exists(db,P,aMain),true);
 pass('Without the progress feature, with a paused or expired account, or signed out: no upload, read, listing or delete of progress photos');

 // --- File names --------------------------------------------------------------------------------
 for(const bad of [`${a}/photo.jpg`,`${a}/${uuid()}.png`,`${a}/${uuid()}.jpeg`,`${a}/x/${uuid()}.jpg`,`${a}/${uuid().toUpperCase()}.jpg`,`${uuid()}.jpg`,`${a}/${uuid()}.jpg.exe`,`${a}/${uuid()}.thumb.thumb.jpg`])
  assert.equal(await upload(db,a,P,bad),false,bad);
 assert.equal(await upload(db,a,P,`${a}/${uuid()}.webp`),true);
 pass('Progress uploads must be {client id}/{uuid}.jpg|webp or its .thumb: names, other extensions and subfolders are refused');

 // --- Coach media ---------------------------------------------------------------------------------
 const ex=`exercises/${uuid()}.jpg`;
 for(const name of [ex,thumb(ex),`recipes/${uuid()}.jpg`,`articles/${uuid()}.jpg`])assert.equal(await upload(db,coach,C,name),true,name);
 for(const name of [`photos/${uuid()}.jpg`,`exercises/${uuid()}.png`,`${a}/${uuid()}.jpg`])assert.equal(await upload(db,coach,C,name),false,name);
 assert.equal(await upload(db,a,C,`exercises/${uuid()}.jpg`),false);
 assert.equal(await read(db,a,C,ex),true);assert.equal(await read(db,n,C,ex),true);
 for(const key of ['paused','expired'])assert.equal(await read(db,ids[key],C,ex),false,key);
 assert.equal(await read(db,null,C,ex),false);
 assert.equal(await remove(db,a,C,ex),false);assert.equal(await overwrite(db,coach,C,ex),false);
 const exSpare=await stored(db,C,`articles/${uuid()}.jpg`);assert.equal(await remove(db,coach,C,exSpare),true);
 assert.equal(await upload(db,a,P,`exercises/${uuid()}.jpg`),false);assert.equal(await upload(db,coach,P,`exercises/${uuid()}.jpg`),false);
 pass('Coach media: only the coach uploads (exercises/, recipes/, articles/) and deletes; every ready account reads; paused, expired and signed-out users get nothing');

 // --- SQL cannot delete stored files ------------------------------------------------------------
 await assert.rejects(()=>db.query('delete from storage.objects where bucket_id=$1 and name=$2',[P,aMain]),/Direct deletion from storage tables is not allowed/);
 assert.equal(await exists(db,P,aMain),true);
 pass('A plain SQL delete on storage.objects is refused (Supabase protect_delete), so files are removed only through the Storage API');

 // --- panda_save: progress photo records --------------------------------------------------------
 const good=photo(a,aMain);
 await save(db,a,[{kind:'photos',id:good.id,data:good,revision:0}]);
 assert.deepEqual((await one(db,"select data from panda_records where kind='photos' and id=$1",[good.id])).data,{...good,uploaded_by:'client'});
 const noThumb=`${a}/${uuid()}.jpg`;await db.query('insert into storage.objects(bucket_id,name) values($1,$2)',[P,noThumb]);
 const rejects=async(uid,changes,pattern,label)=>{await assert.rejects(()=>save(db,uid,changes),pattern,label);};
 const p1=photo(a,noThumb);await rejects(a,[{kind:'photos',id:p1.id,data:p1,revision:0}],/did not finish uploading/,'thumbnail missing');
 const p2=photo(a,`${a}/${uuid()}.jpg`);await rejects(a,[{kind:'photos',id:p2.id,data:p2,revision:0}],/did not finish uploading/,'not uploaded');
 const p3=photo(a,bMain);await rejects(a,[{kind:'photos',id:p3.id,data:p3,revision:0}],/Invalid progress photo/,"B's path");
 const p4=photo(a,thumb(aMain));await rejects(a,[{kind:'photos',id:p4.id,data:p4,revision:0}],/Invalid progress photo/,'thumbnail as path');
 const p5={id:'photo_b64',client_id:a,date:'2026-12-01',pose:'Front',data:'data:image/jpeg;base64,/9j/AAAA'};await rejects(a,[{kind:'photos',id:p5.id,data:p5,revision:0}],/now uploaded as files/,'base64');
 const p6=photo(a,aMain,{data:'data:image/jpeg;base64,/9j/AAAA'});await rejects(a,[{kind:'photos',id:p6.id,data:p6,revision:0}],/now uploaded as files/,'path plus base64');
 const p7=photo(a,aMain,{note:'x'});await rejects(a,[{kind:'photos',id:p7.id,data:p7,revision:0}],/Invalid progress photo/,'extra field');
 const p8=photo(a,`exercises/${uuid()}.jpg`);await rejects(a,[{kind:'photos',id:p8.id,data:p8,revision:0}],/Invalid progress photo/,'coach media path');
 const forA=photo(a,coachForA);await save(db,coach,[{kind:'photos',id:forA.id,data:forA,revision:0}]);
 const bad=photo(b,aMain);await rejects(coach,[{kind:'photos',id:bad.id,data:bad,revision:0}],/Invalid progress photo/,"coach: A's path on B's record");
 pass("panda_save takes a progress photo record only with a path in the owner's folder whose file and thumbnail are stored; image data, thumbnails, other folders and extra fields are refused");

 // --- Who added a photo (migration 034): set by the server, never by the browser ---------------------
 const by=async rid=>(await one(db,"select data->>'uploaded_by' u from panda_records where kind='photos' and id=$1",[rid])).u;
 const fromClient=photo(a,await stored(db,P,`${a}/${uuid()}.jpg`),{uploaded_by:'coach'});
 await save(db,a,[{kind:'photos',id:fromClient.id,data:fromClient,revision:0}]);
 const fromCoach=photo(a,await stored(db,P,`${a}/${uuid()}.jpg`),{uploaded_by:'client'});
 await save(db,coach,[{kind:'photos',id:fromCoach.id,data:fromCoach,revision:0}]);
 assert.equal(await by(fromClient.id),'client','client upload claiming coach');assert.equal(await by(fromCoach.id),'coach','coach upload claiming client');
 assert.equal(await by(forA.id),'coach');
 await save(db,coach,[{kind:'photos',id:fromClient.id,data:{...fromClient,pose:'Side',uploaded_by:'coach'},revision:await rev(db,'photos',fromClient.id)}]);
 assert.equal(await by(fromClient.id),'client','a later save keeps the first value');
 await save(db,a,[{kind:'photos',id:fromCoach.id,data:{...fromCoach,uploaded_by:'client'},revision:await rev(db,'photos',fromCoach.id)}]);
 assert.equal(await by(fromCoach.id),'coach','the client cannot relabel a coach upload');
 const direct=photo(a,await stored(db,P,`${a}/${uuid()}.jpg`));
 await assert.rejects(()=>db.query("insert into panda_records(kind,id,owner_id,data) values('photos',$1,$2,$3)",[direct.id,a,JSON.stringify(direct)]),/Only the client or the coach can add a progress photo/);
 pass('Each progress photo records who added it (client or coach), set by the database from the signed-in account: a value sent by the browser is replaced, later saves keep the first value, and a write by anyone else is refused');

 // --- panda_save: coach images --------------------------------------------------------------------
 const rMain=await stored(db,C,`recipes/${uuid()}.jpg`),rid='recipe-image:test1';
 await save(db,coach,[{kind:'recipe_images',id:rid,data:{id:rid,image:rMain},revision:0}]);
 for(const [image,why] of [['data:image/jpeg;base64,/9j/AAAA','base64'],[ex,'exercises folder'],[`recipes/${uuid()}.jpg`,'not uploaded'],[thumb(rMain),'thumbnail']])
  await rejects(coach,[{kind:'recipe_images',id:'recipe-image:test2',data:{id:'recipe-image:test2',image},revision:0}],/Invalid recipe photograph|did not finish uploading/,why);
 const edits=(await one(db,"select data from panda_records where kind='settings' and id='exercise_edits'")).data;
 const custom=image=>({...edits,custom_ex_media:{exercise_id:'custom_ex_media',name:'Test press',muscle_groups:['Chest'],instructions:['Press'],photos:{neutral:image}}});
 await save(db,coach,[{kind:'settings',id:'exercise_edits',data:custom(ex),revision:await rev(db,'settings','exercise_edits')}]);
 for(const [image,why] of [['data:image/jpeg;base64,/9j/AAAA','base64'],[rMain,'recipes folder'],[`exercises/${uuid()}.jpg`,'not uploaded']])
  await rejects(coach,[{kind:'settings',id:'exercise_edits',data:custom(image),revision:await rev(db,'settings','exercise_edits')}],/Invalid uploaded photograph|did not finish uploading/,why);
 const article=await one(db,"select id,data,revision from panda_records where kind='articles' order by id limit 1");
 const artMain=await stored(db,C,`articles/${uuid()}.jpg`);
 await save(db,coach,[{kind:'articles',id:article.id,data:{...article.data,photos:{cover:{neutral:artMain},chapters:{'0':{neutral:'',female:artMain}}}},revision:Number(article.revision)}]);
 for(const [photos,why] of [[{cover:{neutral:'data:image/jpeg;base64,/9j/AAAA'}},'base64 cover'],[{cover:{neutral:ex}},'exercise image as cover'],[{chapters:{'1':{male:rMain}}},'recipe image in chapter']])
  await rejects(coach,[{kind:'articles',id:article.id,data:{...article.data,photos},revision:await rev(db,'articles',article.id)}],/Invalid uploaded photograph/,why);
 await rejects(a,[{kind:'recipe_images',id:'recipe-image:test3',data:{id:'recipe-image:test3',image:rMain},revision:0}],/Access denied/,'client writes coach media record');
 assert.equal((await one(db,"select to_regprocedure('panda_private.validate_photo_variants(jsonb)') is null gone")).gone,true);
 assert.equal((await one(db,"select pg_get_functiondef('public.panda_save(jsonb,text)'::regprocedure) ~ 'data:image' b64")).b64,false);
 pass('Recipe, meal, exercise and article images must be coach-media paths in their own folder (recipes/, exercises/, articles/) with the file stored; base64 is refused and the old base64 validator is gone');

 // --- Removed paths are queued ------------------------------------------------------------------
 await clearTrash(db);
 await save(db,a,[{kind:'photos',id:good.id,data:null,revision:await rev(db,'photos',good.id)}]);
 assert.deepEqual(await trash(db),[`${P}:${aMain}`,`${P}:${thumb(aMain)}`].sort());
 await clearTrash(db);
 const rNew=await stored(db,C,`recipes/${uuid()}.jpg`);
 await save(db,coach,[{kind:'recipe_images',id:rid,data:{id:rid,image:rNew},revision:await rev(db,'recipe_images',rid)}]);
 assert.deepEqual(await trash(db),[`${C}:${rMain}`,`${C}:${thumb(rMain)}`].sort());
 await clearTrash(db);
 const {custom_ex_media,...withoutCustom}=(await one(db,"select data from panda_records where kind='settings' and id='exercise_edits'")).data;
 await save(db,coach,[{kind:'settings',id:'exercise_edits',data:withoutCustom,revision:await rev(db,'settings','exercise_edits')}]);
 assert.deepEqual(await trash(db),[`${C}:${ex}`,`${C}:${thumb(ex)}`].sort());
 await clearTrash(db);
 // An unrelated save queues nothing; the article keeps its image.
 await save(db,coach,[{kind:'articles',id:article.id,data:{...(await one(db,"select data from panda_records where kind='articles' and id=$1",[article.id])).data,title:'Renamed'},revision:await rev(db,'articles',article.id)}]);
 assert.deepEqual(await trash(db),[]);
 // Deleting a client account removes their records through the cascade; their photo paths are queued.
 const bPhoto=photo(b,bMain);await save(db,b,[{kind:'photos',id:bPhoto.id,data:bPhoto,revision:0}]);
 await db.query('delete from auth.users where id=$1',[b]);
 assert.equal((await one(db,'select count(*)::int n from panda_records where owner_id=$1',[b])).n,0);
 assert.deepEqual(await trash(db),[`${P}:${bMain}`,`${P}:${thumb(bMain)}`].sort());
 assert.equal(await exists(db,P,bMain),true,'the file itself stays until the sweep or the delete action removes it');
 await as(db,a,()=>assert.rejects(()=>db.query('select * from panda_private.media_trash'),/permission denied/));
 await as(db,coach,()=>assert.rejects(()=>db.query('select * from panda_private.media_trash'),/permission denied/));
 pass('Every path that stops being referenced (photo deleted, image replaced, exercise removed, client account deleted) is queued with its thumbnail; unrelated saves queue nothing; signed-in users cannot read the queue');

 // --- Re-run -------------------------------------------------------------------------------------
 const migration=migrations.find(([f])=>f.endsWith('_media_storage.sql'))[1];
 const fns=async()=>(await db.query("select p.oid::regprocedure::text f, md5(pg_get_functiondef(p.oid)) h from pg_proc p where p.oid in ('public.panda_save(jsonb,text)'::regprocedure,'panda_private.validate_studio_entry()'::regprocedure) order by 1")).rows;
 const before=JSON.stringify(await fns());
 await db.exec(migration);
 assert.equal(JSON.stringify(await fns()),before);
 assert.equal((await one(db,"select count(*)::int n from pg_policy where polrelid='storage.objects'::regclass")).n,6);
 assert.equal((await one(db,'select count(*)::int n from storage.buckets')).n,2);
 pass('Migration 033 re-runs without patching panda_save or validate_studio_entry twice; still 6 storage rules and 2 buckets');
 await db.close();

 // --- Versioning must be off -------------------------------------------------------------------------
 const v=await install(PGlite,bootstrap,migrations,migrations.find(([f])=>f.endsWith('_media_storage.sql'))[0]);
 await v.exec("insert into storage.buckets(id,name,versioning_status) values('progress-photos','progress-photos','ENABLED')");
 await assert.rejects(()=>v.exec(migration),/Versioning is on for bucket\(s\) progress-photos/);
 await v.exec('rollback');
 assert.equal((await v.query("select count(*)::int n from pg_policy where polrelid='storage.objects'::regclass")).rows[0].n,0);
 await v.close();
 pass('Migration 033 stops, changing nothing, if bucket versioning is on (deleted photos would be kept as old versions)');
}

module.exports={sql,storageStandIn,helpers:{install,accounts,ids,uuid,thumb,as,one,save,stored,photo,trash,exists,profile}};
