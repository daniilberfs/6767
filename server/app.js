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
}
