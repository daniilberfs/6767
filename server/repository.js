function parseJson(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function getSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings ORDER BY key').all();
  const settings = {};
  for (const row of rows) settings[row.key] = row.value;
  return settings;
}

export function setSettings(db, values) {
  const statement = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  for (const [key, value] of Object.entries(values)) statement.run(key, String(value));
}

export function mapPage(row) {
  return {
    id: Number(row.id),
    slug: row.slug,
    kind: row.kind,
    navTitle: row.nav_title,
    heading: row.heading,
    eyebrow: row.eyebrow,
    subtitle: row.subtitle,
    icon: row.icon,
    position: Number(row.position),
    visible: Boolean(row.visible),
    content: parseJson(row.content, {}),
    isSystem: Boolean(row.is_system),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listPages(db, { visibleOnly = false } = {}) {
  const where = visibleOnly ? 'WHERE visible = 1' : '';
  return db
    .prepare(`SELECT * FROM pages ${where} ORDER BY position, id`)
    .all()
    .map(mapPage);
}

export function getPage(db, id) {
  const row = db.prepare('SELECT * FROM pages WHERE id = ?').get(id);
  return row ? mapPage(row) : null;
}

export function getPageByKind(db, kind) {
  const row = db.prepare('SELECT * FROM pages WHERE kind = ?').get(kind);
  return row ? mapPage(row) : null;
}

export function mapSubdivision(row) {
  return {
    id: Number(row.id),
    parentId: row.parent_id === null || row.parent_id === undefined ? null : Number(row.parent_id),
    name: row.name,
    shortName: row.short_name,
    description: row.description,
    icon: row.icon,
    position: Number(row.position),
    visible: Boolean(row.visible),
    depth: 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Возвращает подразделения в порядке обхода дерева (родитель → потомки).
 * При visibleOnly скрытое подразделение скрывает и всех своих потомков.
 */
export function listSubdivisions(db, { visibleOnly = false } = {}) {
  const rows = db
    .prepare('SELECT * FROM subdivisions ORDER BY position, id')
    .all()
    .map(mapSubdivision);
  const ids = new Set(rows.map((row) => row.id));
  const children = new Map();
  for (const row of rows) {
    const key = row.parentId !== null && ids.has(row.parentId) ? row.parentId : 0;
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(row);
  }

  const result = [];
  const visited = new Set();
  const skipSubtree = (node) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    for (const child of children.get(node.id) || []) skipSubtree(child);
  };
  const visit = (parentKey, depth, parentVisible) => {
    for (const node of children.get(parentKey) || []) {
      if (visited.has(node.id)) continue;
      const allowed = !visibleOnly || (parentVisible && node.visible);
      if (visibleOnly && !allowed) {
        skipSubtree(node);
        continue;
      }
      visited.add(node.id);
      result.push({ ...node, depth });
      visit(node.id, depth + 1, allowed);
    }
  };
  visit(0, 0, true);
  // На всякий случай: узлы с повреждённой ссылкой на родителя показываем как корневые.
  for (const row of rows) {
    if (visited.has(row.id)) continue;
    if (visibleOnly && !row.visible) {
      skipSubtree(row);
      continue;
    }
    visited.add(row.id);
    result.push({ ...row, depth: 0 });
    visit(row.id, 1, !visibleOnly || row.visible);
  }
  return result;
}

export function getSubdivision(db, id) {
  const row = db.prepare('SELECT * FROM subdivisions WHERE id = ?').get(id);
  if (!row) return null;
  const unit = mapSubdivision(row);
  let depth = 0;
  let parentId = unit.parentId;
  const seen = new Set([unit.id]);
  while (parentId !== null && !seen.has(parentId)) {
    const parent = db.prepare('SELECT id, parent_id FROM subdivisions WHERE id = ?').get(parentId);
    if (!parent) break;
    depth += 1;
    seen.add(Number(parent.id));
    parentId = parent.parent_id === null ? null : Number(parent.parent_id);
  }
  unit.depth = depth;
  return unit;
}

export function mapStaff(row) {
  const linkedName = row.subdivision_name !== undefined ? row.subdivision_name : null;
  const subdivisionId =
    row.subdivision_id === null || row.subdivision_id === undefined ? null : Number(row.subdivision_id);
  return {
    id: Number(row.id),
    name: row.name,
    rank: row.rank,
    position: row.position,
    subdivisionId,
    subdivision: linkedName || row.subdivision || '',
    callsign: row.callsign,
    bio: row.bio,
    photo: row.photo,
    isCommand: Boolean(row.is_command),
    sortOrder: Number(row.sort_order),
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listStaff(db, { activeOnly = false } = {}) {
  const where = activeOnly ? 'WHERE st.active = 1' : '';
  return db
    .prepare(
      `SELECT st.*, s.name AS subdivision_name
         FROM staff st
         LEFT JOIN subdivisions s ON s.id = st.subdivision_id
         ${where}
        ORDER BY st.sort_order, st.id`,
    )
    .all()
    .map(mapStaff);
}

export function mapRegulation(row) {
  return {
    id: Number(row.id),
    kind: row.kind,
    title: row.title,
    description: row.description,
    position: Number(row.position),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    articles: [],
  };
}

export function mapArticle(row) {
  return {
    id: Number(row.id),
    regulationId: Number(row.regulation_id),
    number: row.number,
    title: row.title,
    text: row.text,
    position: Number(row.position),
  };
}

export function listRegulations(db) {
  const regulations = db
    .prepare(
      "SELECT * FROM regulations ORDER BY CASE kind WHEN 'rules' THEN 0 ELSE 1 END, position, id",
    )
    .all()
    .map(mapRegulation);
  const byId = new Map(regulations.map((regulation) => [regulation.id, regulation]));
  const articles = db
    .prepare('SELECT * FROM regulation_articles ORDER BY regulation_id, position, id')
    .all();
  for (const row of articles) {
    const regulation = byId.get(Number(row.regulation_id));
    if (regulation) regulation.articles.push(mapArticle(row));
  }
  return regulations;
}

export function getRegulation(db, id) {
  const row = db.prepare('SELECT * FROM regulations WHERE id = ?').get(id);
  if (!row) return null;
  const regulation = mapRegulation(row);
  regulation.articles = db
    .prepare('SELECT * FROM regulation_articles WHERE regulation_id = ? ORDER BY position, id')
    .all(id)
    .map(mapArticle);
  return regulation;
}

export function mapNews(row) {
  return {
    id: Number(row.id),
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    body: row.body,
    cover: row.cover,
    isPublished: Boolean(row.is_published),
    isPinned: Boolean(row.is_pinned),
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listNews(db, { publishedOnly = false } = {}) {
  const where = publishedOnly ? 'WHERE is_published = 1' : '';
  return db
    .prepare(`SELECT * FROM news ${where} ORDER BY is_pinned DESC, published_at DESC, id DESC`)
    .all()
    .map(mapNews);
}

export function getNews(db, id) {
  const row = db.prepare('SELECT * FROM news WHERE id = ?').get(id);
  return row ? mapNews(row) : null;
}

export function mapGallery(row) {
  return {
    id: Number(row.id),
    title: row.title,
    description: row.description,
    image: row.image,
    position: Number(row.position),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listGallery(db) {
  return db
    .prepare('SELECT * FROM gallery ORDER BY position, id')
    .all()
    .map(mapGallery);
}

export function mapApplication(row) {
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

export function listApplications(db) {
  return db
    .prepare('SELECT * FROM applications ORDER BY created_at DESC, id DESC')
    .all()
    .map(mapApplication);
}

export function getPublicData(db) {
  return {
    settings: getSettings(db),
    pages: listPages(db, { visibleOnly: true }),
    subdivisions: listSubdivisions(db, { visibleOnly: true }),
    staff: listStaff(db, { activeOnly: true }),
    regulations: listRegulations(db),
    news: listNews(db, { publishedOnly: true }),
    gallery: listGallery(db),
    serverTime: new Date().toISOString(),
  };
}

export function getAdminData(db, user) {
  return {
    settings: getSettings(db),
    pages: listPages(db),
    subdivisions: listSubdivisions(db),
    staff: listStaff(db),
    regulations: listRegulations(db),
    news: listNews(db),
    gallery: listGallery(db),
    applications: listApplications(db),
    meta: {
      adminLogin: user.login,
      serverTime: new Date().toISOString(),
    },
  };
}
