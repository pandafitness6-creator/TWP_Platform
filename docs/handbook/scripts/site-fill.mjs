// Puts the demo content in the handbook's local website (site.mjs must be running).
import {main} from '../../../scripts/demo/guard.mjs';
import {php,ADMIN_LOGIN} from './site.mjs';
import {art} from './art.mjs';
main(async()=>console.log(php('site-seed.php',[(await art()).replaceAll('\\','/'),JSON.stringify(ADMIN_LOGIN)])));
