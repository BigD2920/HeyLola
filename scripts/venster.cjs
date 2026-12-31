// Zuivere keuze van het venster en het wachten tot de lokale server antwoordt.
const path = require('node:path');

function isLokaleUrl(url) {
  return typeof url === 'string' && /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}\/?$/.test(url);
}

function kiesBrowser({ platform, url, env = {}, bestaan = () => false }) {
  if (!isLokaleUrl(url)) throw new Error('Alleen een lokale http-url is toegestaan');
  if (platform === 'win32') {
    const chrome = [
      env.PROGRAMFILES && path.win32.join(env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      env['PROGRAMFILES(X86)'] && path.win32.join(env['PROGRAMFILES(X86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
      env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ].filter(Boolean);
    const edge = [
      env.PROGRAMFILES && path.win32.join(env.PROGRAMFILES, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      env['PROGRAMFILES(X86)'] && path.win32.join(env['PROGRAMFILES(X86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ].filter(Boolean);
    for (const exe of [...chrome, ...edge]) {
      if (bestaan(exe)) return { commando: exe, argumenten: [`--app=${url}`], shell: false };
    }
    return { commando: 'rundll32.exe', argumenten: ['url.dll,FileProtocolHandler', url], shell: false };
  }
  if (platform === 'darwin') return { commando: 'open', argumenten: [url], shell: false };
  return { commando: 'xdg-open', argumenten: [url], shell: false };
}

async function wachtEnOpen({ controleer, minMs = 5000, timeoutMs = 30000, intervalMs = 250, nu = Date.now, slaap }) {
  const wacht = slaap || ((ms) => new Promise((ok) => setTimeout(ok, ms)));
  const start = nu();
  for (;;) {
    const verstreken = nu() - start;
    if (verstreken >= minMs) {
      let ok = false;
      try {
        ok = Boolean(await controleer());
      } catch {
        ok = false;
      }
      if (ok) return { ok: true, duurMs: nu() - start };
    }
    const nuVerstreken = nu() - start;
    if (nuVerstreken >= timeoutMs) return { ok: false, duurMs: nuVerstreken };
    await wacht(Math.min(intervalMs, timeoutMs - nuVerstreken));
  }
}

module.exports = { isLokaleUrl, kiesBrowser, wachtEnOpen };
