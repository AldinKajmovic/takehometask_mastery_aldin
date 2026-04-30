/**
 * Auth routes — register, login, refresh, logout, profile management.
 */
import { Router } from 'express';
import User from '../models/User.js';
import {
  hashPassword, verifyPassword,
  createAccessToken, setAuthCookies, clearAuthCookies,
  createRefreshToken, rotateRefreshToken, revokeRefreshTokenFamily, revokeAllUserTokens,
  authMiddleware, csrfMiddleware,
} from '../middleware/auth.js';
import {
  authLimiter, refreshLimiter, emailChangeLimiter, passwordChangeLimiter,
} from '../middleware/rateLimiter.js';
import {
  EMAIL_MAX_LEN, PASSWORD_MIN_LEN, PASSWORD_MAX_LEN,
} from '../config/constants.js';

const router = Router();

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function validateEmail(email) {
  if (typeof email !== 'string' || !EMAIL_RE.test(email) || email.length > EMAIL_MAX_LEN) {
    return 'Invalid email format';
  }
  return null;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LEN || password.length > PASSWORD_MAX_LEN) {
    return `Password must be ${PASSWORD_MIN_LEN}–${PASSWORD_MAX_LEN} characters`;
  }
  return null;
}

// POST /api/auth/register
router.post('/register', authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};

    const emailErr = validateEmail(email);
    if (emailErr) return res.status(400).json({ detail: emailErr });
    const passErr = validatePassword(password);
    if (passErr) return res.status(400).json({ detail: passErr });

    const normalized = email.toLowerCase();
    const existing = await User.findOne({ email: normalized });
    if (existing) return res.status(400).json({ detail: 'Email already registered' });

    const hashed = await hashPassword(password);
    const user = await User.create({ email: normalized, hashedPassword: hashed });

    res.status(201).json({ id: user._id, email: user.email });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ detail: 'Internal server error' });
  }
});

// POST /api/auth/login
router.post('/login', authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};

    // Validate inputs before touching the DB so we never query with `undefined`.
    if (validateEmail(email) || typeof password !== 'string') {
      // Still spend bcrypt time to keep timing flat.
      await verifyPassword('dummy', null);
      return res.status(401).json({ detail: 'Incorrect email or password' });
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    const ok = await verifyPassword(password, user?.hashedPassword);

    if (!user || !ok) {
      return res.status(401).json({ detail: 'Incorrect email or password' });
    }

    const accessToken = createAccessToken({ sub: String(user._id) });
    const { raw: refreshRaw, expiresAt } = await createRefreshToken(user._id);
    setAuthCookies(res, accessToken, refreshRaw, expiresAt);

    res.json({ detail: 'Logged in successfully' });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ detail: 'Internal server error' });
  }
});

// POST /api/auth/refresh
router.post('/refresh', refreshLimiter, async (req, res) => {
  try {
    const oldToken = req.cookies?.refresh_token;
    if (!oldToken) {
      return res.status(401).json({ detail: 'No refresh token' });
    }

    const result = await rotateRefreshToken(oldToken);
    if (!result) {
      clearAuthCookies(res);
      return res.status(401).json({ detail: 'Invalid or expired refresh token' });
    }

    const accessToken = createAccessToken({ sub: String(result.userId) });
    setAuthCookies(res, accessToken, result.raw, result.expiresAt);

    res.json({ detail: 'Token refreshed' });
  } catch (err) {
    console.error('Refresh error:', err);
    res.status(500).json({ detail: 'Internal server error' });
  }
});

// POST /api/auth/logout
router.post('/logout', csrfMiddleware, async (req, res) => {
  try {
    const rawToken = req.cookies?.refresh_token;
    if (rawToken) await revokeRefreshTokenFamily(rawToken);
    clearAuthCookies(res);
    res.json({ detail: 'Logged out successfully' });
  } catch (err) {
    console.error('Logout error:', err);
    res.status(500).json({ detail: 'Internal server error' });
  }
});

// GET /api/auth/me
router.get('/me', authMiddleware, (req, res) => {
  res.json({ id: req.user._id, email: req.user.email });
});

// POST /api/auth/change-email
router.post('/change-email', csrfMiddleware, emailChangeLimiter, authMiddleware, async (req, res) => {
  try {
    const { new_email, current_password } = req.body || {};

    if (!(await verifyPassword(current_password, req.user.hashedPassword))) {
      return res.status(401).json({ detail: 'Incorrect password' });
    }

    const emailErr = validateEmail(new_email);
    if (emailErr) return res.status(400).json({ detail: emailErr });

    const normalized = new_email.trim().toLowerCase();
    const existing = await User.findOne({ email: normalized });
    if (existing) return res.status(400).json({ detail: 'Email already in use' });

    req.user.email = normalized;
    await req.user.save();

    // SECURITY: revoke all refresh tokens — force re-login on all devices.
    await revokeAllUserTokens(req.user._id);

    res.json({ id: req.user._id, email: req.user.email });
  } catch (err) {
    console.error('Change email error:', err);
    res.status(500).json({ detail: 'Internal server error' });
  }
});

// POST /api/auth/change-password
router.post('/change-password', csrfMiddleware, passwordChangeLimiter, authMiddleware, async (req, res) => {
  try {
    const { old_password, new_password, confirm_password } = req.body || {};

    if (!(await verifyPassword(old_password, req.user.hashedPassword))) {
      return res.status(400).json({ detail: 'Incorrect old password' });
    }
    if (new_password !== confirm_password) {
      return res.status(400).json({ detail: 'New passwords do not match' });
    }
    if (new_password === old_password) {
      return res.status(400).json({ detail: 'New password must differ from old password' });
    }

    const passErr = validatePassword(new_password);
    if (passErr) return res.status(400).json({ detail: passErr });

    req.user.hashedPassword = await hashPassword(new_password);
    await req.user.save();

    await revokeAllUserTokens(req.user._id);

    res.json({ detail: 'Password updated successfully' });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ detail: 'Internal server error' });
  }
});

export default router;
