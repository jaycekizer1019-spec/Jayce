import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { nanoid } from 'nanoid';
import { db } from './db.js';

const TOKEN_TTL = '12h';
export const COOKIE_NAME = 'aurum_session';

function secret() {
  const s = process.env.JWT_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set in production.');
  }
  // Dev-only fallback so `npm run dev` works with no setup.
  return 'dev-only-insecure-secret-change-me';
}

export function hashPassword(plain) {
  return bcrypt.hashSync(plain, 10);
}

export function verifyPassword(plain, hash) {
  return bcrypt.compareSync(plain, hash);
}

export function createUser({ email, password, fullName, role = 'admin' }) {
  const now = new Date().toISOString();
  const user = {
    id: nanoid(),
    email: email.toLowerCase().trim(),
    password_hash: hashPassword(password),
    full_name: fullName,
    role,
    avatar_seed: nanoid(8),
    created_at: now,
  };
  db.prepare(
    `INSERT INTO users (id, email, password_hash, full_name, role, avatar_seed, created_at)
     VALUES (@id, @email, @password_hash, @full_name, @role, @avatar_seed, @created_at)`
  ).run(user);
  return sanitize(user);
}

export function findUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).toLowerCase().trim());
}

export function signToken(user) {
  return jwt.sign({ sub: user.id, email: user.email, role: user.role }, secret(), {
    expiresIn: TOKEN_TTL,
  });
}

export function verifyToken(token) {
  try {
    return jwt.verify(token, secret());
  } catch {
    return null;
  }
}

export function sanitize(user) {
  if (!user) return null;
  const { password_hash, ...rest } = user;
  return rest;
}

/** Attach req.user when a valid session cookie or bearer token is present. */
export function attachUser(req, _res, next) {
  const bearer = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7)
    : null;
  const token = req.cookies?.[COOKIE_NAME] ?? bearer;
  if (!token) return next();

  const payload = verifyToken(token);
  if (!payload) return next();

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
  if (user) req.user = sanitize(user);
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
  next();
}

/** Role gate. Owner outranks admin outranks manager outranks viewer. */
const RANK = { viewer: 0, manager: 1, admin: 2, owner: 3 };

export function requireRole(minRole) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    if ((RANK[req.user.role] ?? 0) < (RANK[minRole] ?? 0)) {
      return res.status(403).json({ error: `Requires ${minRole} role or higher.` });
    }
    next();
  };
}

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 12 * 60 * 60 * 1000,
    path: '/',
  };
}
