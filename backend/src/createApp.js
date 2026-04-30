/**
 * Express app factory — creates and configures the Express application.
 * Separated from app.js so tests can import without triggering listen/connect.
 */
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { MAX_REQUEST_BODY_BYTES } from './config/constants.js';
import authRoutes from './routes/auth.js';
import documentRoutes from './routes/documents.js';
import dashboardRoutes from './routes/dashboard.js';

export function createApp() {
  const app = express();

  // Behind Docker/nginx reverse proxy — trust the first proxy so
  // express-rate-limit reads the real client IP from X-Forwarded-For.
  app.set('trust proxy', 1);

  // ── Security headers ────────────────────────────────────────────────────
  app.use(helmet());

  // ── CORS ──────────────────────────────────────────────────────────────────
  const corsOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3100')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(cors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
  }));

  // ── Body parsing ──────────────────────────────────────────────────────────
  app.use(express.json({ limit: MAX_REQUEST_BODY_BYTES }));
  app.use(express.urlencoded({ extended: true, limit: MAX_REQUEST_BODY_BYTES }));
  app.use(cookieParser());

  // ── Routes ────────────────────────────────────────────────────────────────
  app.use('/api/auth', authRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/dashboard', dashboardRoutes);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // ── Error handling ────────────────────────────────────────────────────────
  app.use((err, _req, res, _next) => {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ detail: 'Request body too large' });
    }
    console.error('Unhandled error:', err);
    res.status(500).json({ detail: 'Internal server error' });
  });

  return app;
}
