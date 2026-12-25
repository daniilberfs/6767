import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './db.js';
import { backfillSubdivisions, seedDatabase } from './seed.js';
import { ensureAdmin } from './auth.js';
import {
  HttpError,
  Router,
  createRateLimiter,
  resolveInside,
  sendError,
  sendFile,
} from './http.js';
import { registerPublicRoutes } from './routes/public.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAdminRoutes } from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

const CSP = [
  "default-src 'self'",
  "img-src 'self' data: blob: https: http:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "connect-src 'self'",
  "font-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  let originHost;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    throw new HttpError(403, 'Запрос с недопустимого источника', 'forbidden');
  }
  const allowed = new Set();
  if (req.headers.host) allowed.add(String(req.headers.host).toLowerCase());
  if (req.headers['x-forwarded-host']) {
    for (const host of String(req.headers['x-forwarded-host']).split(',')) {
      allowed.add(host.trim().toLowerCase());
    }
  }
  if (!allowed.has(originHost)) {
    throw new HttpError(403, 'Запрос с недопустимого источника', 'forbidden');
  }
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Database = require('better-sqlite3');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
});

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

/**
 * Создаёт приложение: открывает базу, применяет схему, заполняет демо-данными
 * и возвращает HTTP-обработчик. Используется и в server/index.js, и в тестах.
 */
export function createApp(options = {}) {
  const rootDir = PROJECT_ROOT;
  const dataDir = path.resolve(options.dataDir || process.env.DATA_DIR || path.join(rootDir, 'data'));
  const publicDir = path.join(rootDir, 'public');
  const uploadsDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(uploadsDir, { recursive: true });

  const db = new DatabaseSync(path.join(dataDir, 'amazinh-mp.db'));
  migrate(db);
  const seeded = seedDatabase(db);
  backfillSubdivisions(db);

  const adminInfo = ensureAdmin(db, {
    login: options.adminLogin ?? process.env.ADMIN_LOGIN ?? 'admin',
    password: options.adminPassword ?? process.env.ADMIN_PASSWORD,
    credentialsFile: path.join(dataDir, 'ADMIN_CREDENTIALS.txt'),
  });
function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}

  const ctx = {
    db,
    dataDir,
    publicDir,
    uploadsDir,
    rootDir,
    forceSecureCookies: options.forceSecureCookies ?? process.env.COOKIE_SECURE === '1',
    limiters: {
      login: createRateLimiter({
        windowMs: 10 * 60 * 1000,
        max: options.loginMaxAttempts ?? 10,
      }),
      apply: createRateLimiter({
        windowMs: 10 * 60 * 1000,
        max: options.applyMaxAttempts ?? 5,
      }),
    },
  };

  const router = new Router();
  registerPublicRoutes(router, ctx);
  registerAuthRoutes(router, ctx);
  registerAdminRoutes(router, ctx);

  async function handler(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', CSP);

    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Некорректный запрос');
      return;
    }

    let pathname = url.pathname;
    if (pathname.length > 1 && pathname.endsWith('/')) pathname = pathname.slice(0, -1);
    const method = (req.method || 'GET').toUpperCase();

    try {
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) checkOrigin(req);
        const match = router.match(method, pathname);
        if (!match) throw new HttpError(404, 'Метод API не найден', 'not_found');
        await match.handler({ req, res, url, params: match.params, query: url.searchParams, method });
        if (!res.writableEnded) {
          if (!res.headersSent) res.writeHead(204);
          res.end();
        }
        return;
      }

      if (method !== 'GET' && method !== 'HEAD') {
        throw new HttpError(405, 'Метод не поддерживается', 'method_not_allowed');
      }

      if (pathname === '/admin' || pathname === '/admin.html') {
        await sendFile(req, res, path.join(publicDir, 'admin.html'));
        return;
      }

      if (pathname === '/' || pathname === '/index.html') {
        await sendFile(req, res, path.join(publicDir, 'index.html'));
        return;
      }

      if (pathname.startsWith('/uploads/')) {
        const filePath = resolveInside(uploadsDir, pathname.slice('/uploads/'.length));
        const sent =
          filePath &&
          (await sendFile(req, res, filePath, {
            cacheControl: 'public, max-age=2592000, immutable',
          }));
        if (!sent) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Файл не найден');
        }
        return;
      }

      const candidate = resolveInside(publicDir, pathname.slice(1));
      if (candidate && path.extname(candidate)) {
        const isAsset = pathname.startsWith('/assets/');
        const sent = await sendFile(req, res, candidate, {
          cacheControl: isAsset ? 'public, max-age=3600' : 'no-cache',
        });
        if (sent) return;
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Файл не найден');
        return;
      }

      // Клиентский роутер: /about, /news/slug, /custom-page и т. п. отдают index.html.
      if (!path.extname(pathname)) {
        const sent = await sendFile(req, res, path.join(publicDir, 'index.html'));
        if (sent) return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Страница не найдена');
    } catch (error) {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        sendError(res, error);
        return;
      }
      if (error instanceof HttpError) {
        res.writeHead(error.status, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(error.message);
        return;
      }
      console.error('[server]', error);
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Внутренняя ошибка сервера');
    }
  }
if (!getSetting('site_name')) setSetting('site_name', 'Amazinh MP — Военная полиция');
if (!getSetting('site_desc')) setSetting('site_desc', 'Официальный сайт военной полиции Amazinh');

  return {
    handler,
    db,
    dataDir,
    publicDir,
    uploadsDir,
    seeded,
    adminInfo,
    close() {
      db.close();
    },
  };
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
