
const $ = (id) => document.getElementById(id);

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Ошибка запроса');
  return data;
}

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

async function checkAuth() {
  try {
    await api('/api/admin/me');
    showAdmin();
  } catch {
    $('loginView').style.display = 'block';
    $('adminView').style.display = 'none';
    $('logoutBtn').style.display = 'none';
  }
}

function showAdmin() {
  $('loginView').style.display = 'none';
  $('adminView').style.display = 'block';
  $('logoutBtn').style.display = 'inline-block';
  loadAll();
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('loginMsg').textContent = 'Вход...';
  try {
    await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({
        login: $('loginInput').value,
        password: $('passInput').value
      })
    });
    $('loginMsg').textContent = '';
    showAdmin();
  } catch (err) {
    $('loginMsg').textContent = err.message;
  }
});

$('logoutBtn').addEventListener('click', async () => {
  await api('/api/admin/logout', { method: 'POST' });
  checkAuth();
});

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    $(btn.dataset.tab).classList.add('active');
  });
});

async function loadAll() {
  const data = await api('/api/admin/data');
  const s = data.settings || {};
  $('setTitle').value = s.site_title || '';
  $('setSubtitle').value = s.site_subtitle || '';
  $('setStatus').value = s.division_status || '';
  $('setAbout').value = s.about_text || '';

  $('staffAdminList').innerHTML = (data.staff || []).map((m) =>
    `<div class="admin-item">
      <div><strong>${esc(m.name)}</strong> — ${esc(m.rank)} • ${esc(m.position)} (${esc(m.discord || '—')}) [${esc(m.status)}]</div>
      <button onclick="delItem('staff', ${m.id})">Удалить</button>
    </div>`
  ).join('') || '<p>Пусто</p>';

  $('newsAdminList').innerHTML = (data.news || []).map((n) =>
    `<div class="admin-item">
      <div><strong>${esc(n.title)}</strong><br><small>${esc(n.content)}</small></div>
      <button onclick="delItem('news', ${n.id})">Удалить</button>
    </div>`
  ).join('') || '<p>Пусто</p>';

  $('appsAdminList').innerHTML = (data.applications || []).map((a) =>
    `<div class="admin-item">
      <div>
        <strong>${esc(a.name)}</strong> (возраст: ${esc(a.age || '—')}, контакт: ${esc(a.contact || '—')})<br>
        <small>${esc(a.reason)}</small><br>
        <span class="tag">${esc(a.status)}</span> • ${esc(a.created_at)}
      </div>
      <div class="btn-col">
        <button onclick="setAppStatus(${a.id}, 'Одобрена')">Одобрить</button>
        <button onclick="setAppStatus(${a.id}, 'Отклонена')">Отклонить</button>
        <button onclick="delItem('applications', ${a.id})">Удалить</button>
      </div>
    </div>`
  ).join('') || '<p>Заявок нет</p>';

  $('galAdminList').innerHTML = (data.gallery || []).map((g) =>
    `<div class="admin-item">
      <div><img src="${esc(g.image_url)}" class="thumb" alt=""> ${esc(g.title)}</div>
      <button onclick="delItem('gallery', ${g.id})">Удалить</button>
    </div>`
  ).join('') || '<p>Пусто</p>';
}

window.delItem = async function (type, id) {
  await api(`/api/admin/${type}/${id}`, { method: 'DELETE' });
  loadAll();
};

window.setAppStatus = async function (id, status) {
  await api(`/api/admin/applications/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ status })
  });
  loadAll();
};

$('saveSettingsBtn').addEventListener('click', async () => {
  await api('/api/admin/settings', {
    method: 'POST',
    body: JSON.stringify({
      site_title: $('setTitle').value,
      site_subtitle: $('setSubtitle').value,
      division_status: $('setStatus').value,
      about_text: $('setAbout').value
    })
  });
  $('settingsMsg').textContent = 'Сохранено!';
  setTimeout(() => ($('settingsMsg').textContent = ''), 2000);
});

$('addStaffBtn').addEventListener('click', async () => {
  await api('/api/admin/staff', {
    method: 'POST',
    body: JSON.stringify({
      name: $('staffName').value,
      rank: $('staffRank').value,
      position: $('staffPos').value,
      discord: $('staffDiscord').value,
      status: $('staffStatus').value
    })
  });
  $('staffName').value = $('staffRank').value = $('staffPos').value = $('staffDiscord').value = '';
  loadAll();
});

$('addNewsBtn').addEventListener('click', async () => {
  await api('/api/admin/news', {
    method: 'POST',
    body: JSON.stringify({
      title: $('newsTitle').value,
      image: $('newsImage').value,
      content: $('newsContent').value
    })
  });
  $('newsTitle').value = $('newsImage').value = $('newsContent').value = '';
  loadAll();
});

$('addGalBtn').addEventListener('click', async () => {
  await api('/api/admin/gallery', {
    method: 'POST',
    body: JSON.stringify({
      title: $('galTitle').value,
      image_url: $('galUrl').value
    })
  });
  $('galTitle').value = $('galUrl').value = '';
  loadAll();
});

checkAuth();
