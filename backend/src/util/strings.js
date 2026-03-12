export function sanitizeFilename(name) {
  return String(name)
    .replaceAll('\\', '_')
    .replaceAll('/', '_')
    .replaceAll(':', '_')
    .replaceAll('*', '_')
    .replaceAll('?', '_')
    .replaceAll('"', '_')
    .replaceAll('<', '_')
    .replaceAll('>', '_')
    .replaceAll('|', '_')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

