import http from 'node:http';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';

const app = createApp();
const server = http.createServer(app.handler);

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Порт ${PORT} уже занят.`);
  } else {
    console.error('Не удалось запустить сервер:', error.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('ДОНБАСС ПОРОЖНЯК НЕ ГОНИ — сайт военной полиции Amazinh RP');
  console.log('────────────────────────────────────────────────────────────');
  console.log(`Сайт:          http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Админ-панель:  http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/admin`);
  console.log(`База данных:   ${app.dataDir}`);
  console.log('');
  if (HOST === '0.0.0.0') {
    console.log('Сервер слушает все сетевые интерфейсы (HOST=0.0.0.0).');
    console.log('');
  }
});

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.close(() => {
    try { app.close(); } catch { /* база уже закрыта */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
