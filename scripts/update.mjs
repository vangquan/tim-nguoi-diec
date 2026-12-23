// Runs before every deploy on Cloudflare. If a newer finished version of the app exists, this copy takes it.
// Each congregation decides when: nothing is deployed until an elder presses Update in the app (or rebuilds on Cloudflare).
// The congregation's data, settings and wrangler.jsonc are never touched. Set the build variable NO_UPDATE=1 to stay on this copy.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = 'vangquan/tim-nguoi-diec', BRANCH = 'stable';
const RAW = process.env.UPDATE_RAW || `https://raw.githubusercontent.com/${REPO}/${BRANCH}/public/version.json`;
const TAR = process.env.UPDATE_TAR || `https://codeload.github.com/${REPO}/tar.gz/refs/heads/${BRANCH}`;
if (process.env.NO_UPDATE === '1' || (process.env.WORKERS_CI !== '1' && !process.env.UPDATE_RAW)) { console.log('Update check skipped.'); process.exit(0); }

async function get(url, as) {
  for (let i = 1; ; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return as === 'json' ? await r.json() : Buffer.from(await r.arrayBuffer()); }
    catch (e) { if (i === 4) throw e; await new Promise(ok => setTimeout(ok, i * 3000)); }
  }
}
try {
  const mine = JSON.parse(readFileSync('public/version.json', 'utf8')).v, last = (await get(RAW, 'json')).v;
  if (!(last > mine)) { console.log(`Version ${mine} is up to date.`); process.exit(0); }
  const dir = mkdtempSync(join(tmpdir(), 'tnd-'));
  writeFileSync(join(dir, 'a.tgz'), await get(TAR));
  execFileSync('tar', ['-xzf', join(dir, 'a.tgz'), '-C', dir, '--strip-components=1']);
  for (const f of ['src/index.js', 'src/tg.js', 'public/index.html', 'public/app.js', 'public/i18n.js', 'public/version.json']) if (!existsSync(join(dir, f))) throw new Error('missing ' + f);
  for (const f of ['public/app.js', 'public/i18n.js']) execFileSync(process.execPath, ['--check', join(dir, f)]);
  for (const d of ['src', 'public', 'scripts']) { rmSync(d, { recursive: true, force: true }); cpSync(join(dir, d), d, { recursive: true }); }
  console.log(`Updated from version ${mine} to ${last}.`);
} catch (e) {
  // Stop here: going on could put an older version over the one that is running. The running app is not affected.
  console.error('Could not get the latest version (' + e.message + '). The app keeps running as it is. Please try again later.');
  process.exit(1);
}
