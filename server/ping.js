// Asks the database one tiny question. A free Supabase project goes to sleep after about a week
// without use, so .github/workflows/keep-awake.yml runs this every day.

import { SERVER } from '../js/config.js';
import { createServer } from '../js/live.js';

if (!SERVER.url) console.log('No server is set in js/config.js, so there is nothing to keep awake.');
else console.log('Awake:', await createServer(SERVER).call('bq_ping', {}));
