import { parseCookies, HttpError } from './http.js';
import { SESSION_COOKIE, getSessionUser, sessionCookie } from './auth.js';

export function getRequestToken(req) {
  return parseCookies(req)[SESSION_COOKIE] || null;
}

export function getRequestUser(db, req) {
  const token = getRequestToken(req);
  if (!token) return null;
  return getSessionUser(db, token);
}

export function requireAdmin(ctx, req) {
  const user = getRequestUser(ctx.db, req);
  if (!user) {
    throw new HttpError(401, 'Требуется вход в админ-панель', 'unauthorized');
  }
  return user;
}

export function isSecureRequest(ctx, req) {
  if (ctx.forceSecureCookies) return true;
  if (req.socket && req.socket.encrypted) return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  return typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https';
}

export function applySessionCookie(ctx, req, res, token) {
  res.setHeader('Set-Cookie', sessionCookie(token, { secure: isSecureRequest(ctx, req) }));
}

export function clearSessionCookie(ctx, req, res) {
  res.setHeader('Set-Cookie', sessionCookie('', { secure: isSecureRequest(ctx, req), maxAgeSeconds: 0 }));
}
