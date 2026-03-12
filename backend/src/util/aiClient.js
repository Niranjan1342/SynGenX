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

export async function aiProfileCsv(buffer, filename, targetColumn) {
  const form = buildFormWithCsv(buffer, filename, { target_column: targetColumn });
  const res = await ai.post('/v1/profile', form, {
    headers: form.getHeaders(),
  });
  return res.data;
}

export async function aiGenerateSynthetic(buffer, filename, rows) {
  const form = buildFormWithCsv(buffer, filename, { rows });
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

export async function aiTrainModels(buffer, filename, targetColumn, nTrials = 15) {
  const form = buildFormWithCsv(buffer, filename, {
    target_column: targetColumn,
    n_trials: nTrials,
  });
  const res = await ai.post('/v1/automl/train', form, {
    headers: form.getHeaders(),
  });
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

