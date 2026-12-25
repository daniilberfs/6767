import crypto from 'node:crypto';
import { HttpError } from './http.js';

export const ALLOWED_ICONS = [
  'home',
  'shield',
  'users',
  'book',
  'scales',
  'file-text',
  'newspaper',
  'image',
  'phone',
  'file',
  'star',
  'target',
  'flag',
  'radio',
  'message',
  'globe',
  'map',
  'graduation',
  'badge',
  'folder',
  'list',
  'clock',
  'network',
];

export const PAGE_KINDS = [
  'home',
  'about',
  'staff',
  'rules',
  'laws',
  'recruitment',
  'news',
  'gallery',
  'contacts',
  'custom',
];

export const BLOCK_KINDS = new Set(['about', 'contacts', 'custom']);
export const APPLICATION_STATUSES = ['new', 'in_progress', 'accepted', 'rejected'];
export const REGULATION_KINDS = ['rules', 'laws'];

export const SETTINGS_SCHEMA = {
  site_name: { label: 'Название сайта', max: 80, required: true },
  site_tagline: { label: 'Подзаголовок', max: 120 },
  site_description: { label: 'Описание для поисковиков', max: 320 },
  unit_name: { label: 'Название подразделения', max: 100 },
  project_name: { label: 'Название проекта', max: 100 },
  server_ip: { label: 'IP или адрес сервера', max: 80 },
  server_status: { label: 'Статус сервера', max: 60 },
  server_status_tone: { label: 'Индикатор статуса', enum: ['online', 'busy', 'offline'] },
  topbar_note: { label: 'Строка в верхней панели', max: 120 },
  discord_url: { label: 'Ссылка Discord', max: 300, link: true },
  vk_url: { label: 'Ссылка VK', max: 300, link: true },
  telegram_url: { label: 'Ссылка Telegram', max: 300, link: true },
  youtube_url: { label: 'Ссылка YouTube', max: 300, link: true },
  footer_text: { label: 'Текст в подвале', max: 400 },
};

export function fail(message, status = 422, code = 'validation_error') {
  throw new HttpError(status, message, code);
}

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function text(value, label, { min = 0, max = 255, required = true, fallback = '' } = {}) {
  if (value === undefined || value === null) {
    if (required) fail(`Поле «${label}» обязательно для заполнения`);
    return fallback;
  }
  if (typeof value !== 'string') {
    fail(`Поле «${label}» должно быть строкой`);
  }
  const result = value.trim();
  if (result.length === 0) {
    if (required) fail(`Поле «${label}» обязательно для заполнения`);
    return fallback;
  }
  if (result.length < min) {
    fail(`Поле «${label}» должно содержать минимум ${min} симв.`);
  }
  if (result.length > max) {
    fail(`Поле «${label}» не должно превышать ${max} симв.`);
  }
  return result;
}

export function bool(value, fallback = false) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['1', 'true', 'on', 'yes', 'да'].includes(normalized)) return true;
    if (['0', 'false', 'off', 'no', 'нет', ''].includes(normalized)) return false;
  }
  return Boolean(value);
}

export function iconName(value, fallback = 'file') {
  if (typeof value === 'string' && ALLOWED_ICONS.includes(value)) return value;
  return fallback;
}

export function safeLink(value, label, { max = 300, allowRelative = true, allowEmpty = true } = {}) {
  if (value === undefined || value === null) {
    if (allowEmpty) return '';
    fail(`Поле «${label}» обязательно для заполнения`);
  }
  if (typeof value !== 'string') fail(`Поле «${label}» должно быть строкой`);
  const link = value.trim();
  if (!link) {
    if (allowEmpty) return '';
    fail(`Поле «${label}» обязательно для заполнения`);
  }
  if (link.length > max) fail(`Ссылка «${label}» не должна превышать ${max} симв.`);
  if (allowRelative && (link.startsWith('/') || link.startsWith('#'))) {
    if (link.startsWith('//') || link.includes('\\') || /\s/.test(link)) {
      fail(`Некорректная ссылка в поле «${label}»`);
    }
    return link;
  }
  try {
    const url = new URL(link);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      fail(`Ссылка в поле «${label}» должна начинаться с http:// или https://`);
    }
    return url.toString();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    fail(`Некорректная ссылка в поле «${label}»`);
  }
}

export function safeImageUrl(value, label, { required = false, max = 400 } = {}) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') fail(`Поле «${label}» должно быть строкой`);
  const link = value.trim();
  if (!link) {
    if (required) fail(`Поле «${label}» обязательно для заполнения`);
    return '';
  }
  if (link.length > max) fail(`Ссылка на изображение «${label}» слишком длинная`);
  if (link.startsWith('/uploads/') || link.startsWith('/assets/')) {
    if (link.includes('..') || link.includes('\\') || /\s/.test(link)) {
      fail(`Некорректный путь к изображению в поле «${label}»`);
    }
    return link;
  }
  return safeLink(link, label, { max, allowRelative: false, allowEmpty: false });
}

export function slugify(input) {
  const map = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
    й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
    у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
    э: 'e', ю: 'yu', я: 'ya',
  };
  const result = String(input || '')
    .toLowerCase()
    .split('')
    .map((char) => (Object.prototype.hasOwnProperty.call(map, char) ? map[char] : char))
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 72)
    .replace(/-+$/g, '');
  return result || 'page';
}

function normalizeStringArray(value, label, { maxItems = 30, maxLength = 400 } = {}) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail(`Поле «${label}» должно быть списком`);
  if (value.length > maxItems) fail(`Список «${label}» не должен содержать больше ${maxItems} пунктов`);
  return value
    .map((item, index) => text(item, `${label}, пункт ${index + 1}`, { max: maxLength, required: false }))
    .filter(Boolean);
}

export function sanitizeBlocks(input) {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) fail('Блоки страницы должны быть массивом');
  if (input.length > 50) fail('На странице слишком много блоков (максимум 50)');

  return input.map((raw, index) => {
    if (!isPlainObject(raw)) fail(`Блок №${index + 1} имеет неверный формат`);
    const type = raw.type;
    const label = `Блок №${index + 1}`;
    const id =
      typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(raw.id)
        ? raw.id
        : crypto.randomUUID();
    const title = text(raw.title, `${label}: заголовок`, { max: 160, required: false });

    if (type === 'text') {
      return {
        id,
        type,
        title,
        text: text(raw.text, `${label}: текст`, { max: 6000, required: false }),
      };
    }

    if (type === 'quote') {
      return {
        id,
        type,
        text: text(raw.text, `${label}: текст цитаты`, { max: 2000, required: false }),
        author: text(raw.author, `${label}: автор`, { max: 140, required: false }),
      };
    }

    if (type === 'list') {
      return {
        id,
        type,
        title,
        items: normalizeStringArray(raw.items, `${label}: список`, { maxItems: 30, maxLength: 500 }),
      };
    }

    if (type === 'notice') {
      const tone = ['info', 'warn', 'success'].includes(raw.tone) ? raw.tone : 'info';
      return {
        id,
        type,
        tone,
        title,
        text: text(raw.text, `${label}: текст заметки`, { max: 3000, required: false }),
      };
    }

    if (type === 'cards') {
      if (raw.items !== undefined && raw.items !== null && !Array.isArray(raw.items)) {
        fail(`${label}: карточки должны быть списком`);
      }
      const items = (raw.items || []).slice(0, 16).map((item, itemIndex) => {
        if (!isPlainObject(item)) fail(`${label}, карточка №${itemIndex + 1}: неверный формат`);
        return {
          icon: iconName(item.icon, 'star'),
          title: text(item.title, `${label}, карточка №${itemIndex + 1}: заголовок`, {
            max: 120,
            required: false,
          }),
          text: text(item.text, `${label}, карточка №${itemIndex + 1}: текст`, {
            max: 1200,
            required: false,
          }),
        };
      });
      return { id, type, title, items };
    }

    fail(`${label}: неизвестный тип блока «${String(type)}»`);
  });
}

export function sanitizeHomeContent(input) {
  if (!isPlainObject(input)) fail('Содержимое главной страницы должно быть объектом');
  const heroRaw = isPlainObject(input.hero) ? input.hero : {};
  const ctaRaw = isPlainObject(input.cta) ? input.cta : {};

  const statsRaw = Array.isArray(input.stats) ? input.stats.slice(0, 8) : [];
  const stats = statsRaw
    .filter(isPlainObject)
    .map((item, index) => ({
      value: text(item.value, `Показатель №${index + 1}: значение`, { max: 24, required: false }),
      label: text(item.label, `Показатель №${index + 1}: подпись`, { max: 90, required: false }),
    }))
    .filter((item) => item.value || item.label);

  const featuresRaw = Array.isArray(input.features) ? input.features.slice(0, 12) : [];
  const features = featuresRaw
    .filter(isPlainObject)
    .map((item, index) => ({
      icon: iconName(item.icon, 'star'),
      title: text(item.title, `Направление №${index + 1}: название`, { max: 120, required: false }),
      text: text(item.text, `Направление №${index + 1}: описание`, { max: 800, required: false }),
    }))
    .filter((item) => item.title || item.text);

  return {
    hero: {
      kicker: text(heroRaw.kicker, 'Надзаголовок главной', { max: 120, required: false }),
      title: text(heroRaw.title, 'Заголовок главной', { max: 180, required: false }),
      text: text(heroRaw.text, 'Текст на главной', { max: 1600, required: false }),
      primaryLabel: text(heroRaw.primaryLabel, 'Главная кнопка: текст', { max: 50, required: false }),
      primaryUrl: safeLink(heroRaw.primaryUrl, 'Главная кнопка: ссылка', { max: 300 }),
      secondaryLabel: text(heroRaw.secondaryLabel, 'Вторая кнопка: текст', { max: 50, required: false }),
      secondaryUrl: safeLink(heroRaw.secondaryUrl, 'Вторая кнопка: ссылка', { max: 300 }),
      cardTitle: text(heroRaw.cardTitle, 'Заголовок сводки', { max: 120, required: false }),
      cardText: text(heroRaw.cardText, 'Текст сводки', { max: 1000, required: false }),
    },
    stats,
    featuresKicker: text(input.featuresKicker, 'Надзаголовок направлений', { max: 120, required: false }),
    featuresTitle: text(input.featuresTitle, 'Заголовок направлений', { max: 160, required: false }),
    features,
    cta: {
      eyebrow: text(ctaRaw.eyebrow, 'Надзаголовок блока призыва', { max: 120, required: false }),
      title: text(ctaRaw.title, 'Заголовок блока призыва', { max: 160, required: false }),
      text: text(ctaRaw.text, 'Текст блока призыва', { max: 900, required: false }),
      buttonLabel: text(ctaRaw.buttonLabel, 'Кнопка призыва: текст', { max: 50, required: false }),
      buttonUrl: safeLink(ctaRaw.buttonUrl, 'Кнопка призыва: ссылка', { max: 300 }),
    },
  };
}

export function sanitizeRecruitmentContent(input) {
  if (!isPlainObject(input)) fail('Содержимое страницы набора должно быть объектом');

  const stagesRaw = Array.isArray(input.stages) ? input.stages.slice(0, 15) : [];
  const stages = stagesRaw
    .filter(isPlainObject)
    .map((item, index) => ({
      title: text(item.title, `Этап №${index + 1}: название`, { max: 120, required: false }),
      text: text(item.text, `Этап №${index + 1}: описание`, { max: 800, required: false }),
    }))
    .filter((item) => item.title || item.text);

  const faqRaw = Array.isArray(input.faq) ? input.faq.slice(0, 20) : [];
  const faq = faqRaw
    .filter(isPlainObject)
    .map((item, index) => ({
      q: text(item.q, `Вопрос №${index + 1}`, { max: 220, required: false }),
      a: text(item.a, `Ответ №${index + 1}`, { max: 2000, required: false }),
    }))
    .filter((item) => item.q || item.a);

  return {
    open: bool(input.open, false),
    statusText: text(input.statusText, 'Текст статуса набора', { max: 90, required: false, fallback: 'Набор открыт' }),
    intro: text(input.intro, 'Вступительный текст', { max: 5000, required: false }),
    requirements: normalizeStringArray(input.requirements, 'Требования к кандидату', {
      maxItems: 30,
      maxLength: 400,
    }),
    stages,
    faq,
    formNote: text(input.formNote, 'Примечание к форме', { max: 700, required: false }),
  };
}

export function sanitizePageContent(kind, content) {
  if (BLOCK_KINDS.has(kind)) {
    const source = isPlainObject(content) ? content : {};
    return { blocks: sanitizeBlocks(source.blocks ?? []) };
  }
  if (kind === 'home') return sanitizeHomeContent(content);
  if (kind === 'recruitment') return sanitizeRecruitmentContent(content);
  return {};
}

export function sanitizeSettingValue(key, value) {
  const schema = SETTINGS_SCHEMA[key];
  if (!schema) fail(`Неизвестная настройка «${key}»`);
  if (schema.enum) {
    if (!schema.enum.includes(value)) fail(`Недопустимое значение настройки «${schema.label}»`);
    return String(value);
  }
  if (schema.link) {
    return safeLink(value, schema.label, { max: schema.max, allowRelative: false, allowEmpty: true });
  }
  return text(value, schema.label, {
    max: schema.max,
    required: Boolean(schema.required),
    fallback: '',
  });
}

export function validateApplication(body) {
  const nickname = text(body.nickname, 'Игровой ник', { min: 2, max: 40 });
  const staticId = text(body.staticId, 'Static ID', { min: 1, max: 30 });
  const discord = text(body.discord, 'Discord', { min: 2, max: 80 });
  const age = text(body.age, 'Возраст', { max: 12, required: false });
  const timezone = text(body.timezone, 'Часовой пояс и онлайн', { max: 80, required: false });
  const experience = text(body.experience, 'Опыт в RP', { max: 1500, required: false });
  const motivation = text(body.motivation, 'Почему ты хочешь служить', { min: 20, max: 3000 });
  return { nickname, staticId, discord, age, timezone, experience, motivation };
}
