import { Router, type Request, type Response, type NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { AuthUseCases } from '../../application/use-cases/AuthUseCases';
import { PrismaAuthRepository, isUniqueViolation } from '../outbound/PrismaAuthRepository';
import type { PublicUser } from '../../domain/ports/AuthRepository';

const router = Router();
const cases = new AuthUseCases(new PrismaAuthRepository());
const cookieName = 'helpdesk_session';
const isProduction = process.env.NODE_ENV === 'production';
const cookieBase = { httpOnly: true, secure: isProduction, sameSite: 'lax' as const, path: '/' };
const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false });
const wrap = (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => { Promise.resolve(fn(req, res, next)).catch(next); };
const registerSchema = z.object({
  name: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128)
}).strict();
const loginSchema = z.object({ email: z.string().trim().email(), password: z.string().min(1) }).strict();

declare global { namespace Express { interface Request { authUser?: PublicUser } } }
export const requireAuth = wrap(async (req, res, next) => {
  const token = req.cookies?.[cookieName];
  if (typeof token !== 'string') { res.status(401).json({ error: 'No autenticado' }); return; }
  const session = await cases.currentUser(token);
  if (!session) { res.status(401).json({ error: 'Sesión inválida o expirada' }); return; }
  req.authUser = session.user;
  next();
});
export function requireRole(...roles: PublicUser['role'][]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.authUser || !roles.includes(req.authUser.role)) { res.status(403).json({ error: 'Sin permisos' }); return; }
    next();
  };
}
router.post('/register', limiter, wrap(async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  try {
    const user = await cases.register(parsed.data.name, parsed.data.email, parsed.data.password);
    res.status(201).json({ user });
  } catch (error) {
    if (isUniqueViolation(error)) { res.status(409).json({ error: 'Correo no disponible' }); return; }
    throw error;
  }
}));
router.post('/login', limiter, wrap(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  const result = await cases.login(parsed.data.email, parsed.data.password);
  if (!result) { res.status(401).json({ error: 'Credenciales inválidas' }); return; }
  res.cookie(cookieName, result.token, { ...cookieBase, maxAge: result.durationMs });
  res.json({ user: result.user });
}));
router.get('/me', requireAuth, (req, res) => { res.json({ user: req.authUser }); });
router.post('/logout', requireAuth, wrap(async (req, res) => {
  const token = req.cookies[cookieName] as string;
  await cases.logout(token);
  res.clearCookie(cookieName, cookieBase);
  res.status(204).send();
}));
export const authRouter = router;
