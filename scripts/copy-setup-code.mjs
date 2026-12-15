// Cloudflare's "Deploy to Cloudflare" form saves SETUP_CODE as a build variable.
// The running app needs it as a runtime secret, so copy it over after each deploy.
import { spawnSync } from 'node:child_process';
const code = (process.env.SETUP_CODE || '').trim();
if (!code) { console.log('SETUP_CODE build variable not set; skipping.'); process.exit(0); }
const r = spawnSync('npx', ['wrangler', 'secret', 'put', 'SETUP_CODE'], { input: code, stdio: ['pipe', 'inherit', 'inherit'] });
if (r.status !== 0) console.log('Could not copy SETUP_CODE; add it under Settings > Runtime variables and secrets.');
