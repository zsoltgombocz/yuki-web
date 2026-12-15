// Development only: writes a setup token the way `yukictl web setup` does on a server and prints
// the link. Usage: pnpm dev:setup-token [setup|reset]
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

if (existsSync('.env')) process.loadEnvFile('.env');

const purpose = process.argv[2] === 'reset' ? 'reset' : 'setup';
const dataDir = process.env.YUKI_WEB_DATA ?? '.data';
mkdirSync(dataDir, { recursive: true, mode: 0o700 });

const token = randomBytes(32).toString('base64url');
const file = {
  sha256: createHash('sha256').update(token, 'utf8').digest('hex'),
  expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  purpose,
};
writeFileSync(join(dataDir, 'setup-token'), JSON.stringify(file), { mode: 0o600 });
console.log(`Setup link (valid 30 minutes, works once):`);
console.log(`  http://localhost:5173/setup#${token}   (pnpm dev)`);
console.log(
  `  http://127.0.0.1:${process.env.YUKI_WEB_PORT ?? '8790'}/setup#${token}   (pnpm start)`,
);
