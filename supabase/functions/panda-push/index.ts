// Train With Panda · Push notifications Edge Function (migration 039).
// verify_jwt=false at the gateway: the scheduled call is checked here with the function's own key. The logic
// lives in handler.js and webpush.js so the Node test suite runs it too.
import {createHandler} from './handler.js';

const names = ['SUPABASE_URL', 'SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY', 'PANDA_VAPID_PUBLIC_KEY', 'PANDA_VAPID_PRIVATE_KEY', 'PANDA_ALLOWED_ORIGINS'];
const env: Record<string, string | undefined> = Object.fromEntries(names.map(name => [name, Deno.env.get(name)]));

Deno.serve(createHandler({env}));
