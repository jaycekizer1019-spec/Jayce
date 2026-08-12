import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import {
  COOKIE_NAME, cookieOptions, createUser, findUserByEmail, requireAuth,
  sanitize, signToken, verifyPassword,
} from '../auth.js';
import { ah, audit, now, parse } from '../lib/util.js';

export const authRouter = Router();

const credentials = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
});

/** True until the very first account exists — gates open registration. */
function needsBootstrap() {
  return db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0;
}

authRouter.get('/bootstrap', (_req, res) => {
  res.json({ needsBootstrap: needsBootstrap() });
});

/** Creates the first owner account. Closed forever after that. */
authRouter.post('/bootstrap', ah(async (req, res) => {
  if (!needsBootstrap()) {
    return res.status(409).json({ error: 'An account already exists. Sign in instead.' });
  }
  const body = parse(credentials.extend({ fullName: z.string().min(1) }), req.body);
  const user = createUser({ ...body, role: 'owner' });
  const token = signToken(user);
  res.cookie(COOKIE_NAME, token, cookieOptions());
  res.status(201).json({ user, token });
}));

authRouter.post('/login', ah(async (req, res) => {
  const { email, password } = parse(credentials, req.body);
  const user = findUserByEmail(email);

  // Same response for unknown email and wrong password — don't leak which.
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Incorrect email or password.' });
  }

  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now(), user.id);
  const clean = sanitize({ ...user, last_login_at: now() });
  const token = signToken(user);
  res.cookie(COOKIE_NAME, token, cookieOptions());
  res.json({ user: clean, token });
}));

authRouter.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

authRouter.get('/users', requireAuth, (req, res) => {
  const users = db
    .prepare('SELECT id, email, full_name, role, avatar_seed, last_login_at, created_at FROM users ORDER BY created_at')
    .all();
  res.json({ users });
});

authRouter.post('/users', requireAuth, ah(async (req, res) => {
  if (!['owner', 'admin'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Only owners and admins can invite users.' });
  }
  const body = parse(
    credentials.extend({
      fullName: z.string().min(1),
      role: z.enum(['owner', 'admin', 'manager', 'viewer']).default('manager'),
    }),
    req.body
  );
  if (findUserByEmail(body.email)) {
    return res.status(409).json({ error: 'That email is already registered.' });
  }
  const user = createUser(body);
  audit(req, { action: 'user.create', entity: 'user', entityId: user.id, summary: `Invited ${user.email}` });
  res.status(201).json({ user });
}));
