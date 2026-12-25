import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

// Если рядом с проектом есть файл .env, загружаем его и при обычном запуске
// `node server/index.js` (например, на хостинге). Уже заданные переменные
// окружения (PORT, HOST/IP хостинга) имеют приоритет и не перезаписываются.
const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(envPath);
  } catch {
    // Повреждённый .env не должен мешать запуску сервера.
  }
}

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || process.env.IP || '127.0.0.1';

if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error('Некорректный порт в переменной PORT');
  process.exit(1);
}

const app = createApp();
const server = http.createServer(app.handler);

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Порт ${port} уже занят. Остановите другой сервер или укажите другой PORT в файле .env.`);
  } else {
    console.error('Не удалось запустить сервер:', error.message);
  }
  process.exit(1);
});

server.listen(port, host, () => {
  const displayHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
  const baseUrl = `http://${displayHost}:${port}`;
  console.log('');
  console.log('  ДОНБАСС ПОРОЖНЯК НЕ ГОНИ — сайт военной полиции Amazinh RP');
  console.log('  ────────────────────────────────────────────────────────────');
  console.log(`  Сайт:          ${baseUrl}`);
  console.log(`  Админ-панель:  ${baseUrl}/admin`);
  console.log(`  База данных:   ${app.dataDir}`);
  console.log('');

  if (app.seeded) {
    console.log('  База создана и заполнена демонстрационным содержимым.');
  }
  if (app.adminInfo) {
    console.log(`  Создан администратор: ${app.adminInfo.login}`);
    if (app.adminInfo.generated) {
      console.log(`  Пароль: ${app.adminInfo.password}`);
      console.log(`  Пароль также сохранён в файл: ${app.adminInfo.credentialsFile}`);
      console.log('  Смените пароль в разделе «Настройки сайта» после первого входа.');
    } else {
      console.log('  Пароль взят из переменной окружения ADMIN_PASSWORD.');
    }
    console.log('');
  }
  if (host === '0.0.0.0') {
    console.log('  Сервер слушает все сетевые интерфейсы (HOST=0.0.0.0).');
    console.log('');
  }
});

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.close(() => {
    try {
      app.close();
    } catch {
      // База уже закрыта — ничего страшного.
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
