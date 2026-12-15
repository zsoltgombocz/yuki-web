// Fails the build when the frontend output has anything the CSP would block:
// inline <script> (without src), <style> blocks, style= attributes or inline event handlers
// in HTML, and javascript: URLs anywhere. Usage: node scripts/check-no-inline.mjs <dir>
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const dir = process.argv[2] ?? 'public';

function walk(d) {
  return readdirSync(d).flatMap((name) => {
    const p = join(d, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const problems = [];
const files = walk(dir);
if (!files.some((f) => f.endsWith('index.html'))) problems.push(`${dir}/index.html is missing`);

for (const file of files) {
  const ext = extname(file);
  if (ext !== '.html') continue;
  const html = readFileSync(file, 'utf8');
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1] ?? '';
    const body = (m[2] ?? '').trim();
    if (!/\bsrc\s*=/.test(attrs) || body !== '') problems.push(`${file}: inline <script>`);
  }
  if (/<style\b/i.test(html)) problems.push(`${file}: <style> block`);
  if (/\sstyle\s*=/i.test(html)) problems.push(`${file}: style= attribute`);
  if (/\son[a-z]+\s*=/i.test(html)) problems.push(`${file}: inline event handler`);
  if (/javascript:/i.test(html)) problems.push(`${file}: javascript: URL`);
}

if (problems.length > 0) {
  console.error('The frontend build has content the CSP would block:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`check-no-inline: ${files.length} files in ${dir}, no inline scripts or styles`);
