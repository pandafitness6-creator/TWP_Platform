// Runs a handbook script with the dev settings from .env.local, and only those.
//   node docs/handbook/scripts/run.mjs <script> [arguments]
// It stops for anything that is not dev, and the scripts check again (scripts/demo/guard.mjs). No value is printed.
import fs from 'node:fs';
import path from 'node:path';
import {parseEnv} from 'node:util';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {PROD_REF} from '../../../scripts/demo/guard.mjs';

const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../../..');
const env=parseEnv(fs.readFileSync(path.join(root,'.env.local'),'utf8')),v=k=>String(env[k]||'').trim();
const end=m=>{console.error('[handbook] STOPPED: '+m);process.exit(1);};
if(v('PANDA_ENV')!=='dev')end('.env.local is not the dev environment.');
if(!v('PANDA_PROJECT_REF')||v('PANDA_PROJECT_REF')===PROD_REF)end('This is not the dev project.');
const [script,...args]=process.argv.slice(2);if(!script)end('Say which script to run.');
const file=[path.join(here,script),path.resolve(script)].find(f=>fs.existsSync(f));if(!file)end('No such script: '+script);
const clean=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PANDA_/i.test(k)));
const r=spawnSync(process.execPath,[file,...args],{stdio:'inherit',env:{...clean,PANDA_DEMO_REF:v('PANDA_PROJECT_REF'),PANDA_DEMO_URL:v('PANDA_PUBLIC_SUPABASE_URL'),PANDA_DEMO_PUBLIC_KEY:v('PANDA_PUBLIC_SUPABASE_KEY'),PANDA_DEMO_SECRET_KEY:v('PANDA_SERVER_SECRET_KEY')||v('PANDA_SERVER_SERVICE_ROLE_KEY'),PANDA_DEMO_PORTAL:v('PANDA_PORTAL_URL')}});
process.exit(r.status??1);
