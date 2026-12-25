import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';

const ADMIN_PASSWORD = 'Test-Password-123';
const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

async function startApp(options = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'amazinh-mp-test-'));
  const app = createApp({
    dataDir,
    adminPassword: ADMIN_PASSWORD,
    loginMaxAttempts: 100,
    applyMaxAttempts: 100,
    ...options,
  });
  const server = http.createServer(app.handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function close() {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
    app.close();
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 40 });
  }

  return { app, server, dataDir, baseUrl, close };
}

function createClient(baseUrl) {
  let cookie = '';

  async function request(method, pathname, options = {}) {
    const { body, headers = {} } = options;
    const finalHeaders = { Accept: 'application/json', ...headers };
    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    if (body !== undefined && !finalHeaders['Content-Type']) {
      finalHeaders['Content-Type'] = 'application/json';
    }
    if (cookie && !finalHeaders.Cookie) finalHeaders.Cookie = cookie;
    if (isMutation && !finalHeaders.Origin) finalHeaders.Origin = baseUrl;

    const response = await fetch(baseUrl + pathname, {
      method,
      headers: finalHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });

    const setCookies =
      typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    for (const line of setCookies) {
      const pair = line.split(';')[0];
      const [name, value] = pair.split('=');
      if (name?.trim() === 'mp_session') cookie = value ? pair : '';
    }

    const text = await response.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return { status: response.status, headers: response.headers, json, text };
  }

  return {
    request,
    get: (pathname, options) => request('GET', pathname, options),
    post: (pathname, body, options = {}) => request('POST', pathname, { ...options, body }),
    put: (pathname, body, options = {}) => request('PUT', pathname, { ...options, body }),
    delete: (pathname, options) => request('DELETE', pathname, options),
    get cookie() {
      return cookie;
    },
  };
}

async function login(client, loginName = 'admin', password = ADMIN_PASSWORD) {
  const response = await client.post('/api/auth/login', { login: loginName, password });
  assert.equal(response.status, 200, `login failed: ${response.text}`);
  assert.equal(response.json.user.login.toLowerCase(), loginName.toLowerCase());
  return response;
}

function validApplication(overrides = {}) {
  return {
    nickname: 'TestPlayer',
    staticId: '12345',
    discord: 'test.player',
    age: '21',
    timezone: 'МСК, онлайн с 18:00 до 23:00',
    experience: 'Опыт в патрульной службе на другом проекте.',
    motivation: 'Хочу служить в военной полиции и поддерживать порядок на сервере.',
    ...overrides,
  };
}

/* ==========================================================================
   Публичная часть
   ========================================================================== */

test('health, public site, static files and SPA fallback', async () => {
  const ctx = await startApp();
  try {
    const client = createClient(ctx.baseUrl);

    const health = await client.get('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.service, 'amazinh-mp-site');

    const site = await client.get('/api/site');
    assert.equal(site.status, 200);
    assert.equal(site.headers.get('cache-control'), 'no-store');
    assert.equal(site.json.settings.site_name, 'ДОНБАСС ПОРОЖНЯК НЕ ГОНИ');
    assert.equal(site.json.pages.length, 9);
    assert.equal(site.json.staff.length, 10);
    assert.equal(site.json.regulations.length, 9);
    assert.equal(site.json.regulations.filter((item) => item.kind === 'rules').length, 5);
    assert.equal(site.json.regulations.filter((item) => item.kind === 'laws').length, 4);
    assert.equal(site.json.news.length, 4);
    assert.equal(site.json.news.some((item) => item.slug === 'grafik-smen-na-prazdniki'), false);
    assert.equal(site.json.news[0].isPinned, true);
    assert.equal(site.json.gallery.length, 6);
    assert.equal(typeof site.json.serverTime, 'string');
    assert.equal(site.json.applications, undefined);
    assert.equal(site.json.meta, undefined);

    const home = await client.get('/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type'), /text\/html/);
    assert.match(home.headers.get('content-security-policy'), /script-src 'self'/);
    assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'self'/);
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(home.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.match(home.text, /id="app"/);

    const admin = await client.get('/admin');
    assert.equal(admin.status, 200);
    assert.match(admin.text, /id="admin-app"/);
    assert.match(admin.text, /\/js\/admin\.js/);

    const adminHtml = await client.get('/admin.html');
    assert.equal(adminHtml.status, 200);

    const deepLink = await client.get('/news/prikaz-14-patrulirovanie-centra');
    assert.equal(deepLink.status, 200);
    assert.match(deepLink.text, /id="app"/);

    const emblem = await client.get('/assets/emblem.svg');
    assert.equal(emblem.status, 200);
    assert.match(emblem.headers.get('content-type'), /image\/svg\+xml/);
    assert.match(emblem.text, /<svg/);

    const script = await client.get('/js/admin.js');
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type'), /text\/javascript/);

    const missingApi = await client.get('/api/unknown');
    assert.equal(missingApi.status, 404);
    assert.equal(missingApi.json.error.code, 'not_found');

    const missingFile = await client.get('/css/missing.css');
    assert.equal(missingFile.status, 404);

    const traversal = await client.get('/uploads/..%2F..%2Fpackage.json');
    assert.equal(traversal.status, 404);
  } finally {
    await ctx.close();
  }
});

/* ==========================================================================
   Авторизация
   ========================================================================== */

test('admin API is protected, login/logout work, cross-origin mutations are rejected', async () => {
  const ctx = await startApp();
  try {
    const client = createClient(ctx.baseUrl);

    for (const [method, pathname] of [
      ['GET', '/api/admin/data'],
      ['POST', '/api/admin/pages'],
      ['PUT', '/api/admin/settings'],
      ['DELETE', '/api/admin/news/1'],
      ['GET', '/api/admin/export'],
      ['POST', '/api/admin/upload'],
      ['GET', '/api/admin/subdivisions'],
      ['POST', '/api/admin/subdivisions'],
      ['PUT', '/api/admin/subdivisions/1'],
      ['POST', '/api/admin/subdivisions/1/move'],
      ['DELETE', '/api/admin/subdivisions/1'],
    ]) {
      const response = await client.request(method, pathname, { body: method === 'GET' ? undefined : {} });
      assert.equal(response.status, 401, `${method} ${pathname} must require auth`);
      assert.equal(response.json.error.code, 'unauthorized');
    }

    const meBefore = await client.get('/api/auth/me');
    assert.equal(meBefore.status, 200);
    assert.equal(meBefore.json.authenticated, false);
    assert.equal(meBefore.json.user, null);

    const badLogin = await client.post('/api/auth/login', { login: 'admin', password: 'wrong-password' });
    assert.equal(badLogin.status, 401);
    assert.equal(badLogin.json.error.code, 'invalid_credentials');

    const malformed = await client.post('/api/auth/login', '{not json');
    assert.equal(malformed.status, 400);

    await login(client);
    assert.ok(client.cookie.startsWith('mp_session='));

    const meAfter = await client.get('/api/auth/me');
    assert.equal(meAfter.json.authenticated, true);
    assert.equal(meAfter.json.user.login, 'admin');

    const data = await client.get('/api/admin/data');
    assert.equal(data.status, 200);
    assert.equal(data.json.meta.adminLogin, 'admin');
    assert.equal(data.json.pages.length, 9);
    assert.equal(data.json.staff.length, 10);
    assert.equal(data.json.news.length, 5);
    assert.deepEqual(data.json.applications, []);
    assert.equal(data.json.settings.discord_url, 'https://discord.com/');

    const crossOrigin = await client.post(
      '/api/admin/pages',
      { navTitle: 'Чужая вкладка' },
      { headers: { Origin: 'http://evil.example' } },
    );
    assert.equal(crossOrigin.status, 403);
    assert.equal(crossOrigin.json.error.code, 'forbidden');

    const crossOriginLogout = await client.post('/api/auth/logout', undefined, {
      headers: { Origin: 'http://evil.example' },
    });
    assert.equal(crossOriginLogout.status, 403);

    const logout = await client.post('/api/auth/logout');
    assert.equal(logout.status, 200);
    assert.equal(client.cookie, '');

    const afterLogout = await client.get('/api/admin/data');
    assert.equal(afterLogout.status, 401);
  } finally {
    await ctx.close();
  }
});

test('first admin receives generated password saved to credentials file', async () => {
  const ctx = await startApp({ adminPassword: undefined });
  try {
    assert.ok(ctx.app.adminInfo);
    assert.equal(ctx.app.adminInfo.generated, true);
    assert.match(ctx.app.adminInfo.password, /^MP-/);
    const credentialsFile = path.join(ctx.dataDir, 'ADMIN_CREDENTIALS.txt');
    assert.equal(ctx.app.adminInfo.credentialsFile, credentialsFile);
    const content = fs.readFileSync(credentialsFile, 'utf8');
    assert.match(content, /Логин:\s+admin/);
    assert.ok(content.includes(ctx.app.adminInfo.password));

    const client = createClient(ctx.baseUrl);
    await login(client, 'admin', ctx.app.adminInfo.password);
    const data = await client.get('/api/admin/data');
    assert.equal(data.status, 200);
  } finally {
    await ctx.close();
  }
});

/* ==========================================================================
   Вкладки и страницы
   ========================================================================== */

test('pages CRUD: creation, slugs, blocks, visibility, ordering and deletion rules', async () => {
  const ctx = await startApp();
  try {
    const client = createClient(ctx.baseUrl);
    await login(client);

    const created = await client.post('/api/admin/pages', {
      navTitle: 'Документы',
      heading: '',
      eyebrow: 'Полезное',
      subtitle: 'Бланки и формы подразделения',
      icon: 'folder',
      visible: true,
      slug: 'Документы',
    });
    assert.equal(created.status, 201);
    const page = created.json.item;
    assert.equal(page.kind, 'custom');
    assert.equal(page.slug, 'dokumenty');
    assert.equal(page.navTitle, 'Документы');
    assert.equal(page.heading, 'Документы');
    assert.equal(page.icon, 'folder');
    assert.equal(page.visible, true);
    assert.equal(page.isSystem, false);
    assert.equal(page.position, 9);
    assert.deepEqual(page.content, { blocks: [] });

    // Дубликат slug получает суффикс, зарезервированный slug — тоже.
    const duplicate = await client.post('/api/admin/pages', { navTitle: 'Ещё документы', slug: 'dokumenty', icon: 'file' });
    assert.equal(duplicate.status, 201);
    assert.equal(duplicate.json.item.slug, 'dokumenty-2');

    const reserved = await client.post('/api/admin/pages', { navTitle: 'Админка', slug: 'admin' });
    assert.equal(reserved.status, 201);
    assert.equal(reserved.json.item.slug, 'admin-2');

    // Некорректные данные.
    const missingTitle = await client.post('/api/admin/pages', { navTitle: '' });
    assert.equal(missingTitle.status, 422);
    const longTitle = await client.post('/api/admin/pages', { navTitle: 'а'.repeat(41) });
    assert.equal(longTitle.status, 422);
    const badIcon = await client.post('/api/admin/pages', { navTitle: 'Иконка', icon: 'not-an-icon' });
    assert.equal(badIcon.status, 201);
    assert.equal(badIcon.json.item.icon, 'file');

    const site = await client.get('/api/site');
    const publicPage = site.json.pages.find((item) => item.slug === 'dokumenty');
    assert.ok(publicPage);
    assert.equal(site.json.pages.some((item) => item.slug === 'dokumenty-2'), true);

    // Блочный контент.
    const blocks = [
      { type: 'text', title: 'Заголовок', text: 'Первый абзац\n\nВторой абзац' },
      { type: 'cards', title: 'Карточки', items: [{ icon: 'shield', title: 'Карточка', text: 'Текст' }] },
      { type: 'list', title: 'Список', items: ['Пункт 1', 'Пункт 2', '  '] },
      { type: 'quote', text: 'Цитата', author: 'Автор' },
      { type: 'notice', tone: 'warn', title: 'Важно', text: 'Текст заметки' },
    ];
    const withContent = await client.put(`/api/admin/pages/${page.id}`, { content: { blocks } });
    assert.equal(withContent.status, 200);
    const savedBlocks = withContent.json.item.content.blocks;
    assert.equal(savedBlocks.length, 5);
    assert.ok(savedBlocks.every((block) => typeof block.id === 'string' && block.id.length > 0));
    assert.equal(savedBlocks[0].text, 'Первый абзац\n\nВторой абзац');
    assert.equal(savedBlocks[1].items[0].icon, 'shield');
    assert.deepEqual(savedBlocks[2].items, ['Пункт 1', 'Пункт 2']);
    assert.equal(savedBlocks[4].tone, 'warn');

    const badBlockType = await client.put(`/api/admin/pages/${page.id}`, { content: { blocks: [{ type: 'unknown' }] } });
    assert.equal(badBlockType.status, 422);
    const tooManyBlocks = await client.put(`/api/admin/pages/${page.id}`, {
      content: { blocks: Array.from({ length: 51 }, () => ({ type: 'text', text: 'x' })) },
    });
    assert.equal(tooManyBlocks.status, 422);

    // Редактирование свойств и смена slug + скрытие.
    const updated = await client.put(`/api/admin/pages/${page.id}`, {
      navTitle: 'Документы и бланки',
      slug: 'docs',
      icon: 'folder',
      visible: false,
      heading: 'Бланки подразделения',
      eyebrow: 'Полезное',
      subtitle: 'Новое описание',
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.item.slug, 'docs');
    assert.equal(updated.json.item.visible, false);
    assert.equal(updated.json.item.navTitle, 'Документы и бланки');
    assert.equal(updated.json.item.content.blocks.length, 5);

    const siteAfterHide = await client.get('/api/site');
    assert.equal(siteAfterHide.json.pages.some((item) => item.id === page.id), false);
    const adminAfterHide = await client.get('/api/admin/data');
    assert.equal(adminAfterHide.json.pages.some((item) => item.id === page.id), true);

    // Контент системных сущностей нельзя менять через страницу.
    const staffPage = adminAfterHide.json.pages.find((item) => item.kind === 'staff');
    const staffContent = await client.put(`/api/admin/pages/${staffPage.id}`, { content: { blocks: [] } });
    assert.equal(staffContent.status, 422);
    assert.match(staffContent.json.error.message, /соответствующем разделе/);

    // Порядок вкладок (перемещаем последнюю созданную вкладку).
    const lastCreated = badIcon.json.item;
    const beforeMove = (await client.get('/api/admin/data')).json.pages.map((item) => item.id);
    assert.equal(beforeMove.at(-1), lastCreated.id);
    const movedUp = await client.post(`/api/admin/pages/${lastCreated.id}/move`, { direction: 'up' });
    assert.equal(movedUp.status, 200);
    assert.equal(movedUp.json.moved, true);
    const afterMove = (await client.get('/api/admin/data')).json.pages.map((item) => item.id);
    assert.equal(afterMove.at(-2), lastCreated.id);
    assert.equal(afterMove.at(-1), beforeMove.at(-2));

    const movedDown = await client.post(`/api/admin/pages/${lastCreated.id}/move`, { direction: 'down' });
    assert.equal(movedDown.json.moved, true);
    const topPage = afterMove[0];
    const movedTop = await client.post(`/api/admin/pages/${topPage}/move`, { direction: 'up' });
    assert.equal(movedTop.json.moved, false);
    const badDirection = await client.post(`/api/admin/pages/${lastCreated.id}/move`, { direction: 'left' });
    assert.equal(badDirection.status, 422);

    // Системную вкладку удалить нельзя.
    const homePage = adminAfterHide.json.pages.find((item) => item.kind === 'home');
    const deleteSystem = await client.delete(`/api/admin/pages/${homePage.id}`);
    assert.equal(deleteSystem.status, 403);
    assert.equal(deleteSystem.json.error.code, 'forbidden');

    // Пользовательские вкладки удаляются, включая созданные в этом тесте.
    for (const id of [page.id, duplicate.json.item.id, reserved.json.item.id, badIcon.json.item.id]) {
      const deleted = await client.delete(`/api/admin/pages/${id}`);
      assert.equal(deleted.status, 200);
    }
    const finalData = await client.get('/api/admin/data');
    assert.equal(finalData.json.pages.length, 9);
    const deleteAgain = await client.delete(`/api/admin/pages/${page.id}`);
    assert.equal(deleteAgain.status, 404);
    const missingUpdate = await client.put('/api/admin/pages/99999', { navTitle: 'Нет такой' });
    assert.equal(missingUpdate.status, 404);
  } finally {
    await ctx.close();
  }
});

/* ==========================================================================
   Главная, набор и заявки
   ========================================================================== */

test('home and recruitment content editing, applications flow and admin processing', async () => {
  const ctx = await startApp();
  try {
    const admin = createClient(ctx.baseUrl);
    await login(admin);

    const data = (await admin.get('/api/admin/data')).json;
    const homePage = data.pages.find((item) => item.kind === 'home');
    const recruitmentPage = data.pages.find((item) => item.kind === 'recruitment');

    const homeContent = {
      hero: {
        kicker: 'Тестовый надзаголовок',
        title: 'ПЕРВАЯ\nВТОРАЯ\nТРЕТЬЯ',
        text: 'Текст главной страницы',
        primaryLabel: 'Заявка',
        primaryUrl: '/recruitment',
        secondaryLabel: 'Устав',
        secondaryUrl: '/rules',
        cardTitle: 'Сводка',
        cardText: 'Текст сводки',
      },
      stats: [
        { value: '100', label: 'человек в строю' },
        { value: '', label: '' },
      ],
      featuresKicker: 'Направления',
      featuresTitle: 'Что мы делаем',
      features: [{ icon: 'shield', title: 'Патруль', text: 'Описание патруля' }],
      cta: {
        eyebrow: 'Призыв',
        title: 'Вступай',
        text: 'Текст призыва',
        buttonLabel: 'Заявка',
        buttonUrl: '/recruitment',
      },
    };
    const homeSaved = await admin.put(`/api/admin/pages/${homePage.id}`, { content: homeContent });
    assert.equal(homeSaved.status, 200);
    assert.equal(homeSaved.json.item.content.hero.title, 'ПЕРВАЯ\nВТОРАЯ\nТРЕТЬЯ');
    assert.equal(homeSaved.json.item.content.stats.length, 1);
    assert.equal(homeSaved.json.item.content.features[0].icon, 'shield');

    const badHomeUrl = await admin.put(`/api/admin/pages/${homePage.id}`, {
      content: { ...homeContent, hero: { ...homeContent.hero, primaryUrl: 'javascript:alert(1)' } },
    });
    assert.equal(badHomeUrl.status, 422);
    const badHomeShape = await admin.put(`/api/admin/pages/${homePage.id}`, { content: 'string' });
    assert.equal(badHomeShape.status, 422);

    const publicHome = (await admin.get('/api/site')).json.pages.find((item) => item.kind === 'home');
    assert.equal(publicHome.content.hero.kicker, 'Тестовый надзаголовок');
    assert.equal(publicHome.content.cta.buttonUrl, '/recruitment');

    // Закрываем набор и проверяем, что заявки не принимаются.
    const closed = await admin.put(`/api/admin/pages/${recruitmentPage.id}`, {
      content: {
        open: false,
        statusText: 'Набор закрыт',
        intro: 'Скоро объявим новый набор.',
        requirements: ['Возраст от 16 лет'],
        stages: [{ title: 'Заявка', text: 'Заполните форму' }],
        faq: [{ q: 'Когда набор?', a: 'Следите за новостями.' }],
        formNote: 'Ответ придёт в Discord.',
      },
    });
    assert.equal(closed.status, 200);
    assert.equal(closed.json.item.content.open, false);
    assert.equal(closed.json.item.content.statusText, 'Набор закрыт');

    const visitor = createClient(ctx.baseUrl);
    const closedApply = await visitor.post('/api/applications', validApplication());
    assert.equal(closedApply.status, 403);
    assert.equal(closedApply.json.error.code, 'recruitment_closed');

    const reopened = await admin.put(`/api/admin/pages/${recruitmentPage.id}`, {
      content: { ...closed.json.item.content, open: true, statusText: 'Набор открыт' },
    });
    assert.equal(reopened.status, 200);
    assert.equal(reopened.json.item.content.open, true);

    // Успешная заявка.
    const applied = await visitor.post('/api/applications', validApplication({ nickname: 'FirstRecruit' }));
    assert.equal(applied.status, 201);
    assert.equal(applied.json.ok, true);
    assert.match(applied.json.message, /Заявка отправлена/);

    // Ловушка для ботов: ответ успешный, но заявка не сохраняется.
    const honeypot = await visitor.post('/api/applications', validApplication({ nickname: 'Bot', website: 'http://spam.example' }));
    assert.equal(honeypot.status, 201);
    assert.equal(honeypot.json.ok, true);

    // Ошибка валидации.
    const invalid = await visitor.post('/api/applications', validApplication({ motivation: 'Мало' }));
    assert.equal(invalid.status, 422);
    assert.equal(invalid.json.error.code, 'validation_error');
    const missingNickname = await visitor.post('/api/applications', validApplication({ nickname: '' }));
    assert.equal(missingNickname.status, 422);

    const appsData = (await admin.get('/api/admin/data')).json.applications;
    assert.equal(appsData.length, 1);
    const app = appsData[0];
    assert.equal(app.nickname, 'FirstRecruit');
    assert.equal(app.status, 'new');
    assert.equal(app.adminNote, '');
    assert.equal(app.age, '21');
    assert.equal(app.experience, 'Опыт в патрульной службе на другом проекте.');

    // Обработка заявки администратором.
    const processed = await admin.put(`/api/admin/applications/${app.id}`, {
      status: 'accepted',
      adminNote: 'Принят после собеседования.',
    });
    assert.equal(processed.status, 200);
    assert.equal(processed.json.item.status, 'accepted');
    assert.equal(processed.json.item.adminNote, 'Принят после собеседования.');

    const partialUpdate = await admin.put(`/api/admin/applications/${app.id}`, { adminNote: 'Только заметка' });
    assert.equal(partialUpdate.status, 200);
    assert.equal(partialUpdate.json.item.status, 'accepted');
    assert.equal(partialUpdate.json.item.adminNote, 'Только заметка');

    const badStatus = await admin.put(`/api/admin/applications/${app.id}`, { status: 'hired' });
    assert.equal(badStatus.status, 422);
    const missingApp = await admin.put('/api/admin/applications/99999', { status: 'accepted' });
    assert.equal(missingApp.status, 404);

    // Скрытая вкладка набора тоже закрывает приём заявок.
    await admin.put(`/api/admin/pages/${recruitmentPage.id}`, { visible: false });
    const hiddenApply = await visitor.post('/api/applications', validApplication({ nickname: 'LateRecruit' }));
    assert.equal(hiddenApply.status, 403);
    assert.equal(hiddenApply.json.error.code, 'recruitment_closed');
    await admin.put(`/api/admin/pages/${recruitmentPage.id}`, { visible: true });

    const deleted = await admin.delete(`/api/admin/applications/${app.id}`);
    assert.equal(deleted.status, 200);
    const afterDelete = (await admin.get('/api/admin/data')).json.applications;
    assert.equal(afterDelete.length, 0);
    const deletedAgain = await admin.delete(`/api/admin/applications/${app.id}`);
    assert.equal(deletedAgain.status, 404);
  } finally {
    await ctx.close();
  }
});

test('public application rate limit returns 429 after the allowed attempts', async () => {
  const ctx = await startApp({ applyMaxAttempts: 2 });
  try {
    const client = createClient(ctx.baseUrl);
    const botBody = validApplication({ website: 'http://spam.example' });
    const first = await client.post('/api/applications', botBody);
    assert.equal(first.status, 201);
    const second = await client.post('/api/applications', botBody);
    assert.equal(second.status, 201);
    const third = await client.post('/api/applications', validApplication());
    assert.equal(third.status, 429);
    assert.equal(third.json.error.code, 'rate_limited');
  } finally {
    await ctx.close();
  }
});

/* ==========================================================================
   Личный состав
   ========================================================================== */

test('staff CRUD, ordering, visibility and image URL validation', async () => {
  const ctx = await startApp();
  try {
    const admin = createClient(ctx.baseUrl);
    await login(admin);

    const created = await admin.post('/api/admin/staff', {
      name: 'Иван Тестов',
      rank: 'Лейтенант',
      position: 'Патрульный офицер',
      subdivision: 'Патрульная служба',
      callsign: 'Тест',
      bio: 'Проверяет новые функции сайта.',
      photo: '',
      isCommand: false,
      active: true,
    });
    assert.equal(created.status, 201);
    const person = created.json.item;
    assert.equal(person.name, 'Иван Тестов');
    assert.equal(person.active, true);
    assert.equal(person.isCommand, false);
    assert.equal(person.photo, '');
    assert.equal(person.sortOrder, 10);

    const publicAfterCreate = (await admin.get('/api/site')).json.staff;
    assert.equal(publicAfterCreate.length, 11);
    assert.equal(publicAfterCreate.at(-1).name, 'Иван Тестов');

    const updated = await admin.put(`/api/admin/staff/${person.id}`, {
      active: false,
      isCommand: true,
      photo: 'https://example.com/photo.jpg',
      rank: 'Капитан',
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.item.active, false);
    assert.equal(updated.json.item.isCommand, true);
    assert.equal(updated.json.item.photo, 'https://example.com/photo.jpg');
    assert.equal(updated.json.item.rank, 'Капитан');
    assert.equal(updated.json.item.position, 'Патрульный офицер');

    const publicAfterHide = (await admin.get('/api/site')).json.staff;
    assert.equal(publicAfterHide.length, 10);
    assert.equal(publicAfterHide.some((item) => item.id === person.id), false);

    const localUploadPhoto = await admin.put(`/api/admin/staff/${person.id}`, { photo: '/uploads/photo.webp' });
    assert.equal(localUploadPhoto.status, 200);
    assert.equal(localUploadPhoto.json.item.photo, '/uploads/photo.webp');

    for (const photo of ['javascript:alert(1)', 'ftp://example.com/a.png', '/etc/passwd', 'not a url']) {
      const badPhoto = await admin.put(`/api/admin/staff/${person.id}`, { photo });
      assert.equal(badPhoto.status, 422, `photo "${photo}" must be rejected`);
    }

    const missingName = await admin.post('/api/admin/staff', { name: '' });
    assert.equal(missingName.status, 422);
    const shortName = await admin.post('/api/admin/staff', { name: 'А' });
    assert.equal(shortName.status, 422);
    const longName = await admin.post('/api/admin/staff', { name: 'а'.repeat(81) });
    assert.equal(longName.status, 422);

    const before = (await admin.get('/api/admin/data')).json.staff.map((item) => item.id);
    assert.equal(before.at(-1), person.id);
    const movedUp = await admin.post(`/api/admin/staff/${person.id}/move`, { direction: 'up' });
    assert.equal(movedUp.json.moved, true);
    const after = (await admin.get('/api/admin/data')).json.staff.map((item) => item.id);
    assert.equal(after.at(-2), person.id);
    assert.equal(after.at(-1), before.at(-2));
    const movedDown = await admin.post(`/api/admin/staff/${person.id}/move`, { direction: 'down' });
    assert.equal(movedDown.json.moved, true);
    const badDirection = await admin.post(`/api/admin/staff/${person.id}/move`, { direction: 'sideways' });
    assert.equal(badDirection.status, 422);

    const deleted = await admin.delete(`/api/admin/staff/${person.id}`);
    assert.equal(deleted.status, 200);
    assert.equal((await admin.get('/api/admin/data')).json.staff.length, 10);
    const deleteAgain = await admin.delete(`/api/admin/staff/${person.id}`);
    assert.equal(deleteAgain.status, 404);
    const missingUpdate = await admin.put('/api/admin/staff/99999', { name: 'Никто' });
    assert.equal(missingUpdate.status, 404);
  } finally {
    await ctx.close();
  }
});

/* ==========================================================================
   Иерархия подразделений
   ========================================================================== */

test('subdivisions hierarchy CRUD, ordering, cycles, visibility and staff linking', async () => {
  const ctx = await startApp();
  try {
    const admin = createClient(ctx.baseUrl);
    await login(admin);

    const siteSeed = (await admin.get('/api/site')).json;
    assert.equal(siteSeed.subdivisions.length, 8);
    const operations = siteSeed.subdivisions.find((item) => item.name === 'Оперативное управление');
    const operational = siteSeed.subdivisions.find((item) => item.name === 'Оперативный отдел');
    assert.ok(operations && operational);
    assert.equal(operational.parentId, operations.id);
    assert.equal(operational.depth, 1);
    const opsIndex = siteSeed.subdivisions.findIndex((item) => item.id === operations.id);
    assert.equal(siteSeed.subdivisions[opsIndex + 1].id, operational.id);
    assert.equal(siteSeed.subdivisions.find((item) => item.name === 'Академия').depth, 1);
    const patrol = siteSeed.subdivisions.find((item) => item.name === 'Патрульная служба');
    assert.ok(patrol);
    const seededPerson = siteSeed.staff.find((person) => person.name === 'Виктор Соколов');
    assert.ok(seededPerson.subdivisionId);
    assert.equal(seededPerson.subdivision, 'Командование');
    assert.equal(siteSeed.staff.find((person) => person.name === 'Тимур Ахметов').subdivisionId, siteSeed.subdivisions.find((item) => item.name === 'Кинологическая служба').id);

    const createdA = await admin.post('/api/admin/subdivisions', {
      name: 'Тестовое управление',
      shortName: 'ТУ',
      description: 'Проверка иерархии',
      icon: 'flag',
      parentId: null,
      visible: true,
    });
    assert.equal(createdA.status, 201);
    const unitA = createdA.json.item;
    assert.equal(unitA.parentId, null);
    assert.equal(unitA.icon, 'flag');
    assert.equal(unitA.visible, true);

    const createdB = await admin.post('/api/admin/subdivisions', { name: 'Тестовый отдел', parentId: unitA.id });
    assert.equal(createdB.status, 201);
    const unitB = createdB.json.item;
    const createdC = await admin.post('/api/admin/subdivisions', {
      name: 'Тестовое отделение',
      parentId: unitB.id,
      icon: 'not-real-icon',
    });
    assert.equal(createdC.status, 201);
    const unitC = createdC.json.item;
    assert.equal(unitC.icon, 'shield');

    const tree = (await admin.get('/api/admin/data')).json.subdivisions;
    const idxA = tree.findIndex((unit) => unit.id === unitA.id);
    assert.equal(tree[idxA + 1].id, unitB.id);
    assert.equal(tree[idxA + 1].depth, 1);
    assert.equal(tree[idxA + 2].id, unitC.id);
    assert.equal(tree[idxA + 2].depth, 2);

    assert.equal((await admin.post('/api/admin/subdivisions', { name: 'Сирота', parentId: 99999 })).status, 422);
    assert.equal((await admin.post('/api/admin/subdivisions', { name: '' })).status, 422);
    assert.equal((await admin.post('/api/admin/subdivisions', { name: 'А' })).status, 422);
    assert.equal((await admin.put(`/api/admin/subdivisions/${unitA.id}`, { parentId: unitA.id })).status, 422);
    assert.equal((await admin.put(`/api/admin/subdivisions/${unitA.id}`, { parentId: unitC.id })).status, 422);
    assert.equal((await admin.put('/api/admin/subdivisions/99999', { name: 'Никто' })).status, 404);

    const staffA = await admin.post('/api/admin/staff', { name: 'Тест Первый', subdivisionId: unitA.id });
    assert.equal(staffA.status, 201);
    assert.equal(staffA.json.item.subdivisionId, unitA.id);
    assert.equal(staffA.json.item.subdivision, 'Тестовое управление');
    const staffC = await admin.post('/api/admin/staff', { name: 'Тест Второй', subdivisionId: unitC.id });
    assert.equal(staffC.status, 201);
    assert.equal(staffC.json.item.subdivisionId, unitC.id);
    assert.equal((await admin.post('/api/admin/staff', { name: 'Тест Третий', subdivisionId: 99999 })).status, 422);

    // Совместимость: старое текстовое поле привязывается к подразделению с таким названием.
    const legacyKnown = await admin.post('/api/admin/staff', { name: 'Тест Наследие', subdivision: 'Патрульная служба' });
    assert.equal(legacyKnown.status, 201);
    assert.equal(legacyKnown.json.item.subdivisionId, patrol.id);
    const legacyUnknown = await admin.post('/api/admin/staff', { name: 'Тест Внештат', subdivision: 'Внештатная группа' });
    assert.equal(legacyUnknown.status, 201);
    assert.equal(legacyUnknown.json.item.subdivisionId, null);
    assert.equal(legacyUnknown.json.item.subdivision, 'Внештатная группа');

    const renamed = await admin.put(`/api/admin/subdivisions/${unitA.id}`, {
      name: 'Тестовое управление 2',
      shortName: 'ТУ2',
      description: 'Обновлено',
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.json.item.name, 'Тестовое управление 2');
    const dataAfterRename = (await admin.get('/api/admin/data')).json;
    const personAfterRename = dataAfterRename.staff.find((person) => person.id === staffA.json.item.id);
    assert.equal(personAfterRename.subdivision, 'Тестовое управление 2');

    const rootsBefore = dataAfterRename.subdivisions.filter((unit) => unit.parentId === null).map((unit) => unit.id);
    assert.equal(rootsBefore.at(-1), unitA.id);
    const movedUp = await admin.post(`/api/admin/subdivisions/${unitA.id}/move`, { direction: 'up' });
    assert.equal(movedUp.status, 200);
    assert.equal(movedUp.json.moved, true);
    const rootsAfter = (await admin.get('/api/admin/data')).json.subdivisions.filter((unit) => unit.parentId === null).map((unit) => unit.id);
    assert.equal(rootsAfter.at(-2), unitA.id);
    assert.equal(rootsAfter.at(-1), rootsBefore.at(-2));
    const movedTop = await admin.post(`/api/admin/subdivisions/${rootsAfter[0]}/move`, { direction: 'up' });
    assert.equal(movedTop.json.moved, false);
    const badMove = await admin.post(`/api/admin/subdivisions/${unitA.id}/move`, { direction: 'sideways' });
    assert.equal(badMove.status, 422);
    assert.equal((await admin.post('/api/admin/subdivisions/99999/move', { direction: 'up' })).status, 404);

    const hidden = await admin.put(`/api/admin/subdivisions/${unitB.id}`, { visible: false });
    assert.equal(hidden.status, 200);
    assert.equal(hidden.json.item.visible, false);
    const publicHidden = (await admin.get('/api/site')).json;
    assert.equal(publicHidden.subdivisions.some((unit) => unit.id === unitB.id || unit.id === unitC.id), false);
    assert.equal(publicHidden.subdivisions.some((unit) => unit.id === unitA.id), true);
    const adminHidden = (await admin.get('/api/admin/data')).json.subdivisions;
    assert.equal(adminHidden.find((unit) => unit.id === unitB.id).visible, false);
    assert.equal(adminHidden.some((unit) => unit.id === unitC.id), true);
    const shown = await admin.put(`/api/admin/subdivisions/${unitB.id}`, { visible: true });
    assert.equal(shown.json.item.visible, true);
    const publicShown = (await admin.get('/api/site')).json.subdivisions;
    assert.equal(publicShown.some((unit) => unit.id === unitB.id), true);
    assert.equal(publicShown.some((unit) => unit.id === unitC.id), true);

    // Перенос в корень и обратно под родителя с пересчётом глубины.
    const toRoot = await admin.put(`/api/admin/subdivisions/${unitB.id}`, { parentId: null });
    assert.equal(toRoot.status, 200);
    assert.equal(toRoot.json.item.parentId, null);
    const reparented = (await admin.get('/api/admin/data')).json.subdivisions;
    assert.equal(reparented.find((unit) => unit.id === unitB.id).depth, 0);
    assert.equal(reparented.find((unit) => unit.id === unitC.id).parentId, unitB.id);
    assert.equal(reparented.find((unit) => unit.id === unitC.id).depth, 1);
    const backUnderA = await admin.put(`/api/admin/subdivisions/${unitB.id}`, { parentId: unitA.id });
    assert.equal(backUnderA.status, 200);
    assert.equal(backUnderA.json.item.parentId, unitA.id);

    // Удаление A: B поднимается к родителю A (в корень), C остаётся дочерним B, сотрудники A отвязываются.
    assert.equal((await admin.delete(`/api/admin/subdivisions/${unitA.id}`)).status, 200);
    const afterDeleteA = (await admin.get('/api/admin/data')).json;
    assert.equal(afterDeleteA.subdivisions.find((unit) => unit.id === unitB.id).parentId, null);
    assert.equal(afterDeleteA.subdivisions.find((unit) => unit.id === unitC.id).parentId, unitB.id);
    const personAAfter = afterDeleteA.staff.find((person) => person.id === staffA.json.item.id);
    assert.equal(personAAfter.subdivisionId, null);
    assert.equal(personAAfter.subdivision, '');
    assert.equal((await admin.delete(`/api/admin/staff/${staffA.json.item.id}`)).status, 200);

    // Удаление B: C поднимается в корень, сотрудник C остаётся привязан.
    assert.equal((await admin.delete(`/api/admin/subdivisions/${unitB.id}`)).status, 200);
    const afterDeleteB = (await admin.get('/api/admin/data')).json;
    assert.equal(afterDeleteB.subdivisions.find((unit) => unit.id === unitC.id).parentId, null);
    assert.equal(afterDeleteB.subdivisions.find((unit) => unit.id === unitC.id).depth, 0);
    assert.equal(afterDeleteB.staff.find((person) => person.id === staffC.json.item.id).subdivisionId, unitC.id);
    const cleared = await admin.put(`/api/admin/staff/${staffC.json.item.id}`, { subdivisionId: null });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.json.item.subdivisionId, null);
    assert.equal(cleared.json.item.subdivision, '');

    assert.equal((await admin.delete(`/api/admin/subdivisions/${unitC.id}`)).status, 200);
    assert.equal((await admin.delete(`/api/admin/subdivisions/${unitC.id}`)).status, 404);

    const exported = await admin.get('/api/admin/export');
    assert.equal(exported.status, 200);
    assert.equal(exported.json.subdivisions.length, 8);
  } finally {
    await ctx.close();
  }
});

/* ==========================================================================
   Устав и законы
   ========================================================================== */

test('regulations and articles CRUD, ordering and public exposure', async () => {
  const ctx = await startApp();
  try {
    const admin = createClient(ctx.baseUrl);
    await login(admin);

    const list = await admin.get('/api/admin/regulations');
    assert.equal(list.status, 200);
    assert.equal(list.json.regulations.length, 9);

    const created = await admin.post('/api/admin/regulations', {
      kind: 'rules',
      title: 'Глава 6. Тестовая глава',
      description: 'Описание тестовой главы',
    });
    assert.equal(created.status, 201);
    const regulation = created.json.item;
    assert.equal(regulation.kind, 'rules');
    assert.equal(regulation.position, 5);
    assert.deepEqual(regulation.articles, []);

    const invalidKind = await admin.post('/api/admin/regulations', { kind: 'other', title: 'Неверный раздел' });
    assert.equal(invalidKind.status, 422);
    const shortTitle = await admin.post('/api/admin/regulations', { kind: 'laws', title: 'ab' });
    assert.equal(shortTitle.status, 422);
    const missingTitle = await admin.post('/api/admin/regulations', { kind: 'laws' });
    assert.equal(missingTitle.status, 422);

    const articleOne = await admin.post(`/api/admin/regulations/${regulation.id}/articles`, {
      number: '6.1',
      title: 'Первая статья',
      text: 'Текст первой статьи.',
    });
    assert.equal(articleOne.status, 201);
    assert.equal(articleOne.json.item.number, '6.1');
    assert.equal(articleOne.json.item.regulationId, regulation.id);

    const articleTwo = await admin.post(`/api/admin/regulations/${regulation.id}/articles`, {
      title: 'Вторая статья',
      text: 'Текст второй статьи.',
    });
    assert.equal(articleTwo.status, 201);
    assert.equal(articleTwo.json.item.number, '2');

    const emptyArticle = await admin.post(`/api/admin/regulations/${regulation.id}/articles`, { text: '   ' });
    assert.equal(emptyArticle.status, 422);
    const missingRegulation = await admin.post('/api/admin/regulations/99999/articles', { text: 'Текст' });
    assert.equal(missingRegulation.status, 404);

    const updatedArticle = await admin.put(`/api/admin/articles/${articleOne.json.item.id}`, {
      number: '6.1-а',
      title: 'Обновлённая статья',
      text: 'Обновлённый текст статьи.',
    });
    assert.equal(updatedArticle.status, 200);
    assert.equal(updatedArticle.json.item.number, '6.1-а');
    assert.equal(updatedArticle.json.item.title, 'Обновлённая статья');
    assert.equal(updatedArticle.json.item.text, 'Обновлённый текст статьи.');

    const badArticleUpdate = await admin.put(`/api/admin/articles/${articleOne.json.item.id}`, { text: '' });
    assert.equal(badArticleUpdate.status, 422);
    const partialArticle = await admin.put(`/api/admin/articles/${articleOne.json.item.id}`, { title: 'Только заголовок' });
    assert.equal(partialArticle.status, 200);
    assert.equal(partialArticle.json.item.title, 'Только заголовок');
    assert.equal(partialArticle.json.item.text, 'Обновлённый текст статьи.');
    assert.equal(partialArticle.json.item.number, '6.1-а');

    // Перестановка статей внутри главы.
    const movedArticle = await admin.post(`/api/admin/articles/${articleTwo.json.item.id}/move`, { direction: 'up' });
    assert.equal(movedArticle.status, 200);
    assert.equal(movedArticle.json.moved, true);
    let regs = (await admin.get('/api/admin/regulations')).json.regulations;
    let updatedReg = regs.find((item) => item.id === regulation.id);
    assert.deepEqual(
      updatedReg.articles.map((item) => item.id),
      [articleTwo.json.item.id, articleOne.json.item.id],
    );
    const articleTop = await admin.post(`/api/admin/articles/${articleTwo.json.item.id}/move`, { direction: 'up' });
    assert.equal(articleTop.json.moved, false);

    // Перестановка глав внутри раздела.
    const movedReg = await admin.post(`/api/admin/regulations/${regulation.id}/move`, { direction: 'up' });
    assert.equal(movedReg.json.moved, true);
    regs = (await admin.get('/api/admin/regulations')).json.regulations;
    const rules = regs.filter((item) => item.kind === 'rules');
    assert.equal(rules.at(-2).id, regulation.id);

    const renamed = await admin.put(`/api/admin/regulations/${regulation.id}`, {
      title: 'Глава 6. Переименованная глава',
      description: '',
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.json.item.title, 'Глава 6. Переименованная глава');
    assert.equal(renamed.json.item.description, '');

    const site = await admin.get('/api/site');
    const publicReg = site.json.regulations.find((item) => item.id === regulation.id);
    assert.ok(publicReg);
    assert.equal(publicReg.articles.length, 2);

    // Удаление статей и главы.
    const deletedArticle = await admin.delete(`/api/admin/articles/${articleOne.json.item.id}`);
    assert.equal(deletedArticle.status, 200);
    const deletedAgain = await admin.delete(`/api/admin/articles/${articleOne.json.item.id}`);
    assert.equal(deletedAgain.status, 404);

    const deletedReg = await admin.delete(`/api/admin/regulations/${regulation.id}`);
    assert.equal(deletedReg.status, 200);
    regs = (await admin.get('/api/admin/regulations')).json.regulations;
    assert.equal(regs.length, 9);
    assert.equal(regs.some((item) => item.id === regulation.id), false);
    const remainingArticle = await admin.put(`/api/admin/articles/${articleTwo.json.item.id}`, { title: 'Сирота' });
    assert.equal(remainingArticle.status, 404);
    const missingDelete = await admin.delete('/api/admin/regulations/99999');
    assert.equal(missingDelete.status, 404);
  } finally {
    await ctx.close();
  }
});

/* ==========================================================================
   Новости
   ========================================================================== */

test('news CRUD: drafts, publishing, pinning, slug uniqueness and validation', async () => {
  const ctx = await startApp();
  try {
    const admin = createClient(ctx.baseUrl);
    await login(admin);

    const created = await admin.post('/api/admin/news', {
      title: 'Новая новость для теста',
      excerpt: 'Краткое описание новости',
      body: '## Заголовок\n\nТекст **новости** и список:\n\n- пункт',
      cover: '/assets/news-1.svg',
      publishedAt: '2027-01-10T09:30:00.000Z',
      isPublished: false,
      isPinned: false,
    });
    assert.equal(created.status, 201);
    const draft = created.json.item;
    assert.equal(draft.slug, 'novaya-novost-dlya-testa');
    assert.equal(draft.isPublished, false);
    assert.equal(draft.isPinned, false);
    assert.equal(draft.publishedAt, '2027-01-10T09:30:00.000Z');
    assert.equal(draft.body, '## Заголовок\n\nТекст **новости** и список:\n\n- пункт');

    assert.equal((await admin.get('/api/site')).json.news.length, 4);
    assert.equal((await admin.get('/api/admin/data')).json.news.length, 6);

    const published = await admin.put(`/api/admin/news/${draft.id}`, {
      isPublished: true,
      isPinned: true,
      slug: 'custom-news',
      title: 'Опубликованная тестовая новость',
    });
    assert.equal(published.status, 200);
    assert.equal(published.json.item.slug, 'custom-news');
    assert.equal(published.json.item.isPublished, true);
    assert.equal(published.json.item.isPinned, true);
    assert.equal(published.json.item.excerpt, 'Краткое описание новости');
    assert.equal(published.json.item.cover, '/assets/news-1.svg');

    const siteNews = (await admin.get('/api/site')).json.news;
    assert.equal(siteNews.length, 5);
    assert.equal(siteNews[0].id, draft.id);
    assert.equal(siteNews[0].isPinned, true);

    const duplicate = await admin.post('/api/admin/news', {
      title: 'Вторая новость с тем же адресом',
      slug: 'custom-news',
    });
    assert.equal(duplicate.status, 201);
    assert.equal(duplicate.json.item.slug, 'custom-news-2');
    assert.equal(duplicate.json.item.isPublished, true);
    assert.equal(duplicate.json.item.excerpt, '');
    assert.equal(duplicate.json.item.cover, '');
    assert.ok(Date.parse(duplicate.json.item.publishedAt) > 0);

    // Валидация.
    const shortTitle = await admin.post('/api/admin/news', { title: 'ab' });
    assert.equal(shortTitle.status, 422);
    const badDate = await admin.post('/api/admin/news', { title: 'Новость с плохой датой', publishedAt: 'not-a-date' });
    assert.equal(badDate.status, 422);
    const badCover = await admin.post('/api/admin/news', { title: 'Новость с плохой обложкой', cover: 'javascript:alert(1)' });
    assert.equal(badCover.status, 422);
    const badDateUpdate = await admin.put(`/api/admin/news/${draft.id}`, { publishedAt: '2027-99-99' });
    assert.equal(badDateUpdate.status, 422);
    const longExcerpt = await admin.put(`/api/admin/news/${draft.id}`, { excerpt: 'а'.repeat(601) });
    assert.equal(longExcerpt.status, 422);

    // Смена обложки на загруженную и обратно на пустую.
    const coverUpdate = await admin.put(`/api/admin/news/${draft.id}`, { cover: '/uploads/cover.png' });
    assert.equal(coverUpdate.status, 200);
    assert.equal(coverUpdate.json.item.cover, '/uploads/cover.png');
    const clearedCover = await admin.put(`/api/admin/news/${draft.id}`, { cover: '' });
    assert.equal(clearedCover.status, 200);
    assert.equal(clearedCover.json.item.cover, '');

    const deleted = await admin.delete(`/api/admin/news/${draft.id}`);
    assert.equal(deleted.status, 200);
    // Остались 4 новости из начального наполнения и опубликованный дубликат.
    assert.equal((await admin.get('/api/site')).json.news.length, 5);
    await admin.delete(`/api/admin/news/${duplicate.json.item.id}`);
    assert.equal((await admin.get('/api/site')).json.news.length, 4);
    assert.equal((await admin.get('/api/admin/data')).json.news.length, 5);
    const deleteAgain = await admin.delete(`/api/admin/news/${draft.id}`);
    assert.equal(deleteAgain.status, 404);
    const missingUpdate = await admin.put('/api/admin/news/99999', { title: 'Нет такой новости' });
    assert.equal(missingUpdate.status, 404);
  } finally {
    await ctx.close();
  }
});

/* ==========================================================================
   Галерея
   ========================================================================== */

test('gallery CRUD: required image, ordering and validation', async () => {
  const ctx = await startApp();
  try {
    const admin = createClient(ctx.baseUrl);
    await login(admin);

    const created = await admin.post('/api/admin/gallery', {
      title: 'Тестовый кадр',
      description: 'Описание тестового кадра',
      image: '/assets/gallery-1.svg',
    });
    assert.equal(created.status, 201);
    const item = created.json.item;
    assert.equal(item.title, 'Тестовый кадр');
    assert.equal(item.image, '/assets/gallery-1.svg');
    assert.equal(item.position, 6);

    const siteGallery = (await admin.get('/api/site')).json.gallery;
    assert.equal(siteGallery.length, 7);
    assert.equal(siteGallery.at(-1).id, item.id);

    for (const payload of [
      { title: 'Без картинки' },
      { title: 'Пустая картинка', image: '' },
      { title: 'Плохая картинка', image: 'javascript:alert(1)' },
      { title: 'Картинка не по пути', image: '/etc/passwd' },
      { title: 'a', image: '/assets/gallery-1.svg' },
      { title: 'Слишком длинное название'.repeat(10), image: '/assets/gallery-1.svg' },
    ]) {
      const bad = await admin.post('/api/admin/gallery', payload);
      assert.equal(bad.status, 422, `payload ${JSON.stringify(payload)} must be rejected`);
    }

    const updated = await admin.put(`/api/admin/gallery/${item.id}`, {
      title: 'Обновлённый кадр',
      image: '/uploads/gallery-test.png',
      description: '',
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.item.title, 'Обновлённый кадр');
    assert.equal(updated.json.item.image, '/uploads/gallery-test.png');
    assert.equal(updated.json.item.description, '');

    const badUpdate = await admin.put(`/api/admin/gallery/${item.id}`, { image: '' });
    assert.equal(badUpdate.status, 422);

    const moved = await admin.post(`/api/admin/gallery/${item.id}/move`, { direction: 'up' });
    assert.equal(moved.status, 200);
    assert.equal(moved.json.moved, true);
    let gallery = (await admin.get('/api/site')).json.gallery;
    assert.equal(gallery.at(-2).id, item.id);
    assert.equal(gallery.at(-1).id, 6);
    const movedTop = await admin.post('/api/admin/gallery/1/move', { direction: 'up' });
    assert.equal(movedTop.json.moved, false);

    const deleted = await admin.delete(`/api/admin/gallery/${item.id}`);
    assert.equal(deleted.status, 200);
    gallery = (await admin.get('/api/site')).json.gallery;
    assert.equal(gallery.length, 6);
    const deleteAgain = await admin.delete(`/api/admin/gallery/${item.id}`);
    assert.equal(deleteAgain.status, 404);
    const missingUpdate = await admin.put('/api/admin/gallery/99999', { title: 'Нет такого кадра' });
    assert.equal(missingUpdate.status, 404);
  } finally {
    await ctx.close();
  }
});

/* ==========================================================================
   Загрузка изображений
   ========================================================================== */

test('image upload checks real file signatures, stores files and rejects SVG and fakes', async () => {
  const ctx = await startApp();
  try {
    const admin = createClient(ctx.baseUrl);
    const anonymous = createClient(ctx.baseUrl);
    await login(admin);

    const pngDataUrl = `data:image/png;base64,${PNG_1X1_BASE64}`;
    const unauth = await anonymous.post('/api/admin/upload', { dataUrl: pngDataUrl });
    assert.equal(unauth.status, 401);

    const uploadedPng = await admin.post('/api/admin/upload', { dataUrl: pngDataUrl });
    assert.equal(uploadedPng.status, 201);
    assert.equal(uploadedPng.json.ok, true);
    assert.match(uploadedPng.json.url, /^\/uploads\/[0-9a-f-]{36}\.png$/);
    const pngBytes = Buffer.from(PNG_1X1_BASE64, 'base64');
    assert.equal(uploadedPng.json.size, pngBytes.length);
    const storedName = uploadedPng.json.url.split('/').pop();
    const storedPath = path.join(ctx.dataDir, 'uploads', storedName);
    assert.equal(fs.existsSync(storedPath), true);
    assert.deepEqual(fs.readFileSync(storedPath), pngBytes);

    const served = await admin.get(uploadedPng.json.url);
    assert.equal(served.status, 200);
    assert.match(served.headers.get('content-type'), /image\/png/);
    assert.match(served.headers.get('cache-control'), /immutable/);

    // GIF, JPEG и WebP с корректными сигнатурами.
    const gifBase64 = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    const uploadedGif = await admin.post('/api/admin/upload', { dataUrl: `data:image/gif;base64,${gifBase64}` });
    assert.equal(uploadedGif.status, 201);
    assert.match(uploadedGif.json.url, /\.gif$/);

    const jpegBase64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]).toString('base64');
    const uploadedJpeg = await admin.post('/api/admin/upload', { dataUrl: `data:image/jpeg;base64,${jpegBase64}` });
    assert.equal(uploadedJpeg.status, 201);
    assert.match(uploadedJpeg.json.url, /\.jpg$/);

    const webpBuffer = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0x18, 0x00, 0x00, 0x00]),
      Buffer.from('WEBP'),
      Buffer.from('VP8 '),
      Buffer.alloc(12),
    ]);
    const uploadedWebp = await admin.post('/api/admin/upload', {
      dataUrl: `data:image/webp;base64,${webpBuffer.toString('base64')}`,
    });
    assert.equal(uploadedWebp.status, 201);
    assert.match(uploadedWebp.json.url, /\.webp$/);

    // SVG и подделки отклоняются.
    const svgDataUrl = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64')}`;
    const uploadedSvg = await admin.post('/api/admin/upload', { dataUrl: svgDataUrl });
    assert.equal(uploadedSvg.status, 422);

    const svgAsPng = await admin.post('/api/admin/upload', {
      dataUrl: `data:image/png;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64')}`,
    });
    assert.equal(svgAsPng.status, 422);

    const fakePng = await admin.post('/api/admin/upload', {
      dataUrl: `data:image/png;base64,${Buffer.from('this is definitely not a png').toString('base64')}`,
    });
    assert.equal(fakePng.status, 422);

    const notDataUrl = await admin.post('/api/admin/upload', { dataUrl: 'https://example.com/image.png' });
    assert.equal(notDataUrl.status, 422);
    const missing = await admin.post('/api/admin/upload', {});
    assert.equal(missing.status, 422);
    const emptyImage = await admin.post('/api/admin/upload', { dataUrl: 'data:image/png;base64,' });
    assert.equal(emptyImage.status, 422);

    // Другие типы файлов не принимаются.
    const htmlDataUrl = `data:text/html;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;
    const uploadedHtml = await admin.post('/api/admin/upload', { dataUrl: htmlDataUrl });
    assert.equal(uploadedHtml.status, 422);
  } finally {
    await ctx.close();
  }
});

/* ==========================================================================
   Настройки и экспорт
   ========================================================================== */

test('settings update, validation, demo defaults and export', async () => {
  const ctx = await startApp();
  try {
    const admin = createClient(ctx.baseUrl);
    await login(admin);

    const initial = (await admin.get('/api/admin/data')).json.settings;
    assert.equal(initial.site_name, 'ДОНБАСС ПОРОЖНЯК НЕ ГОНИ');
    assert.equal(initial.server_ip, 'play.amazinh-rp.ru');
    assert.equal(initial.discord_url, 'https://discord.com/');
    assert.equal(initial.server_status_tone, 'online');
    assert.equal(Object.keys(initial).length, 14);

    const updated = await admin.put('/api/admin/settings', {
      site_name: 'Тестовое название',
      site_tagline: 'Тестовый подзаголовок',
      server_ip: 'mc.example.ru',
      server_status: 'Сервер онлайн',
      server_status_tone: 'busy',
      topbar_note: 'Набор открыт',
      discord_url: 'https://discord.gg/example',
      vk_url: 'https://vk.com/example',
      telegram_url: 'https://t.me/example',
      youtube_url: '',
      footer_text: 'Тестовый подвал',
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.settings.site_name, 'Тестовое название');
    assert.equal(updated.json.settings.server_ip, 'mc.example.ru');
    assert.equal(updated.json.settings.server_status_tone, 'busy');
    assert.equal(updated.json.settings.discord_url, 'https://discord.gg/example');
    assert.equal(updated.json.settings.youtube_url, '');
    // Не переданные поля сохраняют прежние значения.
    assert.equal(updated.json.settings.site_description, initial.site_description);
    assert.equal(updated.json.settings.unit_name, initial.unit_name);

    const publicSettings = (await admin.get('/api/site')).json.settings;
    assert.equal(publicSettings.site_name, 'Тестовое название');
    assert.equal(publicSettings.discord_url, 'https://discord.gg/example');

    const validations = [
      [{ unknown_key: 'x' }, 422],
      [{ discord_url: 'javascript:alert(1)' }, 422],
      [{ vk_url: 'not-a-link' }, 422],
      [{ server_status_tone: 'green' }, 422],
      [{ site_name: '' }, 422],
      [{ site_description: 'а'.repeat(321) }, 422],
      [{ topbar_note: 'а'.repeat(121) }, 422],
    ];
    for (const [payload, status] of validations) {
      const bad = await admin.put('/api/admin/settings', payload);
      assert.equal(bad.status, status, `payload ${JSON.stringify(payload)} must fail`);
    }

    const arrayBody = await admin.put('/api/admin/settings', []);
    assert.equal(arrayBody.status, 400);

    // После ошибок настройки не изменились.
    const unchanged = (await admin.get('/api/admin/data')).json.settings;
    assert.equal(unchanged.site_name, 'Тестовое название');
    assert.equal(unchanged.discord_url, 'https://discord.gg/example');

    const exported = await admin.get('/api/admin/export');
    assert.equal(exported.status, 200);
    assert.equal(exported.json.site, 'amazinh-mp-site');
    assert.equal(exported.json.exportedBy, 'admin');
    assert.equal(exported.json.version, 1);
    assert.ok(Date.parse(exported.json.exportedAt) > 0);
    assert.equal(exported.json.settings.site_name, 'Тестовое название');
    assert.equal(exported.json.pages.length, 9);
    assert.equal(exported.json.pages.some((page) => Array.isArray(page.content?.blocks)), true);
    assert.equal(exported.json.subdivisions.length, 8);
    assert.equal(exported.json.staff.length, 10);
    assert.equal(exported.json.regulations.length, 9);
    assert.equal(exported.json.news.length, 5);
    assert.equal(exported.json.gallery.length, 6);
    assert.deepEqual(exported.json.applications, []);

    const anonymous = createClient(ctx.baseUrl);
    const unauthExport = await anonymous.get('/api/admin/export');
    assert.equal(unauthExport.status, 401);
  } finally {
    await ctx.close();
  }
});

/* ==========================================================================
   Учётные данные администратора
   ========================================================================== */

test('credentials change: login rename, password change and other session invalidation', async () => {
  const ctx = await startApp();
  try {
    const first = createClient(ctx.baseUrl);
    const second = createClient(ctx.baseUrl);
    await login(first);
    await login(second);
    assert.notEqual(first.cookie, second.cookie);

    const wrongCurrent = await first.put('/api/auth/credentials', {
      currentPassword: 'wrong-password',
      newPassword: 'NewPassword-123',
    });
    assert.equal(wrongCurrent.status, 422);

    const shortPassword = await first.put('/api/auth/credentials', {
      currentPassword: ADMIN_PASSWORD,
      newPassword: 'short',
    });
    assert.equal(shortPassword.status, 422);

    const badLogin = await first.put('/api/auth/credentials', {
      currentPassword: ADMIN_PASSWORD,
      login: 'ab',
    });
    assert.equal(badLogin.status, 422);
    const badChars = await first.put('/api/auth/credentials', {
      currentPassword: ADMIN_PASSWORD,
      login: 'Иван Админ',
    });
    assert.equal(badChars.status, 422);

    const renamed = await first.put('/api/auth/credentials', {
      currentPassword: ADMIN_PASSWORD,
      login: 'chief',
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.json.user.login, 'chief');

    const secondMe = await second.get('/api/auth/me');
    assert.equal(secondMe.json.authenticated, true);
    assert.equal(secondMe.json.user.login, 'chief');
    assert.equal((await second.get('/api/admin/data')).json.meta.adminLogin, 'chief');

    // Старый логин больше не работает, новый — работает.
    const oldLoginClient = createClient(ctx.baseUrl);
    const oldLogin = await oldLoginClient.post('/api/auth/login', { login: 'admin', password: ADMIN_PASSWORD });
    assert.equal(oldLogin.status, 401);
    const newLoginClient = createClient(ctx.baseUrl);
    await login(newLoginClient, 'chief', ADMIN_PASSWORD);

    const passwordChanged = await first.put('/api/auth/credentials', {
      currentPassword: ADMIN_PASSWORD,
      newPassword: 'NewPassword-123',
    });
    assert.equal(passwordChanged.status, 200);

    // Текущая сессия остаётся, остальные — завершаются.
    assert.equal((await first.get('/api/auth/me')).json.authenticated, true);
    assert.equal((await second.get('/api/auth/me')).json.authenticated, false);
    assert.equal((await newLoginClient.get('/api/auth/me')).json.authenticated, false);
    assert.equal((await second.get('/api/admin/data')).status, 401);

    const sameCurrent = await first.put('/api/auth/credentials', {
      currentPassword: 'NewPassword-123',
      login: 'chief',
    });
    assert.equal(sameCurrent.status, 200);

    const oldPasswordLogin = await createClient(ctx.baseUrl).post('/api/auth/login', {
      login: 'chief',
      password: ADMIN_PASSWORD,
    });
    assert.equal(oldPasswordLogin.status, 401);

    const newPasswordClient = createClient(ctx.baseUrl);
    await login(newPasswordClient, 'chief', 'NewPassword-123');
    assert.equal((await newPasswordClient.get('/api/admin/data')).status, 200);

    // Логин не чувствителен к регистру при входе, но сохраняет исходное написание.
    const caseClient = createClient(ctx.baseUrl);
    await login(caseClient, 'CHIEF', 'NewPassword-123');
  } finally {
    await ctx.close();
  }
});

test('login rate limiter blocks after too many failed attempts', async () => {
  const ctx = await startApp({ loginMaxAttempts: 3 });
  try {
    const client = createClient(ctx.baseUrl);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const failed = await client.post('/api/auth/login', { login: 'admin', password: 'wrong' });
      assert.equal(failed.status, 401);
    }
    const blocked = await client.post('/api/auth/login', { login: 'admin', password: ADMIN_PASSWORD });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.json.error.code, 'rate_limited');
  } finally {
    await ctx.close();
  }
});

test('data persists across app restarts and seed is not applied twice', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'amazinh-mp-persist-'));
  let app = createApp({ dataDir, adminPassword: ADMIN_PASSWORD });
  let server = http.createServer(app.handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const admin = createClient(baseUrl);
    await login(admin);
    const created = await admin.post('/api/admin/gallery', {
      title: 'Кадр для проверки сохранности',
      image: '/assets/gallery-1.svg',
    });
    assert.equal(created.status, 201);

    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
    app.close();

    app = createApp({ dataDir, adminPassword: ADMIN_PASSWORD });
    assert.equal(app.seeded, false);
    assert.equal(app.adminInfo, null);
    server = http.createServer(app.handler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const site = await createClient(baseUrl).get('/api/site');
    assert.equal(site.json.gallery.length, 7);
    assert.equal(site.json.gallery.at(-1).title, 'Кадр для проверки сохранности');
    assert.equal(site.json.staff.length, 10);
    assert.equal(site.json.subdivisions.length, 8);

    const relogin = createClient(baseUrl);
    await login(relogin);
    const data = await relogin.get('/api/admin/data');
    assert.equal(data.status, 200);
    assert.equal(data.json.gallery.length, 7);
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
    app.close();
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 40 });
  }
});
