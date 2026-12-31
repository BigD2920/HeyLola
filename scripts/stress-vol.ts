/** Voorlaadscript voor de stresstest: de database mag niet meer groeien, zoals bij een volle schijf. */
import { db } from '../server/db.ts';

const { page_count } = db.prepare('PRAGMA page_count').get() as { page_count: number };
db.exec(`PRAGMA max_page_count = ${page_count}`);
