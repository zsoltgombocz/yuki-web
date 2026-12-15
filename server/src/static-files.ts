import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Logger } from './logger.js';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

/** Serves the built frontend, with the SPA fallback to index.html. */
export interface StaticFiles {
  /** Handles a GET or HEAD for a non-API path. */
  serve(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void>;
}

/** Creates {@link StaticFiles} for `root` (the `public/` directory). */
export function createStaticFiles(deps: { root: string; logger: Logger }): StaticFiles {
  const root = normalize(deps.root);

  const resolveSafe = (pathname: string): string | null => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return null;
    }
    if (decoded.includes('\0')) return null;
    const full = normalize(join(root, decoded));
    if (full !== root && !full.startsWith(root.endsWith(sep) ? root : root + sep)) return null;
    return full;
  };

  const send = async (
    req: IncomingMessage,
    res: ServerResponse,
    file: string,
    size: number,
    cache: string,
  ): Promise<void> => {
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': size,
      'Cache-Control': cache,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    await pipeline(createReadStream(file), res);
  };

  const fileSize = async (file: string): Promise<number | null> => {
    try {
      const s = await stat(file);
      return s.isFile() ? s.size : null;
    } catch {
      return null;
    }
  };

  return {
    async serve(req, res, pathname) {
      const full = resolveSafe(pathname);
      if (full === null) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      if (pathname !== '/' && !pathname.endsWith('/')) {
        const size = await fileSize(full);
        if (size !== null) {
          const immutable = pathname.startsWith('/assets/');
          await send(
            req,
            res,
            full,
            size,
            immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
          );
          return;
        }
        // A missing asset is a 404, not the app shell.
        if (pathname.startsWith('/assets/') || extname(pathname) !== '') {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }
      }
      const index = join(root, 'index.html');
      const size = await fileSize(index);
      if (size === null) {
        deps.logger.warn('frontend not built: index.html missing', { root });
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('The yuki-web frontend is not built (public/index.html is missing).');
        return;
      }
      await send(req, res, index, size, 'no-cache');
    },
  };
}
