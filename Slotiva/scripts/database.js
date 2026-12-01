import { chmod, link, mkdtemp, rm, stat } from 'node:fs/promises';
import { backup, DatabaseSync } from 'node:sqlite';
import path from 'node:path';

function openExisting(file) {
  return new DatabaseSync(file, { readOnly: true, timeout: 5000 });
}

function check(file) {
  const db = openExisting(file);
  try {
    const integrity = db.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') throw new Error('Kontrola integrity SQLite selhala.');
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Databáze obsahuje neplatný odkaz mezi tabulkami.');
    const counts = {};
    for (const table of ['users', 'user_settings', 'services', 'bookings', 'google_connections']) {
      counts[table] = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
    }
    console.log(JSON.stringify(counts, null, 2));
  } finally {
    db.close();
  }
}

async function writeCopy(source, destination, fromUpstash = false) {
  const target = path.resolve(destination);
  const staging = await mkdtemp(path.join(path.dirname(target), '.slotiva-copy-'));
  const temp = path.join(staging, 'snapshot.db');
  try {
    if (fromUpstash) {
      const { restoreDurableSnapshot } = await import('../src/durable.js');
      if (!await restoreDurableSnapshot(temp)) throw new Error('Nebyla nalezena žádná šifrovaná záloha Upstash.');
    } else {
      const db = openExisting(path.resolve(source));
      try { await backup(db, temp); }
      finally { db.close(); }
    }
    await chmod(temp, 0o600);
    check(temp);
    // Link fails atomically if the destination already exists.
    await link(temp, target);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function main([action, source, destination, extra]) {
  if (action === 'check' && source && !destination) {
    if (!(await stat(source)).isFile()) throw new Error('Očekáván soubor databáze.');
    return check(path.resolve(source));
  }
  if (action === 'copy' && source && destination && !extra) return writeCopy(source, destination);
  if (action === 'from-upstash' && source && !destination) return writeCopy(null, source, true);
  throw new Error('Použití: npm run db -- check SOUBOR | copy ZDROJ CÍL | from-upstash CÍL');
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.code === 'EEXIST' ? 'Cílový soubor už existuje. Použijte nové jméno.' : error.message);
  process.exitCode = 1;
}
