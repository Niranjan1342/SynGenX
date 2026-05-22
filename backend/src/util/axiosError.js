/**
 * Extract a user-facing message from axios errors (e.g. FastAPI AI engine).
 */
export function aiErrorMessage(err) {
  if (err?.response?.data) {
    const data = err.response.data;
    if (typeof data.detail === 'string') return data.detail;
    if (Array.isArray(data.detail)) {
      return data.detail.map((d) => d?.msg ?? JSON.stringify(d)).join('; ');
    }
    if (typeof data.error === 'string') return data.error;
  }
  return err?.message ?? 'AI engine request failed';
}

export function aiErrorStatus(err) {
  const status = err?.response?.status;
  return typeof status === 'number' && status >= 400 && status < 600 ? status : 502;
}
