// Start Hey Lola vanuit de Windows-installer. De app-bestanden staan naast deze
// launcher; je eigen gegevens en .env staan in %APPDATA%\HeyLola.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { kiesBrowser, wachtEnOpen } = require('./venster.cjs');

const appMap = __dirname;
const basis = process.env.APPDATA
  ? path.join(process.env.APPDATA, 'HeyLola')
  : path.join(os.homedir(), '.hey-lola');
fs.mkdirSync(basis, { recursive: true });

const envBestand = path.join(basis, '.env');
if (!fs.existsSync(envBestand)) {
  fs.copyFileSync(path.join(appMap, '.env.example'), envBestand);
}

// Zelfde eenvoudige vorm als in .env.example: KEY=waarde, regels met # zijn uitleg.
for (const regel of fs.readFileSync(envBestand, 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(regel);
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}

if (!process.env.LOLA_DATA_DIR) process.env.LOLA_DATA_DIR = path.join(basis, 'data');
const port = Number(process.env.PORT) || 3000;
const url = `http://localhost:${port}`;
const controleUrl = `http://127.0.0.1:${port}`;

function openBrowser() {
  console.log(`Hey Lola staat klaar op ${url}`);
  if (process.env.LOLA_GEEN_BROWSER) return;
  const keuze = kiesBrowser({ platform: process.platform, url, env: process.env, bestaan: (pad) => fs.existsSync(pad) });
  spawn(keuze.commando, keuze.argumenten, { stdio: 'ignore', detached: true, shell: false }).on('error', () => {}).unref();
}

async function isLola() {
  try {
    const res = await fetch(`${controleUrl}/api/status`, { signal: AbortSignal.timeout(6000) });
    return res.ok && 'killSwitch' in (await res.json());
  } catch {
    return false;
  }
}

async function main() {
  const heeftSleutel = ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY'].some((naam) => {
    const waarde = (process.env[naam] || '').trim();
    return waarde.length > 0 && !waarde.startsWith('MY_');
  });
  if (!heeftSleutel) {
    console.log(`\nVul in ${envBestand} minstens een gratis sleutel in en start Hey Lola opnieuw.`);
  }

  if (await isLola()) {
    await wachtEnOpen({ controleer: isLola, timeoutMs: 10000 });
    openBrowser();
    process.exit(0);
  }

  const server = spawn(process.execPath, [path.join(appMap, 'server.cjs'), '--productie'], {
    cwd: appMap,
    stdio: 'inherit',
    env: process.env,
  });
  server.on('exit', (code) => process.exit(code ?? 1));
  for (const signaal of ['SIGINT', 'SIGTERM']) process.on(signaal, () => server.kill());

  if ((await wachtEnOpen({ controleer: isLola })).ok) {
    openBrowser();
    console.log('Laat dit venster open. Sluit het om Hey Lola te stoppen.');
  }
}

main().catch((fout) => {
  console.error(fout);
  process.exit(1);
});
