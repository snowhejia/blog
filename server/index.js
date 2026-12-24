import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createStore } from './store.js';
import { saveUpload, presignedUrl, linkSeconds, usesBucket } from './storage.js';
import { defaultSettings } from './defaults.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = process.env.PORT || 3000;
const PROD = process.env.NODE_ENV === 'production' || Boolean(process.env.RAILWAY_ENVIRONMENT);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_DAYS = 30;

const store = createStore(root);
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

/* ---------- admin session: a signed, HttpOnly cookie ---------- */
const sign = (value) => crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('base64url');
const same = (a, b) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
function isAdmin(req) {
  const raw = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith('sid='));
  if (!raw) return false;
  const [expires, mac] = raw.slice(4).split('.');
  return Boolean(expires && mac) && Number(expires) > Date.now() && same(mac, sign(expires));
}
function setSession(res, on) {
  const expires = String(Date.now() + SESSION_DAYS * 864e5);
  const value = on ? `${expires}.${sign(expires)}` : '';
  res.setHeader('Set-Cookie', `sid=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${on ? SESSION_DAYS * 86400 : 0}${PROD ? '; Secure' : ''}`);
}
const adminOnly = (req, res, next) => (isAdmin(req) ? next() : res.status(401).json({ error: 'Log in as admin first.' }));

const attempts = new Map(); // ip -> [timestamps] of recent failed logins
function tooManyAttempts(ip) {
  const recent = (attempts.get(ip) || []).filter((t) => t > Date.now() - 10 * 60e3);
  attempts.set(ip, recent);
  return recent.length >= 8;
}

/* ---------- helpers ---------- */
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const idOf = (req) => Number.parseInt(req.params.id, 10);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const SECTIONS = Object.keys(defaultSettings);

async function settings() {
  const saved = (await store.getDoc('settings')) || {};
  // Excerpts used to be stored one by one; carry those over until the list is first saved.
  if (saved.excerpts === undefined) {
    const old = await store.list('excerpt');
    if (old.length) saved.excerpts = old.map(({ text, source }) => ({ text, source: source || '' }));
  }
  return Object.fromEntries(SECTIONS.map((k) => {
    const value = saved[k] ?? defaultSettings[k];
    // Sections that used to hold a single item (photo, illustration) are now lists.
    return [k, Array.isArray(defaultSettings[k]) && !Array.isArray(value) ? [value] : value];
  }));
}

/* ---------- API ---------- */
const api = express.Router();
api.use(express.json({ limit: '100kb' }));
api.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

api.get('/health', (req, res) => res.json({ ok: true }));

api.get('/state', wrap(async (req, res) => {
  res.json({
    admin: isAdmin(req),
    settings: await settings(),
    tasks: await store.list('task'),
    likes: (await store.getDoc('likes'))?.count ?? 0,
  });
}));

api.post('/login', wrap(async (req, res) => {
  if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'ADMIN_PASSWORD is not set on the server.' });
  if (tooManyAttempts(req.ip)) return res.status(429).json({ error: 'Too many attempts. Try again in 10 minutes.' });
  if (!same(sign(String(req.body?.password ?? '')), sign(ADMIN_PASSWORD))) {
    attempts.get(req.ip).push(Date.now());
    return res.status(401).json({ error: 'Wrong password.' });
  }
  setSession(res, true);
  res.json({ admin: true });
}));
api.post('/logout', (req, res) => { setSession(res, false); res.json({ admin: false }); });

// Site settings: one section per editable module (profile, playlist, watching...).
api.put('/settings/:section', adminOnly, wrap(async (req, res) => {
  const { section } = req.params;
  if (!SECTIONS.includes(section)) return res.status(404).json({ error: 'Unknown section.' });
  const value = req.body?.value;
  if (value === null || typeof value !== 'object' || Array.isArray(value) !== Array.isArray(defaultSettings[section]))
    return res.status(400).json({ error: 'Wrong shape for this section.' });
  const saved = (await store.getDoc('settings')) || {};
  saved[section] = value;
  await store.setDoc('settings', saved);
  res.json({ value });
}));

// Tasks
api.post('/tasks', adminOnly, wrap(async (req, res) => {
  const t = text(req.body?.text, 80);
  if (!t) return res.status(400).json({ error: 'Task text is empty.' });
  res.json(await store.add('task', { text: t, done: false }));
}));
api.patch('/tasks/:id', adminOnly, wrap(async (req, res) => {
  const item = await store.patch('task', idOf(req), { done: Boolean(req.body?.done) });
  item ? res.json(item) : res.status(404).json({ error: 'Task not found.' });
}));
api.delete('/tasks/:id', adminOnly, wrap(async (req, res) => {
  res.json({ ok: await store.remove('task', idOf(req)) });
}));

// Likes: a single counter for the whole site. The page remembers in the
// browser that it has liked; this limit only stops one address from spamming.
const likeTimes = new Map(); // ip -> [timestamps] of recent likes
api.post('/like', wrap(async (req, res) => {
  const recent = (likeTimes.get(req.ip) || []).filter((t) => t > Date.now() - 60 * 60e3);
  const count = (await store.getDoc('likes'))?.count ?? 0;
  if (recent.length >= 5) return res.json({ likes: count });
  likeTimes.set(req.ip, [...recent, Date.now()]);
  await store.setDoc('likes', { count: count + 1 });
  res.json({ likes: count + 1 });
}));

// Guestbook: anyone can leave a short message; only the admin can delete one.
const guestPosts = new Map(); // ip -> [timestamps] of recent messages
api.get('/guestbook', wrap(async (req, res) => {
  const all = await store.list('guest');
  const { picture } = (await settings()).message;
  res.json({ admin: isAdmin(req), picture, total: all.length, messages: all.reverse().slice(0, 200) });
}));
api.post('/guestbook', wrap(async (req, res) => {
  // "website" is a hidden field that people never fill in; bots usually do.
  if (req.body?.website) return res.json({ ok: true });
  const message = text(req.body?.text, 500);
  if (!message) return res.status(400).json({ error: 'Write a message first.' });
  const recent = (guestPosts.get(req.ip) || []).filter((t) => t > Date.now() - 10 * 60e3);
  if (recent.length >= 3 && !isAdmin(req)) return res.status(429).json({ error: 'That is a lot of messages. Try again in a few minutes.' });
  guestPosts.set(req.ip, [...recent, Date.now()]);
  res.json(await store.add('guest', { name: text(req.body?.name, 40) || 'Anonymous', text: message }));
}));
api.delete('/guestbook/:id', adminOnly, wrap(async (req, res) => {
  res.json({ ok: await store.remove('guest', idOf(req)) });
}));

// Diary: one entry per calendar day, with an optional picture.
api.get('/diary/:day', wrap(async (req, res) => {
  if (!isDay(req.params.day)) return res.status(400).json({ error: 'Bad date.' });
  const entry = (await store.getDoc('diary:' + req.params.day)) || {};
  res.json({ text: entry.text ?? '', image: entry.image ?? '' });
}));
api.put('/diary/:day', adminOnly, wrap(async (req, res) => {
  if (!isDay(req.params.day)) return res.status(400).json({ error: 'Bad date.' });
  const t = typeof req.body?.text === 'string' ? req.body.text.slice(0, 20000) : '';
  // The day's picture: an uploaded file or an http(s) address.
  const image = typeof req.body?.image === 'string' && /^(\/uploads\/|https?:\/\/)/.test(req.body.image) ? req.body.image.slice(0, 500) : '';
  if (t.trim() || image) await store.setDoc('diary:' + req.params.day, { text: t, image });
  else await store.delDoc('diary:' + req.params.day);
  res.json({ ok: true });
}));

// Uploads: the browser sends the raw file; the reply is the URL to store in settings.
const UPLOAD_TYPES = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
  'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac',
  'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm', 'audio/flac': 'flac',
};
api.post('/upload', adminOnly, express.raw({ type: Object.keys(UPLOAD_TYPES), limit: '40mb' }), wrap(async (req, res) => {
  const type = (req.headers['content-type'] || '').split(';')[0];
  const ext = UPLOAD_TYPES[type];
  if (!ext || !Buffer.isBuffer(req.body) || !req.body.length)
    return res.status(400).json({ error: 'Upload a PNG, JPEG, WebP or GIF image, or an audio file.' });
  const key = `uploads/${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}.${ext}`;
  res.json({ url: await saveUpload(root, key, req.body, type) });
}));

api.use((req, res) => res.status(404).json({ error: 'Not found.' }));
api.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'File is too large (40 MB max).' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

app.use('/api', api);
app.get('/guestbook', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(root, 'web', 'guestbook.html'));
});
if (usesBucket) {
  // The bucket is private: send the browser to a presigned link, and let it
  // reuse that redirect until shortly before the link expires.
  app.get('/uploads/:name', wrap(async (req, res) => {
    if (!/^[a-z0-9-]+\.[a-z0-9]+$/.test(req.params.name)) return res.sendStatus(404);
    res.setHeader('Cache-Control', `private, max-age=${linkSeconds - 600}`);
    res.redirect(302, await presignedUrl('uploads/' + req.params.name));
  }));
} else {
  app.use('/uploads', express.static(path.join(root, 'uploads'), { maxAge: '365d', immutable: true }));
}
// The page, script and styles change together on every deploy, so browsers
// must always check for the current version instead of mixing old and new.
app.use(express.static(path.join(root, 'web'), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));

/* ---------- start ---------- */
await store.init();
app.listen(PORT, () => {
  console.log(`Site running on port ${PORT} (data: ${store.name}; uploads: ${usesBucket ? 'bucket' : 'local disk'})`);
  if (!ADMIN_PASSWORD) console.warn('ADMIN_PASSWORD is not set: admin login is disabled.');
  if (!process.env.SESSION_SECRET) console.warn('SESSION_SECRET is not set: admin sessions end whenever the server restarts.');
});
