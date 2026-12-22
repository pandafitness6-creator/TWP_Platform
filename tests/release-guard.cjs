// Release check in scripts/target.mjs: every :prod command that writes to production or publishes
// (db:push, deploy, preview, bootstrap:coach, media:schedule) refuses unless the checkout is on main, the working tree is
// clean and main is the same commit as origin/main. configure:prod (local file only) and dev commands are
// not affected. Runs the real script in a throwaway repository with a local bare "origin"; nothing reaches
// Supabase or Cloudflare (the sandbox has no CLI installed, and the production prompt gets no input).
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');

const ENV_PROD=['PANDA_ENV=prod','PANDA_PROJECT_REF=abcdefghijklmnopqrst','PANDA_PAGES_PROJECT=panda-prod','PANDA_PUBLIC_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co','PANDA_PUBLIC_SUPABASE_KEY=sb_publishable_test'].join('\n')+'\n';
const ENV_DEV=['PANDA_ENV=dev','PANDA_PROJECT_REF=tsrqponmlkjihgfedcba','PANDA_PAGES_PROJECT=panda-dev','PANDA_PUBLIC_SUPABASE_URL=https://tsrqponmlkjihgfedcba.supabase.co','PANDA_PUBLIC_SUPABASE_KEY=sb_publishable_test'].join('\n')+'\n';
const gitEnv={...process.env,GIT_AUTHOR_NAME:'Test',GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_NAME:'Test',GIT_COMMITTER_EMAIL:'test@example.invalid',GIT_TERMINAL_PROMPT:'0'};

function git(cwd,...args){const r=spawnSync('git',args,{cwd,encoding:'utf8',env:gitEnv});if(r.status!==0)throw Error(`git ${args.join(' ')}: ${r.stderr}`);return r.stdout.trim();}
// A fresh repository with the real target.mjs, both env files (ignored) and main pushed to a bare origin.
function sandbox(root){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'panda-guard-')),work=path.join(dir,'work'),origin=path.join(dir,'origin.git');
 fs.mkdirSync(path.join(work,'scripts'),{recursive:true});
 fs.copyFileSync(path.join(root,'scripts/target.mjs'),path.join(work,'scripts/target.mjs'));
 fs.writeFileSync(path.join(work,'.gitignore'),'.env\n.env.*\n!.env.example\n');
 fs.writeFileSync(path.join(work,'.env.production'),ENV_PROD);fs.writeFileSync(path.join(work,'.env.local'),ENV_DEV);
 fs.writeFileSync(path.join(work,'README.md'),'sandbox\n');
 git(dir,'init','--quiet','--bare','-b','main',origin);
 git(work,'init','--quiet','-b','main');git(work,'add','.');git(work,'commit','--quiet','-m','initial');
 git(work,'remote','add','origin',origin);git(work,'push','--quiet','-u','origin','main');
 return {dir,work,origin};
}
function run(work,script){
 const [action,target]=script.split(' ');
 const r=spawnSync(process.execPath,[path.join(work,'scripts/target.mjs'),action,target],{cwd:work,encoding:'utf8',input:'',env:gitEnv,timeout:60000});
 return {status:r.status,out:(r.stdout||'')+(r.stderr||'')};
}
const PROD=['db-push prod','deploy prod','preview prod','bootstrap-coach prod','media-schedule prod','media-backup prod'];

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
  r=run(s.work,'media-backup prod');assert.match(r.out,/Git: main, clean, same commit as origin\/main/);assert.match(r.out,/PANDA_BACKUP_SECRET_KEY is empty\. Set up the R2 bucket and keys first/);
  r=run(s.work,'live-test prod');assert.equal(r.status,1);assert.match(r.out,/The live test runs only on dev/);
  for(const c of ['preview prod','bootstrap-coach prod']){r=run(s.work,c);assert.match(r.out,/Git: main, clean, same commit as origin\/main/,c);assert.match(r.out,/The project ref was not typed correctly/,c);}
  pass('Every :prod npm script runs through scripts/target.mjs and is either configure:prod or one of the checked commands; db:push:prod, deploy:prod, preview:prod, bootstrap:coach:prod, media:schedule:prod and media:backup:prod pass the release check on main with a clean tree that matches origin/main (then stop at their next step)');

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
}

module.exports={run:run_};
