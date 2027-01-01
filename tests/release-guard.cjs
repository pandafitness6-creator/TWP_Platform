// Release check in scripts/target.mjs: every :prod command that writes to production or publishes
// (db:push, deploy, preview, bootstrap:coach, media:schedule, push:keys, push:schedule, health:on, health:off, renewals, refunds, credit, expiry and startrule on or off) refuses unless the checkout is on main, the working tree is
// clean and main is the same commit as origin/main. configure:prod (local file only) and dev commands are
// not affected. Runs the real script in a throwaway repository with a local bare "origin"; nothing reaches
// Supabase or Cloudflare (the sandbox has no CLI installed, and the production prompt gets no input).
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process'),{pathToFileURL}=require('node:url');

const ACCOUNT='0123456789abcdef0123456789abcdef';
const ENV_PROD=['PANDA_ENV=prod','PANDA_PROJECT_REF=abcdefghijklmnopqrst','PANDA_PAGES_PROJECT=panda-prod','PANDA_PUBLIC_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co','PANDA_PUBLIC_SUPABASE_KEY=sb_publishable_test','PANDA_CLOUDFLARE_ACCOUNT_ID='+ACCOUNT].join('\n')+'\n';
const ENV_DEV=['PANDA_ENV=dev','PANDA_PROJECT_REF=tsrqponmlkjihgfedcba','PANDA_PAGES_PROJECT=panda-dev','PANDA_PUBLIC_SUPABASE_URL=https://tsrqponmlkjihgfedcba.supabase.co','PANDA_PUBLIC_SUPABASE_KEY=sb_publishable_test'].join('\n')+'\n';
const gitEnv={...process.env,GIT_AUTHOR_NAME:'Test',GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_NAME:'Test',GIT_COMMITTER_EMAIL:'test@example.invalid',GIT_TERMINAL_PROMPT:'0'};

function git(cwd,...args){const r=spawnSync('git',args,{cwd,encoding:'utf8',env:gitEnv});if(r.status!==0)throw Error(`git ${args.join(' ')}: ${r.stderr}`);return r.stdout.trim();}
// A fresh repository with the real target.mjs, both env files (ignored) and main pushed to a bare origin.
function sandbox(root){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'panda-guard-')),work=path.join(dir,'work'),origin=path.join(dir,'origin.git');
 fs.mkdirSync(path.join(work,'scripts'),{recursive:true});
 fs.copyFileSync(path.join(root,'scripts/target.mjs'),path.join(work,'scripts/target.mjs'));
 fs.writeFileSync(path.join(work,'.gitignore'),'.env\n.env.*\n!.env.example\nnode_modules/\npublic/\nsupabase/.temp/\n');
 fs.writeFileSync(path.join(work,'.env.production'),ENV_PROD);fs.writeFileSync(path.join(work,'.env.local'),ENV_DEV);
 fs.writeFileSync(path.join(work,'README.md'),'sandbox\n');
 git(dir,'init','--quiet','--bare','-b','main',origin);
 git(work,'init','--quiet','-b','main');git(work,'add','.');git(work,'commit','--quiet','-m','initial');
 git(work,'remote','add','origin',origin);git(work,'push','--quiet','-u','origin','main');
 return {dir,work,origin};
}
function run(work,script,{input='',env={},node=[]}={}){
 const [action,target]=script.split(' ');
 const r=spawnSync(process.execPath,[...node,path.join(work,'scripts/target.mjs'),action,target],{cwd:work,encoding:'utf8',input,env:{...gitEnv,...env},timeout:60000});
 return {status:r.status,out:(r.stdout||'')+(r.stderr||'')};
}
// Stand-ins for the build scripts, the Supabase CLI and Wrangler: each records its arguments and the
// Cloudflare account it was given, so a whole deploy:prod and preview:prod run with nothing leaving this machine.
function fakeTools(s){
 const calls=path.join(s.dir,'calls.jsonl'),record=`require('fs').appendFileSync(${JSON.stringify(calls)},JSON.stringify({tool:TOOL,args:process.argv.slice(2),account:process.env.CLOUDFLARE_ACCOUNT_ID??null})+'\\n');`;
 const write=(file,text)=>{fs.mkdirSync(path.dirname(path.join(s.work,file)),{recursive:true});fs.writeFileSync(path.join(s.work,file),text);};
 write('node_modules/wrangler/bin/wrangler.js',`const TOOL='wrangler';${record}`);
 // "link" leaves the file the script reads back; the dry run says what STANDIN_DRY_RUN holds.
 write('node_modules/supabase/dist/supabase.js',`const TOOL='supabase';${record}const a=process.argv.slice(2),fs=require('fs');if(a[0]==='link'){fs.mkdirSync('supabase/.temp',{recursive:true});fs.writeFileSync('supabase/.temp/project-ref',a[2]);}if(a.includes('--dry-run'))console.log(process.env.STANDIN_DRY_RUN||'');`);
 for(const f of ['configure-portal','assemble','check'])write(`scripts/${f}.mjs`,'');
 write('scripts/build.mjs',`import fs from 'node:fs';fs.mkdirSync('public',{recursive:true});fs.writeFileSync('public/index.html','<script>window.PANDA_CONFIG = {"supabaseUrl":"https://abcdefghijklmnopqrst.supabase.co","publishableKey":"sb_publishable_test"};</script>');`);
 git(s.work,'add','scripts');git(s.work,'commit','--quiet','-m','build stand-ins');git(s.work,'push','--quiet','origin','main');
 // Returns the calls made since the last read.
 return ()=>{if(!fs.existsSync(calls))return [];const out=fs.readFileSync(calls,'utf8').trim().split('\n').map(l=>JSON.parse(l));fs.rmSync(calls);return out;};
}
const PROD=['db-push prod','deploy prod','preview prod','bootstrap-coach prod','coach-reset prod','media-schedule prod','push-keys prod','push-schedule prod','health-on prod','health-off prod','renewals-on prod','renewals-off prod','refunds-on prod','refunds-off prod','credit-on prod','credit-off prod','expiry-on prod','expiry-off prod','startrule-on prod','startrule-off prod','media-backup prod'];

async function run_({root},pass){
 // Every :prod npm script must be one of the checked commands (or configure:prod, which writes only a local file).
 const scripts=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).scripts;
 for(const [name,cmd] of Object.entries(scripts).filter(([n])=>/:prod$/.test(n))){
  const m=/^node scripts\/target\.mjs ([a-z-]+) prod$/.exec(cmd);assert(m,name+' must run through scripts/target.mjs');
  assert(m[1]==='configure'||PROD.includes(m[1]+' prod'),name+' is not covered by the release check tests');
 }
 const s=sandbox(root);
 try{
  // Passing: on main, clean, pushed. Each command gets past the check and stops at its next step.
  let r=run(s.work,'deploy prod');
  assert.match(r.out,/Git: main, clean, same commit as origin\/main/);assert.match(r.out,/The project ref was not typed correctly/);
  for(const c of ['db-push prod','media-schedule prod']){r=run(s.work,c);assert.match(r.out,/Git: main, clean, same commit as origin\/main/,c);assert.match(r.out,/Supabase CLI is not installed/,c);}
  r=run(s.work,'push-keys prod');assert.match(r.out,/Git: main, clean, same commit as origin\/main/);assert.match(r.out,/Supabase CLI is not installed/);
  r=run(s.work,'push-schedule prod');assert.match(r.out,/Git: main, clean, same commit as origin\/main/);assert.match(r.out,/PANDA_VAPID_PUBLIC_KEY is empty[\s\S]*Nothing was done/);
  r=run(s.work,'media-backup prod');assert.match(r.out,/Git: main, clean, same commit as origin\/main/);assert.match(r.out,/PANDA_BACKUP_SECRET_KEY is empty\. Set up the R2 bucket and keys first/);
  r=run(s.work,'coach-reset prod');assert.match(r.out,/Git: main, clean, same commit as origin\/main/);assert.match(r.out,/coach:reset needs PANDA_SERVER_SECRET_KEY[\s\S]*Nothing was done/);
  r=run(s.work,'live-test prod');assert.equal(r.status,1);assert.match(r.out,/The live test runs only on dev/);
  for(const c of ['live-today','live-reminders','live-overview','live-simple','live-coach','live-checkin','live-plans','live-client-plans']){r=run(s.work,c+' prod');assert.equal(r.status,1);assert.match(r.out,/The live test runs only on dev/);}
  for(const c of ['preview prod','bootstrap-coach prod']){r=run(s.work,c);assert.match(r.out,/Git: main, clean, same commit as origin\/main/,c);assert.match(r.out,/The project ref was not typed correctly/,c);}
  pass('Every :prod npm script runs through scripts/target.mjs and is either configure:prod or one of the checked commands; db:push:prod, deploy:prod, preview:prod, bootstrap:coach:prod, coach:reset:prod, media:schedule:prod, push:keys:prod, push:schedule:prod, health:on:prod, health:off:prod and media:backup:prod pass the release check on main with a clean tree that matches origin/main (then stop at their next step)');

  // Another branch.
  git(s.work,'checkout','--quiet','-b','feat/x');
  for(const c of PROD){r=run(s.work,c);assert.equal(r.status,1);assert.match(r.out,/runs only from the main branch\. This checkout is on "feat\/x"\. Nothing was done\./,c);assert.doesNotMatch(r.out,/Git: main/);}
  r=run(s.work,'deploy dev');assert.doesNotMatch(r.out,/main branch|clean working tree|origin\/main/,'dev is not checked');
  r=run(s.work,'configure prod');assert.doesNotMatch(r.out,/main branch|clean working tree|origin\/main/,'configure:prod writes only a local file');
  git(s.work,'checkout','--quiet','--detach');
  r=run(s.work,'deploy prod');assert.match(r.out,/runs only from the main branch\. This checkout is on "HEAD"/);
  git(s.work,'checkout','--quiet','main');
  pass('Every production write or publish (db:push, deploy, preview, bootstrap:coach, media:schedule) and media:backup:prod from another branch or a detached checkout is refused; dev commands and configure:prod are not checked');

  // Uncommitted, staged and untracked changes.
  fs.appendFileSync(path.join(s.work,'README.md'),'edit\n');
  for(const c of PROD){r=run(s.work,c);assert.equal(r.status,1);assert.match(r.out,/needs a clean working tree[\s\S]*README\.md[\s\S]*Nothing was done\./,c);}
  git(s.work,'add','README.md');r=run(s.work,'deploy prod');assert.match(r.out,/needs a clean working tree/);
  git(s.work,'checkout','--quiet','HEAD','--','README.md');git(s.work,'reset','--quiet');git(s.work,'checkout','--quiet','--','README.md');
  fs.mkdirSync(path.join(s.work,'supabase/migrations'),{recursive:true});fs.writeFileSync(path.join(s.work,'supabase/migrations/999_new.sql'),'select 1;\n');
  for(const c of PROD){r=run(s.work,c);assert.match(r.out,/needs a clean working tree[\s\S]*999_new\.sql/,c);}
  fs.rmSync(path.join(s.work,'supabase'),{recursive:true});
  r=run(s.work,'deploy prod');assert.match(r.out,/Git: main, clean/,'ignored env files do not count');
  pass('Uncommitted, staged or untracked files (such as a new migration) make every production write or publish refuse; ignored env files do not');

  // main ahead of origin (not pushed), then behind (someone else pushed).
  fs.appendFileSync(path.join(s.work,'README.md'),'local\n');git(s.work,'commit','--quiet','-am','local only');
  for(const c of PROD){r=run(s.work,c);assert.equal(r.status,1);assert.match(r.out,/not the same commit as origin\/main \(1 commit\(s\) not pushed, 0 not pulled\)/,c);}
  git(s.work,'push','--quiet','origin','main');
  const other=path.join(s.dir,'other');git(s.dir,'clone','--quiet',s.origin,other);
  fs.appendFileSync(path.join(other,'README.md'),'remote\n');git(other,'commit','--quiet','-am','remote only');git(other,'push','--quiet','origin','main');
  for(const c of PROD){r=run(s.work,c);assert.equal(r.status,1);assert.match(r.out,/\(0 commit\(s\) not pushed, 1 not pulled\)/,c);}
  git(s.work,'pull','--quiet','--ff-only');r=run(s.work,'deploy prod');assert.match(r.out,/Git: main, clean/);
  pass('Every production write or publish refuses while main has commits not pushed to origin, or origin/main has commits not pulled (origin is fetched first)');

  // origin unreachable: cannot confirm, so refuse.
  git(s.work,'remote','set-url','origin',path.join(s.dir,'missing.git'));
  for(const c of PROD){r=run(s.work,c);assert.equal(r.status,1);assert.match(r.out,/Could not fetch main from origin/,c);}
  pass('If origin cannot be fetched, every production write or publish refuses rather than assume main is pushed');
 }finally{fs.rmSync(s.dir,{recursive:true,force:true});}

 // The Cloudflare account: Wrangler gets PANDA_CLOUDFLARE_ACCOUNT_ID as CLOUDFLARE_ACCOUNT_ID, replacing the shell's.
 const c=sandbox(root);
 try{
  const calls=fakeTools(c),REF='abcdefghijklmnopqrst\n',shell={CLOUDFLARE_ACCOUNT_ID:'ffffffffffffffffffffffffffffffff'};
  let r=run(c.work,'preview prod',{input:REF,env:shell});assert.equal(r.status,0,r.out);
  assert.match(r.out,new RegExp('Pages project panda-prod  ·  Cloudflare account '+ACCOUNT));
  let made=calls();assert.deepEqual(made.map(x=>x.tool),['wrangler']);
  assert.deepEqual(made[0].args,['pages','deploy','public','--project-name','panda-prod','--branch','panda-review']);assert.equal(made[0].account,ACCOUNT);
  r=run(c.work,'deploy prod',{input:REF,env:shell});assert.equal(r.status,0,r.out);
  made=calls();assert.deepEqual(made.map(x=>x.tool),['supabase','supabase','supabase','supabase','wrangler']);
  for(const x of made.slice(0,4)){assert.equal(x.args[0],'functions');assert.equal(x.args[x.args.indexOf('--project-ref')+1],'abcdefghijklmnopqrst');}
  assert.deepEqual(made[4].args,['pages','deploy','public','--project-name','panda-prod','--branch','main']);assert.equal(made[4].account,ACCOUNT);
  pass('deploy:prod and preview:prod run Wrangler in the Cloudflare account from PANDA_CLOUDFLARE_ACCOUNT_ID (as CLOUDFLARE_ACCOUNT_ID, replacing a different one in the shell) and show it before asking for the project ref');

  fs.writeFileSync(path.join(c.work,'.env.production'),ENV_PROD.replace(/^PANDA_CLOUDFLARE_ACCOUNT_ID=.*\n/m,''));
  for(const cmd of ['deploy prod','preview prod']){
   r=run(c.work,cmd,{input:REF,env:shell});assert.equal(r.status,1);
   assert.match(r.out,/PANDA_CLOUDFLARE_ACCOUNT_ID is empty\. Set it to the coach's Cloudflare account id[\s\S]*Nothing was done\./,cmd);
   assert.doesNotMatch(r.out,/Type the production project ref/,cmd);assert.deepEqual(calls(),[],cmd);
  }
  fs.writeFileSync(path.join(c.work,'.env.production'),ENV_PROD.replace(ACCOUNT,'not-an-account'));
  r=run(c.work,'deploy prod',{input:REF});assert.equal(r.status,1);assert.match(r.out,/PANDA_CLOUDFLARE_ACCOUNT_ID must be the 32-character Cloudflare account id/);assert.deepEqual(calls(),[]);
  pass('Without PANDA_CLOUDFLARE_ACCOUNT_ID, deploy:prod and preview:prod stop before asking anything and call nothing, so production is never published to the login\'s default account; a malformed account id stops every command');
 }finally{fs.rmSync(c.dir,{recursive:true,force:true});}
 await prompt({root},pass);
}

// The question for the project ref. A keyboard stands in for the terminal: "waiting" was pressed before the question, and
// each question gets the next of "answers". (Checked by hand as well, in PowerShell and cmd windows on Windows.)
const KEYBOARD=`import {PassThrough} from 'node:stream';
const {waiting,answers}=JSON.parse(process.env.STANDIN_KEYS),keys=new PassThrough(),write=process.stdout.write.bind(process.stdout);
keys.isTTY=true;keys.setRawMode=()=>keys;Object.defineProperty(process,'stdin',{value:keys});if(waiting)keys.write(waiting);
process.stdout.write=(text,...rest)=>{const r=write(text,...rest);if(/to continue: $/.test(text)&&answers.length)setTimeout(()=>keys.write(answers.shift()),20);return r;};`;
const NEW='Would push these migrations:\n - 999_new.sql',NONE='Remote database is up to date.',REF='abcdefghijklmnopqrst';
async function prompt({root},pass){
 const s=sandbox(root);
 try{
  const calls=fakeTools(s),keyboard=path.join(s.dir,'keyboard.mjs');fs.writeFileSync(keyboard,KEYBOARD);
  const typed=(waiting,answers,dry=NEW)=>{const r=run(s.work,'db-push prod',{node:['--import',pathToFileURL(keyboard).href],env:{STANDIN_KEYS:JSON.stringify({waiting,answers}),STANDIN_DRY_RUN:dry}}),made=calls().map(x=>x.args.join(' '));
   assert(made.includes('unlink'),'unlinked at the end');return {...r,asked:r.out.split('Type the production project ref').length-1,again:/Nothing was typed/.test(r.out),applied:made.includes('db push --linked --yes')};};
  // Pressed too early: Enter, a pasted second command, even the right ref. None of it answers the question.
  for(const early of ['\r','\r\r\r','npm run deploy:prod\r\n','abcdefghijklmnopqrst\r']){
   const r=typed(early,[REF+'\r']);assert.equal(r.status,0,r.out);assert.deepEqual([r.asked,r.again,r.applied],[1,false,true],JSON.stringify(early)+r.out);
   const no=typed(early,['no\r']);assert.deepEqual([no.status,no.asked,no.applied],[1,1,false],no.out);
  }
  // An empty answer is asked again, three questions in all; a wrong one stops at once, whenever it comes.
  let r=typed('',['\r','  \r',REF+'\r']);assert.deepEqual([r.status,r.asked,r.applied],[0,3,true],r.out);
  r=typed('',['\r','\r','\r',REF+'\r']);assert.deepEqual([r.status,r.asked,r.applied],[1,3,false],r.out);assert.match(r.out,/was not typed: 3 empty answers\. Nothing was done/);
  for(const answers of [['wrong\r',REF+'\r'],['\r',REF.slice(1)+'\r',REF+'\r'],['y\r'],['yes\r'],[REF.toUpperCase()+'\r',REF+'\r']]){r=typed('',answers);assert.deepEqual([r.status,r.asked,r.applied],[1,answers[0]==='\r'?2:1,false],JSON.stringify(answers)+r.out);assert.match(r.out,/not typed correctly\. Nothing was done/);}
  // Ctrl+C, before the question and with no terminal at all.
  r=typed('\x03',[REF+'\r']);assert.deepEqual([r.status,r.asked,r.applied],[1,0,false],r.out);assert.match(r.out,/Cancelled with Ctrl\+C\. Nothing was done/);
  r=run(s.work,'db-push prod',{env:{STANDIN_DRY_RUN:NEW}});assert.equal(r.status,1);assert.match(r.out,/not typed correctly/);assert(!calls().some(x=>x.args.includes('--yes')));
  pass('The production question is not answered by what was typed before it (Enter, a pasted command, even the right ref); an empty answer is asked again, three questions in all; a wrong answer, Ctrl+C and a missing terminal stop, and nothing is applied');

  // Nothing to apply: said, and the end. Words the script does not know still lead to the question.
  for(const target of ['prod','dev']){
   r=run(s.work,'db-push '+target,{env:{STANDIN_DRY_RUN:NONE}});assert.equal(r.status,0,r.out);assert.match(r.out,new RegExp('Nothing to apply: the database on '+target+' already has every migration'));
   assert.doesNotMatch(r.out,/Type the production/);assert(!calls().some(x=>x.args.includes('--yes')),'nothing applied');
  }
  r=typed('',['no\r'],'Something new in the CLI');assert.deepEqual([r.status,r.asked,r.applied],[1,1,false]);
  r=typed('',['no\r'],NEW+'\n'+NONE);assert.deepEqual([r.status,r.asked,r.applied],[1,1,false]);
  r=run(s.work,'db-push dev',{env:{STANDIN_DRY_RUN:NEW}});assert.equal(r.status,0,r.out);assert(calls().some(x=>x.args.join(' ')==='db push --linked --yes'));
  pass('db:push with nothing to apply says so and ends without asking, on dev and production; any other answer of the dry run goes on, on production to the question');
  // No way around the question.
  const source=fs.readFileSync(path.join(root,'scripts/target.mjs'),'utf8'),at=source.indexOf('async function confirmProduction'),body=source.slice(at,source.indexOf('\n}\n',at));
  assert.doesNotMatch(body,/process\.(env|argv)|t\.env/);r=run(s.work,'db-push prod',{input:'',env:{CI:'1',YES:'1',FORCE:'1',npm_config_yes:'true'}});assert.equal(r.status,1);assert.match(r.out,/not typed correctly/);
  pass('No option, setting or variable skips the typed project ref');
 }finally{fs.rmSync(s.dir,{recursive:true,force:true});}
}

module.exports={run:run_,prompt};
