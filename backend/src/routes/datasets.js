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
  aiAnalyzeIntelligence,
  aiAskDatasetAssistant,
  aiComprehensiveAnalytics,
  aiGenerateReport,
  aiGenerateSynthetic,
  aiInspectColumns,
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

const profilingStatusMap = new Map();

function setProfilingState(datasetId, state) {
  profilingStatusMap.set(datasetId, { ...state, updatedAt: Date.now() });
  if (profilingStatusMap.size > 500) {
    const oldestKey = profilingStatusMap.keys().next().value;
    if (oldestKey) profilingStatusMap.delete(oldestKey);
  }
}

function classifyStorageError(storageError) {
  const msg = String(storageError?.message || 'Storage upload failed');
  const lower = msg.toLowerCase();
  if (lower.includes('bucket') && lower.includes('not found')) {
    return {
      status: 502,
      code: 'STORAGE_BUCKET_NOT_FOUND',
      error: `Storage bucket "${env.SUPABASE_DATASETS_BUCKET}" does not exist. Create it in Supabase Storage.`,
    };
  }
  if (lower.includes('row-level security') || lower.includes('policy') || lower.includes('unauthorized') || lower.includes('permission') || storageError?.statusCode === '403') {
    return {
      status: 403,
      code: 'STORAGE_PERMISSION_DENIED',
      error: `Permission denied when uploading to Supabase Storage: ${msg}`,
    };
  }
  if (lower.includes('invalid') && (lower.includes('key') || lower.includes('jwt') || lower.includes('token'))) {
    return {
      status: 502,
      code: 'STORAGE_INVALID_CREDENTIALS',
      error: 'Invalid Supabase credentials configured on the backend.',
    };
  }
  return {
    status: 502,
    code: 'STORAGE_UPLOAD_FAILED',
    error: msg,
  };
}

async function runBackgroundProfiling(datasetId, buffer, filename, targetColumn, reqId, fallbackCols) {
  const startedAt = Date.now();
  setProfilingState(datasetId, { status: 'running', error: null, requestId: reqId });
  try {
    const supabase = getSupabaseAdmin();
    const profile = await aiProfileCsv(buffer, filename, targetColumn ?? null, reqId);
    if (!profile?.ok) {
      const msg = 'AI engine did not return a valid profile response.';
      setProfilingState(datasetId, { status: 'failed', error: msg, requestId: reqId });
      return;
    }

    const { error: anErr } = await supabase.from('analysis_results').insert({
      dataset_id: datasetId,
      preprocessing_summary: profile.preprocessing_summary ?? null,
      analytics: profile.analytics ?? null,
      dataset_quality: profile.dataset_quality ?? null,
      insights: profile.insights ?? null,
    });
    if (anErr) {
      throw new Error(`Failed to persist profiling results: ${anErr.message}`);
    }

    const { error: upErr } = await supabase
      .from('datasets')
      .update({
        status: 'analyzed',
        row_count: profile.dataset?.info?.rows ?? null,
        column_count: profile.dataset?.info?.cols ?? fallbackCols,
        updated_at: new Date().toISOString(),
      })
      .eq('id', datasetId);
    if (upErr) {
      throw new Error(`Failed to update dataset status: ${upErr.message}`);
    }

    setProfilingState(datasetId, { status: 'completed', error: null, requestId: reqId });
    // eslint-disable-next-line no-console
    console.log('[upload-dataset] background profiling completed', {
      requestId: reqId,
      datasetId,
      elapsedMs: Date.now() - startedAt,
    });
  } catch (err) {
    const errMsg = aiErrorMessage(err);
    setProfilingState(datasetId, { status: 'failed', error: errMsg, requestId: reqId });
    // eslint-disable-next-line no-console
    console.error('[upload-dataset] background profiling failed', {
      requestId: reqId,
      datasetId,
      elapsedMs: Date.now() - startedAt,
      status: err?.response?.status ?? null,
      error: errMsg,
    });
  }
}

const ALLOWED_CSV_MIMES = new Set([
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
  'text/plain',
  'application/octet-stream',
  '',
]);

datasetsRouter.post('/upload-dataset', upload.single('file'), async (req, res, next) => {
  const reqId = req.requestId ?? '-';
  const startedAt = Date.now();
  try {
    const file = req.file;
    if (!file) {
      return res.status(400).json({
        ok: false,
        code: 'MISSING_FILE',
        error: 'Missing file (form field: file)',
        requestId: reqId,
      });
    }
    if (!file.originalname.toLowerCase().endsWith('.csv')) {
      return res.status(400).json({
        ok: false,
        code: 'UNSUPPORTED_FILE_TYPE',
        error: 'Only CSV uploads (.csv) are supported.',
        requestId: reqId,
      });
    }
    const mime = (file.mimetype || '').toLowerCase().split(';')[0].trim();
    if (!ALLOWED_CSV_MIMES.has(mime)) {
      return res.status(400).json({
        ok: false,
        code: 'UNSUPPORTED_MIME_TYPE',
        error: `Unsupported file MIME type "${file.mimetype}". Please upload a CSV file.`,
        requestId: reqId,
      });
    }

    const { targetColumn } = UploadBodySchema.parse(req.body ?? {});

    const buffer = file.buffer;
    const { columns, previewRows } = parseCsvPreview(buffer, { maxRows: 25 });
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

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
      const mapped = classifyStorageError(storageError);
      return res.status(mapped.status).json({
        ok: false,
        code: mapped.code,
        error: mapped.error,
        requestId: reqId,
      });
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
      // Clean up orphaned storage file so partial failures leave no stale artifacts.
      await supabase.storage
        .from(env.SUPABASE_DATASETS_BUCKET)
        .remove([objectKey])
        .catch(() => {});
      return res.status(502).json({
        ok: false,
        code: 'DATASET_DB_INSERT_FAILED',
        error: dbError.message,
        requestId: reqId,
      });
    }

    // Mirror minimal dataset metadata to Firebase (non-blocking).
    try {
      const db = getFirestore();
      if (db) {
        void db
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
          )
          .catch((err) => {
            // eslint-disable-next-line no-console
            console.error(`[upload-dataset] Firebase mirror failed [req=${reqId}, dataset=${created.id}]`, err);
          });
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`[upload-dataset] Firebase mirror failed [req=${reqId}, dataset=${created.id}]`, err);
    }

    // Decouple AI profiling from the upload response so uploads complete immediately.
    const profiling = { status: 'pending', error: null };
    setProfilingState(created.id, { status: 'pending', error: null, requestId: reqId });
    void runBackgroundProfiling(
      created.id,
      buffer,
      file.originalname,
      targetColumn ?? null,
      reqId,
      columns.length,
    );

    // eslint-disable-next-line no-console
    console.log('[upload-dataset] storage & metadata saved', {
      requestId: reqId,
      datasetId: created.id,
      elapsedMs: Date.now() - startedAt,
    });

    return res.json({
      ok: true,
      requestId: reqId,
      dataset: created,
      profiling,
      preview: {
        columns,
        rows: previewRows,
      },
    });
  } catch (err) {
    if (lockedDatasetId) {
      setSyntheticJob(lockedDatasetId, {
        status: 'failed',
        stage: 'Failed',
        error: err?.message ?? 'Synthetic generation failed',
      });
    }
    next(err);
  }
});

datasetsRouter.get('/datasets/:id/status', async (req, res, next) => {
  const reqId = req.requestId ?? '-';
  try {
    const { id } = z.object({ id: z.string().uuid('Invalid dataset id') }).parse(req.params);
    const supabase = getSupabaseAdmin();

    const { data: dataset, error: dsError } = await supabase
      .from('datasets')
      .select('id, filename, row_count, column_count, target_column, status, updated_at')
      .eq('id', id)
      .maybeSingle();
    if (dsError) return res.status(502).json({ ok: false, error: dsError.message, requestId: reqId });
    if (!dataset) {
      return res.status(404).json({ ok: false, code: 'DATASET_NOT_FOUND', error: 'Dataset not found', requestId: reqId });
    }

    const mem = profilingStatusMap.get(id);
    let profiling;
    if (dataset.status && dataset.status !== 'uploaded') {
      profiling = { status: 'completed', error: null };
    } else if (mem) {
      profiling = { status: mem.status, error: mem.error ?? null };
    } else {
      const { data: existingAn } = await supabase
        .from('analysis_results')
        .select('id')
        .eq('dataset_id', id)
        .limit(1)
        .maybeSingle();
      profiling = existingAn
        ? { status: 'completed', error: null }
        : { status: 'pending', error: null };
    }

    return res.json({
      ok: true,
      requestId: reqId,
      dataset,
      profiling,
    });
  } catch (err) {
    if (lockedDatasetId) {
      setSyntheticJob(lockedDatasetId, {
        status: 'failed',
        stage: 'Failed',
        error: err?.message ?? 'Synthetic generation failed',
      });
    }
    next(err);
  }
});

datasetsRouter.post('/datasets/:id/profile', async (req, res, next) => {
  const reqId = req.requestId ?? '-';
  const startedAt = Date.now();
  try {
    const { id } = z.object({ id: z.string().uuid('Invalid dataset id') }).parse(req.params);
    const supabase = getSupabaseAdmin();

    const { data: dataset, error: dsError } = await supabase
      .from('datasets')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (dsError) return res.status(502).json({ ok: false, error: dsError.message, requestId: reqId });
    if (!dataset) {
      return res.status(404).json({ ok: false, code: 'DATASET_NOT_FOUND', error: 'Dataset not found', requestId: reqId });
    }

    const download = await supabase.storage.from(dataset.storage_bucket).download(dataset.storage_path);
    if (download.error) {
      return res.status(502).json({ ok: false, error: download.error.message, requestId: reqId });
    }
    const buffer = Buffer.from(await download.data.arrayBuffer());

    setProfilingState(id, { status: 'running', error: null, requestId: reqId });
    let profile;
    try {
      profile = await aiProfileCsv(buffer, dataset.filename, dataset.target_column ?? null, reqId);
    } catch (aiErr) {
      const status = aiErrorStatus(aiErr);
      const message = aiErrorMessage(aiErr);
      setProfilingState(id, { status: 'failed', error: message, requestId: reqId });
      // eslint-disable-next-line no-console
      console.error('[retry-profile] AI profiling failed', {
        requestId: reqId,
        datasetId: id,
        elapsedMs: Date.now() - startedAt,
        status,
        error: message,
      });
      return res.status(status).json({
        ok: false,
        code: 'AI_PROFILING_FAILED',
        error: message,
        requestId: reqId,
      });
    }

    if (!profile?.ok) {
      setProfilingState(id, { status: 'failed', error: 'AI engine failed to profile dataset.', requestId: reqId });
      return res.status(502).json({
        ok: false,
        code: 'AI_PROFILING_FAILED',
        error: 'AI engine failed to profile dataset.',
        requestId: reqId,
      });
    }

    const { error: anErr } = await supabase.from('analysis_results').insert({
      dataset_id: id,
      preprocessing_summary: profile.preprocessing_summary ?? null,
      analytics: profile.analytics ?? null,
      dataset_quality: profile.dataset_quality ?? null,
      insights: profile.insights ?? null,
    });
    if (anErr) return res.status(502).json({ ok: false, error: anErr.message, requestId: reqId });

    const { data: updatedDs, error: upErr } = await supabase
      .from('datasets')
      .update({
        status: 'analyzed',
        row_count: profile.dataset?.info?.rows ?? dataset.row_count,
        column_count: profile.dataset?.info?.cols ?? dataset.column_count,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single();
    if (upErr) return res.status(502).json({ ok: false, error: upErr.message, requestId: reqId });

    setProfilingState(id, { status: 'completed', error: null, requestId: reqId });
    return res.json({
      ok: true,
      requestId: reqId,
      dataset: updatedDs,
      profiling: { status: 'completed', error: null },
    });
  } catch (err) {
    if (lockedDatasetId) {
      setSyntheticJob(lockedDatasetId, {
        status: 'failed',
        stage: 'Failed',
        error: err?.message ?? 'Synthetic generation failed',
      });
    }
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
    const { datasetId } = z
      .object({ datasetId: z.string().uuid('Invalid datasetId').optional() })
      .parse(req.query ?? {});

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

const analyticsCsvCache = new Map();

async function downloadCachedCsvBuffer(supabase, bucket, path, forceRefresh = false) {
  const key = `${bucket}:${path}`;
  if (!forceRefresh && analyticsCsvCache.has(key)) {
    const buf = analyticsCsvCache.get(key);
    analyticsCsvCache.delete(key);
    analyticsCsvCache.set(key, buf);
    return buf;
  }
  const download = await supabase.storage.from(bucket).download(path);
  if (download.error || !download.data) {
    throw new Error(download.error?.message || 'Failed to download CSV from storage');
  }
  const buf = Buffer.from(await download.data.arrayBuffer());
  analyticsCsvCache.set(key, buf);
  if (analyticsCsvCache.size > 12) {
    const oldest = analyticsCsvCache.keys().next().value;
    analyticsCsvCache.delete(oldest);
  }
  return buf;
}

datasetsRouter.get('/analytics/comprehensive', async (req, res, next) => {
  try {
    const QuerySchema = z.object({
      datasetId: z.string().uuid('Invalid datasetId').optional(),
      targetColumn: z.string().optional(),
      selectedColumn: z.string().optional(),
      dataSource: z.enum(['real', 'synthetic']).default('real'),
      corrMethod: z.enum(['pearson', 'spearman', 'cramers_v', 'mixed']).default('pearson'),
      featureTypeFilter: z.string().optional(),
      dateStart: z.string().optional(),
      dateEnd: z.string().optional(),
      refresh: z.string().optional(),
    });
    const q = QuerySchema.parse(req.query ?? {});
    const supabase = getSupabaseAdmin();

    let dataset = null;
    if (q.datasetId) {
      const { data, error } = await supabase
        .from('datasets')
        .select('id, filename, storage_bucket, storage_path, target_column, row_count, column_count')
        .eq('id', q.datasetId)
        .maybeSingle();
      if (error) return res.status(502).json({ ok: false, error: error.message });
      dataset = data;
    } else {
      const { data, error } = await supabase
        .from('datasets')
        .select('id, filename, storage_bucket, storage_path, target_column, row_count, column_count')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) return res.status(502).json({ ok: false, error: error.message });
      dataset = data;
    }

    if (!dataset) {
      return res.json({ ok: true, datasetId: null, analytics: null });
    }

    const forceRefresh = q.refresh === '1' || q.refresh === 'true';
    const realBuffer = await downloadCachedCsvBuffer(
      supabase,
      dataset.storage_bucket,
      dataset.storage_path,
      forceRefresh,
    );

    const [{ data: synthRow }, { data: analysisRow }] = await Promise.all([
      supabase
        .from('synthetic_datasets')
        .select('id, storage_bucket, storage_path, created_at, rows_requested, similarity')
        .eq('dataset_id', dataset.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('analysis_results')
        .select('id, analytics')
        .eq('dataset_id', dataset.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    let synthBuffer = null;
    if (synthRow?.storage_bucket && synthRow?.storage_path) {
      try {
        synthBuffer = await downloadCachedCsvBuffer(
          supabase,
          synthRow.storage_bucket,
          synthRow.storage_path,
          forceRefresh,
        );
      } catch {
        synthBuffer = null;
      }
    }

    const effectiveTarget = q.targetColumn || dataset.target_column || analysisRow?.analytics?.models?.target_column || null;
    const result = await aiComprehensiveAnalytics({
      realBuffer,
      realFilename: dataset.filename,
      synthBuffer,
      synthFilename: synthRow ? `synthetic_${dataset.filename}` : null,
      targetColumn: effectiveTarget,
      selectedColumn: q.selectedColumn ?? null,
      dataSource: q.dataSource,
      corrMethod: q.corrMethod,
      featureTypeFilter: q.featureTypeFilter ?? null,
      dateStart: q.dateStart ?? null,
      dateEnd: q.dateEnd ?? null,
    });

    return res.json({
      ok: true,
      datasetId: dataset.id,
      dataset: {
        id: dataset.id,
        filename: dataset.filename,
        target_column: effectiveTarget,
      },
      models: analysisRow?.analytics?.models ?? null,
      synthetic_meta: synthRow
        ? {
            id: synthRow.id,
            created_at: synthRow.created_at,
            rows_requested: synthRow.rows_requested,
          }
        : null,
      ...result,
    });
  } catch (err) {
    if (err?.isAxiosError) {
      return res.status(aiErrorStatus(err)).json({
        ok: false,
        error: aiErrorMessage(err, 'Comprehensive analytics failed'),
      });
    }
    next(err);
  }
});

async function loadDatasetAndSynthBuffers(supabase, datasetId, forceRefresh = false) {
  let dataset = null;
  if (datasetId) {
    const { data, error } = await supabase
      .from('datasets')
      .select('id, filename, storage_bucket, storage_path, target_column, dataset_hash')
      .eq('id', datasetId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    dataset = data;
  } else {
    const { data, error } = await supabase
      .from('datasets')
      .select('id, filename, storage_bucket, storage_path, target_column, dataset_hash')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    dataset = data;
  }
  if (!dataset) return { dataset: null, realBuffer: null, synthBuffer: null, analysisRow: null };

  const realBuffer = await downloadCachedCsvBuffer(
    supabase,
    dataset.storage_bucket,
    dataset.storage_path,
    forceRefresh,
  );

  const [{ data: synthRow }, { data: analysisRow }] = await Promise.all([
    supabase
      .from('synthetic_datasets')
      .select('id, storage_bucket, storage_path')
      .eq('dataset_id', dataset.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('analysis_results')
      .select('id, insights')
      .eq('dataset_id', dataset.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  let synthBuffer = null;
  if (synthRow?.storage_bucket && synthRow?.storage_path) {
    try {
      synthBuffer = await downloadCachedCsvBuffer(
        supabase,
        synthRow.storage_bucket,
        synthRow.storage_path,
        forceRefresh,
      );
    } catch {
      synthBuffer = null;
    }
  }
  return { dataset, realBuffer, synthBuffer, analysisRow };
}

datasetsRouter.get('/intelligence', async (req, res, next) => {
  try {
    const QuerySchema = z.object({
      datasetId: z.string().uuid('Invalid datasetId').optional(),
      refresh: z.string().optional(),
    });
    const q = QuerySchema.parse(req.query ?? {});
    const supabase = getSupabaseAdmin();
    const forceRefresh = q.refresh === '1' || q.refresh === 'true';

    const { dataset, realBuffer, synthBuffer, analysisRow } = await loadDatasetAndSynthBuffers(
      supabase,
      q.datasetId,
      forceRefresh,
    );
    if (!dataset || !realBuffer) {
      return res.json({ ok: true, datasetId: null, intelligence: null });
    }

    const intel = await aiAnalyzeIntelligence({
      realBuffer,
      realFilename: dataset.filename,
      synthBuffer,
      synthFilename: synthBuffer ? `synthetic_${dataset.filename}` : null,
      targetColumn: dataset.target_column ?? null,
    });

    const existingInsightsObj = analysisRow?.insights && typeof analysisRow.insights === 'object' ? analysisRow.insights : {};
    const savedState = existingInsightsObj.intelligence_state ?? null;
    const isSameHash = savedState && savedState.dataset_hash === intel.dataset_hash;

    const reviewedIds = isSameHash && Array.isArray(savedState.reviewed_ids) ? savedState.reviewed_ids : [];
    const savedRecommendationIds =
      isSameHash && Array.isArray(savedState.saved_recommendation_ids) ? savedState.saved_recommendation_ids : [];

    // Persist summary metadata non-destructively without duplicating rows
    const nextInsightsPayload = {
      ...existingInsightsObj,
      intelligence_state: {
        dataset_hash: intel.dataset_hash,
        reviewed_ids: reviewedIds,
        saved_recommendation_ids: savedRecommendationIds,
        insight_count: intel.insights?.length ?? 0,
        recommendation_count: intel.recommendations?.length ?? 0,
        updated_at: new Date().toISOString(),
      },
    };
    if (analysisRow?.id) {
      await supabase.from('analysis_results').update({ insights: nextInsightsPayload }).eq('id', analysisRow.id);
    } else {
      await supabase.from('analysis_results').insert({
        dataset_id: dataset.id,
        insights: nextInsightsPayload,
      });
    }

    return res.json({
      ok: true,
      datasetId: dataset.id,
      dataset: { id: dataset.id, filename: dataset.filename, target_column: dataset.target_column },
      reviewedIds,
      savedRecommendationIds,
      ...intel,
    });
  } catch (err) {
    if (err?.isAxiosError) {
      return res.status(aiErrorStatus(err)).json({
        ok: false,
        error: aiErrorMessage(err, 'Dataset intelligence analysis failed'),
      });
    }
    next(err);
  }
});

datasetsRouter.post('/intelligence/ask', async (req, res, next) => {
  try {
    const BodySchema = z.object({
      datasetId: z.string().uuid('Invalid datasetId').optional(),
      question: z.string().min(1, 'Question is required').max(500),
    });
    const body = parseBody(BodySchema, req.body);
    const supabase = getSupabaseAdmin();

    const { dataset, realBuffer, synthBuffer } = await loadDatasetAndSynthBuffers(supabase, body.datasetId, false);
    if (!dataset || !realBuffer) {
      return res.status(404).json({ ok: false, error: 'Dataset not found.' });
    }

    const reply = await aiAskDatasetAssistant({
      realBuffer,
      realFilename: dataset.filename,
      question: body.question,
      synthBuffer,
      synthFilename: synthBuffer ? `synthetic_${dataset.filename}` : null,
      targetColumn: dataset.target_column ?? null,
    });
    return res.json({ ok: true, datasetId: dataset.id, ...reply });
  } catch (err) {
    if (err?.isAxiosError) {
      return res.status(aiErrorStatus(err)).json({
        ok: false,
        error: aiErrorMessage(err, 'Dataset assistant failed'),
      });
    }
    next(err);
  }
});

datasetsRouter.patch('/intelligence/state', async (req, res, next) => {
  try {
    const BodySchema = z.object({
      datasetId: z.string().uuid('Invalid datasetId'),
      datasetHash: z.string().min(8),
      reviewedIds: z.array(z.string()).default([]),
      savedRecommendationIds: z.array(z.string()).default([]),
    });
    const body = parseBody(BodySchema, req.body);
    const supabase = getSupabaseAdmin();

    const { data: analysisRow } = await supabase
      .from('analysis_results')
      .select('id, insights')
      .eq('dataset_id', body.datasetId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const existingInsightsObj = analysisRow?.insights && typeof analysisRow.insights === 'object' ? analysisRow.insights : {};
    const nextInsights = {
      ...existingInsightsObj,
      intelligence_state: {
        ...(existingInsightsObj.intelligence_state ?? {}),
        dataset_hash: body.datasetHash,
        reviewed_ids: Array.from(new Set(body.reviewedIds)),
        saved_recommendation_ids: Array.from(new Set(body.savedRecommendationIds)),
        updated_at: new Date().toISOString(),
      },
    };

    if (analysisRow?.id) {
      await supabase.from('analysis_results').update({ insights: nextInsights }).eq('id', analysisRow.id);
    } else {
      await supabase.from('analysis_results').insert({
        dataset_id: body.datasetId,
        insights: nextInsights,
      });
    }
    return res.json({
      ok: true,
      reviewedIds: nextInsights.intelligence_state.reviewed_ids,
      savedRecommendationIds: nextInsights.intelligence_state.saved_recommendation_ids,
    });
  } catch (err) {
    next(err);
  }
});

const syntheticJobMap = new Map();

function setSyntheticJob(datasetId, patch) {
  const prev = syntheticJobMap.get(datasetId) ?? {};
  syntheticJobMap.set(datasetId, { ...prev, ...patch, updatedAt: Date.now() });
  if (syntheticJobMap.size > 500) {
    const oldestKey = syntheticJobMap.keys().next().value;
    if (oldestKey) syntheticJobMap.delete(oldestKey);
  }
}

datasetsRouter.get('/synthetic/status', async (req, res, next) => {
  try {
    const { datasetId } = z.object({ datasetId: z.string().uuid() }).parse(req.query);
    const job = syntheticJobMap.get(datasetId);
    if (!job) {
      return res.json({ ok: true, job: { status: 'idle', stage: null, elapsedMs: 0 } });
    }
    const elapsedMs = job.status === 'running' && job.startedAt ? Date.now() - job.startedAt : job.elapsedMs ?? 0;
    return res.json({ ok: true, job: { ...job, elapsedMs } });
  } catch (err) {
    if (lockedDatasetId) {
      setSyntheticJob(lockedDatasetId, {
        status: 'failed',
        stage: 'Failed',
        error: err?.message ?? 'Synthetic generation failed',
      });
    }
    next(err);
  }
});

datasetsRouter.post('/generate-synthetic-data', async (req, res, next) => {
  let lockedDatasetId = null;
  try {
    const BodySchema = z.object({
      datasetId: z.string().uuid(),
      rows: z.coerce.number().int().min(1).max(1_000_000).default(5000),
      quality: z.enum(['fast', 'balanced', 'high_quality']).default('balanced'),
      epochs: z.coerce.number().int().min(10).max(1000).optional(),
      batchSize: z.coerce.number().int().min(10).max(5000).optional(),
    });
    const { datasetId, rows, quality, epochs, batchSize } = BodySchema.parse(req.body ?? {});

    const existingJob = syntheticJobMap.get(datasetId);
    if (existingJob?.status === 'running') {
      return res.status(409).json({
        ok: false,
        code: 'GENERATION_ALREADY_RUNNING',
        error: 'CTGAN synthetic generation is already running for this dataset.',
      });
    }

    lockedDatasetId = datasetId;
    const startedAt = Date.now();
    setSyntheticJob(datasetId, {
      status: 'running',
      stage: 'Preparing dataset',
      startedAt,
      requestedRows: rows,
      error: null,
    });

    const supabase = getSupabaseAdmin();

    const { data: dataset, error: dsError } = await supabase
      .from('datasets')
      .select('id, filename, storage_bucket, storage_path, target_column')
      .eq('id', datasetId)
      .maybeSingle();
    if (dsError) {
      setSyntheticJob(datasetId, { status: 'failed', stage: 'Failed', error: dsError.message, elapsedMs: Date.now() - startedAt });
      return res.status(502).json({ ok: false, error: dsError.message });
    }
    if (!dataset) {
      setSyntheticJob(datasetId, { status: 'failed', stage: 'Failed', error: 'Dataset not found', elapsedMs: Date.now() - startedAt });
      return res.status(404).json({ ok: false, error: 'Dataset not found' });
    }

    const download = await supabase.storage.from(dataset.storage_bucket).download(dataset.storage_path);
    if (download.error) {
      setSyntheticJob(datasetId, { status: 'failed', stage: 'Failed', error: download.error.message, elapsedMs: Date.now() - startedAt });
      return res.status(502).json({ ok: false, error: download.error.message });
    }
    const arrayBuffer = await download.data.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    setSyntheticJob(datasetId, { stage: 'Training CTGAN & generating synthetic samples' });
    let aiResult;
    try {
      aiResult = await aiGenerateSynthetic(buffer, dataset.filename, rows, {
        quality,
        epochs,
        batchSize,
        includeValidation: true,
      });
    } catch (aiErr) {
      const msg = aiErrorMessage(aiErr);
      setSyntheticJob(datasetId, { status: 'failed', stage: 'Failed', error: msg, elapsedMs: Date.now() - startedAt });
      return res.status(aiErrorStatus(aiErr)).json({ ok: false, error: msg });
    }
    if (!aiResult?.ok) {
      const msg = 'AI engine failed to generate synthetic data with CTGAN';
      setSyntheticJob(datasetId, { status: 'failed', stage: 'Failed', error: msg, elapsedMs: Date.now() - startedAt });
      return res.status(502).json({ ok: false, error: msg });
    }

    setSyntheticJob(datasetId, { stage: 'Saving synthetic dataset' });
    let syntheticPath = null;
    let similarity = aiResult.validation ?? null;

    if (aiResult.csv_text) {
      const synthKey = `synthetic/${datasetId}/${crypto.randomUUID()}_${sanitizeFilename(
        dataset.filename.replace(/\.csv$/i, ''),
      )}_synthetic.csv`;
      const { error: upErr } = await supabase.storage
        .from(env.SUPABASE_SYNTHETIC_BUCKET)
        .upload(synthKey, Buffer.from(aiResult.csv_text, 'utf8'), {
          contentType: 'text/csv; charset=utf-8',
        });
      if (upErr) {
        setSyntheticJob(datasetId, { status: 'failed', stage: 'Failed', error: upErr.message, elapsedMs: Date.now() - startedAt });
        return res.status(502).json({ ok: false, error: upErr.message });
      }
      syntheticPath = synthKey;

      // Fallback validation only if not already computed by /v1/synthetic/generate.
      if (!similarity) {
        try {
          const synthBuffer = Buffer.from(aiResult.csv_text, 'utf8');
          const validation = await aiValidateSynthetic(buffer, dataset.filename, synthBuffer, `synthetic_${dataset.filename}`);
          similarity = validation.validation ?? null;
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error('Synthetic validation failed', err);
        }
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
    if (dbError) {
      setSyntheticJob(datasetId, { status: 'failed', stage: 'Failed', error: dbError.message, elapsedMs: Date.now() - startedAt });
      return res.status(502).json({ ok: false, error: dbError.message });
    }

    await supabase.from('datasets').update({ status: 'synthetic_generated' }).eq('id', datasetId);
    setSyntheticJob(datasetId, {
      status: 'completed',
      stage: 'Completed',
      elapsedMs: Date.now() - startedAt,
      error: null,
    });

    // Automatically kick off AutoML training using the already-downloaded original dataset buffer.
    try {
      if (dataset.target_column) {
        const trainResult = await aiTrainModels(
          buffer,
          dataset.filename,
          dataset.target_column,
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
            } else {
              await supabase.from('analysis_results').insert({
                dataset_id: datasetId,
                analytics: { models: trainResult.result },
              });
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
    if (lockedDatasetId) {
      setSyntheticJob(lockedDatasetId, {
        status: 'failed',
        stage: 'Failed',
        error: err?.message ?? 'Synthetic generation failed',
      });
    }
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

datasetsRouter.post('/datasets/:id/inspect-columns', async (req, res, next) => {
  try {
    const { id } = z.object({ id: z.string().uuid('Invalid dataset id') }).parse(req.params);
    const { targetColumn, textMode, columnOverrides } = parseBody(
      z.object({
        targetColumn: z.string().min(1, 'targetColumn is required'),
        textMode: z.enum(['embeddings', 'tfidf', 'compare']).default('embeddings'),
        columnOverrides: z
          .record(z.enum(['numerical', 'categorical', 'text', 'boolean', 'datetime', 'identifier']))
          .optional(),
      }),
      req.body,
    );

    const supabase = getSupabaseAdmin();
    const { data: dataset, error: dsError } = await supabase
      .from('datasets')
      .select('id, filename, storage_bucket, storage_path')
      .eq('id', id)
      .maybeSingle();
    if (dsError) return res.status(502).json({ ok: false, error: dsError.message });
    if (!dataset) return res.status(404).json({ ok: false, error: 'Dataset not found' });

    const download = await supabase.storage.from(dataset.storage_bucket).download(dataset.storage_path);
    if (download.error) return res.status(502).json({ ok: false, error: download.error.message });
    const buffer = Buffer.from(await download.data.arrayBuffer());

    try {
      const result = await aiInspectColumns(buffer, dataset.filename, targetColumn, {
        textMode,
        columnOverrides,
      });
      return res.json(result);
    } catch (aiErr) {
      return res.status(aiErrorStatus(aiErr)).json({ ok: false, error: aiErrorMessage(aiErr) });
    }
  } catch (err) {
    next(err);
  }
});

datasetsRouter.post('/train-models', async (req, res, next) => {
  try {
    const {
      datasetId,
      targetColumn: targetColumnBody,
      nTrials,
      problemType,
      textMode,
      embeddingModel,
      embeddingBatchSize,
      columnOverrides,
    } = parseBody(
      z.object({
        datasetId: z.string().uuid('datasetId must be a valid UUID'),
        targetColumn: z.string().min(1).optional(),
        nTrials: z.coerce.number().int().min(1).max(50).default(15),
        problemType: z.enum(['auto', 'classification', 'regression']).default('auto'),
        textMode: z.enum(['embeddings', 'tfidf', 'compare']).default('embeddings'),
        embeddingModel: z.string().min(1).optional(),
        embeddingBatchSize: z.coerce.number().int().min(1).max(256).optional(),
        columnOverrides: z
          .record(z.enum(['numerical', 'categorical', 'text', 'boolean', 'datetime', 'identifier']))
          .optional(),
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
      aiResult = await aiTrainModels(buffer, dataset.filename, targetColumn, nTrials, problemType, {
        textMode,
        embeddingModel,
        embeddingBatchSize,
        columnOverrides,
      });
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
      } else {
        await supabase.from('analysis_results').insert({
          dataset_id: datasetId,
          analytics: { models: aiResult.result },
        });
      }
      await supabase.from('datasets').update({ status: 'models_trained' }).eq('id', datasetId);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Failed to persist model results', err);
    }

    return res.json({ ok: true, result: aiResult.result });
  } catch (err) {
    if (lockedDatasetId) {
      setSyntheticJob(lockedDatasetId, {
        status: 'failed',
        stage: 'Failed',
        error: err?.message ?? 'Synthetic generation failed',
      });
    }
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
    if (lockedDatasetId) {
      setSyntheticJob(lockedDatasetId, {
        status: 'failed',
        stage: 'Failed',
        error: err?.message ?? 'Synthetic generation failed',
      });
    }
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
    if (lockedDatasetId) {
      setSyntheticJob(lockedDatasetId, {
        status: 'failed',
        stage: 'Failed',
        error: err?.message ?? 'Synthetic generation failed',
      });
    }
    next(err);
  }
});

datasetsRouter.get('/download-synthetic', async (req, res, next) => {
  try {
    const QuerySchema = z.object({
      datasetId: z.string().uuid('Invalid datasetId').optional(),
    });
    const { datasetId } = QuerySchema.parse(req.query);
    const supabase = getSupabaseAdmin();

    if (!datasetId) {
      return res.status(400).json({ ok: false, code: 'MISSING_DATASET_ID', error: 'datasetId is required' });
    }

    const { data: datasetRow, error: dsErr } = await supabase
      .from('datasets')
      .select('id')
      .eq('id', datasetId)
      .maybeSingle();
    if (dsErr) return res.status(502).json({ ok: false, error: dsErr.message });
    if (!datasetRow) {
      return res.status(404).json({ ok: false, code: 'DATASET_NOT_FOUND', error: 'Dataset not found.' });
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
      return res.status(404).json({
        ok: false,
        code: 'NO_SYNTHETIC_DATASET',
        error: 'No synthetic dataset has been generated yet.',
      });
    }

    const { data: signed, error: urlError } = await supabase.storage
      .from(synth.storage_bucket)
      .createSignedUrl(synth.storage_path, 60 * 60);
    if (urlError || !signed?.signedUrl) {
      return res.status(404).json({
        ok: false,
        code: 'SYNTHETIC_FILE_MISSING',
        error: urlError?.message || 'Synthetic dataset file could not be located in storage.',
      });
    }

    return res.json({ ok: true, synthetic: synth, downloadUrl: signed.signedUrl });
  } catch (err) {
    if (lockedDatasetId) {
      setSyntheticJob(lockedDatasetId, {
        status: 'failed',
        stage: 'Failed',
        error: err?.message ?? 'Synthetic generation failed',
      });
    }
    next(err);
  }
});

