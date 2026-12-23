import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { createAccountStore } from './account-store.js';
import { createAdminFiles, createApiLiveReader } from './admin-files.js';
import { createAdminRoutes } from './admin-routes.js';
import { createApp } from './app.js';
import { createAuditStore } from './audit-store.js';
import { createAuthService } from './auth-service.js';
import { createSystemClock } from './clock.js';
import { loadConfig } from './config.js';
import { createContractMonitor, createStatusReader } from './contract-check.js';
import { openDatabase } from './db.js';
import { createLogger } from './logger.js';
import { createApiProxy } from './proxy.js';
import { createRateLimiter } from './rate-limiter.js';
import { createRequestStore } from './request-store.js';
import { createSessionStore } from './session-store.js';
import { createVoicelabRatingsStore } from './voicelab-ratings.js';
import { createSetupTokenFile } from './setup-token.js';
import { createStaticFiles } from './static-files.js';

// Process boundary: wires everything together. Layout: <root>/server/dist/main.js, <root>/public.
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

const pkg = z
  .object({ version: z.string(), yukiContract: z.string() })
  .parse(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')));

const clock = createSystemClock();
const logger = createLogger({
  clock,
  write: (line) => process.stdout.write(line),
  level: process.env.YUKI_WEB_LOG_LEVEL === 'debug' ? 'debug' : 'info',
}).child({ app: 'yuki-web' });

const cfg = loadConfig(process.env, join(root, 'public'));
if (!cfg.ok) {
  logger.error('invalid configuration', { error: cfg.error });
  process.exit(2);
}
const config = cfg.value;

mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
const db = openDatabase(join(config.dataDir, 'web.db'));

const accounts = createAccountStore({ db });
const sessions = createSessionStore({ db, clock });
const audit = createAuditStore({ db });
const auth = createAuthService({
  clock,
  logger,
  accounts,
  sessions,
  audit,
  setupToken: createSetupTokenFile({ path: join(config.dataDir, 'setup-token') }),
  loginLimiter: createRateLimiter({ clock, limit: 5, windowMs: 60_000 }),
  setupLimiter: createRateLimiter({ clock, limit: 10, windowMs: 60_000 }),
  stepUpLimiter: createRateLimiter({ clock, limit: 5, windowMs: 60_000 }),
});
const requests = createRequestStore({
  clock,
  file: join(config.dataDir, 'requests.db'),
  kickFile: join(config.dataDir, 'requests.kick'),
});
if (config.adminDir === null) {
  logger.warn('persona editing is off: set YUKI_ADMIN_DIR (sudo yukictl web enable writes it)');
}
const admin = createAdminRoutes({
  clock,
  logger,
  auth,
  audit,
  requests,
  ratings: createVoicelabRatingsStore({ db }),
  // The live persona comes through the core API; history and results from root's admin dir.
  files:
    config.adminDir !== null
      ? createAdminFiles({
          adminDir: config.adminDir,
          readLive: createApiLiveReader({
            apiUrl: config.apiUrl,
            apiToken: config.apiToken,
            fetchFn: fetch,
          }),
        })
      : null,
});
const contract = createContractMonitor({
  clock,
  logger,
  supports: pkg.yukiContract,
  read: createStatusReader({ apiUrl: config.apiUrl, apiToken: config.apiToken, fetchFn: fetch }),
});
const app = createApp({
  clock,
  logger,
  version: pkg.version,
  auth,
  sessions,
  audit,
  contract,
  proxy: createApiProxy({
    apiUrl: config.apiUrl,
    apiToken: config.apiToken,
    fetchFn: fetch,
    logger,
    clock,
  }),
  admin,
  staticFiles: createStaticFiles({ root: config.publicDir, logger }),
  talkAvatarPath: config.talkAvatar,
});

const server = createServer(app);
server.headersTimeout = 30_000;
server.requestTimeout = 0; // the log stream and the export are long-lived
server.listen(config.port, config.bind, () => {
  logger.info('yuki-web listening', {
    url: `http://${config.bind.includes(':') ? `[${config.bind}]` : config.bind}:${config.port}`,
    version: pkg.version,
    supports: pkg.yukiContract,
    api: config.apiUrl,
  });
  contract.start();
});

const shutdown = (signal: string): void => {
  logger.info('shutting down', { signal });
  contract.stop();
  server.close(() => {
    db.close();
    requests.close();
    process.exit(0);
  });
  server.closeAllConnections();
};
process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  shutdown('SIGINT');
});
