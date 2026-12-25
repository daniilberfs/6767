import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SESSION_COOKIE = 'mp_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(String(password), salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  try {
    const parts = String(stored).split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const [, n, r, p, saltB64, hashB64] = parts;
    const salt = Buffer.from(saltB64, 'base64');
    const expected = Buffer.from(hashB64, 'base64');
    const actual = crypto.scryptSync(String(password), salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
    });
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const expiresAt = Date.now() + SESSION_TTL_MS;
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
    tokenHash,
    userId,
    expiresAt,
    new Date().toISOString(),
  );
  return { token, tokenHash, expiresAt };
}

export function getSessionUser(db, token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.login, s.expires_at
         FROM sessions s
         JOIN admin_users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(hashToken(token), Date.now());
  if (!row) return null;
  return { id: Number(row.id), login: row.login };
}

export function destroySession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function sessionCookie(token, { secure = false, maxAgeSeconds = SESSION_TTL_MS / 1000 } = {}) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (maxAgeSeconds <= 0) parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Создаёт первого администратора, если таблица admin_users пуста.
 * Если пароль не передан, генерирует его и сохраняет в data/ADMIN_CREDENTIALS.txt.
 */
export function ensureAdmin(db, { login = 'admin', password, credentialsFile } = {}) {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM admin_users').get();
  if (Number(existing.count) > 0) return null;

  const cleanLogin = String(login || 'admin').trim() || 'admin';
  const generated = !password;
  const finalPassword = password ? String(password) : `MP-${crypto.randomBytes(7).toString('base64url')}`;
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO admin_users (login, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?)',
  ).run(cleanLogin, hashPassword(finalPassword), now, now);

  if (generated && credentialsFile) {
    fs.mkdirSync(path.dirname(credentialsFile), { recursive: true });
    fs.writeFileSync(
      credentialsFile,
      [
        'Доступ в админ-панель сайта «ДОНБАСС ПОРОЖНЯК НЕ ГОНИ»',
        '',
        `Логин:  ${cleanLogin}`,
        `Пароль: ${finalPassword}`,
        '',
        'Обязательно смените пароль в разделе «Настройки сайта» после первого входа.',
        'После смены пароля этот файл можно удалить.',
        '',
      ].join('\r\n'),
      { encoding: 'utf8', mode: 0o600 },
    );
  }

  return {
    login: cleanLogin,
    password: finalPassword,
    generated,
    credentialsFile: generated ? credentialsFile : null,
  };
}
