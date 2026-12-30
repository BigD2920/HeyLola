// Start Hey Lola met één klik: installeert en bouwt alleen als dat nodig is.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Hey Lola heeft Node.js 22.13 of nieuwer nodig. Jij hebt ${process.versions.node}.`);
  console.error('Download de nieuwste versie op https://nodejs.org en start Hey Lola opnieuw.');
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);
if (!fs.existsSync('.env')) fs.copyFileSync('.env.example', '.env');
process.loadEnvFile('.env');

const url = `http://localhost:${Number(process.env.PORT) || 3000}`;
const windows = process.platform === 'win32';

async function isLola() {
  try {
    const res = await fetch(`${url}/api/status`, { signal: AbortSignal.timeout(2000) });
    return res.ok && 'killSwitch' in (await res.json());
  } catch {
    return false;
  }
}

function openBrowser() {
  console.log(`Hey Lola staat klaar op ${url}`);
  if (process.env.LOLA_GEEN_BROWSER) return;
  const [cmd, args] = windows ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

function npm(...args) {
  // Vaste opdrachten, geen invoer van buiten: op Windows is npm een .cmd en is de shell nodig.
  const res = spawnSync(`npm ${args.join(' ')}`, { stdio: 'inherit', shell: true });
  if (res.status !== 0) {
    console.error(`\nMislukt: npm ${args.join(' ')}. Controleer je internet en probeer opnieuw.`);
    process.exit(1);
  }
}

function newest(p) {
  const stat = fs.statSync(p);
  if (!stat.isDirectory()) return stat.mtimeMs;
  return Math.max(stat.mtimeMs, ...fs.readdirSync(p).map((f) => newest(path.join(p, f))));
}

if (await isLola()) {
  openBrowser();
  process.exit(0);
}

const lock = createHash('sha256').update(fs.readFileSync('package-lock.json')).digest('hex');
const marker = path.join('node_modules', '.lola-installatie');
if (!fs.existsSync(marker) || fs.readFileSync(marker, 'utf8') !== lock) {
  console.log('Onderdelen installeren. Dit duurt de eerste keer enkele minuten.');
  npm('ci', '--no-audit', '--no-fund');
  fs.writeFileSync(marker, lock);
}

const built = path.join('dist', 'index.html');
const sources = ['src', 'index.html', 'package-lock.json', 'vite.config.ts'];
if (!fs.existsSync(built) || Math.max(...sources.map(newest)) > fs.statSync(built).mtimeMs) {
  console.log('Scherm klaarzetten.');
  npm('run', 'build');
}

const server = spawn(process.execPath, [path.join('node_modules', 'tsx', 'dist', 'cli.mjs'), 'server.ts', '--productie'], { stdio: 'inherit' });
server.on('exit', (code) => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill());

for (let i = 0; i < 60; i += 1) {
  if (await isLola()) {
    openBrowser();
    console.log('Laat dit venster open. Sluit het om Hey Lola te stoppen.');
    break;
  }
  await new Promise((ok) => setTimeout(ok, 500));
}
