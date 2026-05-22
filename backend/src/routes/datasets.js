import crypto from 'crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';

import { env } from '../util/env.js';
import { parseCsvPreview } from '../util/csv.js';
import { sanitizeFilename } from '../util/strings.js';
import { getSupabaseAdmin } from '../util/supabaseAdmin.js';
import { getFirestore } from '../util/firebase.js';
import {
  aiGenerateReport,
  aiGenerateSynthetic,
  aiProfileCsv,
  aiTrainModels,
  aiValidateSynthetic,
} from '../util/aiClient.js';
import { aiErrorMessage, aiErrorStatus } from '../util/axiosError.js';
import { columnNamesFromDataset, parseBody } from '../util/validate.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB (adjust in production)
  },
});

const UploadBodySchema = z.object({
  targetColumn: z.string().optional().nullable(),
});

export const datasetsRouter = Router();

datasetsRouter.post('/upload-dataset', upload.single('file'), async (req, res, next) => {
  try {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ ok: false, error: 'Missing file (form field: file)' });
    }
    if (!file.originalname.toLowerCase().endsWith('.csv')) {
      return res.status(400).json({ ok: false, error: 'Only CSV uploads are supported' });
    }

    const { targetColumn } = UploadBodySchema.parse(req.body ?? {});

    const buffer = file.buffer;
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

    const { columns, previewRows } = parseCsvPreview(buffer, { maxRows: 25 });

    const now = new Date();
    const safeName = sanitizeFilename(file.originalname);
    const objectKey = `uploads/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}_${safeName}`;

    const supabase = getSupabaseAdmin();

    const { error: storageError } = await supabase.storage
      .from(env.SUPABASE_DATASETS_BUCKET)
      .upload(objectKey, buffer, {
        contentType: file.mimetype || 'text/csv',
        upsert: false,
      });

    if (storageError) {
      return res.status(502).json({ ok: false, error: storageError.message });
    }

    // NOTE: user_id will be enforced once auth is wired (Step 5). For now, allow null in schema.
    const insert = {
      user_id: null,
      filename: file.originalname,
      storage_bucket: env.SUPABASE_DATASETS_BUCKET,
      storage_path: objectKey,
      row_count: null,
      column_count: columns.length,
      columns: columns.map((c) => ({ name: c })),
      target_column: targetColumn ?? null,
      dataset_hash: sha256,
      status: 'uploaded',
      updated_at: new Date().toISOString(),
    };

    const { data: created, error: dbError } = await supabase
      .from('datasets')
      .insert(insert)
      .select('*')
      .single();

    if (dbError) {
      return res.status(502).json({ ok: false, error: dbError.message });
    }

    // Mirror minimal dataset metadata to Firebase (if configured).
    try {
      const db = getFirestore();
      if (db) {
        await db
          .collection('datasets')
          .doc(created.id)
          .set(
            {
              filename: created.filename,
              createdAt: created.created_at ?? new Date().toISOString(),
              status: created.status,
              supabase: {
                bucket: created.storage_bucket,
                path: created.storage_path,
              },
            },
            { merge: true },
          );
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Failed to mirror dataset to Firebase', err);
    }

    // Fire-and-forget profiling with AI engine; failure should not block upload.
    try {
      const profile = await aiProfileCsv(buffer, file.originalname, targetColumn ?? null);
      if (profile?.ok) {
        const analysisInsert = {
          dataset_id: created.id,
          preprocessing_summary: profile.preprocessing_summary ?? null,
          analytics: profile.analytics ?? null,
          dataset_quality: profile.dataset_quality ?? null,
          insights: profile.insights ?? null,
        };
        await supabase.from('analysis_results').insert(analysisInsert);
        await supabase
          .from('datasets')
          .update({
            status: 'analyzed',
            row_count: profile.dataset?.info?.rows ?? null,
            column_count: profile.dataset?.info?.cols ?? columns.length,
          })
          .eq('id', created.id);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('AI profiling failed', err);
    }

    return res.json({
      ok: true,
      dataset: created,
      preview: {
        columns,
        rows: previewRows,
      },
    });
  } catch (err) {
    next(err);
  }
});

datasetsRouter.get('/datasets', async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('datasets')
      .select('id, created_at, filename, row_count, column_count, columns, target_column, status')
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) return res.status(502).json({ ok: false, error: error.message });
    return res.json({ ok: true, datasets: data ?? [] });
  } catch (err) {
    next(err);
  }
});

datasetsRouter.get('/analytics', async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const datasetId = req.query.datasetId;

    let id = datasetId;
    if (!id) {
      const { data: latest, error: latestError } = await supabase
        .from('datasets')
        .select('id')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (latestError) return res.status(502).json({ ok: false, error: latestError.message });
      if (!latest) return res.json({ ok: true, analytics: null });
      id = latest.id;
    }

    const { data, error } = await supabase
      .from('analysis_results')
      .select('id, created_at, preprocessing_summary, analytics, dataset_quality, insights')
      .eq('dataset_id', id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) return res.status(502).json({ ok: false, error: error.message });
    return res.json({ ok: true, datasetId: id, analytics: data });
  } catch (err) {
    next(err);
  }
});

datasetsRouter.post('/generate-synthetic-data', async (req, res, next) => {
  try {
    const BodySchema = z.object({
      datasetId: z.string().uuid(),
      rows: z.coerce.number().int().min(1).max(1_000_000).default(5000),
    });
    const { datasetId, rows } = BodySchema.parse(req.body ?? {});

    const supabase = getSupabaseAdmin();

    const { data: dataset, error: dsError } = await supabase
      .from('datasets')
      .select('id, filename, storage_bucket, storage_path')
      .eq('id', datasetId)
      .maybeSingle();
    if (dsError) return res.status(502).json({ ok: false, error: dsError.message });
    if (!dataset) return res.status(404).json({ ok: false, error: 'Dataset not found' });

    const download = await supabase.storage.from(dataset.storage_bucket).download(dataset.storage_path);
    if (download.error) {
      return res.status(502).json({ ok: false, error: download.error.message });
    }
    const arrayBuffer = await download.data.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const aiResult = await aiGenerateSynthetic(buffer, dataset.filename, rows);
    if (!aiResult?.ok) {
      return res.status(502).json({ ok: false, error: 'AI engine failed to generate synthetic data' });
    }

    let syntheticPath = null;
    let similarity = null;

    if (aiResult.csv_text) {
      const synthKey = `synthetic/${datasetId}/${crypto.randomUUID()}_${sanitizeFilename(
        dataset.filename.replace(/\.csv$/i, ''),
      )}_synthetic.csv`;
      const { error: upErr } = await supabase.storage
        .from(env.SUPABASE_SYNTHETIC_BUCKET)
        .upload(synthKey, Buffer.from(aiResult.csv_text, 'utf8'), {
          contentType: 'text/csv',
        });
      if (upErr) {
        return res.status(502).json({ ok: false, error: upErr.message });
      }
      syntheticPath = synthKey;

      // Validate similarity if possible.
      try {
        const synthBuffer = Buffer.from(aiResult.csv_text, 'utf8');
        const validation = await aiValidateSynthetic(buffer, dataset.filename, synthBuffer, `synthetic_${dataset.filename}`);
        similarity = validation.validation ?? null;
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('Synthetic validation failed', err);
      }
    }

    const insert = {
      dataset_id: datasetId,
      rows_requested: rows,
      storage_bucket: env.SUPABASE_SYNTHETIC_BUCKET,
      storage_path: syntheticPath,
      similarity,
    };
    const { data: created, error: dbError } = await supabase
      .from('synthetic_datasets')
      .insert(insert)
      .select('*')
      .single();
    if (dbError) return res.status(502).json({ ok: false, error: dbError.message });

    await supabase.from('datasets').update({ status: 'synthetic_generated' }).eq('id', datasetId);

    // Automatically kick off AutoML training using the original dataset.
    try {
      const { data: dsWithTarget } = await supabase
        .from('datasets')
        .select('id, filename, storage_bucket, storage_path, target_column')
        .eq('id', datasetId)
        .maybeSingle();
      if (dsWithTarget && dsWithTarget.target_column) {
        const download2 = await supabase.storage
          .from(dsWithTarget.storage_bucket)
          .download(dsWithTarget.storage_path);
        if (!download2.error) {
          const buf2 = Buffer.from(await download2.data.arrayBuffer());
          const trainResult = await aiTrainModels(
            buf2,
            dsWithTarget.filename,
            dsWithTarget.target_column,
            8,
          );
          if (trainResult?.ok) {
            const db = getFirestore();
            // Attach model results to latest analysis_results row.
            const { data: existing } = await supabase
              .from('analysis_results')
              .select('id, analytics')
              .eq('dataset_id', datasetId)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();
            if (existing) {
              const analytics = existing.analytics || {};
              analytics.models = trainResult.result;
              await supabase.from('analysis_results').update({ analytics }).eq('id', existing.id);
            }
            await supabase
              .from('datasets')
              .update({ status: 'models_trained' })
              .eq('id', datasetId);

            // Optionally mirror best-model info to Firebase.
            if (db && trainResult.result?.best_model) {
              await db
                .collection('datasets')
                .doc(datasetId)
                .set(
                  {
                    bestModel: trainResult.result.best_model,
                  },
                  { merge: true },
                );
            }
          }
        }
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('AutoML after synthetic generation failed', err);
    }

    return res.json({
      ok: true,
      synthetic: created,
      preview: aiResult.preview ?? null,
      meta: aiResult.meta ?? null,
      similarity,
    });
  } catch (err) {
    next(err);
  }
});

datasetsRouter.patch('/datasets/:id/target', async (req, res, next) => {
  try {
    const { id } = z.object({ id: z.string().uuid('Invalid dataset id') }).parse(req.params);
    const { targetColumn } = parseBody(
      z.object({
        targetColumn: z.string().min(1, 'targetColumn is required'),
      }),
      req.body,
    );

    const supabase = getSupabaseAdmin();
    const { data: dataset, error: dsError } = await supabase
      .from('datasets')
      .select('id, columns')
      .eq('id', id)
      .maybeSingle();
    if (dsError) return res.status(502).json({ ok: false, error: dsError.message });
    if (!dataset) return res.status(404).json({ ok: false, error: 'Dataset not found' });

    const colNames = columnNamesFromDataset(dataset);
    if (colNames.length && !colNames.includes(targetColumn)) {
      return res.status(400).json({
        ok: false,
        error: `Target column "${targetColumn}" is not in this dataset`,
        details: { availableColumns: colNames },
      });
    }

    const { error: updateError } = await supabase
      .from('datasets')
      .update({ target_column: targetColumn, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (updateError) return res.status(502).json({ ok: false, error: updateError.message });

    return res.json({ ok: true, target_column: targetColumn });
  } catch (err) {
    next(err);
  }
});

datasetsRouter.post('/train-models', async (req, res, next) => {
  try {
    const { datasetId, targetColumn: targetColumnBody, nTrials } = parseBody(
      z.object({
        datasetId: z.string().uuid('datasetId must be a valid UUID'),
        targetColumn: z.string().min(1).optional(),
        nTrials: z.coerce.number().int().min(1).max(50).default(15),
      }),
      req.body,
    );

    // eslint-disable-next-line no-console
    console.log('[train-models] request', {
      datasetId,
      nTrials,
      targetColumn: targetColumnBody ?? null,
    });

    const supabase = getSupabaseAdmin();

    const { data: dataset, error: dsError } = await supabase
      .from('datasets')
      .select('id, filename, storage_bucket, storage_path, target_column, columns')
      .eq('id', datasetId)
      .maybeSingle();
    if (dsError) return res.status(502).json({ ok: false, error: dsError.message });
    if (!dataset) return res.status(404).json({ ok: false, error: 'Dataset not found' });

    const colNames = columnNamesFromDataset(dataset);
    const targetColumn = (targetColumnBody || dataset.target_column || '').trim();
    if (!targetColumn) {
      return res.status(400).json({
        ok: false,
        error:
          'Target column is required. Select a target on the Model Training page or set it when uploading.',
        details: { field: 'targetColumn', availableColumns: colNames },
      });
    }
    if (colNames.length && !colNames.includes(targetColumn)) {
      return res.status(400).json({
        ok: false,
        error: `Target column "${targetColumn}" is not in this dataset`,
        details: { field: 'targetColumn', availableColumns: colNames },
      });
    }

    if (targetColumn !== dataset.target_column) {
      const { error: targetUpdateError } = await supabase
        .from('datasets')
        .update({ target_column: targetColumn, updated_at: new Date().toISOString() })
        .eq('id', datasetId);
      if (targetUpdateError) {
        // eslint-disable-next-line no-console
        console.warn('[train-models] failed to persist target_column', targetUpdateError);
      }
    }

    const download = await supabase.storage.from(dataset.storage_bucket).download(dataset.storage_path);
    if (download.error) return res.status(502).json({ ok: false, error: download.error.message });
    const arrayBuffer = await download.data.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    let aiResult;
    try {
      aiResult = await aiTrainModels(buffer, dataset.filename, targetColumn, nTrials);
    } catch (aiErr) {
      // eslint-disable-next-line no-console
      console.error('[train-models] AI engine error', {
        datasetId,
        status: aiErr?.response?.status,
        data: aiErr?.response?.data,
      });
      const status = aiErrorStatus(aiErr);
      return res.status(status).json({ ok: false, error: aiErrorMessage(aiErr) });
    }
    if (!aiResult?.ok) {
      return res.status(502).json({ ok: false, error: 'AI engine failed to train models' });
    }

    // Optionally attach model results to latest analysis_results row.
    try {
      const { data: existing } = await supabase
        .from('analysis_results')
        .select('id, analytics')
        .eq('dataset_id', datasetId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existing) {
        const analytics = existing.analytics || {};
        analytics.models = aiResult.result;
        await supabase.from('analysis_results').update({ analytics }).eq('id', existing.id);
      }
      await supabase.from('datasets').update({ status: 'models_trained' }).eq('id', datasetId);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Failed to persist model results', err);
    }

    return res.json({ ok: true, result: aiResult.result });
  } catch (err) {
    next(err);
  }
});

datasetsRouter.post('/datasets/:id/report', async (req, res, next) => {
  try {
    const paramsSchema = z.object({ id: z.string().uuid() });
    const { id } = paramsSchema.parse(req.params);

    const supabase = getSupabaseAdmin();
    const { data: dataset, error: dsError } = await supabase
      .from('datasets')
      .select('id, filename, storage_bucket, storage_path, target_column')
      .eq('id', id)
      .maybeSingle();
    if (dsError) return res.status(502).json({ ok: false, error: dsError.message });
    if (!dataset) return res.status(404).json({ ok: false, error: 'Dataset not found' });

    const download = await supabase.storage.from(dataset.storage_bucket).download(dataset.storage_path);
    if (download.error) return res.status(502).json({ ok: false, error: download.error.message });
    const arrayBuffer = await download.data.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const aiResult = await aiGenerateReport(buffer, dataset.filename, dataset.target_column ?? null, {
      includeSynthetic: true,
      syntheticRows: 5000,
    });
    if (!aiResult?.ok) {
      return res.status(502).json({ ok: false, error: 'AI engine failed to generate report' });
    }

    const pdfBase64 = aiResult.report?.base64;
    if (!pdfBase64) {
      return res.status(502).json({ ok: false, error: 'AI engine did not return a report payload' });
    }
    const pdfBuffer = Buffer.from(pdfBase64, 'base64');

    const key = `reports/${id}/${crypto.randomUUID()}_report.pdf`;
    const { error: uploadError } = await supabase.storage
      .from(env.SUPABASE_REPORTS_BUCKET)
      .upload(key, pdfBuffer, { contentType: 'application/pdf' });
    if (uploadError) return res.status(502).json({ ok: false, error: uploadError.message });

    const reportInsert = {
      dataset_id: id,
      storage_bucket: env.SUPABASE_REPORTS_BUCKET,
      storage_path: key,
      report_meta: aiResult.report?.meta ?? null,
    };
    const { data: report, error: repError } = await supabase
      .from('reports')
      .insert(reportInsert)
      .select('*')
      .single();
    if (repError) return res.status(502).json({ ok: false, error: repError.message });

    await supabase.from('datasets').update({ status: 'report_ready' }).eq('id', id);

    return res.json({ ok: true, report });
  } catch (err) {
    next(err);
  }
});

datasetsRouter.get('/download-report', async (req, res, next) => {
  try {
    const QuerySchema = z.object({
      datasetId: z.string().uuid().optional(),
    });
    const { datasetId } = QuerySchema.parse(req.query);
    const supabase = getSupabaseAdmin();

    let filter = supabase
      .from('reports')
      .select('id, dataset_id, storage_bucket, storage_path, created_at, report_meta')
      .order('created_at', { ascending: false })
      .limit(1);
    if (datasetId) {
      filter = filter.eq('dataset_id', datasetId);
    }
    const { data: report, error } = await filter.maybeSingle();
    if (error) return res.status(502).json({ ok: false, error: error.message });
    if (!report) return res.status(404).json({ ok: false, error: 'Report not found' });

    const { data: signed, error: urlError } = await supabase.storage
      .from(report.storage_bucket)
      .createSignedUrl(report.storage_path, 60 * 60);
    if (urlError) return res.status(502).json({ ok: false, error: urlError.message });

    return res.json({
      ok: true,
      report,
      downloadUrl: signed.signedUrl,
    });
  } catch (err) {
    next(err);
  }
});

datasetsRouter.get('/download-synthetic', async (req, res, next) => {
  try {
    const QuerySchema = z.object({
      datasetId: z.string().uuid().optional(),
    });
    const { datasetId } = QuerySchema.parse(req.query);
    const supabase = getSupabaseAdmin();

    if (!datasetId) {
      return res.status(400).json({ ok: false, error: 'datasetId is required' });
    }

    const { data: synth, error } = await supabase
      .from('synthetic_datasets')
      .select('id, dataset_id, storage_bucket, storage_path, created_at, rows_requested, similarity')
      .eq('dataset_id', datasetId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return res.status(502).json({ ok: false, error: error.message });
    if (!synth || !synth.storage_path) {
      return res.status(404).json({ ok: false, error: 'Synthetic dataset not found' });
    }

    const { data: signed, error: urlError } = await supabase.storage
      .from(synth.storage_bucket)
      .createSignedUrl(synth.storage_path, 60 * 60);
    if (urlError) return res.status(502).json({ ok: false, error: urlError.message });

    return res.json({ ok: true, synthetic: synth, downloadUrl: signed.signedUrl });
  } catch (err) {
    next(err);
  }
});

