// Data layer. Uses Postgres when DATABASE_URL is set (Railway), otherwise a
// JSON file under data/ so the site runs locally with no setup.
import fs from 'node:fs/promises';
import path from 'node:path';

function pgStore(url) {
  let pool;
  const local = /railway\.internal|localhost|127\.0\.0\.1/.test(url);
  const row = (r) => ({ id: Number(r.id), ...r.data, at: new Date(r.created_at).getTime() });
  return {
    name: 'postgres',
    async init() {
      const { default: pg } = await import('pg');
      pool = new pg.Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false } });
      await pool.query(`CREATE TABLE IF NOT EXISTS items (
        id BIGSERIAL PRIMARY KEY, kind TEXT NOT NULL, data JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
      await pool.query('CREATE INDEX IF NOT EXISTS items_kind ON items (kind, id)');
      await pool.query(`CREATE TABLE IF NOT EXISTS docs (
        key TEXT PRIMARY KEY, data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    },
    async list(kind) {
      const r = await pool.query('SELECT id, data, created_at FROM items WHERE kind=$1 ORDER BY id', [kind]);
      return r.rows.map(row);
    },
    async latest(kind) {
      const r = await pool.query('SELECT id, data, created_at FROM items WHERE kind=$1 ORDER BY id DESC LIMIT 1', [kind]);
      return r.rows[0] ? row(r.rows[0]) : null;
    },
    async add(kind, data) {
      const r = await pool.query('INSERT INTO items (kind, data) VALUES ($1, $2) RETURNING id, data, created_at', [kind, JSON.stringify(data)]);
      return row(r.rows[0]);
    },
    async patch(kind, id, data) {
      const r = await pool.query('UPDATE items SET data = data || $3::jsonb WHERE kind=$1 AND id=$2 RETURNING id, data, created_at', [kind, id, JSON.stringify(data)]);
      return r.rows[0] ? row(r.rows[0]) : null;
    },
    async remove(kind, id) {
      const r = await pool.query('DELETE FROM items WHERE kind=$1 AND id=$2', [kind, id]);
      return r.rowCount > 0;
    },
    async getDoc(key) {
      const r = await pool.query('SELECT data FROM docs WHERE key=$1', [key]);
      return r.rows[0] ? r.rows[0].data : null;
    },
    async setDoc(key, data) {
      await pool.query(`INSERT INTO docs (key, data) VALUES ($1, $2)
        ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [key, JSON.stringify(data)]);
    },
    async delDoc(key) {
      await pool.query('DELETE FROM docs WHERE key=$1', [key]);
    },
  };
}

function fileStore(file) {
  let db = { seq: 0, items: [], docs: {} };
  let writing = Promise.resolve();
  const save = () => (writing = writing.then(async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file + '.tmp', JSON.stringify(db, null, 1));
    await fs.rename(file + '.tmp', file);
  }));
  const row = (r) => ({ id: r.id, ...r.data, at: r.at });
  return {
    name: 'local file',
    async init() {
      try { db = JSON.parse(await fs.readFile(file, 'utf8')); } catch {}
    },
    async list(kind) { return db.items.filter((r) => r.kind === kind).map(row); },
    async latest(kind) { const r = db.items.filter((x) => x.kind === kind).at(-1); return r ? row(r) : null; },
    async add(kind, data) {
      const r = { id: ++db.seq, kind, data, at: Date.now() };
      db.items.push(r); await save(); return row(r);
    },
    async patch(kind, id, data) {
      const r = db.items.find((x) => x.kind === kind && x.id === id);
      if (!r) return null;
      Object.assign(r.data, data); await save(); return row(r);
    },
    async remove(kind, id) {
      const n = db.items.length;
      db.items = db.items.filter((x) => !(x.kind === kind && x.id === id));
      if (db.items.length === n) return false;
      await save(); return true;
    },
    async getDoc(key) { return db.docs[key] ?? null; },
    async setDoc(key, data) { db.docs[key] = data; await save(); },
    async delDoc(key) { delete db.docs[key]; await save(); },
  };
}

export function createStore(root) {
  return process.env.DATABASE_URL
    ? pgStore(process.env.DATABASE_URL)
    : fileStore(path.join(root, 'data', 'local-db.json'));
}
