import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import RefreshToken from '../models/RefreshToken.js';
import { BCRYPT_COST } from '../config/constants.js';

const SECRET_KEY = process.env.SECRET_KEY;
if (!SECRET_KEY) {
  throw new Error('SECRET_KEY environment variable is required (set it in .env)');
}

const ALGORITHM = process.env.ALGORITHM || 'HS256';
const ACCESS_TOKEN_EXPIRE_MINUTES = parseInt(process.env.ACCESS_TOKEN_EXPIRE_MINUTES || '15', 10);
const REFRESH_TOKEN_EXPIRE_DAYS = parseInt(process.env.REFRESH_TOKEN_EXPIRE_DAYS || '7', 10);

const DUMMY_HASH = bcrypt.hashSync('dummy', BCRYPT_COST);

// ── Password helpers ────────────────────────────────────────────────────────

export async function hashPassword(plain) {
  return bcrypt.hash(plain, BCRYPT_COST);
}

export async function verifyPassword(plain, hashed) {
  if (!plain || !hashed) {
    // Still spend bcrypt time so callers can't time-distinguish missing input.
    await bcrypt.compare('dummy', DUMMY_HASH);
    return false;
  }
  try {
    return await bcrypt.compare(plain, hashed);
  } catch {
    return false;
  }
}

// ── JWT helpers ─────────────────────────────────────────────────────────────

export function createAccessToken(payload) {
  return jwt.sign(payload, SECRET_KEY, {
    algorithm: ALGORITHM,
    expiresIn: `${ACCESS_TOKEN_EXPIRE_MINUTES}m`,
  });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, SECRET_KEY, { algorithms: [ALGORITHM] });
}

// ── Refresh token helpers ───────────────────────────────────────────────────

function hashToken(raw) {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export async function createRefreshToken(userId) {
  const raw = crypto.randomBytes(64).toString('hex');
  const family = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60 * 1000);
  await RefreshToken.create({
    userId,
    token: hashToken(raw),
    family,
    expiresAt,
  });
  return { raw, expiresAt };
}

export async function rotateRefreshToken(rawOld) {
  const hashed = hashToken(rawOld);
  const existing = await RefreshToken.findOne({ token: hashed });

  if (!existing) return null;

  // SECURITY: replay detection — if a revoked token is reused, revoke them.
  if (existing.revoked) {
    await RefreshToken.updateMany({ family: existing.family }, { revoked: true });
    return null;
  }

  if (existing.expiresAt < new Date()) return null;

  // Revoke old token.
  existing.revoked = true;
  await existing.save();

  // Issue new token in the same family.
  const raw = crypto.randomBytes(64).toString('hex');
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60 * 1000);
  await RefreshToken.create({
    userId: existing.userId,
    token: hashToken(raw),
    family: existing.family,
    expiresAt,
  });
  return { raw, expiresAt, userId: existing.userId };
}

export async function revokeRefreshTokenFamily(rawToken) {
  const hashed = hashToken(rawToken);
  const existing = await RefreshToken.findOne({ token: hashed });
  if (existing) {
    await RefreshToken.updateMany({ family: existing.family }, { revoked: true });
  }
}

export async function revokeAllUserTokens(userId) {
  await RefreshToken.updateMany({ userId }, { revoked: true });
}

// ── CSRF ────────────────────────────────────────────────────────────────────

export function generateCsrfToken() {
  return crypto.randomBytes(32).toString('base64url');
}

// ── Cookie config ───────────────────────────────────────────────────────────

const isProd = () => process.env.APP_ENV === 'production';

export function setAuthCookies(res, accessToken, refreshRaw, refreshExpiresAt) {
  const prod = isProd();

  res.cookie('access_token', accessToken, {
    httpOnly: true,
    secure: prod,
    sameSite: 'lax',
    maxAge: ACCESS_TOKEN_EXPIRE_MINUTES * 60 * 1000,
  });

  res.cookie('refresh_token', refreshRaw, {
    httpOnly: true,
    secure: prod,
    sameSite: 'strict',
    maxAge: refreshExpiresAt - Date.now(),
  });

  const csrf = generateCsrfToken();
  res.cookie('csrf_token', csrf, {
    httpOnly: false,
    secure: prod,
    sameSite: 'lax',
    maxAge: ACCESS_TOKEN_EXPIRE_MINUTES * 60 * 1000,
  });
}

export function clearAuthCookies(res) {
  const prod = isProd();
  res.clearCookie('access_token', { sameSite: 'lax', secure: prod });
  res.clearCookie('refresh_token', { sameSite: 'strict', secure: prod });
  res.clearCookie('csrf_token', { sameSite: 'lax', secure: prod });
}

// ── Express middleware ──────────────────────────────────────────────────────

export async function authMiddleware(req, res, next) {
  let token = req.cookies?.access_token;

  // Fallback to Authorization header.
  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.slice(7);
    }
  }

  if (!token) {
    return res.status(401).json({ detail: 'Could not validate credentials' });
  }

  try {
    const payload = verifyAccessToken(token);
    const user = await User.findById(payload.sub);
    if (!user) {
      return res.status(401).json({ detail: 'Could not validate credentials' });
    }
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ detail: 'Could not validate credentials' });
  }
}

export function csrfMiddleware(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  // CSRF only protects authenticated state-changing requests; returning 403 here would
  // mask the real "not logged in" cause.
  const hasBearer = req.headers.authorization?.startsWith?.('Bearer ');
  if (!req.cookies?.access_token && !hasBearer) return next();

  const cookieToken = req.cookies?.csrf_token;
  const headerToken = req.headers['x-csrf-token'];

  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    return res.status(403).json({ detail: 'CSRF token missing or invalid' });
  }
  next();
}

export { ACCESS_TOKEN_EXPIRE_MINUTES, REFRESH_TOKEN_EXPIRE_DAYS };
