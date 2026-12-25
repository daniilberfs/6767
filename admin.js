import { HttpError, readJson, sendJson } from '../http.js';
import { requireAdmin } from '../guards.js';
import {
  getAdminData,
  getNews,
  getPage,
  getRegulation,
  getSettings,
  getSubdivision,
  listRegulations,
  listSubdivisions,
  mapArticle,
  mapGallery,
  mapStaff,
  setSettings,
} from '../repository.js';
import {
  APPLICATION_STATUSES,
  BLOCK_KINDS,
  PAGE_KINDS,
  REGULATION_KINDS,
  SETTINGS_SCHEMA,
  bool,
  fail,
  iconName,
  isPlainObject,
  safeImageUrl,
  sanitizePageContent,
  sanitizeSettingValue,
  slugify,
  text,
} from '../validation.js';
import { saveDataUrl } from '../uploads.js';

const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'uploads',
  'assets',
  'css',
  'js',
  'favicon.ico',
  'favicon.svg',
  'robots.txt',
  'news',
  'index.html',
  'admin.html',
]);

function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, 'Запись не найдена', 'not_found');
  return id;
}

function uniqueSlug(db, table, base, excludeId = null) {
  const cleanBase = slugify(base);
  const stmt =
    table === 'pages'
      ? db.prepare('SELECT id FROM pages WHERE slug = ? AND id <> ?')
      : db.prepare('SELECT id FROM news WHERE slug = ? AND id <> ?');
  const exclude = excludeId ?? 0;
  let candidate = cleanBase;
  let counter = 2;
  while (stmt.get(candidate, exclude) || (table === 'pages' && RESERVED_SLUGS.has(candidate))) {
    candidate = `${cleanBase}-${counter}`;
    counter += 1;
  }
  return candidate;
}

function orderColumn(table) {
  return table === 'staff' ? 'sort_order' : 'position';
}

function moveOrdered(db, table, id, direction, scope = null) {
  if (!['up', 'down'].includes(direction)) {
    fail('Направление перемещения должно быть up или down');
  }
  const col = orderColumn(table);
  const rows = scope
    ? db.prepare(`SELECT id FROM ${table} WHERE ${scope.col} = ? ORDER BY ${col}, id`).all(scope.value)
    : db.prepare(`SELECT id FROM ${table} ORDER BY ${col}, id`).all();
  const ids = rows.map((row) => Number(row.id));
  const index = ids.indexOf(Number(id));
  if (index === -1) throw new HttpError(404, 'Запись не найдена', 'not_found');
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= ids.length) return false;

  [ids[index], ids[targetIndex]] = [ids[targetIndex], ids[index]];
  const update = db.prepare(`UPDATE ${table} SET ${col} = ? WHERE id = ?`);
  db.exec('BEGIN');
  try {
    ids.forEach((itemId, position) => update.run(position, itemId));
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return true;
}

function normalizeOrder(db, table, scope = null) {
  const col = orderColumn(table);
  const rows = scope
    ? db.prepare(`SELECT id FROM ${table} WHERE ${scope.col} = ? ORDER BY ${col}, id`).all(scope.value)
    : db.prepare(`SELECT id FROM ${table} ORDER BY ${col}, id`).all();
  const update = db.prepare(`UPDATE ${table} SET ${col} = ? WHERE id = ?`);
  rows.forEach((row, index) => update.run(index, Number(row.id)));
}

function nextPosition(db, table, scope = null) {
  const col = orderColumn(table);
  const row = scope
    ? db
        .prepare(`SELECT COALESCE(MAX(${col}), -1) AS maxPosition FROM ${table} WHERE ${scope.col} = ?`)
        .get(scope.value)
    : db.prepare(`SELECT COALESCE(MAX(${col}), -1) AS maxPosition FROM ${table}`).get();
  return Number(row.maxPosition) + 1;
}

function parseDate(value, label, fallbackIso) {
  if (value === undefined || value === null || value === '') return fallbackIso;
  if (typeof value !== 'string') fail(`Поле «${label}» должно содержать дату`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) fail(`Поле «${label}» содержит некорректную дату`);
  return date.toISOString();
}

function getStaffById(db, id) {
  const row = db.prepare('SELECT * FROM staff WHERE id = ?').get(id);
  return row ? mapStaff(row) : null;
}

function getGalleryById(db, id) {
  const row = db.prepare('SELECT * FROM gallery WHERE id = ?').get(id);
  return row ? mapGallery(row) : null;
}

function getApplicationById(db, id) {
  const row = db.prepare('SELECT * FROM applications WHERE id = ?').get(id);
  if (!row) return null;
  return {
    id: Number(row.id),
    nickname: row.nickname,
    staticId: row.static_id,
    discord: row.discord,
    age: row.age,
    timezone: row.timezone,
    experience: row.experience,
    motivation: row.motivation,
    status: row.status,
    adminNote: row.admin_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/* ---------- Иерархия подразделений ---------- */

function isDescendantOf(db, nodeId, ancestorId) {
  let current = nodeId;
  const seen = new Set();
  while (current !== null && !seen.has(current)) {
    if (current === ancestorId) return true;
    seen.add(current);
    const row = db.prepare('SELECT parent_id FROM subdivisions WHERE id = ?').get(current);
    if (!row) break;
    current = row.parent_id === null ? null : Number(row.parent_id);
  }
  return false;
}

function readParentId(db, raw, selfId = null) {
  if (raw === undefined || raw === null || raw === '' || raw === 0 || raw === '0') return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) fail('Некорректное родительское подразделение');
  if (selfId !== null && id === selfId) {
    fail('Подразделение не может быть родителем самого себя');
  }
  if (!getSubdivision(db, id)) fail('Родительское подразделение не найдено');
  if (selfId !== null && isDescendantOf(db, id, selfId)) {
    fail('Нельзя вложить подразделение в собственное дочернее подразделение');
  }
  return id;
}

function siblingIds(db, parentId) {
  const rows =
    parentId === null
      ? db.prepare('SELECT id FROM subdivisions WHERE parent_id IS NULL ORDER BY position, id').all()
      : db
          .prepare('SELECT id FROM subdivisions WHERE parent_id = ? ORDER BY position, id')
          .all(parentId);
  return rows.map((row) => Number(row.id));
}

function nextSiblingPosition(db, parentId) {
  const row =
    parentId === null
      ? db
          .prepare('SELECT COALESCE(MAX(position), -1) AS max FROM subdivisions WHERE parent_id IS NULL')
          .get()
      : db
          .prepare('SELECT COALESCE(MAX(position), -1) AS max FROM subdivisions WHERE parent_id = ?')
          .get(parentId);
  return Number(row.max) + 1;
}

function writeSiblingOrder(db, ids) {
  const update = db.prepare('UPDATE subdivisions SET position = ? WHERE id = ?');
  ids.forEach((itemId, index) => update.run(index, itemId));
}

export function registerAdminRoutes(router, ctx) {
  const guarded = (handler) => (routeCtx) => {
    const user = requireAdmin(ctx, routeCtx.req);
    return handler({ ...routeCtx, user });
  };
  const { db } = ctx;

  // ---------- Общие данные админ-панели ----------
  router.get(
    '/api/admin/data',
    guarded(({ res, user }) => {
      sendJson(res, 200, getAdminData(db, user));
    }),
  );

  // ---------- Вкладки и страницы ----------
  router.post(
    '/api/admin/pages',
    guarded(async ({ req, res }) => {
      const body = await readJson(req);
      const navTitle = text(body.navTitle, 'Название вкладки', { min: 1, max: 40 });
      const heading = text(body.heading, 'Заголовок страницы', {
        max: 120,
        required: false,
        fallback: navTitle,
      });
      const eyebrow = text(body.eyebrow, 'Надзаголовок', { max: 80, required: false });
      const subtitle = text(body.subtitle, 'Краткое описание', { max: 320, required: false });
      const icon = iconName(body.icon, 'file');
      const visible = bool(body.visible, true);
      const slugSource =
        typeof body.slug === 'string' && body.slug.trim() ? body.slug : navTitle;
      const slug = uniqueSlug(db, 'pages', slugSource);
      const position = nextPosition(db, 'pages');
      const now = new Date().toISOString();
      const result = db
        .prepare(
          `INSERT INTO pages (slug, kind, nav_title, heading, eyebrow, subtitle, icon, position, visible, content, is_system, created_at, updated_at)
           VALUES (?, 'custom', ?, ?, ?, ?, ?, ?, ?, '{"blocks":[]}', 0, ?, ?)`,
        )
        .run(slug, navTitle, heading, eyebrow, subtitle, icon, position, visible ? 1 : 0, now, now);
      sendJson(res, 201, { ok: true, item: getPage(db, Number(result.lastInsertRowid)) });
    }),
  );

  router.put(
    '/api/admin/pages/:id',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      const page = getPage(db, id);
      if (!page) throw new HttpError(404, 'Вкладка не найдена', 'not_found');
      if (!PAGE_KINDS.includes(page.kind)) fail('Неизвестный тип вкладки');

      const body = await readJson(req);
      let { navTitle, heading, eyebrow, subtitle, icon, visible, slug } = page;
      let content = page.content;

      if (body.navTitle !== undefined) navTitle = text(body.navTitle, 'Название вкладки', { min: 1, max: 40 });
      if (body.heading !== undefined) {
        heading = text(body.heading, 'Заголовок страницы', {
          max: 120,
          required: false,
          fallback: navTitle,
        });
      }
      if (body.eyebrow !== undefined) {
        eyebrow = text(body.eyebrow, 'Надзаголовок', { max: 80, required: false });
      }
      if (body.subtitle !== undefined) {
        subtitle = text(body.subtitle, 'Краткое описание', { max: 320, required: false });
      }
      if (body.icon !== undefined) icon = iconName(body.icon, icon || 'file');
      if (body.visible !== undefined) visible = bool(body.visible, visible);
      if (body.slug !== undefined && !page.isSystem) {
        const slugSource = typeof body.slug === 'string' && body.slug.trim() ? body.slug : page.slug;
        slug = slugSource === page.slug ? page.slug : uniqueSlug(db, 'pages', slugSource, page.id);
      }
      if (body.content !== undefined) {
        if (!BLOCK_KINDS.has(page.kind) && page.kind !== 'home' && page.kind !== 'recruitment') {
          fail('Содержимое этой вкладки редактируется в соответствующем разделе админ-панели');
        }
        content = sanitizePageContent(page.kind, body.content);
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE pages
            SET slug = ?, nav_title = ?, heading = ?, eyebrow = ?, subtitle = ?, icon = ?, visible = ?, content = ?, updated_at = ?
          WHERE id = ?`,
      ).run(slug, navTitle, heading, eyebrow, subtitle, icon, visible ? 1 : 0, JSON.stringify(content), now, id);

      sendJson(res, 200, { ok: true, item: getPage(db, id) });
    }),
  );

  router.post(
    '/api/admin/pages/:id/move',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      if (!getPage(db, id)) throw new HttpError(404, 'Вкладка не найдена', 'not_found');
      const body = await readJson(req);
      const moved = moveOrdered(db, 'pages', id, body.direction);
      sendJson(res, 200, { ok: true, moved });
    }),
  );

  router.delete(
    '/api/admin/pages/:id',
    guarded(({ res, params }) => {
      const id = parseId(params.id);
      const page = getPage(db, id);
      if (!page) throw new HttpError(404, 'Вкладка не найдена', 'not_found');
      if (page.isSystem) {
        throw new HttpError(403, 'Системную вкладку нельзя удалить. Её можно скрыть.', 'forbidden');
      }
      db.prepare('DELETE FROM pages WHERE id = ?').run(id);
      normalizeOrder(db, 'pages');
      sendJson(res, 200, { ok: true });
    }),
  );

  // ---------- Настройки сайта ----------
  router.put(
    '/api/admin/settings',
    guarded(async ({ req, res }) => {
      const body = await readJson(req);
      if (!isPlainObject(body)) fail('Ожидается объект с настройками');
      const sanitized = {};
      for (const key of Object.keys(body)) {
        if (!Object.prototype.hasOwnProperty.call(SETTINGS_SCHEMA, key)) {
          fail(`Неизвестная настройка «${key}»`);
        }
        sanitized[key] = sanitizeSettingValue(key, body[key]);
      }
      setSettings(db, sanitized);
      sendJson(res, 200, { ok: true, settings: getSettings(db) });
    }),
  );

  // ---------- Загрузка изображений ----------
  router.post(
    '/api/admin/upload',
    guarded(async ({ req, res }) => {
      const body = await readJson(req, { limit: 9 * 1024 * 1024 });
      const saved = saveDataUrl(body.dataUrl, ctx.uploadsDir);
      sendJson(res, 201, { ok: true, url: saved.url, size: saved.size });
    }),
  );

  // ---------- Иерархия подразделений ----------
  router.get(
    '/api/admin/subdivisions',
    guarded(({ res }) => {
      sendJson(res, 200, { subdivisions: listSubdivisions(db) });
    }),
  );

  router.post(
    '/api/admin/subdivisions',
    guarded(async ({ req, res }) => {
      const body = await readJson(req);
      const name = text(body.name, 'Название подразделения', { min: 2, max: 90 });
      const shortName = text(body.shortName, 'Сокращение', { max: 20, required: false });
      const description = text(body.description, 'Описание', { max: 600, required: false });
      const icon = iconName(body.icon, 'shield');
      const visible = bool(body.visible, true);
      const parentId = readParentId(db, body.parentId);
      const position = nextSiblingPosition(db, parentId);
      const now = new Date().toISOString();
      const result = db
        .prepare(
          `INSERT INTO subdivisions (parent_id, name, short_name, description, icon, position, visible, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(parentId, name, shortName, description, icon, position, visible ? 1 : 0, now, now);
      sendJson(res, 201, { ok: true, item: getSubdivision(db, Number(result.lastInsertRowid)) });
    }),
  );

  router.put(
    '/api/admin/subdivisions/:id',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      const existing = getSubdivision(db, id);
      if (!existing) throw new HttpError(404, 'Подразделение не найдено', 'not_found');
      const body = await readJson(req);

      let name = existing.name;
      let shortName = existing.shortName;
      let description = existing.description;
      let icon = existing.icon;
      let visible = existing.visible;
      if (body.name !== undefined) {
        name = text(body.name, 'Название подразделения', { min: 2, max: 90 });
      }
      if (body.shortName !== undefined) {
        shortName = text(body.shortName, 'Сокращение', { max: 20, required: false });
      }
      if (body.description !== undefined) {
        description = text(body.description, 'Описание', { max: 600, required: false });
      }
      if (body.icon !== undefined) icon = iconName(body.icon, icon || 'shield');
      if (body.visible !== undefined) visible = bool(body.visible, visible);

      let parentId = existing.parentId;
      let newPosition = null;
      if (body.parentId !== undefined) {
        const nextParent = readParentId(db, body.parentId, id);
        if (nextParent !== existing.parentId) {
          parentId = nextParent;
          newPosition = nextSiblingPosition(db, parentId);
        }
      }

      const now = new Date().toISOString();
      db.exec('BEGIN');
      try {
        if (newPosition !== null) {
          db.prepare(
            `UPDATE subdivisions
                SET parent_id = ?, name = ?, short_name = ?, description = ?, icon = ?, position = ?, visible = ?, updated_at = ?
              WHERE id = ?`,
          ).run(parentId, name, shortName, description, icon, newPosition, visible ? 1 : 0, now, id);
          writeSiblingOrder(db, siblingIds(db, existing.parentId));
        } else {
          db.prepare(
            `UPDATE subdivisions
                SET name = ?, short_name = ?, description = ?, icon = ?, visible = ?, updated_at = ?
              WHERE id = ?`,
          ).run(name, shortName, description, icon, visible ? 1 : 0, now, id);
        }
        // Обновляем текстовую копию названия у сотрудников этого подразделения.
        if (name !== existing.name) {
          db.prepare('UPDATE staff SET subdivision = ?, updated_at = ? WHERE subdivision_id = ?').run(
            name,
            now,
            id,
          );
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      sendJson(res, 200, { ok: true, item: getSubdivision(db, id) });
    }),
  );

  router.post(
    '/api/admin/subdivisions/:id/move',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      const existing = getSubdivision(db, id);
      if (!existing) throw new HttpError(404, 'Подразделение не найдено', 'not_found');
      const body = await readJson(req);
      if (!['up', 'down'].includes(body.direction)) {
        fail('Направление перемещения должно быть up или down');
      }
      const ids = siblingIds(db, existing.parentId);
      const index = ids.indexOf(id);
      const targetIndex = body.direction === 'up' ? index - 1 : index + 1;
      let moved = false;
      if (index !== -1 && targetIndex >= 0 && targetIndex < ids.length) {
        [ids[index], ids[targetIndex]] = [ids[targetIndex], ids[index]];
        db.exec('BEGIN');
        try {
          writeSiblingOrder(db, ids);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
        moved = true;
      }
      sendJson(res, 200, { ok: true, moved });
    }),
  );

  router.delete(
    '/api/admin/subdivisions/:id',
    guarded(({ res, params }) => {
      const id = parseId(params.id);
      const existing = getSubdivision(db, id);
      if (!existing) throw new HttpError(404, 'Подразделение не найдено', 'not_found');
      const now = new Date().toISOString();
      db.exec('BEGIN');
      try {
        // Дочерние подразделения поднимаются на уровень выше и встают в конец списка.
        const children = db
          .prepare('SELECT id FROM subdivisions WHERE parent_id = ? ORDER BY position, id')
          .all(id)
          .map((row) => Number(row.id));
        let position = nextSiblingPosition(db, existing.parentId);
        const moveChild = db.prepare(
          'UPDATE subdivisions SET parent_id = ?, position = ?, updated_at = ? WHERE id = ?',
        );
        for (const childId of children) {
          moveChild.run(existing.parentId, position, now, childId);
          position += 1;
        }
        db.prepare("UPDATE staff SET subdivision_id = NULL, subdivision = '', updated_at = ? WHERE subdivision_id = ?").run(
          now,
          id,
        );
        db.prepare('DELETE FROM subdivisions WHERE id = ?').run(id);
        writeSiblingOrder(db, siblingIds(db, existing.parentId));
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      sendJson(res, 200, { ok: true });
    }),
  );

  // ---------- Личный состав ----------
  function readSubdivisionFields(body, existing) {
    if (body.subdivisionId !== undefined) {
      const raw = body.subdivisionId;
      if (raw === null || raw === '' || raw === 0 || raw === '0') {
        return { subdivisionId: null, subdivision: '' };
      }
      const unitId = Number(raw);
      if (!Number.isInteger(unitId) || unitId <= 0) fail('Некорректное подразделение');
      const unit = db.prepare('SELECT id, name FROM subdivisions WHERE id = ?').get(unitId);
      if (!unit) fail('Выбранное подразделение не найдено');
      return { subdivisionId: Number(unit.id), subdivision: unit.name };
    }
    if (body.subdivision !== undefined) {
      // Совместимость со старым полем: если текст совпадает с подразделением из иерархии, привязываем его.
      const value = text(body.subdivision, 'Подразделение', { max: 90, required: false });
      const match = value
        ? db.prepare('SELECT id, name FROM subdivisions WHERE name = ? COLLATE NOCASE').get(value)
        : null;
      return {
        subdivisionId: match ? Number(match.id) : null,
        subdivision: match ? match.name : value,
      };
    }
    return {
      subdivisionId: existing?.subdivisionId ?? null,
      subdivision: existing?.subdivision ?? '',
    };
  }

  function readStaffFields(body, existing = null) {
    const pick = (key, fallback) => (body[key] !== undefined ? body[key] : existing ? existing[key] : fallback);
    const name = text(pick('name', undefined), 'Имя и фамилия', { min: 2, max: 80 });
    const rank = text(pick('rank', ''), 'Звание', { max: 80, required: false });
    const position = text(pick('position', ''), 'Должность', { max: 120, required: false });
    const sub = readSubdivisionFields(body, existing);
    const callsign = text(pick('callsign', ''), 'Позывной', { max: 40, required: false });
    const bio = text(pick('bio', ''), 'Описание', { max: 1600, required: false });
    const photo = body.photo !== undefined ? safeImageUrl(body.photo, 'Фотография') : existing?.photo || '';
    const isCommand = body.isCommand !== undefined ? bool(body.isCommand) : existing?.isCommand ?? false;
    const active = body.active !== undefined ? bool(body.active) : existing?.active ?? true;
    return {
      name,
      rank,
      position,
      subdivisionId: sub.subdivisionId,
      subdivision: sub.subdivision,
      callsign,
      bio,
      photo,
      isCommand,
      active,
    };
  }

  router.post(
    '/api/admin/staff',
    guarded(async ({ req, res }) => {
      const body = await readJson(req);
      const data = readStaffFields(body);
      const sortOrder = nextPosition(db, 'staff');
      const now = new Date().toISOString();
      const result = db
        .prepare(
          `INSERT INTO staff (name, rank, position, subdivision_id, subdivision, callsign, bio, photo, is_command, sort_order, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          data.name,
          data.rank,
          data.position,
          data.subdivisionId,
          data.subdivision,
          data.callsign,
          data.bio,
          data.photo,
          data.isCommand ? 1 : 0,
          sortOrder,
          data.active ? 1 : 0,
          now,
          now,
        );
      sendJson(res, 201, { ok: true, item: getStaffById(db, Number(result.lastInsertRowid)) });
    }),
  );

  router.put(
    '/api/admin/staff/:id',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      const existing = getStaffById(db, id);
      if (!existing) throw new HttpError(404, 'Сотрудник не найден', 'not_found');
      const body = await readJson(req);
      const data = readStaffFields(body, existing);
      db.prepare(
        `UPDATE staff
            SET name = ?, rank = ?, position = ?, subdivision_id = ?, subdivision = ?, callsign = ?, bio = ?, photo = ?, is_command = ?, active = ?, updated_at = ?
          WHERE id = ?`,
      ).run(
        data.name,
        data.rank,
        data.position,
        data.subdivisionId,
        data.subdivision,
        data.callsign,
        data.bio,
        data.photo,
        data.isCommand ? 1 : 0,
        data.active ? 1 : 0,
        new Date().toISOString(),
        id,
      );
      sendJson(res, 200, { ok: true, item: getStaffById(db, id) });
    }),
  );

  router.post(
    '/api/admin/staff/:id/move',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      if (!getStaffById(db, id)) throw new HttpError(404, 'Сотрудник не найден', 'not_found');
      const body = await readJson(req);
      const moved = moveOrdered(db, 'staff', id, body.direction);
      sendJson(res, 200, { ok: true, moved });
    }),
  );

  router.delete(
    '/api/admin/staff/:id',
    guarded(({ res, params }) => {
      const id = parseId(params.id);
      if (!getStaffById(db, id)) throw new HttpError(404, 'Сотрудник не найден', 'not_found');
      db.prepare('DELETE FROM staff WHERE id = ?').run(id);
      normalizeOrder(db, 'staff');
      sendJson(res, 200, { ok: true });
    }),
  );

  // ---------- Устав и законы ----------
  router.get(
    '/api/admin/regulations',
    guarded(({ res }) => {
      sendJson(res, 200, { regulations: listRegulations(db) });
    }),
  );

  router.post(
    '/api/admin/regulations',
    guarded(async ({ req, res }) => {
      const body = await readJson(req);
      if (!REGULATION_KINDS.includes(body.kind)) fail('Раздел должен быть «rules» или «laws»');
      const title = text(body.title, 'Название главы или кодекса', { min: 3, max: 160 });
      const description = text(body.description, 'Описание', { max: 500, required: false });
      const position = nextPosition(db, 'regulations', { col: 'kind', value: body.kind });
      const now = new Date().toISOString();
      const result = db
        .prepare(
          'INSERT INTO regulations (kind, title, description, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(body.kind, title, description, position, now, now);
      sendJson(res, 201, { ok: true, item: getRegulation(db, Number(result.lastInsertRowid)) });
    }),
  );

  router.put(
    '/api/admin/regulations/:id',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      const existing = getRegulation(db, id);
      if (!existing) throw new HttpError(404, 'Глава или кодекс не найдены', 'not_found');
      const body = await readJson(req);
      const title =
        body.title !== undefined
          ? text(body.title, 'Название главы или кодекса', { min: 3, max: 160 })
          : existing.title;
      const description =
        body.description !== undefined
          ? text(body.description, 'Описание', { max: 500, required: false })
          : existing.description;
      db.prepare('UPDATE regulations SET title = ?, description = ?, updated_at = ? WHERE id = ?').run(
        title,
        description,
        new Date().toISOString(),
        id,
      );
      sendJson(res, 200, { ok: true, item: getRegulation(db, id) });
    }),
  );

  router.post(
    '/api/admin/regulations/:id/move',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      const existing = db.prepare('SELECT * FROM regulations WHERE id = ?').get(id);
      if (!existing) throw new HttpError(404, 'Глава или кодекс не найдены', 'not_found');
      const body = await readJson(req);
      const moved = moveOrdered(db, 'regulations', id, body.direction, {
        col: 'kind',
        value: existing.kind,
      });
      sendJson(res, 200, { ok: true, moved });
    }),
  );

  router.delete(
    '/api/admin/regulations/:id',
    guarded(({ res, params }) => {
      const id = parseId(params.id);
      const existing = db.prepare('SELECT * FROM regulations WHERE id = ?').get(id);
      if (!existing) throw new HttpError(404, 'Глава или кодекс не найдены', 'not_found');
      db.prepare('DELETE FROM regulations WHERE id = ?').run(id);
      normalizeOrder(db, 'regulations', { col: 'kind', value: existing.kind });
      sendJson(res, 200, { ok: true });
    }),
  );

  router.post(
    '/api/admin/regulations/:id/articles',
    guarded(async ({ req, res, params }) => {
      const regulationId = parseId(params.id);
      const regulation = getRegulation(db, regulationId);
      if (!regulation) throw new HttpError(404, 'Глава или кодекс не найдены', 'not_found');
      const body = await readJson(req);
      const title = text(body.title, 'Название статьи', { max: 160, required: false });
      const articleText = text(body.text, 'Текст статьи', { min: 1, max: 6000 });
      const position = nextPosition(db, 'regulation_articles', {
        col: 'regulation_id',
        value: regulationId,
      });
      let number = text(body.number, 'Номер статьи', { max: 24, required: false });
      if (!number) number = String(position + 1);
      const result = db
        .prepare(
          'INSERT INTO regulation_articles (regulation_id, number, title, text, position) VALUES (?, ?, ?, ?, ?)',
        )
        .run(regulationId, number, title, articleText, position);
      db.prepare('UPDATE regulations SET updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        regulationId,
      );
      const row = db
        .prepare('SELECT * FROM regulation_articles WHERE id = ?')
        .get(Number(result.lastInsertRowid));
      sendJson(res, 201, { ok: true, item: mapArticle(row) });
    }),
  );

  router.put(
    '/api/admin/articles/:id',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      const row = db.prepare('SELECT * FROM regulation_articles WHERE id = ?').get(id);
      if (!row) throw new HttpError(404, 'Статья не найдена', 'not_found');
      const body = await readJson(req);
      const number =
        body.number !== undefined
          ? text(body.number, 'Номер статьи', { max: 24, required: false }) || row.number
          : row.number;
      const title =
        body.title !== undefined
          ? text(body.title, 'Название статьи', { max: 160, required: false })
          : row.title;
      const articleText =
        body.text !== undefined
          ? text(body.text, 'Текст статьи', { min: 1, max: 6000 })
          : row.text;
      db.prepare('UPDATE regulation_articles SET number = ?, title = ?, text = ? WHERE id = ?').run(
        number,
        title,
        articleText,
        id,
      );
      db.prepare('UPDATE regulations SET updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        row.regulation_id,
      );
      const updated = db.prepare('SELECT * FROM regulation_articles WHERE id = ?').get(id);
      sendJson(res, 200, { ok: true, item: mapArticle(updated) });
    }),
  );

  router.post(
    '/api/admin/articles/:id/move',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      const row = db.prepare('SELECT * FROM regulation_articles WHERE id = ?').get(id);
      if (!row) throw new HttpError(404, 'Статья не найдена', 'not_found');
      const body = await readJson(req);
      const moved = moveOrdered(db, 'regulation_articles', id, body.direction, {
        col: 'regulation_id',
        value: row.regulation_id,
      });
      sendJson(res, 200, { ok: true, moved });
    }),
  );

  router.delete(
    '/api/admin/articles/:id',
    guarded(({ res, params }) => {
      const id = parseId(params.id);
      const row = db.prepare('SELECT * FROM regulation_articles WHERE id = ?').get(id);
      if (!row) throw new HttpError(404, 'Статья не найдена', 'not_found');
      db.prepare('DELETE FROM regulation_articles WHERE id = ?').run(id);
      normalizeOrder(db, 'regulation_articles', { col: 'regulation_id', value: row.regulation_id });
      sendJson(res, 200, { ok: true });
    }),
  );

  // ---------- Новости ----------
  function readNewsFields(body, existing = null) {
    const nowIso = new Date().toISOString();
    const title =
      body.title !== undefined || !existing
        ? text(body.title, 'Заголовок новости', { min: 3, max: 160 })
        : existing.title;
    const excerpt =
      body.excerpt !== undefined
        ? text(body.excerpt, 'Краткое описание', { max: 600, required: false })
        : existing?.excerpt || '';
    const newsBody =
      body.body !== undefined
        ? text(body.body, 'Текст новости', { max: 50000, required: false })
        : existing?.body || '';
    const cover =
      body.cover !== undefined ? safeImageUrl(body.cover, 'Обложка') : existing?.cover || '';
    const publishedAt =
      body.publishedAt !== undefined
        ? parseDate(body.publishedAt, 'Дата публикации', existing?.publishedAt || nowIso)
        : existing?.publishedAt || nowIso;
    const isPublished =
      body.isPublished !== undefined ? bool(body.isPublished) : existing ? existing.isPublished : true;
    const isPinned =
      body.isPinned !== undefined ? bool(body.isPinned) : existing ? existing.isPinned : false;
    return { title, excerpt, body: newsBody, cover, publishedAt, isPublished, isPinned };
  }

  router.post(
    '/api/admin/news',
    guarded(async ({ req, res }) => {
      const body = await readJson(req);
      const data = readNewsFields(body);
      const slugSource =
        typeof body.slug === 'string' && body.slug.trim() ? body.slug : data.title;
      const slug = uniqueSlug(db, 'news', slugSource);
      const now = new Date().toISOString();
      const result = db
        .prepare(
          `INSERT INTO news (title, slug, excerpt, body, cover, is_published, is_pinned, published_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          data.title,
          slug,
          data.excerpt,
          data.body,
          data.cover,
          data.isPublished ? 1 : 0,
          data.isPinned ? 1 : 0,
          data.publishedAt,
          now,
          now,
        );
      sendJson(res, 201, { ok: true, item: getNews(db, Number(result.lastInsertRowid)) });
    }),
  );

  router.put(
    '/api/admin/news/:id',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      const existing = getNews(db, id);
      if (!existing) throw new HttpError(404, 'Новость не найдена', 'not_found');
      const body = await readJson(req);
      const data = readNewsFields(body, existing);
      let slug = existing.slug;
      if (body.slug !== undefined) {
        const source = typeof body.slug === 'string' && body.slug.trim() ? body.slug : existing.slug;
        slug = uniqueSlug(db, 'news', source, id);
      }
      db.prepare(
        `UPDATE news
            SET title = ?, slug = ?, excerpt = ?, body = ?, cover = ?, is_published = ?, is_pinned = ?, published_at = ?, updated_at = ?
          WHERE id = ?`,
      ).run(
        data.title,
        slug,
        data.excerpt,
        data.body,
        data.cover,
        data.isPublished ? 1 : 0,
        data.isPinned ? 1 : 0,
        data.publishedAt,
        new Date().toISOString(),
        id,
      );
      sendJson(res, 200, { ok: true, item: getNews(db, id) });
    }),
  );

  router.delete(
    '/api/admin/news/:id',
    guarded(({ res, params }) => {
      const id = parseId(params.id);
      if (!getNews(db, id)) throw new HttpError(404, 'Новость не найдена', 'not_found');
      db.prepare('DELETE FROM news WHERE id = ?').run(id);
      sendJson(res, 200, { ok: true });
    }),
  );

  // ---------- Галерея ----------
  function readGalleryFields(body, existing = null) {
    const title =
      body.title !== undefined || !existing
        ? text(body.title, 'Название кадра', { min: 2, max: 140 })
        : existing.title;
    const description =
      body.description !== undefined
        ? text(body.description, 'Описание', { max: 600, required: false })
        : existing?.description || '';
    const image =
      body.image !== undefined
        ? safeImageUrl(body.image, 'Изображение', { required: true })
        : existing?.image || '';
    if (!image) fail('Поле «Изображение» обязательно для заполнения');
    return { title, description, image };
  }

  router.post(
    '/api/admin/gallery',
    guarded(async ({ req, res }) => {
      const body = await readJson(req);
      const data = readGalleryFields(body);
      const position = nextPosition(db, 'gallery');
      const now = new Date().toISOString();
      const result = db
        .prepare(
          'INSERT INTO gallery (title, description, image, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(data.title, data.description, data.image, position, now, now);
      sendJson(res, 201, { ok: true, item: getGalleryById(db, Number(result.lastInsertRowid)) });
    }),
  );

  router.put(
    '/api/admin/gallery/:id',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      const existing = getGalleryById(db, id);
      if (!existing) throw new HttpError(404, 'Кадр не найден', 'not_found');
      const body = await readJson(req);
      const data = readGalleryFields(body, existing);
      db.prepare('UPDATE gallery SET title = ?, description = ?, image = ?, updated_at = ? WHERE id = ?').run(
        data.title,
        data.description,
        data.image,
        new Date().toISOString(),
        id,
      );
      sendJson(res, 200, { ok: true, item: getGalleryById(db, id) });
    }),
  );

  router.post(
    '/api/admin/gallery/:id/move',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      if (!getGalleryById(db, id)) throw new HttpError(404, 'Кадр не найден', 'not_found');
      const body = await readJson(req);
      const moved = moveOrdered(db, 'gallery', id, body.direction);
      sendJson(res, 200, { ok: true, moved });
    }),
  );

  router.delete(
    '/api/admin/gallery/:id',
    guarded(({ res, params }) => {
      const id = parseId(params.id);
      if (!getGalleryById(db, id)) throw new HttpError(404, 'Кадр не найден', 'not_found');
      db.prepare('DELETE FROM gallery WHERE id = ?').run(id);
      normalizeOrder(db, 'gallery');
      sendJson(res, 200, { ok: true });
    }),
  );

  // ---------- Заявки на набор ----------
  router.put(
    '/api/admin/applications/:id',
    guarded(async ({ req, res, params }) => {
      const id = parseId(params.id);
      const existing = getApplicationById(db, id);
      if (!existing) throw new HttpError(404, 'Заявка не найдена', 'not_found');
      const body = await readJson(req);
      let status = existing.status;
      if (body.status !== undefined) {
        if (!APPLICATION_STATUSES.includes(body.status)) fail('Недопустимый статус заявки');
        status = body.status;
      }
      const adminNote =
        body.adminNote !== undefined
          ? text(body.adminNote, 'Комментарий администратора', { max: 2500, required: false })
          : existing.adminNote;
      db.prepare('UPDATE applications SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?').run(
        status,
        adminNote,
        new Date().toISOString(),
        id,
      );
      sendJson(res, 200, { ok: true, item: getApplicationById(db, id) });
    }),
  );

  router.delete(
    '/api/admin/applications/:id',
    guarded(({ res, params }) => {
      const id = parseId(params.id);
      if (!getApplicationById(db, id)) throw new HttpError(404, 'Заявка не найдена', 'not_found');
      db.prepare('DELETE FROM applications WHERE id = ?').run(id);
      sendJson(res, 200, { ok: true });
    }),
  );

  // ---------- Резервная копия содержимого ----------
  router.get(
    '/api/admin/export',
    guarded(({ res, user }) => {
      const data = getAdminData(db, user);
      const payload = {
        exportedAt: data.meta.serverTime,
        exportedBy: user.login,
        site: 'amazinh-mp-site',
        version: 1,
        settings: data.settings,
        pages: data.pages,
        subdivisions: data.subdivisions,
        staff: data.staff,
        regulations: data.regulations,
        news: data.news,
        gallery: data.gallery,
        applications: data.applications,
      };
      sendJson(res, 200, payload);
    }),
  );
}
