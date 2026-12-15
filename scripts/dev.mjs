// Development: the server (tsx watch, port 8790) and the Vite dev server (port 5173, proxying
// /api, /auth and /healthz to the server). Reads .env when present. Open http://localhost:5173.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const env = {
  ...process.env,
  YUKI_API_URL: process.env.YUKI_API_URL ?? 'http://127.0.0.1:8787',
  YUKI_WEB_BIND: process.env.YUKI_WEB_BIND ?? '127.0.0.1',
  YUKI_WEB_PORT: process.env.YUKI_WEB_PORT ?? '8790',
  YUKI_WEB_DATA: process.env.YUKI_WEB_DATA ?? '.data',
};

if (env.YUKI_API_TOKEN === undefined || env.YUKI_API_TOKEN === '') {
  console.error('Set YUKI_API_TOKEN (the yuki-core API token) in .env or the environment.');
  process.exit(2);
}

const children = [
  spawn('pnpm', ['exec', 'tsx', 'watch', 'server/src/main.ts'], { stdio: 'inherit', env }),
  spawn('pnpm', ['exec', 'vite'], { stdio: 'inherit', env }),
];

const stop = () => {
  for (const c of children) c.kill('SIGTERM');
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const c of children) {
  c.on('exit', (code) => {
    stop();
    process.exitCode = code ?? 0;
  });
}
