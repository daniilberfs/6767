import {
  esc,
  icon,
  formatDate,
  initials,
  safeHref,
  externalAttrs,
  isExternal,
  renderMarkdownLite,
  toast,
} from './ui.js';

const appEl = document.getElementById('app');

const state = {
  loaded: false,
  settings: {},
  pages: [],
  subdivisions: [],
  staff: [],
  regulations: [],
  news: [],
  gallery: [],
};

let revealObserver = null;
let activeLightbox = null;

const SOCIALS = [
  { key: 'discord_url', icon: 'discord', label: 'Discord' },
  { key: 'telegram_url', icon: 'telegram', label: 'Telegram' },
  { key: 'vk_url', icon: 'vk', label: 'VK' },
  { key: 'youtube_url', icon: 'youtube', label: 'YouTube' },
];

/* ---------- Утилиты ---------- */

function pageHref(page) {
  return page.kind === 'home' ? '/' : `/${page.slug}`;
}

function getPageByKind(kind) {
  return state.pages.find((page) => page.kind === kind) || null;
}

function actionAttrs(url) {
  if (!url) return '';
  return isExternal(url) ? externalAttrs(url) : ' data-link';
}

function imageUrl(value) {
  const link = String(value || '').trim();
  if (!link) return '';
  if (link.startsWith('/') && !link.startsWith('//')) return link;
  if (/^https?:\/\//i.test(link)) return link;
  return '';
}

function plural(count, one, few, many) {
  const n10 = count % 10;
  const n100 = count % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return few;
  return many;
}

function formatPlainParagraphs(source) {
  return String(source || '')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${esc(block).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function emptyState(iconName, title, text) {
  return `
    <div class="empty-state">
      ${icon(iconName, 34)}
      <h3>${esc(title)}</h3>
      <p>${esc(text)}</p>
    </div>`;
}

/* ---------- Загрузка данных ---------- */

async function loadSite() {
  try {
    const response = await fetch('/api/site', { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Сервер ответил ошибкой ${response.status}`);
    const data = await response.json();
    state.settings = data.settings || {};
    state.pages = Array.isArray(data.pages) ? data.pages : [];
    state.subdivisions = Array.isArray(data.subdivisions) ? data.subdivisions : [];
    state.staff = Array.isArray(data.staff) ? data.staff : [];
    state.regulations = Array.isArray(data.regulations) ? data.regulations : [];
    state.news = Array.isArray(data.news) ? data.news : [];
    state.gallery = Array.isArray(data.gallery) ? data.gallery : [];
    state.loaded = true;
    renderRoute();
  } catch (error) {
    renderFatal(error);
  }
}

function renderFatal(error) {
  appEl.innerHTML = `
    <div class="boot-screen" role="alert">
      <div>
        <img class="boot-emblem" src="/assets/emblem.svg" alt="">
        <p class="boot-title">Не удалось загрузить сайт</p>
        <p class="boot-text">${esc(error?.message || 'Проверьте соединение с сервером и попробуйте ещё раз.')}</p>
        <div class="boot-actions">
          <button type="button" class="btn btn-primary" data-retry>Повторить</button>
        </div>
      </div>
    </div>`;
}

/* ---------- Роутер ---------- */

function parseLocation() {
  const pathname = location.pathname.replace(/\/+$/, '') || '/';
  if (pathname === '/' || pathname === '/index.html') {
    return { type: 'page', slug: 'home' };
  }
  if (pathname.startsWith('/news/')) {
    let slug = '';
    try {
      slug = decodeURIComponent(pathname.slice('/news/'.length));
    } catch {
      slug = '';
    }
    return { type: 'news', slug };
  }
  let slug = '';
  try {
    slug = decodeURIComponent(pathname.slice(1));
  } catch {
    slug = '';
  }
  return { type: 'page', slug };
}

function navigate(href) {
  let url;
  try {
    url = new URL(href, location.origin);
  } catch {
    return;
  }
  if (url.origin !== location.origin) {
    location.href = href;
    return;
  }
  closeMenu();
  if (url.pathname === location.pathname && url.search === location.search && url.hash) {
    const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
  }
  if (url.pathname === location.pathname && url.search === location.search && !url.hash) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  history.pushState({}, '', url.pathname + url.search + url.hash);
  renderRoute();
  window.scrollTo(0, 0);
  if (url.hash) {
    requestAnimationFrame(() => {
      const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
      if (target) target.scrollIntoView({ block: 'start' });
    });
  }
}

function renderRoute() {
  if (!state.loaded) return;
  closeMenu();
  closeLightbox();
  const route = parseLocation();

  if (route.type === 'news') {
    const article = state.news.find((item) => item.slug === route.slug);
    if (!article) {
      renderShell({
        activeSlug: 'news',
        title: 'Новость не найдена',
        main: renderNotFound({
          title: 'Новость не найдена',
          text: 'Возможно, материал снят с публикации или ссылка устарела. Актуальные сводки собраны в разделе «Новости».',
          primary: { href: '/news', label: 'Все новости' },
        }),
      });
      return;
    }
    renderShell({ activeSlug: 'news', title: article.title, main: renderArticle(article) });
    return;
  }

  const page = state.pages.find((item) => item.slug === route.slug);
  if (!page) {
    renderShell({ activeSlug: '', title: 'Страница не найдена', main: renderNotFound({}) });
    return;
  }

  let main = '';
  let title = page.navTitle;
  switch (page.kind) {
    case 'home':
      main = renderHome(page);
      title = '';
      break;
    case 'about':
      main = renderAboutPage(page);
      break;
    case 'staff':
      main = renderStaffPage(page);
      break;
    case 'rules':
      main = renderRegulationsPage(page, 'rules');
      break;
    case 'laws':
      main = renderRegulationsPage(page, 'laws');
      break;
    case 'recruitment':
      main = renderRecruitmentPage(page);
      break;
    case 'news':
      main = renderNewsPage(page);
      break;
    case 'gallery':
      main = renderGalleryPage(page);
      break;
    case 'contacts':
      main = renderContactsPage(page);
      break;
    default:
      main = renderCustomPage(page);
  }

  renderShell({ activeSlug: page.slug, title, main });
  bindPageEvents(page);
}

function renderRedirect() {
  // Используется только для совместимости со старыми ссылками (не требуется в обычной работе).
  renderRoute();
}

/* ---------- Оболочка сайта ---------- */

function socialLinks(settings) {
  return SOCIALS.filter((social) => settings[social.key])
    .map(
      (social) =>
        `<a class="social-link" href="${esc(safeHref(settings[social.key]))}"${externalAttrs(settings[social.key])} aria-label="${social.label}" title="${social.label}">${icon(social.icon, 16)}</a>`,
    )
    .join('');
}

function serverChip(settings, { hideLabel = false } = {}) {
  const ip = settings.server_ip;
  if (!ip) return '';
  const tone = ['online', 'busy', 'offline'].includes(settings.server_status_tone)
    ? settings.server_status_tone
    : 'online';
  const label =
    !hideLabel && settings.server_status
      ? `<span class="server-label">${esc(settings.server_status)}</span>`
      : '';
  return `
    <span class="server-chip">
      <span class="status-dot status-${tone}"></span>
      ${label}
      <span class="server-address">${esc(ip)}</span>
      <button class="copy-btn" type="button" data-copy-ip="${esc(ip)}" aria-label="Скопировать IP сервера" title="Скопировать IP">${icon('copy', 14)}</button>
    </span>`;
}

function crumbs(items) {
  return `<nav class="breadcrumbs" aria-label="Хлебные крошки">${items
    .map((item, index) => {
      if (index === items.length - 1) {
        return `<span aria-current="page">${esc(item.label)}</span>`;
      }
      return `<a href="${esc(item.href)}" data-link>${esc(item.label)}</a><span class="sep">/</span>`;
    })
    .join('')}</nav>`;
}

function renderShell({ activeSlug, main, title }) {
  const s = state.settings;
  const pages = state.pages;
  const recruitmentPage = getPageByKind('recruitment');
  const recruitmentHref = recruitmentPage ? pageHref(recruitmentPage) : '/recruitment';
  const siteName = s.site_name || 'Военная полиция Amazinh RP';

  document.title = title ? `${title} — ${siteName}` : `${siteName} — ${s.site_tagline || 'Военная полиция'}`;
  const metaDescription = document.querySelector('meta[name="description"]');
  if (metaDescription && s.site_description) metaDescription.setAttribute('content', s.site_description);
  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle) ogTitle.setAttribute('content', document.title);
  const ogSiteName = document.querySelector('meta[property="og:site_name"]');
  if (ogSiteName) ogSiteName.setAttribute('content', siteName);

  const isActive = (page) => activeSlug === page.slug || activeSlug === page.kind;

  const desktopNav = pages
    .map(
      (page) =>
        `<a class="nav-link${isActive(page) ? ' is-active' : ''}" href="${pageHref(page)}" data-link${isActive(page) ? ' aria-current="page"' : ''}>${esc(page.navTitle)}</a>`,
    )
    .join('');

  const mobileNav = pages
    .map(
      (page, index) =>
        `<a class="mobile-nav-link${isActive(page) ? ' is-active' : ''}" href="${pageHref(page)}" data-link><span>${esc(page.navTitle)}</span><span>${String(index + 1).padStart(2, '0')}</span></a>`,
    )
    .join('');

  const socials = socialLinks(s);
  const topbar = `
    <div class="topbar">
      <div class="container topbar-inner">
        <div class="topbar-left">${serverChip(s)}</div>
        <div class="topbar-right">
          ${
            s.topbar_note && recruitmentPage
              ? `<a class="topbar-note" href="${recruitmentHref}" data-link>${icon('star', 13)}<span>${esc(s.topbar_note)}</span>${icon('arrow-right', 13)}</a>`
              : ''
          }
          ${socials ? `<div class="topbar-socials">${socials}</div>` : ''}
        </div>
      </div>
    </div>`;

  const header = `
    <header class="site-header" id="site-header">
      <div class="container header-inner">
        <a class="brand" href="/" data-link aria-label="${esc(siteName)} — на главную">
          <img class="brand-emblem" src="/assets/emblem.svg" alt="" width="44" height="44">
          <span class="brand-text">
            <span class="brand-name">${esc(siteName)}</span>
            <span class="brand-tagline">${esc(s.site_tagline || '')}</span>
          </span>
        </a>
        <nav class="main-nav" aria-label="Основная навигация">${desktopNav}</nav>
        <div class="header-actions">
          ${
            recruitmentPage
              ? `<a class="btn btn-primary btn-sm header-cta" href="${recruitmentHref}" data-link>${icon('file-text', 16)}<span>${esc(recruitmentPage.navTitle)}</span></a>`
              : ''
          }
          <button class="menu-toggle" type="button" data-menu-toggle aria-label="Открыть меню" aria-expanded="false" aria-controls="mobile-menu">${icon('menu', 22)}</button>
        </div>
      </div>
    </header>`;

  const mobileMenu = `
    <div class="mobile-menu" id="mobile-menu" aria-hidden="true">
      <div class="mobile-menu-backdrop" data-menu-close></div>
      <aside class="mobile-drawer" aria-label="Мобильное меню">
        <div class="mobile-drawer-head">
          <a class="brand" href="/" data-link>
            <img class="brand-emblem" src="/assets/emblem.svg" alt="" width="40" height="40">
            <span class="brand-text">
              <span class="brand-name">${esc(siteName)}</span>
              <span class="brand-tagline">${esc(s.site_tagline || '')}</span>
            </span>
          </a>
          <button class="icon-btn" type="button" data-menu-close aria-label="Закрыть меню">${icon('x', 20)}</button>
        </div>
        <nav class="mobile-nav" aria-label="Мобильная навигация">${mobileNav}</nav>
        <div class="mobile-drawer-foot">
          ${recruitmentPage ? `<a class="btn btn-primary btn-block" href="${recruitmentHref}" data-link>${icon('file-text', 17)}<span>${esc(recruitmentPage.navTitle)}</span></a>` : ''}
          ${serverChip(s)}
          ${socials ? `<div class="topbar-socials">${socials}</div>` : ''}
        </div>
      </aside>
    </div>`;

  const footerNav = pages
    .map((page) => `<a href="${pageHref(page)}" data-link>${esc(page.navTitle)}</a>`)
    .join('');

  const footer = `
    <footer class="site-footer">
      <div class="container footer-grid">
        <div class="footer-brand">
          <a class="brand" href="/" data-link>
            <img class="brand-emblem" src="/assets/emblem.svg" alt="" width="44" height="44">
            <span class="brand-text">
              <span class="brand-name">${esc(siteName)}</span>
              <span class="brand-tagline">${esc(s.site_tagline || '')}</span>
            </span>
          </a>
          <p>${esc(s.footer_text || s.site_description || '')}</p>
          ${socials ? `<div class="footer-socials">${socials}</div>` : ''}
        </div>
        <div class="footer-col">
          <h3>Разделы</h3>
          <nav class="footer-nav" aria-label="Навигация в подвале">${footerNav}</nav>
        </div>
        <div class="footer-col">
          <h3>Связь</h3>
          <div class="footer-contact">
            ${serverChip(s)}
            ${
              s.discord_url
                ? `<a class="footer-contact-row" href="${esc(safeHref(s.discord_url))}"${externalAttrs(s.discord_url)}>${icon('discord', 17)}<span>Discord-сообщество</span></a>`
                : ''
            }
            ${
              s.telegram_url
                ? `<a class="footer-contact-row" href="${esc(safeHref(s.telegram_url))}"${externalAttrs(s.telegram_url)}>${icon('telegram', 17)}<span>Telegram-канал</span></a>`
                : ''
            }
            ${
              recruitmentPage
                ? `<a class="footer-contact-row" href="${recruitmentHref}" data-link>${icon('file-text', 17)}<span>${esc(recruitmentPage.navTitle)} в подразделение</span></a>`
                : ''
            }
          </div>
        </div>
      </div>
      <div class="footer-bottom">
        <div class="container footer-bottom-inner">
          <span>© ${new Date().getFullYear()} ${esc(siteName)}. Все права защищены.</span>
          <span>Игровой проект ${esc(s.project_name || 'Amazinh RP')} · Сайт не связан с Rockstar Games.</span>
        </div>
      </div>
    </footer>`;

  appEl.innerHTML = `<div class="site">${topbar}${header}${mobileMenu}<main id="main-content">${main}</main>${footer}</div>`;
  initReveal();
}

function initReveal() {
  if (revealObserver) {
    revealObserver.disconnect();
    revealObserver = null;
  }
  const elements = appEl.querySelectorAll('.reveal');
  if (!elements.length) return;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !('IntersectionObserver' in window)) {
    elements.forEach((element) => element.classList.add('is-visible'));
    return;
  }
  revealObserver = new IntersectionObserver(
    (entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    },
    { rootMargin: '0px 0px -36px 0px', threshold: 0.05 },
  );
  elements.forEach((element) => revealObserver.observe(element));
}

/* ---------- Меню ---------- */

function setMenu(open) {
  document.body.classList.toggle('menu-open', open);
  document.querySelectorAll('[data-menu-toggle]').forEach((button) => {
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  const menu = document.getElementById('mobile-menu');
  if (menu) menu.setAttribute('aria-hidden', open ? 'false' : 'true');
}

function closeMenu() {
  if (document.body.classList.contains('menu-open')) setMenu(false);
}

/* ---------- Копирование ---------- */

async function copyText(text) {
  const value = String(text || '');
  if (!value) return;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
    } else {
      const area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      if (!ok) throw new Error('copy failed');
    }
    toast(`Скопировано: ${value}`, 'info');
  } catch {
    toast(`Не удалось скопировать. Значение: ${value}`, 'error');
  }
}

/* ---------- Общие компоненты ---------- */

function renderNewsCard(article) {
  const cover = imageUrl(article.cover);
  const href = `/news/${encodeURIComponent(article.slug)}`;
  return `
    <article class="news-card reveal">
      <a class="news-card-link" href="${href}" data-link>
        <div class="news-card-media">
          ${article.isPinned ? `<span class="news-badge">${icon('pin', 12)} Важно</span>` : ''}
          ${cover ? `<img src="${esc(cover)}" alt="${esc(article.title)}" loading="lazy">` : ''}
        </div>
        <div class="news-card-body">
          <div class="news-meta">
            ${icon('calendar', 13)}
            <span>${esc(formatDate(article.publishedAt))}</span>
          </div>
          <h3>${esc(article.title)}</h3>
          <p>${esc(article.excerpt || '')}</p>
          <span class="read-more">Читать далее ${icon('arrow-right', 16)}</span>
        </div>
      </a>
    </article>`;
}

function renderFeaturedNews(article) {
  const cover = imageUrl(article.cover);
  const href = `/news/${encodeURIComponent(article.slug)}`;
  return `
    <a class="news-featured reveal" href="${href}" data-link>
      <div class="news-featured-media">
        ${article.isPinned ? `<span class="news-badge">${icon('pin', 12)} Важно</span>` : ''}
        ${cover ? `<img src="${esc(cover)}" alt="${esc(article.title)}">` : ''}
      </div>
      <div class="news-featured-body">
        <div class="news-meta">
          ${icon('calendar', 13)}
          <span>${esc(formatDate(article.publishedAt))}</span>
          <span>·</span>
          <span>Главное</span>
        </div>
        <h3>${esc(article.title)}</h3>
        <p>${esc(article.excerpt || '')}</p>
        <span class="read-more">Читать материал ${icon('arrow-right', 16)}</span>
      </div>
    </a>`;
}

function renderPageHero(page, index) {
  return `
    <section class="page-hero">
      <div class="container page-hero-inner">
        ${crumbs([{ label: 'Главная', href: '/' }, { label: page.navTitle }])}
        <div class="page-hero-grid">
          <div class="page-hero-copy">
            ${page.eyebrow ? `<p class="eyebrow">${esc(page.eyebrow)}</p>` : ''}
            <h1 class="page-title">${esc(page.heading || page.navTitle)}</h1>
            ${page.subtitle ? `<p class="page-subtitle">${esc(page.subtitle)}</p>` : ''}
          </div>
          <div class="page-hero-mark" aria-hidden="true">
            ${icon(page.icon || 'file', 140)}
            <span>${String(index + 1).padStart(2, '0')}</span>
          </div>
        </div>
      </div>
    </section>`;
}

function pageIndex(page) {
  const index = state.pages.findIndex((item) => item.id === page.id);
  return index >= 0 ? index : 0;
}

/* ---------- Главная ---------- */

function renderHome(page) {
  const content = page.content || {};
  const s = state.settings;
  const hero = content.hero || {};
  const stats = Array.isArray(content.stats) ? content.stats : [];
  const features = Array.isArray(content.features) ? content.features : [];
  const cta = content.cta || {};

  const titleLines = String(hero.title || s.site_name || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (titleLines.length === 0) titleLines.push(s.site_name || 'Военная полиция');

  const primaryBtn =
    hero.primaryLabel && hero.primaryUrl
      ? `<a class="btn btn-primary" href="${esc(safeHref(hero.primaryUrl))}"${actionAttrs(hero.primaryUrl)}><span>${esc(hero.primaryLabel)}</span>${icon('arrow-right', 18)}</a>`
      : '';
  const secondaryBtn =
    hero.secondaryLabel && hero.secondaryUrl
      ? `<a class="btn btn-outline" href="${esc(safeHref(hero.secondaryUrl))}"${actionAttrs(hero.secondaryUrl)}><span>${esc(hero.secondaryLabel)}</span></a>`
      : '';

  const heroCard =
    hero.cardTitle || hero.cardText
      ? `
        <div class="hero-card">
          <div class="hero-card-head">${icon('radio', 16)}<span>${esc(hero.cardTitle || 'Оперативная сводка')}</span><span class="live-dot"></span></div>
          ${hero.cardText ? `<p>${esc(hero.cardText)}</p>` : ''}
          <div class="hero-card-foot"><span>${esc(s.project_name || 'AMAZINH RP')}</span><span>24 / 7</span></div>
        </div>`
      : '';

  const statsHtml = stats.length
    ? `
      <div class="container">
        <div class="stats-bar reveal">
          ${stats
            .map(
              (item) => `
                <div class="stat">
                  <span class="stat-value">${esc(item.value || '')}</span>
                  <span class="stat-label">${esc(item.label || '')}</span>
                </div>`,
            )
            .join('')}
        </div>
      </div>`
    : '';

  const latestNews = state.news.slice(0, 3);
  const newsPage = getPageByKind('news');
  const newsSection =
    latestNews.length > 0 && newsPage
      ? `
        <section class="section news-section">
          <div class="container">
            <div class="section-head section-head-split reveal">
              <div>
                <span class="kicker">Пресс-центр</span>
                <h2>Сводки и объявления</h2>
              </div>
              <a class="section-link" href="${pageHref(newsPage)}" data-link>Все новости ${icon('arrow-right', 16)}</a>
            </div>
            <div class="news-grid">
              ${latestNews.map((article) => renderNewsCard(article)).join('')}
            </div>
          </div>
        </section>`
      : '';

  const featuresSection =
    features.length > 0
      ? `
        <section class="section features-section${stats.length ? ' section-after-stats' : ''}">
          <div class="container">
            <div class="section-head reveal">
              <span class="kicker">${esc(content.featuresKicker || 'Направления службы')}</span>
              <h2>${esc(content.featuresTitle || 'Чем занимается военная полиция')}</h2>
            </div>
            <div class="feature-grid">
              ${features
                .map(
                  (item, index) => `
                    <article class="feature-card reveal">
                      <div class="feature-top">
                        <span class="feature-icon">${icon(item.icon || 'star', 23)}</span>
                        <span class="feature-num">${String(index + 1).padStart(2, '0')}</span>
                      </div>
                      <h3>${esc(item.title || '')}</h3>
                      <p>${esc(item.text || '')}</p>
                      <span class="feature-rule"></span>
                    </article>`,
                )
                .join('')}
            </div>
          </div>
        </section>`
      : '';

  const ctaSection =
    cta.title || cta.text
      ? `
        <section class="cta-section">
          <div class="container">
            <div class="cta-card reveal">
              <div class="cta-content">
                ${cta.eyebrow ? `<span class="kicker">${esc(cta.eyebrow)}</span>` : ''}
                <h2>${esc(cta.title || '')}</h2>
                ${cta.text ? `<p>${esc(cta.text)}</p>` : ''}
              </div>
              ${
                cta.buttonLabel && cta.buttonUrl
                  ? `<a class="btn btn-primary" href="${esc(safeHref(cta.buttonUrl))}"${actionAttrs(cta.buttonUrl)}><span>${esc(cta.buttonLabel)}</span>${icon('arrow-right', 18)}</a>`
                  : ''
              }
            </div>
          </div>
        </section>`
      : '';

  return `
    <section class="hero">
      <div class="hero-bg" aria-hidden="true">
        <div class="hero-glow"></div>
        <div class="hero-grid"></div>
        <div class="hero-hatch"></div>
      </div>
      <div class="container hero-inner">
        <div class="hero-copy">
          <div class="hero-kicker"><span class="kicker-line"></span><span>${esc(hero.kicker || s.site_tagline || '')}</span></div>
          <h1 class="hero-title">${titleLines.map((line) => `<span class="hero-line">${esc(line)}</span>`).join('')}</h1>
          ${hero.text ? `<p class="hero-text">${esc(hero.text)}</p>` : ''}
          ${primaryBtn || secondaryBtn ? `<div class="hero-actions">${primaryBtn}${secondaryBtn}</div>` : ''}
        </div>
        <div class="hero-visual">
          <div class="hero-emblem-wrap">
            <span class="radar-ring ring-3"></span>
            <span class="radar-ring ring-2"></span>
            <span class="radar-ring ring-1"></span>
            <span class="radar-sweep"></span>
            <img class="hero-emblem" src="/assets/emblem.svg" alt="Эмблема военной полиции">
            <span class="radar-blip blip-1"></span>
            <span class="radar-blip blip-2"></span>
          </div>
          ${heroCard}
        </div>
      </div>
      ${statsHtml}
    </section>
    ${featuresSection}
    ${newsSection}
    ${ctaSection}`;
}

/* ---------- Блоки страниц ---------- */

function renderBlocks(blocks) {
  if (!Array.isArray(blocks)) return '';
  return blocks
    .map((block) => {
      if (!block || typeof block !== 'object') return '';

      if (block.type === 'text') {
        if (!block.title && !block.text) return '';
        return `
          <section class="content-block block-text reveal">
            ${
              block.title
                ? `<div class="block-heading"><span class="kicker">Информация</span><h2>${esc(block.title)}</h2></div>`
                : ''
            }
            <div class="prose">${formatPlainParagraphs(block.text)}</div>
          </section>`;
      }

      if (block.type === 'cards') {
        const items = Array.isArray(block.items) ? block.items.filter((item) => item && (item.title || item.text)) : [];
        if (!block.title && items.length === 0) return '';
        return `
          <section class="content-block reveal">
            ${block.title ? `<div class="block-heading"><span class="kicker">Ключевые принципы</span><h2>${esc(block.title)}</h2></div>` : ''}
            <div class="info-card-grid">
              ${items
                .map(
                  (item) => `
                    <article class="info-card">
                      <span class="info-card-icon">${icon(item.icon || 'star', 22)}</span>
                      <h3>${esc(item.title || '')}</h3>
                      <p>${esc(item.text || '')}</p>
                    </article>`,
                )
                .join('')}
            </div>
          </section>`;
      }

      if (block.type === 'list') {
        const items = Array.isArray(block.items) ? block.items.filter(Boolean) : [];
        if (!block.title && items.length === 0) return '';
        return `
          <section class="content-block reveal">
            ${block.title ? `<div class="block-heading"><span class="kicker">Перечень</span><h2>${esc(block.title)}</h2></div>` : ''}
            <ul class="check-list">
              ${items
                .map(
                  (item, index) => `
                    <li>
                      <span class="check-index">${String(index + 1).padStart(2, '0')}</span>
                      <span>${esc(item)}</span>
                    </li>`,
                )
                .join('')}
            </ul>
          </section>`;
      }

      if (block.type === 'quote') {
        if (!block.text) return '';
        return `
          <blockquote class="content-block content-quote reveal">
            <span class="quote-mark">${icon('message', 30)}</span>
            <p>${esc(block.text)}</p>
            ${block.author ? `<footer>${esc(block.author)}</footer>` : ''}
          </blockquote>`;
      }

      if (block.type === 'notice') {
        if (!block.title && !block.text) return '';
        const tone = ['info', 'warn', 'success'].includes(block.tone) ? block.tone : 'info';
        const toneIcon = tone === 'warn' ? 'alert' : tone === 'success' ? 'check' : 'info';
        return `
          <div class="content-block notice notice-${tone} reveal" role="note">
            <span class="notice-icon">${icon(toneIcon, 22)}</span>
            <div>
              ${block.title ? `<h3>${esc(block.title)}</h3>` : ''}
              ${block.text ? `<p>${esc(block.text).replace(/\n/g, '<br>')}</p>` : ''}
            </div>
          </div>`;
      }

      return '';
    })
    .join('');
}

/* ---------- О подразделении ---------- */

function renderAboutPage(page) {
  const blocks = renderBlocks(page.content?.blocks);
  const command = state.staff.filter((person) => person.isCommand);
  return `
    ${renderPageHero(page, pageIndex(page))}
    <section class="section">
      <div class="container">
        ${blocks || emptyState('shield', 'Страница наполняется', 'Скоро здесь появится информация о подразделении.')}
        ${
          command.length
            ? `
              <div class="command-block">
                <div class="section-head reveal">
                  <span class="kicker">Командование</span>
                  <h2>Кто отдаёт приказы</h2>
                </div>
                <div class="person-grid">
                  ${command.map((person) => renderPersonCard(person)).join('')}
                </div>
              </div>`
            : ''
        }
      </div>
    </section>`;
}

/* ---------- Личный состав ---------- */

function subdivisionPath(id) {
  if (id === null || id === undefined) return '';
  const map = new Map(state.subdivisions.map((unit) => [unit.id, unit]));
  const parts = [];
  let current = map.get(Number(id));
  const seen = new Set();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    parts.unshift(current.name);
    current = current.parentId !== null && current.parentId !== undefined ? map.get(current.parentId) : null;
  }
  return parts.join(' / ');
}

function subdivisionSubtreeIds(id) {
  const ids = new Set([Number(id)]);
  let added = true;
  while (added) {
    added = false;
    for (const unit of state.subdivisions) {
      if (unit.parentId !== null && unit.parentId !== undefined && ids.has(unit.parentId) && !ids.has(unit.id)) {
        ids.add(unit.id);
        added = true;
      }
    }
  }
  return ids;
}

function renderPersonCard(person, { showBio = true } = {}) {
  const photo = imageUrl(person.photo);
  const unitPath = person.subdivisionId ? subdivisionPath(person.subdivisionId) || person.subdivision : person.subdivision;
  const monogram = `
    <div class="person-monogram"${photo ? ' aria-hidden="true"' : ''}>
      <span>${esc(initials(person.name))}</span>
    </div>`;
  return `
    <article class="person-card reveal">
      <div class="person-media">
        ${monogram}
        ${photo ? `<img src="${esc(photo)}" alt="${esc(person.name)}" loading="lazy">` : ''}
        ${person.isCommand ? `<span class="person-ribbon">${icon('star', 12)} Командование</span>` : ''}
      </div>
      <div class="person-body">
        ${person.rank ? `<span class="person-rank">${esc(person.rank)}</span>` : ''}
        <h3 class="person-name">${esc(person.name)}</h3>
        ${person.callsign ? `<div class="person-callsign"><span>Позывной</span><strong>«${esc(person.callsign)}»</strong></div>` : ''}
        ${person.position ? `<p class="person-position">${esc(person.position)}</p>` : ''}
        ${showBio && person.bio ? `<p class="person-bio">${esc(person.bio)}</p>` : ''}
        ${
          unitPath
            ? `<div class="person-subdivision">${icon(person.subdivisionId ? 'network' : 'shield', 14)}<span>${esc(unitPath)}</span></div>`
            : ''
        }
      </div>
    </article>`;
}

function renderSubdivisionTree() {
  const units = state.subdivisions;
  if (!units.length) return '';
  const unitIds = new Set(units.map((unit) => unit.id));
  const childrenMap = new Map();
  for (const unit of units) {
    const key = unit.parentId !== null && unit.parentId !== undefined && unitIds.has(unit.parentId) ? unit.parentId : 0;
    if (!childrenMap.has(key)) childrenMap.set(key, []);
    childrenMap.get(key).push(unit);
  }
  const counts = new Map();
  for (const unit of units) {
    const ids = subdivisionSubtreeIds(unit.id);
    counts.set(unit.id, state.staff.filter((person) => person.subdivisionId && ids.has(person.subdivisionId)).length);
  }
  const branch = (parentKey) =>
    (childrenMap.get(parentKey) || [])
      .map((unit) => {
        const children = childrenMap.get(unit.id) || [];
        return `<li class="subdivision-node">
          <button class="subdivision-card" type="button" data-staff-filter="${unit.id}" title="Показать сотрудников подразделения «${esc(unit.name)}»">
            <span class="subdivision-card-icon">${icon(unit.icon || 'shield', 20)}</span>
            <span class="subdivision-card-body">
              <span class="subdivision-card-title">${esc(unit.name)}${unit.shortName ? `<span class="subdivision-short">${esc(unit.shortName)}</span>` : ''}</span>
              ${unit.description ? `<span class="subdivision-card-desc">${esc(unit.description)}</span>` : ''}
            </span>
            <span class="subdivision-card-count" title="Сотрудников с учётом дочерних подразделений">${icon('users', 14)}<span>${counts.get(unit.id) || 0}</span></span>
          </button>
          ${children.length ? `<ul class="subdivision-children">${branch(unit.id)}</ul>` : ''}
        </li>`;
      })
      .join('');
  return `<ul class="subdivision-tree">${branch(0)}</ul>`;
}

function renderStaffPage(page) {
  const staff = state.staff;
  const hero = renderPageHero(page, pageIndex(page));
  const tree = renderSubdivisionTree();
  const structureBlock = tree
    ? `<div class="staff-structure reveal">
        <div class="staff-structure-head">
          <span class="kicker">Иерархия</span>
          <h2>Структура подразделений</h2>
          <p>Нажмите на подразделение, чтобы показать сотрудников этой службы и всех вложенных в неё подразделений.</p>
        </div>
        ${tree}
      </div>`
    : '';

  if (!staff.length) {
    return `${hero}<section class="section"><div class="container">${structureBlock}${emptyState('users', 'Состав пока не опубликован', 'Личный состав появится здесь после назначения первых сотрудников.')}</div></section>`;
  }

  const units = state.subdivisions;
  const unassigned = staff.filter((person) => !person.subdivisionId).length;
  return `
    ${hero}
    <section class="section">
      <div class="container">
        ${structureBlock}
        <div class="staff-toolbar">
          <div class="filter-chips" role="group" aria-label="Фильтр по подразделению">
            <button class="chip is-active" type="button" data-staff-filter="all">Все <span>${staff.length}</span></button>
            ${units
              .map((unit) => {
                const ids = subdivisionSubtreeIds(unit.id);
                const count = staff.filter((person) => person.subdivisionId && ids.has(person.subdivisionId)).length;
                const branch = unit.depth > 0 ? `<span class="chip-branch" aria-hidden="true">${'—'.repeat(Math.min(unit.depth, 5))}</span>` : '';
                return `<button class="chip" type="button" data-staff-filter="${unit.id}">${branch}${esc(unit.name)} <span>${count}</span></button>`;
              })
              .join('')}
            ${unassigned ? `<button class="chip" type="button" data-staff-filter="none">Без подразделения <span>${unassigned}</span></button>` : ''}
          </div>
          <label class="search-field">
            ${icon('search', 18)}
            <input type="search" placeholder="Поиск по имени, позывному или подразделению" data-staff-search aria-label="Поиск сотрудников">
          </label>
        </div>
        <p class="staff-count" data-staff-count>Показано: <strong>${staff.length}</strong> из ${staff.length}</p>
        <div class="person-grid" data-staff-grid>
          ${staff.map((person) => renderPersonCard(person)).join('')}
        </div>
        <div class="empty-state" data-staff-empty hidden>
          ${icon('search', 32)}
          <h3>Никого не нашли</h3>
          <p>Попробуйте изменить запрос или выбрать другое подразделение.</p>
        </div>
      </div>
    </section>`;
}

function bindStaffPage() {
  const grid = appEl.querySelector('[data-staff-grid]');
  if (!grid) return;
  const buttons = [...appEl.querySelectorAll('[data-staff-filter]')];
  const search = appEl.querySelector('[data-staff-search]');
  const countEl = appEl.querySelector('[data-staff-count]');
  const emptyEl = appEl.querySelector('[data-staff-empty]');
  const filterSets = new Map(state.subdivisions.map((unit) => [unit.id, subdivisionSubtreeIds(unit.id)]));
  let currentFilter = 'all';
  let query = '';

  const apply = () => {
    const q = query.trim().toLocaleLowerCase('ru');
    const filterId = currentFilter === 'all' || currentFilter === 'none' ? null : Number(currentFilter);
    const allowedIds = filterId !== null ? filterSets.get(filterId) : null;
    const list = state.staff.filter((person) => {
      if (currentFilter === 'none' && person.subdivisionId) return false;
      if (allowedIds && !(person.subdivisionId && allowedIds.has(person.subdivisionId))) return false;
      if (!q) return true;
      const unitPath = person.subdivisionId ? subdivisionPath(person.subdivisionId) : person.subdivision;
      const haystack = [person.name, person.rank, person.callsign, person.position, unitPath, person.subdivision, person.bio]
        .join(' ')
        .toLocaleLowerCase('ru');
      return haystack.includes(q);
    });
    grid.innerHTML = list.map((person) => renderPersonCard(person)).join('');
    initReveal();
    grid.hidden = list.length === 0;
    if (emptyEl) emptyEl.hidden = list.length !== 0;
    if (countEl) {
      countEl.innerHTML = `Показано: <strong>${list.length}</strong> из ${state.staff.length}`;
    }
  };

  buttons.forEach((button) => {
    button.addEventListener('click', () => {
      currentFilter = button.dataset.staffFilter || 'all';
      buttons.forEach((item) => item.classList.toggle('is-active', item.dataset.staffFilter === currentFilter));
      apply();
    });
  });

  if (search) {
    search.addEventListener('input', () => {
      query = search.value;
      apply();
    });
  }
}

/* ---------- Устав и законы ---------- */

function renderRegulationsPage(page, kind) {
  const regs = state.regulations.filter((item) => item.kind === kind);
  const totalArticles = regs.reduce((sum, item) => sum + item.articles.length, 0);
  const hero = renderPageHero(page, pageIndex(page));

  if (!regs.length) {
    return `${hero}<section class="section"><div class="container">${emptyState('book', 'Документы ещё не добавлены', 'Нормативные акты появятся здесь после публикации командованием.')}</div></section>`;
  }

  return `
    ${hero}
    <section class="section">
      <div class="container reg-layout">
        <aside class="reg-aside">
          <div class="reg-aside-card">
            <span class="aside-label">${kind === 'rules' ? 'Главы устава' : 'Кодексы и акты'}</span>
            <nav class="reg-toc" aria-label="Содержание">
              ${regs
                .map(
                  (item, index) => `
                    <a class="reg-toc-link" href="#reg-${item.id}" data-toc="${item.id}">
                      <span>${String(index + 1).padStart(2, '0')}</span>
                      <span>${esc(item.title)}</span>
                    </a>`,
                )
                .join('')}
            </nav>
            <div class="reg-aside-meta">
              ${icon('book', 16)}
              <span>${regs.length} ${plural(regs.length, 'раздел', 'раздела', 'разделов')} · ${totalArticles} ${plural(totalArticles, 'статья', 'статьи', 'статей')}</span>
            </div>
          </div>
        </aside>
        <div class="reg-content">
          <div class="reg-toolbar">
            <label class="search-field">
              ${icon('search', 18)}
              <input type="search" data-reg-search placeholder="Поиск по статьям…" aria-label="Поиск по статьям">
            </label>
            <p class="reg-search-count" data-reg-count aria-live="polite"></p>
          </div>
          <div class="reg-list" data-reg-list>
            ${regs
              .map(
                (item, index) => `
                  <section class="reg-section" id="reg-${item.id}" data-reg-section>
                    <header class="reg-head">
                      <span class="reg-index">${String(index + 1).padStart(2, '0')}</span>
                      <div>
                        <h2>${esc(item.title)}</h2>
                        ${item.description ? `<p>${esc(item.description)}</p>` : ''}
                      </div>
                    </header>
                    <div class="reg-articles">
                      ${
                        item.articles.length
                          ? item.articles
                              .map(
                                (article) => `
                                  <article class="reg-article" data-reg-article>
                                    <div class="article-number">Ст. ${esc(article.number)}</div>
                                    <div class="article-body">
                                      ${article.title ? `<h3>${esc(article.title)}</h3>` : ''}
                                      <p>${esc(article.text).replace(/\n/g, '<br>')}</p>
                                    </div>
                                  </article>`,
                              )
                              .join('')
                          : '<p class="reg-no-articles">В этом разделе пока нет статей.</p>'
                      }
                    </div>
                  </section>`,
              )
              .join('')}
          </div>
          <div class="empty-state" data-reg-empty hidden>
            ${icon('search', 32)}
            <h3>Ничего не найдено</h3>
            <p>Попробуйте изменить запрос или искать по другому слову.</p>
          </div>
          <div class="reg-disclaimer">
            ${icon('info', 18)}
            <span>Документ является игровым и действует только в рамках RP-проекта ${esc(state.settings.project_name || 'Amazinh RP')}. Он не заменяет официальные правила сервера.</span>
          </div>
        </div>
      </div>
    </section>`;
}

function bindRegulationsPage() {
  const input = appEl.querySelector('[data-reg-search]');
  if (!input) return;
  const sections = [...appEl.querySelectorAll('[data-reg-section]')];
  const tocLinks = [...appEl.querySelectorAll('[data-toc]')];
  const countEl = appEl.querySelector('[data-reg-count]');
  const emptyEl = appEl.querySelector('[data-reg-empty]');
  const total = appEl.querySelectorAll('[data-reg-article]').length;

  const apply = () => {
    const q = input.value.trim().toLocaleLowerCase('ru');
    let found = 0;
    sections.forEach((section) => {
      let visibleInSection = 0;
      section.querySelectorAll('[data-reg-article]').forEach((article) => {
        const match = !q || article.textContent.toLocaleLowerCase('ru').includes(q);
        article.hidden = !match;
        if (match) {
          visibleInSection += 1;
          found += 1;
        }
      });
      const visible = !q || visibleInSection > 0;
      section.hidden = !visible;
      const id = section.id.replace('reg-', '');
      const link = tocLinks.find((item) => item.dataset.toc === id);
      if (link) link.hidden = !visible;
    });
    if (countEl) {
      countEl.textContent = q ? `Найдено статей: ${found} из ${total}` : '';
    }
    if (emptyEl) emptyEl.hidden = !(q && found === 0);
  };

  input.addEventListener('input', apply);
}

/* ---------- Набор ---------- */

function renderRecruitmentPage(page) {
  const c = page.content || {};
  const open = c.open === true;
  const s = state.settings;
  const requirements = Array.isArray(c.requirements) ? c.requirements.filter(Boolean) : [];
  const stages = Array.isArray(c.stages) ? c.stages.filter((item) => item && (item.title || item.text)) : [];
  const faq = Array.isArray(c.faq) ? c.faq.filter((item) => item && (item.q || item.a)) : [];

  const closedHtml = `
    <div class="application-closed">
      <div class="closed-icon">${icon('lock', 28)}</div>
      <h2>Набор закрыт</h2>
      <p>${esc(c.statusText && c.statusText !== 'Набор открыт' ? c.statusText : 'Сейчас набор в подразделение не проводится. Следите за новостями и анонсами в Discord — о следующем наборе мы сообщим отдельно.')}</p>
      ${
        s.discord_url
          ? `<a class="btn btn-outline" href="${esc(safeHref(s.discord_url))}"${externalAttrs(s.discord_url)}>${icon('discord', 17)}<span>Перейти в Discord</span></a>`
          : ''
      }
    </div>`;

  const formHtml = `
    <form class="application-form" id="application-form" novalidate>
      <div class="form-head">
        <span class="form-kicker">${icon('file-text', 16)} Заявка кандидата</span>
        <h2>Хочу в военную полицию</h2>
        <p>Поля со звёздочкой обязательны. Ответ придёт в Discord, указанный в заявке.</p>
      </div>
      <div class="form-grid">
        <div class="form-row">
          <label for="app-nickname">Игровой ник <span class="req">*</span></label>
          <input id="app-nickname" name="nickname" type="text" maxlength="40" placeholder="Например, Daniil_Kuznetsov" autocomplete="off" required>
        </div>
        <div class="form-row">
          <label for="app-static">Static ID <span class="req">*</span></label>
          <input id="app-static" name="staticId" type="text" maxlength="30" placeholder="Например, 123456" autocomplete="off" required>
        </div>
      </div>
      <div class="form-grid">
        <div class="form-row">
          <label for="app-discord">Discord <span class="req">*</span></label>
          <input id="app-discord" name="discord" type="text" maxlength="80" placeholder="username или username#0000" autocomplete="off" required>
        </div>
        <div class="form-row">
          <label for="app-age">Возраст</label>
          <input id="app-age" name="age" type="text" maxlength="12" placeholder="Например, 17" autocomplete="off">
        </div>
      </div>
      <div class="form-row">
        <label for="app-timezone">Часовой пояс и удобное время игры</label>
        <input id="app-timezone" name="timezone" type="text" maxlength="80" placeholder="МСК (UTC+3), онлайн 18:00–23:00" autocomplete="off">
      </div>
      <div class="form-row">
        <label for="app-experience">Опыт в RP и силовых структурах</label>
        <textarea id="app-experience" name="experience" rows="2" maxlength="1500" placeholder="Кратко: где служил(а), что умеешь, за что отвечал(а)"></textarea>
      </div>
      <div class="form-row">
        <label for="app-motivation">Почему ты хочешь служить? <span class="req">*</span></label>
        <textarea id="app-motivation" name="motivation" rows="4" maxlength="3000" placeholder="Расскажи о мотивации, отношении к дисциплине и команде" required></textarea>
      </div>
      <div class="hp-field" aria-hidden="true">
        <label>Не заполняйте это поле <input type="text" name="website" tabindex="-1" autocomplete="off"></label>
      </div>
      <button class="btn btn-primary btn-block" type="submit" data-submit-btn><span>Отправить заявку</span>${icon('send', 18)}</button>
      ${c.formNote ? `<p class="form-note">${esc(c.formNote)}</p>` : ''}
      <div class="form-message" data-form-message role="alert" hidden></div>
    </form>`;

  const introHtml = c.intro ? `<div class="recruit-intro reveal">${formatPlainParagraphs(c.intro)}</div>` : '';
  const requirementsHtml = requirements.length
    ? `
      <div class="recruit-block reveal">
        <span class="kicker">Требования</span>
        <h2>Кого мы ждём</h2>
        <ul class="requirements-list">
          ${requirements
            .map(
              (item) => `
                <li>
                  <span class="req-check">${icon('check', 14)}</span>
                  <span>${esc(item)}</span>
                </li>`,
            )
            .join('')}
        </ul>
      </div>`
    : '';
  const stagesHtml = stages.length
    ? `
      <div class="recruit-block reveal">
        <span class="kicker">Этапы отбора</span>
        <h2>Как проходит набор</h2>
        <div class="stage-list">
          ${stages
            .map(
              (stage, index) => `
                <div class="stage-item">
                  <span class="stage-num">${String(index + 1).padStart(2, '0')}</span>
                  <div>
                    <h3>${esc(stage.title || `Этап ${index + 1}`)}</h3>
                    <p>${esc(stage.text || '')}</p>
                  </div>
                </div>`,
            )
            .join('')}
        </div>
      </div>`
    : '';
  const faqHtml = faq.length
    ? `
      <div class="recruit-block reveal">
        <span class="kicker">Вопросы и ответы</span>
        <h2>Частые вопросы</h2>
        <div class="faq-list">
          ${faq
            .map(
              (item, index) => `
                <details class="faq-item"${index === 0 ? ' open' : ''}>
                  <summary><span>${esc(item.q || 'Вопрос')}</span>${icon('chevron-down', 18)}</summary>
                  <div class="faq-answer"><p>${esc(item.a || '')}</p></div>
                </details>`,
            )
            .join('')}
        </div>
      </div>`
    : '';

  return `
    ${renderPageHero(page, pageIndex(page))}
    <section class="section recruit-section">
      <div class="container recruit-layout">
        <div class="recruit-main">
          <div class="recruit-status ${open ? 'is-open' : 'is-closed'} reveal">
            <span class="status-dot"></span>
            <span>${esc(c.statusText || (open ? 'Набор открыт' : 'Набор закрыт'))}</span>
          </div>
          ${introHtml}
          ${requirementsHtml}
          ${stagesHtml}
          ${faqHtml}
        </div>
        <aside class="recruit-aside" id="application-form-card">
          <div class="application-card reveal">
            ${open ? formHtml : closedHtml}
          </div>
        </aside>
      </div>
    </section>`;
}

function bindRecruitmentPage() {
  const form = appEl.querySelector('#application-form');
  if (!form) return;
  const messageEl = form.querySelector('[data-form-message]');
  const submitBtn = form.querySelector('[data-submit-btn]');
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const clearErrors = () => {
    form.querySelectorAll('.has-error').forEach((row) => row.classList.remove('has-error'));
  };

  form.addEventListener('input', (event) => {
    const row = event.target.closest('.form-row');
    if (row) row.classList.remove('has-error');
    if (messageEl) messageEl.hidden = true;
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors();
    if (messageEl) {
      messageEl.hidden = true;
      messageEl.textContent = '';
    }

    const data = {};
    for (const [key, value] of new FormData(form).entries()) {
      data[key] = typeof value === 'string' ? value.trim() : value;
    }

    const errors = [];
    const invalidFields = [];
    const check = (name, condition, message) => {
      if (!condition) {
        errors.push(message);
        invalidFields.push(name);
      }
    };

    check('nickname', (data.nickname || '').length >= 2, 'Укажите игровой ник (минимум 2 символа).');
    check('staticId', (data.staticId || '').length >= 1, 'Укажите Static ID.');
    check('discord', (data.discord || '').length >= 2, 'Укажите Discord для связи.');
    check(
      'motivation',
      (data.motivation || '').length >= 20,
      'Расскажите, почему хотите служить: минимум 20 символов.',
    );

    if (errors.length) {
      invalidFields.forEach((name) => {
        const field = form.elements[name];
        field?.closest('.form-row')?.classList.add('has-error');
      });
      if (messageEl) {
        messageEl.innerHTML = errors.map((error) => `<div>${esc(error)}</div>`).join('');
        messageEl.hidden = false;
      }
      form.elements[invalidFields[0]]?.focus();
      return;
    }

    const originalMarkup = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = `${icon('clock', 18)}<span>Отправляем…</span>`;

    try {
      const response = await fetch('/api/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (!response.ok) {
        throw new Error(payload?.error?.message || 'Не удалось отправить заявку. Попробуйте ещё раз.');
      }
      const card = form.closest('.application-card');
      if (card) {
        card.innerHTML = `
          <div class="form-success">
            <div class="success-icon">${icon('check', 30)}</div>
            <h2>Заявка отправлена!</h2>
            <p>${esc(payload?.message || 'Офицеры отдела кадров свяжутся с вами в Discord.')}</p>
            <p class="form-note">Следите за сообщениями в Discord — с вами свяжется офицер отдела кадров.</p>
            <button type="button" class="btn btn-outline btn-block" data-reset-application>Отправить ещё одну заявку</button>
          </div>`;
      }
      toast('Заявка отправлена. Ожидайте ответа в Discord.', 'success');
    } catch (error) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalMarkup;
      if (messageEl) {
        messageEl.textContent = error.message || 'Ошибка сети. Попробуйте ещё раз.';
        messageEl.hidden = false;
      }
    }
  });
}

/* ---------- Новости ---------- */

function renderNewsPage(page) {
  const hero = renderPageHero(page, pageIndex(page));
  if (!state.news.length) {
    return `${hero}<section class="section"><div class="container">${emptyState('newspaper', 'Новостей пока нет', 'Первые сводки и объявления появятся здесь совсем скоро.')}</div></section>`;
  }
  const pinned = state.news.find((article) => article.isPinned);
  const rest = pinned ? state.news.filter((article) => article.id !== pinned.id) : state.news;
  return `
    ${hero}
    <section class="section">
      <div class="container">
        ${pinned ? renderFeaturedNews(pinned) : ''}
        ${rest.length ? `<div class="news-grid">${rest.map((article) => renderNewsCard(article)).join('')}</div>` : ''}
      </div>
    </section>`;
}

function renderArticle(article) {
  const newsPage = getPageByKind('news');
  const cover = imageUrl(article.cover);
  const related = state.news.filter((item) => item.id !== article.id).slice(0, 2);
  const wordCount = String(article.body || '').trim().split(/\s+/).filter(Boolean).length;
  const readMinutes = Math.max(1, Math.ceil(wordCount / 180));
  const crumbsItems = [{ label: 'Главная', href: '/' }];
  if (newsPage) crumbsItems.push({ label: newsPage.navTitle, href: pageHref(newsPage) });
  crumbsItems.push({ label: article.title });

  return `
    <article>
      <section class="article-hero">
        <div class="container">
          <div class="article-hero-inner">
            ${crumbs(crumbsItems)}
            <div class="article-meta">
              <span>${icon('calendar', 14)} ${esc(formatDate(article.publishedAt))}</span>
              <span>${icon('clock', 14)} ${readMinutes} мин чтения</span>
              ${article.isPinned ? `<span class="news-badge">${icon('pin', 12)} Важно</span>` : ''}
            </div>
            <h1 class="article-title">${esc(article.title)}</h1>
            ${article.excerpt ? `<p class="article-lead">${esc(article.excerpt)}</p>` : ''}
          </div>
        </div>
      </section>
      <section class="article-body-wrap">
        <div class="container">
          ${
            cover
              ? `<figure class="article-cover"><img src="${esc(cover)}" alt="${esc(article.title)}"></figure>`
              : ''
          }
          <div class="article-body prose">${renderMarkdownLite(article.body)}</div>
          <div class="article-footer">
            ${
              newsPage
                ? `<a class="back-link" href="${pageHref(newsPage)}" data-link>${icon('arrow-left', 16)} Все новости</a>`
                : `<a class="back-link" href="/" data-link>${icon('arrow-left', 16)} На главную</a>`
            }
            <span class="staff-count article-published">Опубликовано ${esc(formatDate(article.publishedAt, { withTime: true }))}</span>
          </div>
          ${
            related.length
              ? `
                <section class="related-news">
                  <h2>Читайте также</h2>
                  <div class="news-grid related-grid">
                    ${related.map((item) => renderNewsCard(item)).join('')}
                  </div>
                </section>`
              : ''
          }
        </div>
      </section>
    </article>`;
}

/* ---------- Галерея ---------- */

function renderGalleryPage(page) {
  const hero = renderPageHero(page, pageIndex(page));
  if (!state.gallery.length) {
    return `${hero}<section class="section"><div class="container">${emptyState('image', 'Галерея пока пуста', 'Кадры со службы, учений и операций появятся здесь позже.')}</div></section>`;
  }
  return `
    ${hero}
    <section class="section">
      <div class="container">
        <div class="gallery-grid">
          ${state.gallery
            .map((item, index) => {
              const src = imageUrl(item.image);
              return `
                <button class="gallery-item reveal" type="button" data-lightbox-index="${index}" aria-label="Открыть фото: ${esc(item.title)}">
                  <img src="${esc(src)}" alt="${esc(item.title)}" loading="lazy">
                  <span class="gallery-overlay">
                    <span class="gallery-num">${String(index + 1).padStart(2, '0')}</span>
                    <span class="gallery-zoom">${icon('plus', 18)}</span>
                    <span class="gallery-caption">
                      <strong>${esc(item.title)}</strong>
                      ${item.description ? `<span>${esc(item.description)}</span>` : ''}
                    </span>
                  </span>
                </button>`;
            })
            .join('')}
        </div>
      </div>
    </section>`;
}

function closeLightbox() {
  if (activeLightbox) {
    const handle = activeLightbox;
    activeLightbox = null;
    try {
      handle.close();
    } catch {
      handle.dialog.remove();
    }
  }
}

function openLightbox(index) {
  const items = state.gallery;
  if (!items.length) return;
  closeLightbox();
  let current = Math.min(Math.max(index, 0), items.length - 1);

  const dialog = document.createElement('dialog');
  dialog.className = 'lightbox';
  dialog.setAttribute('aria-label', 'Просмотр галереи');
  dialog.innerHTML = `
    <div class="lightbox-inner">
      <button type="button" class="lightbox-btn lightbox-close" data-lb-close aria-label="Закрыть просмотр">${icon('x', 20)}</button>
      <div class="lightbox-media"><img alt=""></div>
      <div class="lightbox-bar">
        <div class="lightbox-caption"><strong></strong><span></span></div>
        <span class="lightbox-counter"></span>
        <button type="button" class="lightbox-btn" data-lb-prev aria-label="Предыдущее фото">${icon('chevron-left', 20)}</button>
        <button type="button" class="lightbox-btn" data-lb-next aria-label="Следующее фото">${icon('chevron-right', 20)}</button>
      </div>
    </div>`;
  document.body.appendChild(dialog);

  const img = dialog.querySelector('img');
  const titleEl = dialog.querySelector('.lightbox-caption strong');
  const descEl = dialog.querySelector('.lightbox-caption span');
  const counter = dialog.querySelector('.lightbox-counter');
  const prev = dialog.querySelector('[data-lb-prev]');
  const next = dialog.querySelector('[data-lb-next]');

  const update = () => {
    const item = items[current];
    delete img.dataset.fallbackApplied;
    img.hidden = false;
    img.src = imageUrl(item.image);
    img.alt = item.title || 'Фото галереи';
    titleEl.textContent = item.title || '';
    descEl.textContent = item.description || '';
    descEl.hidden = !item.description;
    counter.textContent = `${current + 1} / ${items.length}`;
    const multiple = items.length > 1;
    prev.hidden = !multiple;
    next.hidden = !multiple;
  };

  const go = (delta) => {
    current = (current + delta + items.length) % items.length;
    update();
  };

  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  dialog.querySelector('[data-lb-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      go(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      go(1);
    }
  });

  const handle = { dialog, close: () => dialog.close() };
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (activeLightbox === handle) activeLightbox = null;
  });

  update();
  dialog.showModal();
  activeLightbox = handle;
}

/* ---------- Контакты ---------- */

function renderChannels(settings) {
  const cards = [];

  if (settings.server_ip) {
    cards.push({
      label: 'Игровой сервер',
      title: settings.project_name || 'Amazinh RP',
      text: `${settings.server_status || 'Статус уточняйте в Discord'} · ${settings.server_ip}`,
      icon: 'server',
      action: `<button class="channel-link" type="button" data-copy-ip="${esc(settings.server_ip)}" aria-label="Скопировать IP сервера" title="Скопировать IP">${icon('copy', 18)}</button>`,
    });
  }

  const links = [
    {
      key: 'discord_url',
      icon: 'discord',
      label: 'Сообщество',
      title: 'Discord',
      text: 'Основные объявления, приказы, канал набора и живое общение с составом.',
    },
    {
      key: 'telegram_url',
      icon: 'telegram',
      label: 'Оповещения',
      title: 'Telegram',
      text: 'Быстрые анонсы смен, сборов и важных изменений в работе подразделения.',
    },
    {
      key: 'vk_url',
      icon: 'vk',
      label: 'Медиа и новости',
      title: 'ВКонтакте',
      text: 'Новости подразделения, записи встреч и подборки кадров со службы.',
    },
    {
      key: 'youtube_url',
      icon: 'youtube',
      label: 'Видео',
      title: 'YouTube',
      text: 'Видеозаписи операций, учений и лучшие моменты службы.',
    },
  ];

  for (const link of links) {
    const url = settings[link.key];
    if (!url) continue;
    cards.push({
      label: link.label,
      title: link.title,
      text: link.text,
      icon: link.icon,
      action: `<a class="channel-link" href="${esc(safeHref(url))}"${externalAttrs(url)} aria-label="${esc(link.title)}" title="${esc(link.title)}">${icon('arrow-up-right', 18)}</a>`,
    });
  }

  return cards
    .map(
      (card) => `
        <article class="channel-card reveal">
          <span class="channel-icon">${icon(card.icon, 23)}</span>
          <div class="channel-text">
            <span class="channel-label">${esc(card.label)}</span>
            <h3>${esc(card.title)}</h3>
            <p>${esc(card.text)}</p>
          </div>
          ${card.action}
        </article>`,
    )
    .join('');
}

function renderContactsPage(page) {
  const blocks = renderBlocks(page.content?.blocks);
  const channels = renderChannels(state.settings);
  return `
    ${renderPageHero(page, pageIndex(page))}
    <section class="section">
      <div class="container">
        ${blocks}
        ${
          channels
            ? `
              <div class="channels-block">
                <div class="block-heading reveal">
                  <span class="kicker">Каналы связи</span>
                  <h2>Мы на связи</h2>
                </div>
                <div class="channel-grid">${channels}</div>
              </div>`
            : ''
        }
      </div>
    </section>`;
}

/* ---------- Произвольные страницы и 404 ---------- */

function renderCustomPage(page) {
  const blocks = renderBlocks(page.content?.blocks);
  return `
    ${renderPageHero(page, pageIndex(page))}
    <section class="section">
      <div class="container">
        ${blocks || emptyState('file-text', 'Содержимое готовится', 'Информация на этой странице появится совсем скоро.')}
      </div>
    </section>`;
}

function renderNotFound({ title = 'Страница вне зоны патрулирования', text, primary } = {}) {
  const defaultText =
    'Такой страницы нет, либо она была перемещена. Проверьте адрес или вернитесь на главную — там есть все актуальные разделы.';
  const mainAction = primary || { href: '/', label: 'На главную' };
  const contactsPage = getPageByKind('contacts');
  return `
    <section class="not-found">
      <div class="container">
        <p class="not-found-code" aria-hidden="true">404</p>
        <h1>${esc(title)}</h1>
        <p>${esc(text || defaultText)}</p>
        <div class="not-found-actions">
          <a class="btn btn-primary" href="${esc(safeHref(mainAction.href))}" data-link>${icon('arrow-left', 17)}<span>${esc(mainAction.label)}</span></a>
          ${
            contactsPage
              ? `<a class="btn btn-outline" href="${pageHref(contactsPage)}" data-link><span>${esc(contactsPage.navTitle)}</span></a>`
              : ''
          }
        </div>
      </div>
    </section>`;
}

/* ---------- Привязка событий страницы ---------- */

function bindPageEvents(page) {
  if (page.kind === 'staff') bindStaffPage();
  if (page.kind === 'rules' || page.kind === 'laws') bindRegulationsPage();
  if (page.kind === 'recruitment') bindRecruitmentPage();
}

/* ---------- Глобальные обработчики ---------- */

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const link = target.closest('a[data-link]');
  if (link) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const href = link.getAttribute('href');
    if (!href || /^https?:\/\//i.test(href)) return;
    event.preventDefault();
    navigate(href);
    return;
  }

  const copyButton = target.closest('[data-copy-ip]');
  if (copyButton) {
    event.preventDefault();
    copyText(copyButton.dataset.copyIp);
    return;
  }

  if (target.closest('[data-menu-toggle]')) {
    setMenu(!document.body.classList.contains('menu-open'));
    return;
  }

  if (target.closest('[data-menu-close]')) {
    closeMenu();
    return;
  }

  const lightboxTrigger = target.closest('[data-lightbox-index]');
  if (lightboxTrigger) {
    openLightbox(Number(lightboxTrigger.dataset.lightboxIndex));
    return;
  }

  if (target.closest('[data-retry]')) {
    window.location.reload();
    return;
  }

  if (target.closest('[data-reset-application]')) {
    renderRoute();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && document.body.classList.contains('menu-open')) {
    closeMenu();
  }
});

document.addEventListener(
  'error',
  (event) => {
    const element = event.target;
    if (element instanceof HTMLImageElement) {
      if (element.closest('.lightbox-media') || element.dataset.fallbackApplied) return;
      element.dataset.fallbackApplied = '1';
      element.hidden = true;
    }
  },
  true,
);

window.addEventListener('popstate', () => {
  renderRoute();
  window.scrollTo(0, 0);
});

let scrollTicking = false;
window.addEventListener(
  'scroll',
  () => {
    if (scrollTicking) return;
    scrollTicking = true;
    requestAnimationFrame(() => {
      document.getElementById('site-header')?.classList.toggle('is-scrolled', window.scrollY > 18);
      scrollTicking = false;
    });
  },
  { passive: true },
);

// На случай, если HTML был открыт со старым хэшем — не interferes with TOC-якорями.
if (location.hash && location.hash.startsWith('#reg-')) {
  // Якорь обработается браузером после отрисовки; дополнительных действий не требуется.
}

loadSite();
