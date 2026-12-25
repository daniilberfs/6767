const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Database = require('better-sqlite3');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Папка для постоянной базы (Volume на Railway)
const DATA_DIR = process.env.DATA_DIR || (fs.existsSync('/app/data') ? '/app/data' : path.join(__dirname, 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'amazinh-mp.db');
const db = new Database(DB_PATH);

// Таблицы
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
  CREATE TABLE IF NOT EXISTS news (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    image TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS staff (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    rank TEXT DEFAULT '',
    position TEXT DEFAULT '',
    discord TEXT DEFAULT '',
    status TEXT DEFAULT 'Активен'
  );
  CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    age TEXT DEFAULT '',
    contact TEXT DEFAULT '',
    reason TEXT DEFAULT '',
    status TEXT DEFAULT 'Новая',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS gallery (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT DEFAULT '',
    image_url TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// Админ по умолчанию
const ADMIN_LOGIN = process.env.ADMIN_LOGIN || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'amazinh123';

function getSetting(key, def = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : def;
}

function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}

if (!getSetting('site_name')) setSetting('site_name', 'Amazinh MP — Военная полиция');
if (!getSetting('site_desc')) setSetting('site_desc', 'Официальный сайт военной полиции Amazinh');

// Сессии админа (простое токен-хранилище в памяти + cookie)
const sessions = new Set();

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(require('cookie-parser')());

function requireAdmin(req, res, next) {
  const token = req.cookies.admin_token;
  if (token && sessions.has(token)) return next();
  return res.status(401).json({ error: 'Требуется авторизация' });
}

// --- Публичное API ---
app.get('/api/site', (req, res) => {
  res.json({
    site_name: getSetting('site_name'),
    site_desc: getSetting('site_desc'),
    news: db.prepare('SELECT * FROM news ORDER BY id DESC').all(),
    staff: db.prepare('SELECT * FROM staff ORDER BY id ASC').all(),
    gallery: db.prepare('SELECT * FROM gallery ORDER BY id DESC').all()
  });
});

app.post('/api/applications', (req, res) => {
  const { name, age, contact, reason } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Укажите имя' });
  db.prepare('INSERT INTO applications (name, age, contact, reason) VALUES (?, ?, ?, ?)')
    .run(name, age || '', contact || '', reason || '');
  res.json({ ok: true });
});

// --- Авторизация админа ---
app.post('/api/admin/login', (req, res) => {
  const { login, password } = req.body || {};
  if (login === ADMIN_LOGIN && password === ADMIN_PASSWORD) {
    const token = crypto.randomBytes(24).toString('hex');
    sessions.add(token);
    res.setHeader('Set-Cookie', `admin_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`);
    return res.json({ ok: true });
  }
  return res.status(401).json({ error: 'Неверный логин или пароль' });
});

app.post('/api/admin/logout', (req, res) => {
  const token = req.cookies.admin_token;
  if (token) sessions.delete(token);
  res.setHeader('Set-Cookie', 'admin_token=; Path=/; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/admin/me', requireAdmin, (req, res) => res.json({ ok: true }));

// --- Админ API ---
app.get('/api/admin/data', requireAdmin, (req, res) => {
  res.json({
    settings: {
      site_name: getSetting('site_name'),
      site_desc: getSetting('site_desc')
    },
    news: db.prepare('SELECT * FROM news ORDER BY id DESC').all(),
    staff: db.prepare('SELECT * FROM staff ORDER BY id ASC').all(),
    applications: db.prepare('SELECT * FROM applications ORDER BY id DESC').all(),
    gallery: db.prepare('SELECT * FROM gallery ORDER BY id DESC').all()
  });
});

app.post('/api/admin/settings', requireAdmin, (req, res) => {
  const { site_name, site_desc } = req.body || {};
  if (site_name !== undefined) setSetting('site_name', site_name);
  if (site_desc !== undefined) setSetting('site_desc', site_desc);
  res.json({ ok: true });
});

// Новости
app.post('/api/admin/news', requireAdmin, (req, res) => {
  const { title, content, image } = req.body || {};
  db.prepare('INSERT INTO news (title, content, image) VALUES (?, ?, ?)').run(title || '', content || '', image || '');
  res.json({ ok: true });
});
app.delete('/api/admin/news/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM news WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Состав
app.post('/api/admin/staff', requireAdmin, (req, res) => {
  const { name, rank, position, discord, status } = req.body || {};
  db.prepare('INSERT INTO staff (name, rank, position, discord, status) VALUES (?, ?, ?, ?, ?)')
    .run(name || '', rank || '', position || '', discord || '', status || 'Активен');
  res.json({ ok: true });
});
app.delete('/api/admin/staff/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM staff WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Заявки
app.put('/api/admin/applications/:id', requireAdmin, (req, res) => {
  db.prepare('UPDATE applications SET status = ? WHERE id = ?').run(req.body.status || 'Обработана', req.params.id);
  res.json({ ok: true });
});
app.delete('/api/admin/applications/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM applications WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Галерея
app.post('/api/admin/gallery', requireAdmin, (req, res) => {
  db.prepare('INSERT INTO gallery (title, image_url) VALUES (?, ?)').run(req.body.title || '', req.body.image_url || '');
  res.json({ ok: true });
});
app.delete('/api/admin/gallery/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM gallery WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Раздача существующих статических файлов из репозитория 6767 (index.html, admin.html, admin.js, admin.css и т.д.)
app.use(express.static(__dirname));

// Главная страница (если index.html лежит рядом — отдастся им; иначе этот встроенный вариант)
app.get('/', (req, res) => {
  const idx = path.join(__dirname, 'index.html');
  if (fs.existsSync(idx)) return res.sendFile(idx);
  res.send(`<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>${getSetting('site_name')}</title>
  <style>body{font-family:system-ui;max-width:900px;margin:30px auto;padding:0 16px;background:#111;color:#eee}a{color:#4ea1ff}</style></head>
  <body><h1>${getSetting('site_name')}</h1><p>${getSetting('site_desc')}</p>
  <p><a href="/admin">Перейти в админ-панель</a></p></body></html>`);
});

// Админка
app.get('/admin', (req, res) => {
  const p = path.join(__dirname, 'admin.html');
  if (fs.existsSync(p)) return res.sendFile(p);
  res.send(`<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>Админ-панель</title>
  <style>body{font-family:system-ui;max-width:700px;margin:40px auto;padding:0 16px;background:#111;color:#eee}input,button{padding:10px;margin:6px 0;width:100%}button{background:#2563eb;color:#fff;border:0;border-radius:8px;cursor:pointer}</style></head>
  <body><h1>Админ-панель</h1><form id="f"><input id="login" placeholder="Логин" value="admin"><input id="password" type="password" placeholder="Пароль"><button>Войти</button></form>
  <script>document.getElementById('f').onsubmit=async e=>{e.preventDefault();const r=await fetch('/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({login:login.value,password:password.value})});if(r.ok){alert('Вход выполнен');location.reload();}else alert('Ошибка входа');};</script></body></html>`);
});

// Health-check для Railway
app.get('/api/health', (req, res) => res.json({ ok: true, db: DB_PATH }));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Сервер Amazinh MP запущен на порту ${PORT}`);
  console.log(`База данных: ${DB_PATH}`);
});
