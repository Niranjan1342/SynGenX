import { Router } from 'express';
import { z } from 'zod';

import {
  aiDeployModel,
  aiExportModelStream,
  aiGetDeployment,
  aiGetModelMetadata,
  aiPredict,
} from '../util/aiClient.js';
import { aiErrorMessage, aiErrorStatus } from '../util/axiosError.js';
import { parseBody } from '../util/validate.js';

const ModelIdSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{8,128}$/, 'Invalid modelId format');

export const modelsRouter = Router();

modelsRouter.get('/models/deployment', async (req, res) => {
  try {
    const data = await aiGetDeployment();
    return res.json({
      ok: true,
      deployed: Boolean(data?.deployed),
      deployment: data?.deployment ?? null,
      endpoint: '/api/models/predict',
    });
  } catch (err) {
    return res.status(aiErrorStatus(err)).json({ ok: false, error: aiErrorMessage(err) });
  }
});

modelsRouter.post('/models/deploy', async (req, res, next) => {
  try {
    const { modelId } = parseBody(
      z.object({
        modelId: ModelIdSchema,
      }),
      req.body,
    );

    const data = await aiDeployModel(modelId);
    if (!data?.ok) {
      return res.status(502).json({ ok: false, error: 'AI engine failed to deploy model' });
    }
    return res.json({
      ok: true,
      deployment: data.deployment,
      endpoint: '/api/models/predict',
    });
  } catch (err) {
    if (err?.statusCode) return next(err);
    return res.status(aiErrorStatus(err)).json({ ok: false, error: aiErrorMessage(err) });
  }
});

modelsRouter.post('/models/predict', async (req, res, next) => {
  try {
    const BodySchema = z
      .object({
        records: z.array(z.record(z.any())).min(1).max(1000).optional(),
        features: z.record(z.any()).optional(),
      })
      .refine((v) => v.records !== undefined || v.features !== undefined, {
        message: "Provide either 'records' (non-empty array) or 'features' (object)",
      });

    const parsed = parseBody(BodySchema, req.body);
    const data = await aiPredict(parsed);
    return res.json(data);
  } catch (err) {
    if (err?.statusCode) return next(err);
    return res.status(aiErrorStatus(err)).json({ ok: false, error: aiErrorMessage(err) });
  }
});

modelsRouter.get('/models/:modelId/metadata', async (req, res, next) => {
  try {
    const { modelId } = parseBody(z.object({ modelId: ModelIdSchema }), req.params);
    const data = await aiGetModelMetadata(modelId);
    return res.json(data);
  } catch (err) {
    if (err?.statusCode) return next(err);
    return res.status(aiErrorStatus(err)).json({ ok: false, error: aiErrorMessage(err) });
  }
});

modelsRouter.get('/models/:modelId/export', async (req, res, next) => {
  try {
    const { modelId } = parseBody(z.object({ modelId: ModelIdSchema }), req.params);
    const upstream = await aiExportModelStream(modelId);

    const disposition =
      upstream.headers['content-disposition'] || `attachment; filename="${modelId}.pkl"`;
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', disposition);

    upstream.data.on('error', (streamErr) => {
      if (!res.headersSent) {
        res.status(502).json({ ok: false, error: streamErr.message || 'Export stream failed' });
      } else {
        res.end();
      }
    });

    upstream.data.pipe(res);
  } catch (err) {
    if (err?.statusCode) return next(err);
    return res.status(aiErrorStatus(err)).json({ ok: false, error: aiErrorMessage(err) });
  }
});
