import cors from 'cors';
import express from 'express';
import { adminRouter } from './routes/admin';
import { ownerRouter } from './routes/owner';
import { publicRouter } from './routes/public';

export function createApp() {
  const app = express();

  app.use(cors({ origin: '*' }));
  app.use(express.json({ limit: '2mb' }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'cafe-qr-api' });
  });

  app.use('/api/public', publicRouter);
  app.use('/api/owner', ownerRouter);
  app.use('/api/admin', adminRouter);

  return app;
}
