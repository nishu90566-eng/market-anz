import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { createApiApp } from './app.js';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

async function startLocalServer() {
  const { app, getProviderId } = await createApiApp({ port: PORT });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', async (_req, res) => {
      const html = await fs.readFile(path.join(distDir, 'index.html'), 'utf8');
      res.setHeader('Content-Type', 'text/html').send(html);
    });
  }

  app.listen(PORT, () => {
    console.log(`[MarketTree] Server running at http://localhost:${PORT} (provider: ${getProviderId()})`);
  });
}

startLocalServer().catch((err) => {
  console.error('[MarketTree] Fatal startup error:', err);
  process.exit(1);
});
