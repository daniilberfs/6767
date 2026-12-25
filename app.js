const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
require('dotenv').config();

function resolveDataDir() {
  if (process.env.DATA_DIR) return process.env.DATA_DIR;
  if (fs.existsSync('/app/data')) return '/app/data';
  return path.join(__dirname, 'data');
}

function createApp(options = {}) {
  const app = express();
  const dataDir = options.dataDir || resolveDataDir();
  fs.mkdirSync(dataDir, { recursive: true });

  const dbPath = options.dbPath || process.env.DB_PATH || path.join(dataDir, 'amazinh-mp.db');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');

  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      rank TEXT DEFAULT '',
      position TEXT DEFAULT '',
      discord TEXT DEFAULT '',
      status TEXT DEFAULT 'Активен'
    );
    CREATE TABLE IF NOT EXISTS news (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      image TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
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

  function getSetting(key, def = '') {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? row.value : def;
  }

  function setSetting(key, value) {
    db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    ).run(key, String(value));
  }

  // Начальные настройки, если база новая
  if (!getSetting('site_title')) setSetting('site_title', 'ДОНБАСС ПОРОЖНЯК НЕ ГОНИ');
  if (!getSetting('site_subtitle')) setSetting('site_subtitle', 'Amazinh Military Police • Военная полиция');
  if (!getSetting('about_text')) {
    setSetting(
      'about_text',
      'Официальный портал военной полиции Amazinh. Оперативное управление, соблюдение устава и контроль порядка на территории.'
    );
  }
  if (!getSetting('division_status')) setSetting('division_status', 'Подразделение активно');

  // Если состав пуст — добавляем стартовые записи
  const staffCount = db.prepare('SELECT COUNT(*) AS c FROM staff').get().c;
  if (staffCount === 0) {
    const insertStaff = db.prepare(
      'INSERT INTO staff (name, rank, position, discord, status) VALUES (?, ?, ?, ?, ?)'
    );
    insertStaff.run('Командир подразделения', 'Полковник', 'Начальник военной полиции', 'commander#0001', 'Активен');
    insertStaff.run('Заместитель командира', 'Подполковник', 'Зам. начальника', 'deputy#0002', 'Активен');
    insertStaff.run('Офицер по дисциплине', 'Майор', 'Начальник штаба', 'officer#0003', 'Активен');
  }

  const newsCount = db.prepare('SELECT COUNT(*) AS c FROM news').get().c;
  if (newsCount === 0) {
    db.prepare('INSERT INTO news (title, content, image) VALUES (?, ?, ?)').run(
      'Добро пожаловать на официальный сайт Amazinh MP',
      'Здесь публикуются сводки, приказы и новости военной полиции. Проверьте состав подразделения и форму подачи заявки.',
      ''
    );
  }

  const ADMIN_LOGIN = process.env.ADMIN_LOGIN || 'admin';
  const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'amazinh123';
  const sessions = new Set();

  app.use(express.json({ limit: '12mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  function requireAdmin(req, res, next) {
    const token = req.cookies.admin_token;
    if (token && sessions.has(token)) return next();
    return res.status(401).json({ error: 'Требуется авторизация' });
  }

  // --- Публичное API ---
  app.get('/api/health', (req, res) => {
    res.json({ ok: true, db: dbPath });
  });

  app.get('/api/site', (req, res) => {
    res.json({
      settings: {
        site_title: getSetting('site_title'),
        site_subtitle: getSetting('site_subtitle'),
        about_text: getSetting('about_text'),
        division_status: getSetting('division_status')
      },
      staff: db.prepare('SELECT * FROM staff ORDER BY id ASC').all(),
      news: db.prepare('SELECT * FROM news ORDER BY id DESC').all(),
      gallery: db.prepare('SELECT * FROM gallery ORDER BY id DESC').all()
    });
  });

  app.post('/api/applications', (req, res) => {
    const { name, age, contact, reason } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Укажите имя или позывной' });
    }
    db.prepare('INSERT INTO applications (name, age, contact, reason) VALUES (?, ?, ?, ?)').run(
      String(name).trim(),
      String(age || '').trim(),
      String(contact || '').trim(),
      String(reason || '').trim()
    );
    res.json({ ok: true });
  });

  // --- Авторизация ---
  app.post('/api/admin/login', (req, res) => {
    const { login, password } = req.body || {};
    if (login === ADMIN_LOGIN && password === ADMIN_PASSWORD) {
      const token = crypto.randomBytes(24).toString('hex');
      sessions.add(token);
      res.setHeader(
        'Set-Cookie',
        `admin_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`
      );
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
        site_title: getSetting('site_title'),
        site_subtitle: getSetting('site_subtitle'),
        about_text: getSetting('about_text'),
        division_status: getSetting('division_status')
      },
      staff: db.prepare('SELECT * FROM staff ORDER BY id ASC').all(),
      news: db.prepare('SELECT * FROM news ORDER BY id DESC').all(),
      applications: db.prepare('SELECT * FROM applications ORDER BY id DESC').all(),
      gallery: db.prepare('SELECT * FROM gallery ORDER BY id DESC').all()
    });
  });

  app.post('/api/admin/settings', requireAdmin, (req, res) => {
    const { site_title, site_subtitle, about_text, division_status } = req.body || {};
    if (site_title !== undefined) setSetting('site_title', site_title);
    if (site_subtitle !== undefined) setSetting('site_subtitle', site_subtitle);
    if (about_text !== undefined) setSetting('about_text', about_text);
    if (division_status !== undefined) setSetting('division_status', division_status);
    res.json({ ok: true });
  });

  // Состав
  app.post('/api/admin/staff', requireAdmin, (req, res) => {
    const { name, rank, position, discord, status } = req.body || {};
    db.prepare('INSERT INTO staff (name, rank, position, discord, status) VALUES (?, ?, ?, ?, ?)').run(
      name || '',
      rank || '',
      position || '',
      discord || '',
      status || 'Активен'
    );
    res.json({ ok: true });
  });

  app.delete('/api/admin/staff/:id', requireAdmin, (req, res) => {
    db.prepare('DELETE FROM staff WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Новости
  app.post('/api/admin/news', requireAdmin, (req, res) => {
    const { title, content, image } = req.body || {};
    db.prepare('INSERT INTO news (title, content, image) VALUES (?, ?, ?)').run(
      title || '',
      content || '',
      image || ''
    );
    res.json({ ok: true });
  });

  app.delete('/api/admin/news/:id', requireAdmin, (req, res) => {
    db.prepare('DELETE FROM news WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Заявки
  app.put('/api/admin/applications/:id', requireAdmin, (req, res) => {
    db.prepare('UPDATE applications SET status = ? WHERE id = ?').run(
      req.body.status || 'Обработана',
      req.params.id
    );
    res.json({ ok: true });
  });

  app.delete('/api/admin/applications/:id', requireAdmin, (req, res) => {
    db.prepare('DELETE FROM applications WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Галерея
  app.post('/api/admin/gallery', requireAdmin, (req, res) => {
    const { title, image_url } = req.body || {};
    if (!image_url) return res.status(400).json({ error: 'Укажите ссылку на изображение' });
    db.prepare('INSERT INTO gallery (title, image_url) VALUES (?, ?)').run(title || '', image_url);
    res.json({ ok: true });
  });

  app.delete('/api/admin/gallery/:id', requireAdmin, (req, res) => {
    db.prepare('DELETE FROM gallery WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Статические файлы (style.css, admin.css, admin.js и т.д.)
  app.use(express.static(__dirname));

  // Главная страница
  app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
  });

  // Админ-панель
  app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin.html'));
  });

  // SPA-фолбэк для API
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  return { app, db, dbPath };
}

if (require.main === module) {
  const { app, dbPath } = createApp();
  const PORT = process.env.PORT || 8080;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Сервер Amazinh MP запущен на порту ${PORT}`);
    console.log(`База данных: ${dbPath}`);
  });
}

module.exports = { createApp };
