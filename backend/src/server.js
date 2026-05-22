import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';

import { env } from './util/env.js';
import { apiRouter } from './routes/index.js';

const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(
  cors({
    origin: env.WEB_ORIGIN,
    credentials: true,
  }),
);
app.use(express.json({ limit: '2mb' }));
app.use(morgan('dev'));

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: 'syngenx-backend',
    time: new Date().toISOString(),
  });
});

app.use('/api', apiRouter);

app.use((err, req, res, next) => {
  // eslint-disable-next-line no-console
  console.error(err);
  const status = err?.statusCode && Number.isFinite(err.statusCode) ? err.statusCode : 500;
  res.status(status).json({
    ok: false,
    error: err?.message ?? 'Internal server error',
    ...(err?.details ? { details: err.details } : {}),
  });
});

app.listen(env.PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`SynGenX backend listening on http://localhost:${env.PORT}`);
});

