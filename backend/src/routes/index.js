import { Router } from 'express';
import { datasetsRouter } from './datasets.js';

export const apiRouter = Router();

apiRouter.get('/health', (req, res) => {
  res.json({ ok: true, service: 'syngenx-backend-api' });
});

apiRouter.use(datasetsRouter);

