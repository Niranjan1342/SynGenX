import Papa from 'papaparse';

function decodeCsvBuffer(buffer) {
  const buf = Buffer.from(buffer);
  let text = buf.toString('utf8');
  if (text.includes('\uFFFD')) {
    text = buf.toString('latin1');
  }
  // Strip UTF-8 BOM if present
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  return text;
}

export function parseCsvPreview(buffer, { maxRows = 25 } = {}) {
  if (!buffer || buffer.length === 0) {
    const err = new Error('Uploaded CSV file is empty.');
    err.statusCode = 400;
    err.code = 'EMPTY_CSV';
    throw err;
  }

  const text = decodeCsvBuffer(buffer);
  if (!text.trim()) {
    const err = new Error('Uploaded CSV file contains no content.');
    err.statusCode = 400;
    err.code = 'EMPTY_CSV';
    throw err;
  }

  const parsed = Papa.parse(text, {
    header: true,
    skipEmptyLines: 'greedy',
    preview: maxRows,
    dynamicTyping: false,
  });

  const fields = (Array.isArray(parsed.meta?.fields) ? parsed.meta.fields : [])
    .map((f) => (typeof f === 'string' ? f.trim() : ''))
    .filter(Boolean);

  if (fields.length === 0) {
    const err = new Error('Could not detect any valid column headers in the CSV file.');
    err.statusCode = 400;
    err.code = 'INVALID_CSV_HEADERS';
    throw err;
  }

  const rows = Array.isArray(parsed.data) ? parsed.data : [];
  if (rows.length === 0) {
    const err = new Error('CSV file has headers but no data rows.');
    err.statusCode = 400;
    err.code = 'EMPTY_CSV_ROWS';
    throw err;
  }

  const fatalErrors = (parsed.errors || []).filter(
    (e) => e.type === 'Quotes' || e.code === 'MissingQuotes',
  );
  if (fatalErrors.length > 0 && rows.length === 0) {
    const err = new Error(`Malformed CSV: ${fatalErrors[0].message}`);
    err.statusCode = 400;
    err.code = 'MALFORMED_CSV';
    throw err;
  }

  return {
    columns: fields,
    previewRows: rows,
  };
}
