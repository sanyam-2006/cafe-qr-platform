import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'cafe-qr-dev-secret-change-in-production';
const SUPER_ADMIN_KEY = process.env.SUPER_ADMIN_KEY || 'super-admin-dev-key';

export interface OwnerJwtPayload {
  userId: string;
  restaurantId: string;
  restaurantCode: string;
  email: string;
}

export interface AuthedRequest extends Request {
  owner?: OwnerJwtPayload;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function signOwnerToken(payload: OwnerJwtPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '30d' });
}

export function verifyOwnerToken(token: string): OwnerJwtPayload {
  return jwt.verify(token, JWT_SECRET) as OwnerJwtPayload;
}

export function requireOwnerAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid authorization token' });
    return;
  }

  try {
    req.owner = verifyOwnerToken(header.slice(7));
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired owner token' });
  }
}

export function requireSuperAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const key = req.headers['x-super-admin-key'];
  if (key !== SUPER_ADMIN_KEY) {
    res.status(403).json({ error: 'Forbidden: invalid super admin key' });
    return;
  }
  next();
}
