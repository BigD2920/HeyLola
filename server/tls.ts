import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';

/**
 * https voor de gsm: de microfoon van een browser werkt alleen op een beveiligde pagina.
 * Lola maakt daarom een eigen certificaat en bewaart het in de gegevensmap, nooit in de repo.
 * De browser van de gsm toont eerst een waarschuwing; daarna is de verbinding versleuteld.
 */
export interface TlsMateriaal {
  cert: string;
  key: string;
  vingerafdruk: string;
  nieuw: boolean;
}

const CERT = 'gsm-cert.pem';
const KEY = 'gsm-key.pem';

export function lanIpv4(): string[] {
  const uit: string[] = [];
  for (const lijst of Object.values(os.networkInterfaces())) {
    for (const i of lijst ?? []) {
      if (i.family === 'IPv4' && !i.internal) uit.push(i.address);
    }
  }
  return uit;
}

export function vingerafdruk(certPem: string): string {
  return new crypto.X509Certificate(certPem).fingerprint256;
}

/** Het certificaat geldt voor localhost en alle IP-adressen van deze pc op dit moment. */
function dekt(certPem: string, ips: string[]): boolean {
  try {
    const san = new crypto.X509Certificate(certPem).subjectAltName || '';
    return san.includes('DNS:localhost') && ips.every((ip) => san.includes(`IP Address:${ip}`));
  } catch {
    return false;
  }
}

export async function laadOfMaakCertificaat(map: string, ips: string[]): Promise<TlsMateriaal> {
  fs.mkdirSync(map, { recursive: true });
  const certPad = path.join(map, CERT);
  const keyPad = path.join(map, KEY);
  if (fs.existsSync(certPad) && fs.existsSync(keyPad)) {
    const cert = fs.readFileSync(certPad, 'utf8');
    const key = fs.readFileSync(keyPad, 'utf8');
    if (dekt(cert, ips)) {
      return { cert, key, vingerafdruk: vingerafdruk(cert), nieuw: false };
    }
  }
  const selfsigned = (await import('selfsigned')).default;
  const pems = await selfsigned.generate([{ name: 'commonName', value: 'Hey Lola' }], {
    days: 365,
    keySize: 2048,
    algorithm: 'sha256',
    extensions: [
      {
        name: 'subjectAltName',
        altNames: [{ type: 2, value: 'localhost' }, ...ips.map((ip) => ({ type: 7, ip }))],
      },
    ],
  });
  fs.writeFileSync(keyPad, pems.private, { mode: 0o600 });
  fs.writeFileSync(certPad, pems.cert);
  return { cert: pems.cert, key: pems.private, vingerafdruk: vingerafdruk(pems.cert), nieuw: true };
}

export function startHttps(app: Express, poort: number, host: string, materiaal: TlsMateriaal): Promise<https.Server> {
  return new Promise((ok, fout) => {
    const s = https.createServer({ cert: materiaal.cert, key: materiaal.key }, app);
    s.once('error', fout);
    s.listen(poort, host, () => ok(s));
  });
}
