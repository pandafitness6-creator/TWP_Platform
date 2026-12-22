// Photo backup to Cloudflare R2 (scripts/media-backup.mjs), run as a real process against two stand-ins on
// this machine: one for the Supabase Storage API and one for R2's S3 API. The R2 stand-in checks every
// request's AWS Signature V4 and the body hash, so a badly signed request fails as it would on R2; the
// signer itself is checked against AWS's published examples. No real R2 bucket or credential is used.
// Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {pathToFileURL}=require('node:url');

const SECRET='sb_secret_backup_test_key',ACCOUNT='0123456789abcdef0123456789abcdef',BUCKET='coach-photo-backup';
const KEY_ID='r2-key-id-test',KEY_SECRET='r2-secret-test-value';
const uuid=()=>crypto.randomUUID();
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const day=offset=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10);

function listen(handler){return new Promise(resolve=>{const s=http.createServer((req,res)=>{const chunks=[];req.on('data',c=>chunks.push(c));req.on('end',()=>handler(req,res,Buffer.concat(chunks)).catch(err=>{res.writeHead(500);res.end(String(err));}));});s.listen(0,'127.0.0.1',()=>resolve(s));});}
const send=(res,status,body,type='application/json')=>{res.writeHead(status,{'Content-Type':type});res.end(typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body));};

// Supabase Storage: list (one folder level, folders have id null) and authenticated download, secret key only.
function supabase(files){
 return listen(async(req,res,body)=>{
  if(req.headers.apikey!==SECRET)return send(res,400,{statusCode:'403',error:'Unauthorized',message:'Invalid key'});
  const u=new URL(req.url,'http://x');let m=/^\/storage\/v1\/object\/list\/([a-z-]+)$/.exec(u.pathname);
  if(m&&req.method==='POST'){const {prefix,limit,offset}=JSON.parse(body);const level=new Map();
   for(const [k,f] of files)if(k.startsWith(m[1]+'/'+prefix)){const rest=k.slice(m[1].length+1+prefix.length),slash=rest.indexOf('/');
    if(slash<0)level.set(rest,{name:rest,id:uuid(),metadata:{size:f.body.length,mimetype:f.type}});else level.set(rest.slice(0,slash),{name:rest.slice(0,slash),id:null,metadata:null});}
   return send(res,200,[...level.values()].sort((a,b)=>a.name<b.name?-1:1).slice(offset,offset+limit));}
  m=/^\/storage\/v1\/object\/authenticated\/([a-z-]+)\/(.+)$/.exec(u.pathname);
  if(m&&req.method==='GET'){const f=files.get(m[1]+'/'+decodeURIComponent(m[2]));return f?send(res,200,f.body,f.type):send(res,400,{statusCode:'404',message:'Object not found'});}
  send(res,404,{message:'not found'});
 });
}
// R2 (S3 API): ListObjectsV2 (two keys per page, to exercise continuation), PutObject, CopyObject, DeleteObject.
function r2(objects,signV4,log){
 return listen(async(req,res,body)=>{
  const auth=/^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/auto\/s3\/aws4_request, SignedHeaders=([a-z0-9;-]+), Signature=([0-9a-f]{64})$/.exec(req.headers.authorization||'');
  const fail=(status,code)=>send(res,status,`<?xml version="1.0"?><Error><Code>${code}</Code></Error>`,'application/xml');
  if(!auth)return fail(403,'AccessDenied');
  if(auth[1]!==KEY_ID)return fail(403,'InvalidAccessKeyId');
  const hash=req.headers['x-amz-content-sha256'];if(hash!==sha(body))return fail(400,'XAmzContentSHA256Mismatch');
  const headers={};for(const n of auth[3].split(';'))if(!['host','x-amz-date','x-amz-content-sha256'].includes(n))headers[n]=req.headers[n];
  const xd=req.headers['x-amz-date'],now=new Date(`${xd.slice(0,4)}-${xd.slice(4,6)}-${xd.slice(6,8)}T${xd.slice(9,11)}:${xd.slice(11,13)}:${xd.slice(13,15)}Z`);
  const expected=signV4({method:req.method,url:'http://'+req.headers.host+req.url,headers,accessKeyId:KEY_ID,secretAccessKey:KEY_SECRET,now,payloadHash:hash}).Authorization;
  if(expected!==req.headers.authorization)return fail(403,'SignatureDoesNotMatch');
  if(Math.abs(Date.now()-now.getTime())>15*60000)return fail(403,'RequestTimeTooSkewed');
  const u=new URL(req.url,'http://x'),[,bucket,...rest]=u.pathname.split('/'),key=rest.map(decodeURIComponent).join('/');
  if(bucket!==BUCKET)return fail(404,'NoSuchBucket');
  log.push(req.method+(req.headers['x-amz-copy-source']?' copy':''));
  if(req.method==='GET'&&!key){const prefix=u.searchParams.get('prefix')||'',start=Number(u.searchParams.get('continuation-token')||0);
   const keys=[...objects.keys()].filter(k=>k.startsWith(prefix)).sort(),page=keys.slice(start,start+2),more=start+2<keys.length;
   const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
   return send(res,200,`<?xml version="1.0"?><ListBucketResult><IsTruncated>${more}</IsTruncated>${page.map(k=>`<Contents><Key>${esc(k)}</Key><Size>${objects.get(k).body.length}</Size></Contents>`).join('')}${more?`<NextContinuationToken>${start+2}</NextContinuationToken>`:''}</ListBucketResult>`,'application/xml');}
  if(req.method==='PUT'&&req.headers['x-amz-copy-source']){const from=req.headers['x-amz-copy-source'].split('/').slice(2).map(decodeURIComponent).join('/');const o=objects.get(from);if(!o)return fail(404,'NoSuchKey');objects.set(key,{...o});return send(res,200,'<CopyObjectResult/>','application/xml');}
  if(req.method==='PUT'){objects.set(key,{body,type:req.headers['content-type']});return send(res,200,'');}
  if(req.method==='DELETE'){objects.delete(key);res.writeHead(204);return res.end();}
  fail(400,'NotImplemented');
 });
}
function run(root,env){
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'panda-backup-cwd-'));
 return new Promise(resolve=>{const c=spawn(process.execPath,[path.resolve(root,'scripts/media-backup.mjs')],{cwd,env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot||'',...env}});let out='';
  c.stdout.on('data',d=>out+=d);c.stderr.on('data',d=>out+=d);
  c.on('close',status=>{const left=fs.readdirSync(cwd);fs.rmSync(cwd,{recursive:true,force:true});resolve({status,out,left});});});
}

async function sql({root},pass){
 const {signV4}=await import(pathToFileURL(path.join(root,'scripts/media-backup.mjs')).href);
 // The signer, against AWS's published Signature V4 examples for S3 (GET object, list objects, PUT object).
 const ex={accessKeyId:'AKIAIOSFODNN7EXAMPLE',secretAccessKey:'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',region:'us-east-1',now:new Date('2013-05-24T00:00:00Z')};
 const sig=h=>h.Authorization.split('Signature=')[1];
 assert.equal(sig(signV4({...ex,method:'GET',url:'https://examplebucket.s3.amazonaws.com/test.txt',headers:{range:'bytes=0-9'}})),'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
 assert.equal(sig(signV4({...ex,method:'GET',url:'https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J'})),'34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
 assert.equal(sig(signV4({...ex,method:'PUT',url:'https://examplebucket.s3.amazonaws.com/test%24file.text',headers:{date:'Fri, 24 May 2013 00:00:00 GMT','x-amz-storage-class':'REDUCED_REDUNDANCY'},body:'Welcome to Amazon S3.'})),'98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd');
 const source=fs.readFileSync(path.join(root,'scripts/media-backup.mjs'),'utf8');
 assert.doesNotMatch(source,/from ['"](node:)?fs(\/promises)?['"]|require\(['"](node:)?fs/,'the backup script does not touch the file system');
 pass('R2 signing matches AWS\'s published Signature V4 examples (GET, list, PUT); the backup script does not import the file system module');

 const a=uuid(),files=new Map(),objects=new Map(),log=[];
 const photo=n=>({body:crypto.randomBytes(2000+n),type:'image/jpeg'});
 const names=[`progress-photos/${a}/${uuid()}.jpg`,`progress-photos/${a}/${uuid()}.thumb.jpg`,`progress-photos/${uuid()}/${uuid()}.jpg`,`coach-media/recipes/${uuid()}.jpg`,`coach-media/exercises/${uuid()}.webp`];
 names.forEach((n,i)=>files.set(n,{...photo(i),type:n.endsWith('.webp')?'image/webp':'image/jpeg'}));
 const sb=await supabase(files),dest=await r2(objects,signV4,log);
 const env={PANDA_PUBLIC_SUPABASE_URL:`http://127.0.0.1:${sb.address().port}`,PANDA_BACKUP_SECRET_KEY:SECRET,PANDA_R2_ACCOUNT_ID:ACCOUNT,PANDA_R2_BUCKET:BUCKET,PANDA_R2_ACCESS_KEY_ID:KEY_ID,PANDA_R2_SECRET_ACCESS_KEY:KEY_SECRET,PANDA_R2_ENDPOINT:`http://127.0.0.1:${dest.address().port}`};
 const noNames=out=>{for(const n of names)assert(!out.includes(n.split('/').pop().split('.')[0]),'no file names in the output');};
 try{
  // Settings are checked before anything is read or written.
  for(const [change,message] of [[{PANDA_R2_BUCKET:''},/PANDA_R2_BUCKET is empty/],[{PANDA_R2_ACCOUNT_ID:'abc'},/32-character Cloudflare account id/],[{PANDA_BACKUP_SECRET_KEY:'sb_publishable_x'},/publishable key/],
   [{PANDA_R2_ENDPOINT:'https://evil.example.com'},/only point to a test server on this machine/],[{PANDA_PUBLIC_SUPABASE_URL:'http://abcdefghijklmnopqrst.supabase.co'},/must use https/],[{PANDA_R2_KEEP_REMOVED_DAYS:'0'},/from 1 to 3650/]]){
   const r=await run(root,{...env,...change});assert.equal(r.status,1,JSON.stringify(change));assert.match(r.out,message);
  }
  assert.equal(log.length,0,'nothing reached R2');
  pass('media:backup refuses to start with a missing or wrong setting (R2 bucket, account id, a publishable key, an R2 address that is not Cloudflare, plain http, retention); nothing is read or written');

  // First run: every file is copied, byte for byte, under <bucket>/<path>.
  let r=await run(root,env);
  assert.equal(r.status,0,r.out);assert.deepEqual(r.left,[],'nothing written in the working folder');
  assert.match(r.out,/5 files .* 5 copied, 0 already there, 0 moved to removed\/ \(kept 30 days\), 0 older removed files deleted, 0 failed\./);assert.match(r.out,/R2 holds exactly the files in Supabase/);
  assert.deepEqual([...objects.keys()].sort(),[...names].sort());
  for(const n of names){assert(objects.get(n).body.equals(files.get(n).body),n);assert.equal(objects.get(n).type,files.get(n).type);}
  noNames(r.out);
  // Second run: nothing to copy.
  log.length=0;r=await run(root,env);
  assert.equal(r.status,0);assert.match(r.out,/0 copied, 5 already there/);assert.equal(log.filter(x=>x==='PUT').length,0,'no upload when R2 already has the files');
  pass('media:backup copies both buckets straight to R2 (same bytes and type, under bucket/path), writes nothing on this machine, prints counts only, and copies nothing again on the next run');

  // A file deleted in Supabase moves to removed/<today>/ in R2; a new one is copied; old removed files are deleted.
  const deleted=names[0],added=`progress-photos/${a}/${uuid()}.jpg`;files.delete(deleted);files.set(added,photo(9));
  const expired=`removed/${day(-31)}/coach-media/recipes/${uuid()}.jpg`,recent=`removed/${day(-29)}/coach-media/recipes/${uuid()}.jpg`;
  objects.set(expired,{body:Buffer.from('old'),type:'image/jpeg'});objects.set(recent,{body:Buffer.from('recent'),type:'image/jpeg'});
  r=await run(root,env);
  assert.equal(r.status,0,r.out);assert.match(r.out,/1 copied, 4 already there, 1 moved to removed\/ \(kept 30 days\), 1 older removed files deleted, 0 failed/);
  assert.equal(objects.has(deleted),false);assert(objects.get(`removed/${day(0)}/${deleted}`));assert(objects.get(added).body.equals(files.get(added).body));
  assert.equal(objects.has(expired),false,'removed more than 30 days ago: deleted');assert.equal(objects.has(recent),true,'removed 29 days ago: kept');
  pass('A file deleted in Supabase (a removed photo, a deleted client) is moved to removed/<date>/ in R2 and deleted after 30 days, so a mistake can be undone and data removal reaches the backup');

  // Wrong R2 credentials: refused by the signature check; the run fails and R2 is unchanged.
  const before=JSON.stringify([...objects.keys()].sort());files.set(`coach-media/articles/${uuid()}.jpg`,photo(3));
  r=await run(root,{...env,PANDA_R2_SECRET_ACCESS_KEY:'wrong-secret'});
  assert.equal(r.status,1);assert.match(r.out,/SignatureDoesNotMatch/);assert.equal(JSON.stringify([...objects.keys()].sort()),before);
  r=await run(root,{...env,PANDA_BACKUP_SECRET_KEY:'sb_secret_wrong'});
  assert.equal(r.status,1);assert.match(r.out,/Listing the progress-photos bucket failed/);
  pass('With a wrong R2 key the signature is refused, the run exits with an error and R2 is unchanged; with a wrong Supabase key it stops before copying');
 }finally{sb.close();dest.close();}
}
module.exports={sql};
