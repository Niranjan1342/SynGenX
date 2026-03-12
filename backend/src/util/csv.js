import Papa from 'papaparse';

function toStringUtf8(buffer) {
  // Buffer in Node, Uint8Array in some runtimes
  return Buffer.from(buffer).toString('utf8');
}

export function parseCsvPreview(buffer, { maxRows = 25 } = {}) {
  const text = toStringUtf8(buffer);
  const parsed = Papa.parse(text, {
    header: true,
    skipEmptyLines: 'greedy',
    preview: maxRows,
    dynamicTyping: false,
  });

  const fields = Array.isArray(parsed.meta?.fields) ? parsed.meta.fields : [];
  const rows = Array.isArray(parsed.data) ? parsed.data : [];

  return {
    columns: fields,
    previewRows: rows,
  };
}

