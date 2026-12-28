import { spawn } from 'node:child_process';
import fs from 'node:fs';

async function leesStdin() {
  const stukken = [];
  for await (const stuk of process.stdin) stukken.push(Buffer.isBuffer(stuk) ? stuk : Buffer.from(stuk));
  return Buffer.concat(stukken).toString('utf8');
}

async function schrijfUit(data) {
  if (!process.stdout.write(data)) {
    await new Promise((ok) => process.stdout.once('drain', ok));
  }
}

async function hoofd() {
  const [mode = 'antwoord', ...rest] = process.argv.slice(2);
  const tekst = await leesStdin();

  switch (mode) {
    case 'antwoord': {
      process.stdout.write(`antwoord:${tekst}`);
      return;
    }
    case 'argv': {
      process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), tekst, cwd: process.cwd() }));
      return;
    }
    case 'foutcode': {
      process.stderr.write('iets kapot');
      process.exitCode = 3;
      return;
    }
    case 'fout-geheim': {
      process.stderr.write(`mislukt met sleutel sk-geheim-1234567890abcdef in ${process.cwd()} en ${rest[0] || ''}`);
      process.exitCode = 4;
      return;
    }
    case 'limiet': {
      process.stderr.write('Je hebt je limiet bereikt. Probeer het opnieuw over 2 uur.');
      process.exitCode = 1;
      return;
    }
    case 'limiet-custom': {
      process.stderr.write('rate limit');
      process.exitCode = 1;
      return;
    }
    case 'geen-login': {
      process.stderr.write('Not logged in. Please log in first.');
      process.exitCode = 1;
      return;
    }
    case 'hangt': {
      const pidBestand = rest[0];
      const kind = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      if (pidBestand) fs.appendFileSync(pidBestand, `${process.pid}\n${kind.pid}\n`);
      setInterval(() => {}, 1000);
      return;
    }
    case 'groot': {
      const brok = Buffer.alloc(64 * 1024, 97);
      for (let i = 0; i < 80; i += 1) await schrijfUit(brok);
      return;
    }
    case 'half': {
      process.stdout.write(Buffer.from([0xe2]));
      await new Promise((ok) => setTimeout(ok, 30));
      process.stdout.write(Buffer.from([0x82, 0xac]));
      await new Promise((ok) => setTimeout(ok, 30));
      process.stdout.write(Buffer.from([0xe2, 0x82]));
      return;
    }
    case 'env': {
      process.stdout.write(JSON.stringify({
        geheim: process.env.OPENROUTER_API_KEY ?? 'leeg',
        extra: process.env.LOLA_TEST_WAARDE ?? 'leeg',
        homeBestaat: typeof process.env.HOME === 'string' || typeof process.env.USERPROFILE === 'string',
      }));
      return;
    }
    case 'map': {
      process.stdout.write(JSON.stringify({ cwd: process.cwd(), leeg: fs.readdirSync(process.cwd()).length === 0 }));
      return;
    }
    case 'traag': {
      const ms = Number(rest[0] || '50');
      const log = rest[1];
      if (log) fs.appendFileSync(log, `start ${process.pid} ${Date.now()}\n`);
      await new Promise((ok) => setTimeout(ok, ms));
      if (log) fs.appendFileSync(log, `eind ${process.pid} ${Date.now()}\n`);
      process.stdout.write(`traag:${tekst}`);
      return;
    }
    case 'pid-antwoord': {
      const log = rest[0];
      if (log) fs.appendFileSync(log, `${process.pid}\n`);
      process.stdout.write(`antwoord:${tekst}`);
      return;
    }
    default: {
      process.stderr.write(`onbekende modus ${mode}`);
      process.exitCode = 9;
    }
  }
}

hoofd().catch((fout) => {
  process.stderr.write(String(fout));
  process.exitCode = 1;
});
