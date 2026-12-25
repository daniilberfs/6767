import http from 'node:http';
import { createApp } from '../app.js';

const { handler, db, dataDir } = createApp();
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

http.createServer(handler).listen(PORT, HOST, () => {
  console.log(`Server running on http://${HOST}:${PORT}`);
  console.log(`Database: ${dataDir}/amazinh-mp.db`);
});
