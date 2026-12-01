// API function: api-bible. A read-only proxy to API.Bible that keeps API_BIBLE_KEY on the server. The logic is in lib/api-bible-proxy.js.
import { createApiBibleProxy } from '../lib/api-bible-proxy.js';
import { productionSql } from '../lib/neon.js';

let handle;
const get = () => (handle ??= createApiBibleProxy({ sql: productionSql(), secret: process.env.TOKEN_SECRET }));

export const handler = (event) => get()(event);
