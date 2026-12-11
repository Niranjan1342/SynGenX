import axios from 'axios';
import FormData from 'form-data';
import { env } from './env.js';

const ai = axios.create({
  baseURL: env.AI_ENGINE_URL,
  timeout: 5 * 60 * 1000,
});

function buildFormWithCsv(buffer, filename, fields = {}) {
  const form = new FormData();
  form.append('file', buffer, {
    filename,
    contentType: 'text/csv',
  });
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null) continue;
    form.append(k, String(v));
  }
  return form;
}

export async function aiProfileCsv(buffer, filename, targetColumn, requestId = undefined) {
  const form = buildFormWithCsv(buffer, filename, { target_column: targetColumn });
  const headers = { ...form.getHeaders() };
  if (requestId) headers['x-request-id'] = String(requestId);
  const res = await ai.post('/v1/profile', form, {
    headers,
  });
  return res.data;
}

export async function aiGenerateSynthetic(buffer, filename, rows, options = {}) {
  const fields = {
    rows,
    quality: options.quality ?? 'balanced',
    include_validation: options.includeValidation ?? true,
  };
  if (options.epochs !== undefined && options.epochs !== null) {
    fields.epochs = options.epochs;
  }
  if (options.batchSize !== undefined && options.batchSize !== null) {
    fields.batch_size = options.batchSize;
  }
  const form = buildFormWithCsv(buffer, filename, fields);
  const res = await ai.post('/v1/synthetic/generate', form, {
    headers: form.getHeaders(),
  });
  return res.data;
}

export async function aiValidateSynthetic(realBuffer, realName, synthBuffer, synthName) {
  const form = new FormData();
  form.append('real_file', realBuffer, { filename: realName, contentType: 'text/csv' });
  form.append('synthetic_file', synthBuffer, { filename: synthName, contentType: 'text/csv' });
  const res = await ai.post('/v1/synthetic/validate', form, {
    headers: form.getHeaders(),
  });
  return res.data;
}

export async function aiInspectColumns(buffer, filename, targetColumn, options = {}) {
  const fields = {
    target_column: targetColumn,
    text_mode: options.textMode ?? 'embeddings',
  };
  if (options.columnOverrides && Object.keys(options.columnOverrides).length > 0) {
    fields.column_overrides = JSON.stringify(options.columnOverrides);
  }
  const form = buildFormWithCsv(buffer, filename, fields);
  const res = await ai.post('/v1/automl/inspect-columns', form, {
    headers: form.getHeaders(),
  });
  return res.data;
}

export async function aiTrainModels(
  buffer,
  filename,
  targetColumn,
  nTrials = 15,
  problemType = 'auto',
  options = {},
) {
  const fields = {
    target_column: targetColumn,
    n_trials: nTrials,
    problem_type: problemType,
    text_mode: options.textMode ?? 'embeddings',
    embedding_model: options.embeddingModel ?? 'sentence-transformers/all-MiniLM-L6-v2',
    embedding_batch_size: options.embeddingBatchSize ?? 32,
  };
  if (options.columnOverrides && Object.keys(options.columnOverrides).length > 0) {
    fields.column_overrides = JSON.stringify(options.columnOverrides);
  }
  const form = buildFormWithCsv(buffer, filename, fields);
  const res = await ai.post('/v1/automl/train', form, {
    headers: form.getHeaders(),
  });
  return res.data;
}

export async function aiExportModelStream(modelId) {
  return ai.get(`/v1/automl/models/${encodeURIComponent(modelId)}/export`, {
    responseType: 'stream',
  });
}

export async function aiGetModelMetadata(modelId) {
  const res = await ai.get(`/v1/automl/models/${encodeURIComponent(modelId)}/metadata`);
  return res.data;
}

export async function aiDeployModel(modelId) {
  const res = await ai.post('/v1/automl/deploy', { model_id: modelId });
  return res.data;
}

export async function aiGetDeployment() {
  const res = await ai.get('/v1/automl/deployment');
  return res.data;
}

export async function aiPredict(payload) {
  const res = await ai.post('/v1/automl/predict', payload);
  return res.data;
}

export async function aiGenerateReport(buffer, filename, targetColumn, options = {}) {
  const form = buildFormWithCsv(buffer, filename, {
    target_column: targetColumn,
    include_synthetic: options.includeSynthetic ?? false,
    synthetic_rows: options.syntheticRows ?? 5000,
  });
  const res = await ai.post('/v1/report', form, {
    headers: form.getHeaders(),
  });
  return res.data;
}

export async function aiComprehensiveAnalytics({
  realBuffer,
  realFilename,
  synthBuffer = null,
  synthFilename = null,
  targetColumn = null,
  selectedColumn = null,
  dataSource = 'real',
  corrMethod = 'pearson',
  featureTypeFilter = null,
  dateStart = null,
  dateEnd = null,
}) {
  const form = new FormData();
  form.append('real_file', realBuffer, { filename: realFilename, contentType: 'text/csv' });
  if (synthBuffer) {
    form.append('synthetic_file', synthBuffer, {
      filename: synthFilename || `synthetic_${realFilename}`,
      contentType: 'text/csv',
    });
  }
  const fields = {
    dataset_name: realFilename,
    target_column: targetColumn,
    selected_column: selectedColumn,
    data_source: dataSource,
    corr_method: corrMethod,
    feature_type_filter: featureTypeFilter,
    date_start: dateStart,
    date_end: dateEnd,
  };
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null || v === '') continue;
    form.append(k, String(v));
  }
  const res = await ai.post('/v1/analytics/comprehensive', form, {
    headers: form.getHeaders(),
  });
  return res.data;
}

export async function aiAnalyzeIntelligence({
  realBuffer,
  realFilename,
  synthBuffer = null,
  synthFilename = null,
  targetColumn = null,
}) {
  const form = new FormData();
  form.append('real_file', realBuffer, { filename: realFilename, contentType: 'text/csv' });
  if (synthBuffer) {
    form.append('synthetic_file', synthBuffer, {
      filename: synthFilename || `synthetic_${realFilename}`,
      contentType: 'text/csv',
    });
  }
  form.append('dataset_name', realFilename);
  if (targetColumn) form.append('target_column', String(targetColumn));
  const res = await ai.post('/v1/intelligence/analyze', form, {
    headers: form.getHeaders(),
  });
  return res.data;
}

export async function aiAskDatasetAssistant({
  realBuffer,
  realFilename,
  question,
  synthBuffer = null,
  synthFilename = null,
  targetColumn = null,
}) {
  const form = new FormData();
  form.append('real_file', realBuffer, { filename: realFilename, contentType: 'text/csv' });
  if (synthBuffer) {
    form.append('synthetic_file', synthBuffer, {
      filename: synthFilename || `synthetic_${realFilename}`,
      contentType: 'text/csv',
    });
  }
  form.append('question', String(question));
  form.append('dataset_name', realFilename);
  if (targetColumn) form.append('target_column', String(targetColumn));
  const res = await ai.post('/v1/intelligence/ask', form, {
    headers: form.getHeaders(),
  });
  return res.data;
}

