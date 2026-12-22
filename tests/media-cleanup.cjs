// Removing stored files and deleting a client (migration 035), against PGlite with every migration and the
// storage stand-in from media-storage.cjs. Also runs the panda-media-sweep handler (the Edge Function's
// own code) against that database, with a stand-in for the REST and Storage APIs as the secret key.
// Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {helpers:{install,accounts,ids,uuid,thumb,as,one,save,stored,photo,trash,exists}}=require('./media-storage.cjs');

const P='progress-photos',C='coach-media';
const KEY='k'.repeat(24)+'0123456789abcdef0123456789abcdef';
const rev=async(db,kind,rid)=>Number((await one(db,'select revision from panda_records where kind=$1 and id=$2',[kind,rid]))?.revision||0);
const count=async(db,sql,args)=>(await one(db,sql,args)).n;
const invoice=(client,n)=>({id:'invoice_'+n,client_id:client,number:'INV-'+n,date:'2026-12-01',lines:[{name:'Coaching',quantity:1,price:500}],discount:0,tax:5,currency:'AED',notes:''});
const age=(db,bucket,name,hours)=>db.query(`update storage.objects set created_at=now()-make_interval(hours=>$3) where bucket_id=$1 and name=$2`,[bucket,name,hours]);
const del=async(db,fn)=>{await db.exec("set storage.allow_delete_query='true'");try{return await fn();}finally{await db.exec("reset storage.allow_delete_query");}};

async function sql({PGlite,bootstrap,migrations,root},pass){
 const db=await install(PGlite,bootstrap,migrations);await accounts(db);
 const {coach,a,b}=ids;
 try{
  // --- Delete client and all data ---------------------------------------------------------------------
  const aPhoto=await stored(db,P,`${a}/${uuid()}.jpg`),aLost=`${a}/${uuid()}.jpg`,bPhoto=await stored(db,P,`${b}/${uuid()}.jpg`);
  await db.query('insert into storage.objects(bucket_id,name) values($1,$2)',[P,aLost]);   // an upload whose save never finished
  const pa=photo(a,aPhoto),pb=photo(b,bPhoto);
  await save(db,a,[{kind:'photos',id:pa.id,data:pa,revision:0}]);await save(db,b,[{kind:'photos',id:pb.id,data:pb,revision:0}]);
  for(const [client,n] of [[a,1],[a,2],[b,3]])await db.query("insert into panda_records(kind,id,owner_id,data) values('invoices',$1,$2,$3)",['invoice_'+n,client,JSON.stringify(invoice(client,n))]);
  await db.query(`update panda_records set data=data||'{"email":"client.a@example.invalid"}' where kind='clients' and id=$1`,[a]);
  const thread=(await one(db,'insert into panda_chat_threads(coach_id,client_id) values($1,$2) returning id',[coach,a])).id;
  await db.query("insert into panda_chat_messages(thread_id,sender_id,request_id,body) values($1,$2,gen_random_uuid(),'Hello')",[thread,a]);
  const order={order_ref:'web-1001',email_norm:'client.a@example.invalid',name:'Client 02',slug:'level-1-4-weeks',request_hash:'a'.repeat(64),username:'client.a',user_id:a,paid_at:'2026-11-30T10:00:00Z',amount:500,currency:'AED',access_start_due_at:'2026-12-14T10:00:00Z'};
  await db.query(`insert into panda_signups(order_ref,email_norm,name,slug,request_hash,username,user_id,paid_at,amount,currency,access_start_due_at) select order_ref,email_norm,name,slug,request_hash,username,user_id,paid_at,amount,currency,access_start_due_at from jsonb_populate_record(null::panda_signups,$1)`,[JSON.stringify(order)]);
  await db.query("insert into panda_setup_tokens(id,user_id,token_hash,purpose,order_ref,expires_at) values(gen_random_uuid(),$1,$2,'website_signup','web-1001',now()+interval '1 day')",[a,'b'.repeat(64)]);
  const orderBefore=await one(db,'select to_jsonb(s) j from panda_signups s where order_ref=$1',['web-1001']);
  const bBefore=await one(db,'select count(*)::int n, md5(string_agg(kind||id||data::text,\'|\' order by kind,id)) h from panda_records where owner_id=$1',[b]);
  const call=(uid,user,name)=>as(db,uid,async()=>(await one(db,'select panda_delete_client($1,$2) r',[user,name])).r);

  await assert.rejects(()=>call(null,a,'Client 02'),/permission denied/,'signed out');
  await assert.rejects(()=>call(a,a,'Client 02'),/Coach access required/,'a client');
  await assert.rejects(()=>call(b,a,'Client 02'),/Coach access required/,'another client');
  await assert.rejects(()=>call(coach,a,'Client 2'),/Type the client's name exactly/,'wrong name');
  await assert.rejects(()=>call(coach,a,'client 02'),/Type the client's name exactly/,'case matters');
  await assert.rejects(()=>call(coach,a,''),/Type the client's name exactly/,'no name');
  await assert.rejects(()=>call(coach,coach,'coach'),/Choose an existing client/,'the coach themself');
  await assert.rejects(()=>call(coach,uuid(),'Client 02'),/Choose an existing client/,'unknown account');
  assert.equal(await count(db,'select count(*)::int n from panda_accounts where user_id=$1',[a]),1,'nothing deleted by a refused call');
  await db.exec('delete from panda_private.media_trash');
  const eventsBefore=await count(db,'select count(*)::int n from panda_events where owner_id is null');

  const r=await call(coach,a,'  Client   02 ');
  assert.equal(r.username,'client.a');assert.equal(r.invoices_kept,2);
  assert.deepEqual(r.files,[aLost,aPhoto,thumb(aPhoto)].sort(),'the client\'s files are returned for the portal to delete straight away');
  for(const [table,col] of [['auth.users','id'],['panda_accounts','user_id'],['panda_records','owner_id'],['panda_events','owner_id'],['panda_events','actor_id'],['panda_chat_threads','client_id'],['panda_chat_messages','sender_id'],['panda_setup_tokens','user_id']])
   assert.equal(await count(db,`select count(*)::int n from ${table} where ${col}=$1`,[a]),0,table+'.'+col);
  assert.equal(await count(db,"select count(*)::int n from panda_records where kind='clients' and id=$1",[a]),0);
  const kept=(await db.query("select owner_id,data from panda_records where kind='invoices' and data->>'client_id'=$1 order by id",[a])).rows;
  assert.equal(kept.length,2);
  for(const k of kept){assert.equal(k.owner_id,coach);assert.equal(k.data.client_deleted.name,'Client 02');assert.equal(k.data.client_deleted.email,'client.a@example.invalid');assert.match(k.data.client_deleted.at,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);assert.equal(k.data.lines[0].price,500);}
  const log=(await db.query('select actor_id,owner_id,label,at from panda_events where owner_id is null order by id desc limit 1')).rows[0];
  assert.equal(await count(db,'select count(*)::int n from panda_events where owner_id is null'),eventsBefore+1);
  assert.equal(log.actor_id,coach);assert.equal(log.label,`Deleted client account client.a (user id ${a}) and all their data`);assert(Date.now()-new Date(log.at).getTime()<120000);
  assert.doesNotMatch(log.label,/Client 02|example\.invalid|Strength|70/,'no name, email or health data in the log');
  assert.deepEqual((await one(db,'select to_jsonb(s) j from panda_signups s where order_ref=$1',['web-1001'])).j,orderBefore.j,'the website order is unchanged');
  assert.deepEqual(await one(db,'select count(*)::int n, md5(string_agg(kind||id||data::text,\'|\' order by kind,id)) h from panda_records where owner_id=$1',[b]),bBefore,'another client is untouched');
  assert.equal(await exists(db,P,bPhoto),true);
  assert.deepEqual(await trash(db),[`${P}:${aPhoto}`,`${P}:${thumb(aPhoto)}`].sort(),'the deleted photo record queues its files for the sweep');
  // The kept invoices are read-only: they cannot be changed or removed through the portal.
  const inv1=await rev(db,'invoices','invoice_1');await assert.rejects(()=>save(db,coach,[{kind:'invoices',id:'invoice_1',data:{...kept[0].data,notes:'Changed'},revision:inv1}]),/Record owner cannot change|deleted client and cannot be changed/);
  await assert.rejects(()=>save(db,coach,[{kind:'invoices',id:'invoice_1',data:{...kept[0].data,client_id:coach,notes:'Changed'},revision:inv1}]),/./,'not by naming the coach as the client either');
  await assert.rejects(()=>db.query("update panda_records set data=data||'{\"notes\":\"x\"}' where kind='invoices' and id='invoice_1'"),/deleted client and cannot be changed/,'nor directly in SQL');
  const inv2=await rev(db,'invoices','invoice_2');await assert.rejects(()=>save(db,coach,[{kind:'invoices',id:'invoice_2',data:null,revision:inv2}]),/./,'nor removed through the portal');
  assert.equal(await count(db,"select count(*)::int n from panda_records where kind='invoices' and data ? 'client_deleted'"),2);
  await assert.rejects(()=>call(coach,a,'Client 02'),/Choose an existing client/,'already deleted');
  pass('Delete client and all data: only the coach, only with the client\'s name typed exactly (spacing aside); in one step the account, sign-in, records, events, chat and setup links are gone, invoices stay with the coach (name and email kept, read-only), the activity log records who, when and which account with no name or health data, website orders and other clients are untouched, and the client\'s files are listed and queued');

  // --- The queue -------------------------------------------------------------------------------------
  await db.exec('delete from panda_private.media_trash');
  const svc=fn=>db.exec('set role service_role').then(fn).finally(()=>db.exec('reset role'));
  for(const [uid,label] of [[null,'signed out'],[coach,'coach'],[b,'client']])
   for(const q of ['select * from panda_media_trash_take(10)',"select panda_media_trash_done('progress-photos','{}')",'select * from panda_media_orphans(10)',"select panda_media_sweep_authorized('x')"])
    await as(db,uid,()=>assert.rejects(()=>db.query(q),/permission denied/,label+': '+q));
  const rid='recipe-image:sweep',x=await stored(db,C,`recipes/${uuid()}.jpg`),y=await stored(db,C,`recipes/${uuid()}.jpg`);
  await save(db,coach,[{kind:'recipe_images',id:rid,data:{id:rid,image:x},revision:0}]);
  await save(db,coach,[{kind:'recipe_images',id:rid,data:{id:rid,image:y},revision:await rev(db,'recipe_images',rid)}]);   // x replaced: queued
  await save(db,coach,[{kind:'recipe_images',id:'recipe-image:sweep2',data:{id:'recipe-image:sweep2',image:x},revision:0}]);   // x used again
  await save(db,b,[{kind:'photos',id:pb.id,data:null,revision:await rev(db,'photos',pb.id)}]);   // b's photo deleted: queued
  assert.deepEqual(await trash(db),[`${C}:${x}`,`${C}:${thumb(x)}`,`${P}:${bPhoto}`,`${P}:${thumb(bPhoto)}`].sort());
  const taken=await svc(async()=>(await db.query('select bucket,name from panda_media_trash_take(500)')).rows.map(r=>r.bucket+':'+r.name).sort());
  assert.deepEqual(taken,[`${P}:${bPhoto}`,`${P}:${thumb(bPhoto)}`].sort(),'a path used again is not handed out');
  assert.deepEqual(await trash(db),[`${P}:${bPhoto}`,`${P}:${thumb(bPhoto)}`].sort(),'and it leaves the queue');
  assert.equal(await svc(async()=>(await one(db,'select panda_media_trash_done($1,$2) n',[P,[bPhoto,thumb(bPhoto)]])).n),0,'files still stored: they stay queued');
  await del(db,()=>db.query('delete from storage.objects where bucket_id=$1 and name=any($2)',[P,[bPhoto,thumb(bPhoto)]]));
  assert.equal(await svc(async()=>(await one(db,'select panda_media_trash_done($1,$2) n',[P,[bPhoto,thumb(bPhoto)]])).n),2);
  assert.deepEqual(await trash(db),[]);
  // After a save the portal asks which paths no record uses; only those files are deleted straight away.
  const unused=(uid,list)=>as(db,uid,async()=>(await one(db,'select panda_media_unused($1::text[]) r',[list])).r);
  const gone=`recipes/${uuid()}.jpg`;
  assert.deepEqual(await unused(coach,[x,y,gone,thumb(gone),'junk',gone]),[gone],'only unused, well-formed main paths');
  assert.equal((await unused(b,[`${b}/${uuid()}.jpg`])).length,1);
  await assert.rejects(()=>unused(ids.paused,[gone]),/Access denied/,'paused account');
  await assert.rejects(()=>unused(null,[gone]),/permission denied/,'signed out');
  await assert.rejects(()=>unused(coach,Array.from({length:201},()=>gone)),/Too many paths/);
  pass('The sweep queue: only the service role can use it; the portal can only ask which of its own paths no record uses; a queued path that a record uses again is dropped, not deleted; a path leaves the queue only once its file is really gone');

  // --- Orphans -----------------------------------------------------------------------------------------
  const old=await stored(db,C,`recipes/${uuid()}.jpg`),fresh=await stored(db,C,`recipes/${uuid()}.jpg`);
  for(const n of [old,thumb(old),aLost,y,thumb(y)])await age(db,n.startsWith('recipes/')?C:P,n,25);
  for(const n of [fresh,thumb(fresh)])await age(db,C,n,23);
  const orphans=await svc(async()=>(await db.query('select bucket,name from panda_media_orphans(1000)')).rows.map(r=>r.bucket+':'+r.name).sort());
  for(const n of [`${C}:${old}`,`${C}:${thumb(old)}`,`${P}:${aLost}`])assert(orphans.includes(n),'orphan '+n);
  for(const n of [`${C}:${fresh}`,`${C}:${thumb(fresh)}`,`${C}:${y}`,`${C}:${thumb(y)}`,`${C}:${x}`])assert(!orphans.includes(n),'not an orphan '+n);
  pass('Orphans: files more than 24 hours old that no record uses (main file or thumbnail); a younger file (an upload in progress) and any file a record uses are never listed');

  // --- The sweep key and the schedule -------------------------------------------------------------------
  const authorized=k=>svc(async()=>(await one(db,'select panda_media_sweep_authorized($1) ok',[k])).ok);
  assert.equal(await authorized(KEY),false,'no key set yet');
  await db.query("insert into panda_private.media_sweep_auth(key_hash) values(sha256(convert_to($1,'UTF8')))",[KEY]);
  assert.equal(await authorized(KEY),true);assert.equal(await authorized(KEY.slice(0,-1)+'x'),false);assert.equal(await authorized('short'),false);assert.equal(await authorized(null),false);
  await assert.rejects(()=>db.query("select panda_private.media_sweep_schedule('https://example.com/x')"),/Use https:\/\/<project ref>\.supabase\.co/);
  await assert.rejects(()=>db.query("select panda_private.media_sweep_schedule('https://abcdefghijklmnopqrst.supabase.co/functions/v1/panda-media-sweep')"),/Vault is not available/);
  for(const uid of [coach,b])await as(db,uid,()=>assert.rejects(()=>db.query("select panda_private.media_sweep_schedule('https://abcdefghijklmnopqrst.supabase.co/functions/v1/panda-media-sweep')"),/permission denied/));
  pass('The sweep key: only its SHA-256 is stored, the right key is accepted and any other refused; the schedule function takes only the project\'s own function URL and cannot be run by signed-in users');

  // --- The Edge Function's handler --------------------------------------------------------------------------
  const {createHandler}=await import(pathToFileURL(path.join(root,'supabase/functions/panda-media-sweep/handler.js')).href);
  const calls=[];let failDelete=false;
  // REST and Storage as the secret key (the service role); the Storage delete is the API's, so it may delete.
  const fetch=async(url,options={})=>{
   const u=new URL(url),body=options.body?JSON.parse(options.body):undefined;calls.push(options.method+' '+u.pathname);
   assert.equal(options.headers.apikey,'sb_secret_test');assert.equal(options.headers.Authorization,undefined);
   let status=200,data;
   if(u.pathname.startsWith('/rest/v1/rpc/')){const fn=u.pathname.slice(13),args=Object.keys(body);
    data=await svc(async()=>{const res=await db.query(`select * from ${fn}(${args.map((k,i)=>`${k}=>$${i+1}`).join(',')})`,args.map(k=>body[k]));return fn==='panda_media_sweep_authorized'||fn==='panda_media_trash_done'?Object.values(res.rows[0])[0]:res.rows;});}
   else if(u.pathname.startsWith('/storage/v1/object/')&&options.method==='DELETE'){
    if(failDelete){status=500;data={message:'down'};}
    else{const bucket=decodeURIComponent(u.pathname.slice(19));data=(await del(db,()=>db.query('delete from storage.objects where bucket_id=$1 and name=any($2) returning name',[bucket,body.prefixes]))).rows;}}
   else{status=404;data={message:'not found'};}
   return {ok:status<300,status,text:async()=>JSON.stringify(data)};
  };
  const handle=createHandler({env:{SUPABASE_URL:'https://test.supabase.co',SUPABASE_SECRET_KEYS:JSON.stringify({default:'sb_secret_test'})},fetch});
  const run=async(task,key=KEY)=>{const res=await handle(new Request('https://f.test/panda-media-sweep',{method:'POST',headers:{'x-panda-sweep-key':key,'Content-Type':'application/json'},body:JSON.stringify({task})}));return {status:res.status,body:await res.json()};};
  const quiet=console.log;console.log=()=>{};const loud=console.error;console.error=()=>{};
  try{
   assert.equal((await run('queue','wrong-key-'.repeat(4))).status,401);assert.equal((await run('queue','')).status,401);
   assert.equal((await handle(new Request('https://f.test/x',{method:'GET'}))).status,405);
   assert.equal((await run('everything')).status,400);
   assert.equal(calls.some(c=>c.startsWith('DELETE')),false,'nothing deleted without the key');
   // Queue: the recipe image is replaced; its old file is queued and deleted, the new one stays.
   const z=await stored(db,C,`recipes/${uuid()}.jpg`);
   await save(db,coach,[{kind:'recipe_images',id:rid,data:{id:rid,image:z},revision:await rev(db,'recipe_images',rid)}]);
   assert.deepEqual(await trash(db),[`${C}:${y}`,`${C}:${thumb(y)}`].sort());
   failDelete=true;let res=await run('queue');
   assert.equal(res.status,200);assert.equal(res.body.deleted,0);assert.equal(res.body.failed,2);
   assert.deepEqual(await trash(db),[`${C}:${y}`,`${C}:${thumb(y)}`].sort(),'a failed delete stays queued');
   failDelete=false;res=await run('queue');
   assert.deepEqual([res.status,res.body.task,res.body.deleted,res.body.failed],[200,'queue',2,0]);
   assert.equal(await exists(db,C,y),false);assert.equal(await exists(db,C,thumb(y)),false);assert.equal(await exists(db,C,z),true);assert.deepEqual(await trash(db),[]);
   // Orphans: the old unused files go; the fresh upload and everything in use stay.
   res=await run('orphans');
   assert.deepEqual([res.status,res.body.task,res.body.found,res.body.deleted],[200,'orphans',3,3]);
   for(const [bk,n] of [[C,old],[C,thumb(old)],[P,aLost]])assert.equal(await exists(db,bk,n),false,n);
   for(const [bk,n] of [[C,fresh],[C,thumb(fresh)],[C,x],[C,thumb(x)],[C,z],[C,thumb(z)]])assert.equal(await exists(db,bk,n),true,n);
   res=await run('orphans');assert.deepEqual([res.body.found,res.body.deleted],[0,0]);
  }finally{console.log=quiet;console.error=loud;}
  pass('panda-media-sweep (the Edge Function\'s handler): refuses calls without the right key; deletes queued files through the Storage API with the secret key and keeps a failed delete queued for the next run; deletes old unused files and never a fresh upload or a file in use');
  // --- Re-run ----------------------------------------------------------------------------------------------
  const migration=migrations.find(([f])=>f.endsWith('_media_cleanup.sql'))[1];
  const shape=async()=>JSON.stringify((await db.query("select p.oid::regprocedure::text f, md5(pg_get_functiondef(p.oid)) h from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname ~ '^(panda_media_|panda_delete_client|media_main|media_in_use|media_sweep_schedule|lock_deleted_client_invoice)' order by 1")).rows);
  const before=await shape();await db.exec(migration);
  assert.equal(await shape(),before);assert.equal(await count(db,"select count(*)::int n from pg_trigger where tgname='panda_lock_deleted_client_invoice'"),1);
  assert.equal(await svc(async()=>(await one(db,'select panda_media_sweep_authorized($1) ok',[KEY])).ok),true,'the sweep key survives a re-run');
  pass('Migration 035 can be run again: same functions, one trigger, the sweep key kept');
 }finally{await db.close();}
}
module.exports={sql};
