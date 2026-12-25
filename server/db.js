/**
 * Схема базы данных. SQLite создаётся автоматически при первом запуске.
 * Миграции не используются: проект стартует с чистой базы и заполняется seed-данными.
 */
export function migrate(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      login TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL DEFAULT 'custom',
      nav_title TEXT NOT NULL,
      heading TEXT NOT NULL,
      eyebrow TEXT NOT NULL DEFAULT '',
      subtitle TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT 'file',
      position INTEGER NOT NULL DEFAULT 0,
      visible INTEGER NOT NULL DEFAULT 1,
      content TEXT NOT NULL DEFAULT '{}',
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pages_system_kind
      ON pages(kind) WHERE kind <> 'custom';

    CREATE TABLE IF NOT EXISTS subdivisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_id INTEGER REFERENCES subdivisions(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      short_name TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT 'shield',
      position INTEGER NOT NULL DEFAULT 0,
      visible INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_subdivisions_parent
      ON subdivisions(parent_id, position, id);

    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      rank TEXT NOT NULL DEFAULT '',
      position TEXT NOT NULL DEFAULT '',
      subdivision_id INTEGER REFERENCES subdivisions(id) ON DELETE SET NULL,
      subdivision TEXT NOT NULL DEFAULT '',
      callsign TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      photo TEXT NOT NULL DEFAULT '',
      is_command INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS regulations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK (kind IN ('rules', 'laws')),
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS regulation_articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      regulation_id INTEGER NOT NULL REFERENCES regulations(id) ON DELETE CASCADE,
      number TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_regulations_kind
      ON regulations(kind, position, id);
    CREATE INDEX IF NOT EXISTS idx_articles_regulation
      ON regulation_articles(regulation_id, position, id);

    CREATE TABLE IF NOT EXISTS news (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      excerpt TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      cover TEXT NOT NULL DEFAULT '',
      is_published INTEGER NOT NULL DEFAULT 1,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      published_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_news_date
      ON news(is_published, is_pinned, published_at);

    CREATE TABLE IF NOT EXISTS gallery (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      image TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nickname TEXT NOT NULL,
      static_id TEXT NOT NULL,
      discord TEXT NOT NULL,
      age TEXT NOT NULL DEFAULT '',
      timezone TEXT NOT NULL DEFAULT '',
      experience TEXT NOT NULL DEFAULT '',
      motivation TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new'
        CHECK (status IN ('new', 'in_progress', 'accepted', 'rejected')),
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_applications_created
      ON applications(created_at);
  `);

  // Безопасное обновление уже существующей базы:
  // добавляем недостающие колонки в таблицу staff.
  const staffColumns = db
    .prepare('PRAGMA table_info(staff)')
    .all()
    .map((column) => column.name);

  if (!staffColumns.includes('subdivision_id')) {
    db.exec(
      'ALTER TABLE staff ADD COLUMN subdivision_id INTEGER REFERENCES subdivisions(id) ON DELETE SET NULL',
    );
  }

  if (!staffColumns.includes('sort_order')) {
    db.exec(
      'ALTER TABLE staff ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0',
    );
  }

  // Индексы для staff создаём после миграции колонок.
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_staff_order ON staff(sort_order, id);
    CREATE INDEX IF NOT EXISTS idx_staff_subdivision ON staff(subdivision_id);
  `);
}
