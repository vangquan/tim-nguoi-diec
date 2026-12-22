// Cloudflare's "Deploy to Cloudflare" form saves these as build variables.
// The running app needs them as runtime secrets, so copy them over after each deploy.
import { spawnSync } from 'node:child_process';
for (const name of ['SETUP_CODE', 'BOT_TOKEN']) {
  const v = (process.env[name] || '').trim();
  if (!v) { console.log(name + ' build variable not set; skipping.'); continue; }
  const r = spawnSync('npx', ['wrangler', 'secret', 'put', name], { input: v, stdio: ['pipe', 'inherit', 'inherit'] });
  if (r.status !== 0) console.log(`Could not copy ${name}; add it under Settings > Runtime variables and secrets.`);
}
