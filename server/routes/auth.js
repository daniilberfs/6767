import { HttpError, getClientIp, readJson, sendJson } from '../http.js';
import {
  createSession,
  destroySession,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../auth.js';
import {
  applySessionCookie,
  clearSessionCookie,
  getRequestToken,
  getRequestUser,
  requireAdmin,
} from '../guards.js';

export function registerAuthRoutes(router, ctx) {
  router.post('/api/auth/login', async ({ req, res }) => {
    const ip = getClientIp(req);
    if (!ctx.limiters.login.check(ip)) {
      throw new HttpError(429, 'Слишком много попыток входа. Попробуйте через 10 минут.', 'rate_limited');
    }

    const body = await readJson(req);
    const login = typeof body.login === 'string' ? body.login.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    const row = login
      ? ctx.db.prepare('SELECT * FROM admin_users WHERE login = ? COLLATE NOCASE').get(login)
      : null;

    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new HttpError(401, 'Неверный логин или пароль', 'invalid_credentials');
    }

    ctx.limiters.login.reset(ip);
    const session = createSession(ctx.db, Number(row.id));
    applySessionCookie(ctx, req, res, session.token);
    sendJson(res, 200, { user: { login: row.login } });
  });

  router.post('/api/auth/logout', ({ req, res }) => {
    const token = getRequestToken(req);
    destroySession(ctx.db, token);
    clearSessionCookie(ctx, req, res);
    sendJson(res, 200, { ok: true });
  });

  router.get('/api/auth/me', ({ req, res }) => {
    const user = getRequestUser(ctx.db, req);
    sendJson(res, 200, {
      authenticated: Boolean(user),
      user: user ? { login: user.login } : null,
    });
  });

  router.put('/api/auth/credentials', async ({ req, res }) => {
    const user = requireAdmin(ctx, req);
    const body = await readJson(req);

    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const row = ctx.db.prepare('SELECT * FROM admin_users WHERE id = ?').get(user.id);
    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      throw new HttpError(422, 'Неверный текущий пароль');
    }

    let newLogin = row.login;
    if (body.login !== undefined) {
      if (typeof body.login !== 'string') throw new HttpError(422, 'Логин должен быть строкой');
      const candidate = body.login.trim();
      if (candidate.length < 3 || candidate.length > 32 || !/^[A-Za-z0-9_.-]+$/.test(candidate)) {
        throw new HttpError(
          422,
          'Логин должен содержать от 3 до 32 символов: латинские буквы, цифры, точку, дефис или подчёркивание',
        );
      }
      const taken = ctx.db
        .prepare('SELECT id FROM admin_users WHERE login = ? COLLATE NOCASE AND id <> ?')
        .get(candidate, user.id);
      if (taken) throw new HttpError(409, 'Такой логин уже занят');
      newLogin = candidate;
    }

    let newPasswordHash = row.password_hash;
    let passwordChanged = false;
    if (body.newPassword !== undefined && body.newPassword !== null && body.newPassword !== '') {
      if (typeof body.newPassword !== 'string') throw new HttpError(422, 'Пароль должен быть строкой');
      if (body.newPassword.length < 8) throw new HttpError(422, 'Новый пароль должен содержать минимум 8 символов');
      if (body.newPassword.length > 128) throw new HttpError(422, 'Новый пароль слишком длинный');
      newPasswordHash = hashPassword(body.newPassword);
      passwordChanged = true;
    }

    const now = new Date().toISOString();
    ctx.db
      .prepare('UPDATE admin_users SET login = ?, password_hash = ?, updated_at = ? WHERE id = ?')
      .run(newLogin, newPasswordHash, now, user.id);

    if (passwordChanged) {
      const currentHash = hashToken(getRequestToken(req));
      ctx.db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(user.id, currentHash);
    }

    sendJson(res, 200, { ok: true, user: { login: newLogin } });
  });
}
