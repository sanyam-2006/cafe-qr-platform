import 'dotenv/config';
import http from 'node:http';
import { createApp } from './app';
import { initRealtime } from './realtime/socket';

const port = Number(process.env.PORT) || 4000;
const app = createApp();
const server = http.createServer(app);

initRealtime(server);

server.listen(port, '0.0.0.0', () => {
  console.log(`Cafe QR API listening on http://localhost:${port}`);
});
