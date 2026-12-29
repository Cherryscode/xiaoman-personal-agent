import { DatabaseSync } from 'node:sqlite';
import { schema24 } from './dialog24.js';
// Each instance is an isolated sandbox for one simulated owner.
// Keep the append-only changes table and its projection, without host bindings.
export class Life {
    constructor(owner = 'demo') {
        if (!owner || typeof owner !== 'string') throw Error('owner');
        this.owner = owner;
        this.db = new DatabaseSync(':memory:', { allowExtension: false });
        this.db.exec(`
     PRAGMA trusted_schema=OFF;
     PRAGMA foreign_keys=ON;
     PRAGMA temp_store=MEMORY;
     CREATE TABLE inbox(hash TEXT PRIMARY KEY, received INTEGER NOT NULL);
     CREATE TABLE changes(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL,
       business TEXT NOT NULL, received INTEGER NOT NULL, available INTEGER NOT NULL,
       occurred INTEGER NOT NULL, body TEXT NOT NULL);
     CREATE INDEX ix_changes ON changes(id,seq);
     CREATE INDEX ix_available ON changes(available);
     CREATE TABLE life_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER NOT NULL);
     CREATE TABLE xm14_jobs(id TEXT PRIMARY KEY, person TEXT, state TEXT, pool TEXT,
        kind TEXT, attempt INTEGER, receipt TEXT);
     CREATE TABLE favorites(state TEXT, later INTEGER, purpose TEXT, tags TEXT);
   `);
        schema24(this.db);
        this.setSetting('pa24_live', '1', 0);
    }
    close() { this.db.close(); }
    setting(key, fallback = '') { return this.db.prepare('SELECT value FROM life_settings WHERE key=?').get(key)?.value ?? fallback; }
    setSetting(key, value, now = Date.now()) { this.db.prepare('INSERT INTO life_settings VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated=excluded.updated').run(key, String(value), now); }
    voice(person) { return this.setting('voice:' + person, '俏皮'); }
    rows(now = Date.now()) {
        const entries = this.db.prepare('WITH latest AS (SELECT id,max(seq) AS version,min(seq) AS origin FROM changes WHERE available<=? GROUP BY id) SELECT c.*,l.origin FROM latest l JOIN changes c ON c.seq=l.version ORDER BY c.seq').all(now);
        return entries.filter(r => r.body !== 'null').map(r => ({ ...JSON.parse(r.body), id: r.id, order: r.origin, version: r.seq, d: r.business, occurred: r.occurred, received: r.received, available: r.available }));
    }
}
