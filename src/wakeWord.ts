// Overgenomen uit The Council (PR #503, app/src/assistent/wekwoord.js) en omgezet naar TypeScript.

const GREETING = /^(?:hey|hei|heu|hee|hé|hi|he)(?=$|[\s,.;:!?\-–—])/i;
const WORD = /^[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/u;
const GAP = /^[\s,.;:!?\-–—]+/;

/** Twee namen wijken hoogstens één letter af (anders, extra of weg). */
function almostEqual(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [[...a], [...b]] : [[...b], [...a]];
  if (long.length - short.length > 1) return false;
  let i = 0;
  while (i < short.length && short[i] === long[i]) i += 1;
  const skip = short.length === long.length ? 1 : 0;
  return short.slice(i + skip).join('') === long.slice(i + 1).join('');
}

/**
 * Begint de zin met "Hey Lola"? Dan staat in `rest` wat erna kwam, anders is het antwoord null.
 */
export function matchWake(sentence: string, name = 'lola'): { rest: string } | null {
  const text = sentence.trim();
  const greeting = text.match(GREETING);
  if (!greeting) return null;
  const afterGreeting = text.slice(greeting[0].length).replace(GAP, '');
  const word = afterGreeting.match(WORD)?.[0];
  if (!word || !almostEqual(word.toLowerCase(), name)) return null;
  return { rest: afterGreeting.slice(word.length).replace(GAP, '').trim() };
}
