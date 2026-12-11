import crypto from 'crypto';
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
    exposedHeaders: ['x-request-id', 'content-disposition'],
  }),
);
app.use((req, res, next) => {
  const reqId = req.headers['x-request-id'] || crypto.randomUUID();
  req.requestId = String(reqId);
  res.setHeader('x-request-id', req.requestId);
  next();
});
app.use(express.json({ limit: '2mb' }));
app.use(morgan('dev'));

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: 'datafabrix-backend',
    time: new Date().toISOString(),
  });
});

app.use('/api', apiRouter);

app.use((err, req, res, next) => {
  // eslint-disable-next-line no-console
  console.error(`[error] [req=${req?.requestId ?? '-'}]`, err);
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({
      ok: false,
      code: 'FILE_TOO_LARGE',
      error: 'Uploaded file exceeds the 50 MB size limit.',
      requestId: req?.requestId,
    });
  }
  if (err?.name === 'MulterError') {
    return res.status(400).json({
      ok: false,
      code: 'UPLOAD_ERROR',
      error: err.message || 'Invalid multipart upload.',
      requestId: req?.requestId,
    });
  }
  if (err?.name === 'ZodError' && Array.isArray(err.errors)) {
    const message = err.errors
      .map((e) => {
        const path = e.path?.length ? e.path.join('.') : 'request';
        return `${path}: ${e.message}`;
      })
      .join('; ');
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: message || 'Invalid request parameters.',
      details: err.errors,
      requestId: req?.requestId,
    });
  }
  const status = err?.statusCode && Number.isFinite(err.statusCode) ? err.statusCode : 500;
  res.status(status).json({
    ok: false,
    code: err?.code ?? (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'),
    error: status >= 500 ? 'Internal server error' : (err?.message ?? 'Request failed'),
    requestId: req?.requestId,
    ...(status < 500 && err?.details ? { details: err.details } : {}),
  });
});

app.listen(env.PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`DataFabriX backend listening on http://localhost:${env.PORT}`);
});
