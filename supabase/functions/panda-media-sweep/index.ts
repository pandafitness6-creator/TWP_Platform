// Train With Panda · Media sweep Edge Function (migration 035).
// verify_jwt=false at the gateway: the scheduled call is checked here with the sweep's own key. The logic
// lives in handler.js so the Node test suite runs it too.
import {createHandler} from './handler.js';

const names = ['SUPABASE_URL', 'SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'];
const env: Record<string, string | undefined> = Object.fromEntries(names.map(name => [name, Deno.env.get(name)]));

Deno.serve(createHandler({env}));
