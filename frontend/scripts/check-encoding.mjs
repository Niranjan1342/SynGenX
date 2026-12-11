import fs from 'node:fs'
import path from 'node:path'

const ROOTS = ['src', 'index.html', '../backend/src', '../ai_engine/app']
const EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.py', '.css', '.html'])
const MOJIBAKE_RE =
  /(?:â€[“”™˜¦]|â€“|â€”|â€™|â€œ|â€|Â·|Â²|Â±|âœ“|ï»¿|Ã©|Ã¡|Ã¼|Ã±|Ã£|\uFFFD)/

const cwd = process.cwd()
const issues = []

function walk(target) {
  const full = path.resolve(cwd, target)
  if (!fs.existsSync(full)) return
  const stat = fs.statSync(full)
  if (stat.isFile()) {
    checkFile(full)
    return
  }
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '__pycache__' || entry.name === '.venv') continue
    const next = path.join(full, entry.name)
    if (entry.isDirectory()) walk(next)
    else if (EXTENSIONS.has(path.extname(entry.name))) checkFile(next)
  }
}

function checkFile(filePath) {
  const buf = fs.readFileSync(filePath)
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    issues.push(`${path.relative(cwd, filePath)}: UTF-8 BOM detected`)
  }
  const text = buf.toString('utf8')
  const lines = text.split(/\r?\n/)
  lines.forEach((line, idx) => {
    if (MOJIBAKE_RE.test(line)) {
      issues.push(`${path.relative(cwd, filePath)}:${idx + 1}: Mojibake sequence detected -> ${line.trim().slice(0, 90)}`)
    }
  })
}

for (const r of ROOTS) walk(r)

if (issues.length > 0) {
  console.error('Encoding check failed:\n' + issues.join('\n'))
  process.exit(1)
}
console.log('Encoding check passed: 0 BOMs, 0 mojibake sequences.')
