import { HttpError, getClientIp, readJson, sendJson } from '../http.js';
import { getPageByKind, getPublicData } from '../repository.js';
import { validateApplication } from '../validation.js';

export function registerPublicRoutes(router, ctx) {
  router.get('/api/health', ({ res }) => {
    sendJson(res, 200, { ok: true, service: 'amazinh-mp-site', time: new Date().toISOString() });
  });

  router.get('/api/site', ({ res }) => {
    sendJson(res, 200, getPublicData(ctx.db));
  });

  router.post('/api/applications', async ({ req, res }) => {
    if (!ctx.limiters.apply.check(getClientIp(req))) {
      throw new HttpError(429, 'Слишком много заявок с вашего адреса. Попробуйте позже.', 'rate_limited');
    }

    const body = await readJson(req);

    // Скрытое поле-ловушка для ботов: заполненная заявка не сохраняется.
    if (typeof body.website === 'string' && body.website.trim()) {
      sendJson(res, 201, { ok: true, message: 'Заявка отправлена. Командиры свяжутся с вами в Discord.' });
      return;
    }

    const recruitment = getPageByKind(ctx.db, 'recruitment');
    const isOpen =
      recruitment &&
      recruitment.visible &&
      recruitment.kind === 'recruitment' &&
      recruitment.content &&
      recruitment.content.open === true;
    if (!isOpen) {
      throw new HttpError(403, 'Набор в подразделение сейчас закрыт. Следите за новостями.', 'recruitment_closed');
    }

    const data = validateApplication(body);
    const now = new Date().toISOString();
    ctx.db
      .prepare(
        `INSERT INTO applications (nickname, static_id, discord, age, timezone, experience, motivation, status, admin_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'new', '', ?, ?)`,
      )
      .run(
        data.nickname,
        data.staticId,
        data.discord,
        data.age,
        data.timezone,
        data.experience,
        data.motivation,
        now,
        now,
      );

    sendJson(res, 201, {
      ok: true,
      message: 'Заявка отправлена. Офицеры отдела кадров свяжутся с вами в Discord.',
    });
  });
}
