import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../server/app.js';

let appPromise: ReturnType<typeof createApiApp> | null = null;

/** Vercel Serverless entry point preserving subpaths via `__path` rewrite parameter. */
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.url) {
    const parsed = new URL(req.url, 'http://localhost');
    const subPath = parsed.searchParams.get('__path');
    if (subPath !== null) {
      parsed.searchParams.delete('__path');
      const qs = parsed.searchParams.toString();
      const cleanSub = subPath.replace(/^\/+/, '');
      req.url = `/api${cleanSub ? `/${cleanSub}` : ''}${qs ? `?${qs}` : ''}`;
    }
  }

  if (!appPromise) {
    appPromise = createApiApp();
  }
  const { app } = await appPromise;
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
