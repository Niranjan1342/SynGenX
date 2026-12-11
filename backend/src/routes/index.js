import { Router } from 'express';
import { datasetsRouter } from './datasets.js';
import { modelsRouter } from './models.js';

export const apiRouter = Router();

apiRouter.get('/health', (req, res) => {
  res.json({ ok: true, service: 'datafabrix-backend-api' });
});

apiRouter.use(datasetsRouter);
apiRouter.use(modelsRouter);

