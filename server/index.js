import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { Server as SocketServer } from 'socket.io';
import telegrafPkg from 'telegraf';
const { webhookCallback } = telegrafPkg;
import { initializeDatabase, pool } from './db.js';
import { resolveIdentity } from './auth.js';
import { createBot, markWebhook, clearWebhookForPolling } from './bot.js';
import { createApiRouter, attachBot } from './api.js';
import { attachRealtime } from './realtime.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const app = express();
const server = http.createServer(app);
const io = new SocketServer(server, {
  cors: { origin: process.env.NODE_ENV === 'production' ? false : ['http://localhost:5173'] },
  transports: ['websocket', 'polling'],
});

const port = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: isProduction ? {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://telegram.org'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'", 'https://telegram.org', 'wss:'],
      fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
      frameAncestors: ['https://web.telegram.org', 'https://telegram.org'],
    },
  } : false,
  crossOriginEmbedderPolicy: false,
}));
app.use(express.json({ limit: '1mb' }));
app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 180, standardHeaders: true, legacyHeaders: false }));

await initializeDatabase();

let bot = null;
if (process.env.BOT_TOKEN) {
  const appUrl = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${port}`;
  bot = createBot({ token: process.env.BOT_TOKEN, appUrl });
  attachBot(bot);
  if (isProduction) {
    const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!webhookSecret || webhookSecret.length < 20) throw new Error('TELEGRAM_WEBHOOK_SECRET must be at least 20 characters in production.');
    const publicUrl = process.env.RENDER_EXTERNAL_URL || process.env.APP_URL;
    if (!publicUrl?.startsWith('https://')) throw new Error('Set RENDER_EXTERNAL_URL or APP_URL to the public HTTPS Render URL.');
    await markWebhook(bot, publicUrl, webhookSecret);
    app.post('/telegram/webhook', webhookCallback(bot, 'express', { secretToken: webhookSecret }));
    console.log('Telegram webhook configured.');
  } else {
    await clearWebhookForPolling(bot);
    await bot.launch();
    console.log('Telegram bot started in long-polling mode.');
  }
} else {
  console.warn('BOT_TOKEN is empty: Telegram integration and real Stars checkout are disabled.');
}

app.use('/api', createApiRouter());

io.use(async (socket, next) => {
  try {
    const identity = await resolveIdentity({
      initData: socket.handshake.auth?.initData,
      devAuth: socket.handshake.auth?.devAuth,
    });
    socket.data.user = identity;
    next();
  } catch (error) {
    next(new Error(error.message || 'Unauthorized'));
  }
});

io.on('connection', (socket) => {
  socket.join(`user:${socket.data.user.id}`);
  socket.emit('feed:connected', { ok: true });
});
attachRealtime(io);

if (process.env.NODE_ENV === 'production') {
  const clientDist = path.join(rootDir, 'dist');
  app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/telegram')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => res.status(200).send('UPGRADER API is running. Open the Vite app at http://localhost:5173'));
}

app.use((error, _req, res, _next) => {
  console.error('Unhandled request error:', error);
  res.status(500).json({ error: 'Внутренняя ошибка сервера.' });
});

server.listen(port, '0.0.0.0', () => {
  console.log(`UPGRADER server listening on port ${port}`);
});

async function shutdown(signal) {
  console.log(`${signal} received. Shutting down...`);
  if (bot && !isProduction) bot.stop(signal);
  io.close();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}
process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
