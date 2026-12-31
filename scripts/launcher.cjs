// Start Hey Lola vanuit de Windows-installer. De app-bestanden staan naast deze
// launcher; je eigen gegevens en .env staan in %APPDATA%\HeyLola.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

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
const logBestand = path.join(basis, 'launcher.log');
const port = Number(process.env.PORT) || 3000;
const url = `http://localhost:${port}`;
const windows = process.platform === 'win32';

function schrijfLog(regel) {
  try {
    fs.appendFileSync(logBestand, `[${new Date().toISOString()}] ${regel}\n`, 'utf8');
  } catch {
    // Volle schijf of rechtenfout mag opstarten niet breken.
  }
}

function openBrowser() {
  console.log(`Hey Lola staat klaar op ${url}`);
  schrijfLog(`Hey Lola staat klaar op ${url}`);
  if (process.env.LOLA_GEEN_BROWSER) return;
  const [cmd, args] = windows ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

async function isLola() {
  try {
    const res = await fetch(`${url}/api/status`, { signal: AbortSignal.timeout(2000) });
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
    console.log(`\nGeen AI-sleutel gevonden. Je kunt meteen een gratis sleutel invullen in de browser bij Instellingen -> AI-sleutels (of in ${envBestand}).`);
  }

  if (await isLola()) {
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

  for (let i = 0; i < 60; i += 1) {
    if (await isLola()) {
      openBrowser();
      console.log('Laat dit venster open. Sluit het om Hey Lola te stoppen.');
      break;
    }
    await new Promise((ok) => setTimeout(ok, 500));
  }
}

main().catch((fout) => {
  schrijfLog(`Startfout: ${fout instanceof Error ? fout.message : String(fout)}`);
  console.error(fout);
  process.exit(1);
});
