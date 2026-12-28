import fs from 'node:fs';
import path from 'node:path';

/** Eén bestandje in de opstartmap van de gebruiker. Geen register, geen beheerdersrechten. */
function startupFile(): string | null {
  if (process.platform !== 'win32' || !process.env.APPDATA) return null;
  return path.join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs/Startup/hey-lola.cmd');
}

export function getAutostart(): { supported: boolean; enabled: boolean } {
  const file = startupFile();
  return { supported: file !== null, enabled: file !== null && fs.existsSync(file) };
}

export function setAutostart(enabled: boolean) {
  const file = startupFile();
  if (!file) throw new Error('Automatisch opstarten werkt alleen op Windows.');
  if (enabled) {
    // In een .cmd-bestand moet een procentteken dubbel staan.
    const target = path.resolve(process.cwd(), 'start-lola.cmd').replaceAll('%', '%%');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `@echo off\r\nchcp 65001 >nul\r\nstart "Hey Lola" /min "${target}"\r\n`, 'utf8');
  } else {
    fs.rmSync(file, { force: true });
  }
  return getAutostart();
}
