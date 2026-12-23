// Writes the settings for running LIFE OS on your own computer, if they are not there yet. They only open that copy, never the live site.
import { existsSync, writeFileSync } from 'node:fs';
import { signingKey, token } from './secrets.mjs';

if (!existsSync('.dev.vars')) writeFileSync('.dev.vars', `APP_PASSWORD=dev-password\nSESSION_SECRET=${token()}\nINGEST_TOKEN=dev-ingest-token\nVAPID_JWK='${await signingKey()}'\n`);
