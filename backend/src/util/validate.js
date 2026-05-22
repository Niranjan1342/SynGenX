import { z } from 'zod';

/**
 * Parse request body with Zod; throws Error with statusCode 400 and human-readable message.
 */
export function parseBody(schema, body) {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const message = result.error.errors
      .map((e) => {
        const path = e.path.length ? e.path.join('.') : 'body';
        return `${path}: ${e.message}`;
      })
      .join('; ');
    const err = new Error(message || 'Invalid request body');
    err.statusCode = 400;
    err.code = 'VALIDATION_ERROR';
    err.details = result.error.errors;
    throw err;
  }
  return result.data;
}

export function columnNamesFromDataset(dataset) {
  const raw = dataset?.columns;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((c) => (typeof c === 'string' ? c : c?.name))
    .filter((n) => typeof n === 'string' && n.length > 0);
}
