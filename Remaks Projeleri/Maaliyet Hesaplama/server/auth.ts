// Giriş, oturum ve rol yetkileri
import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { db } from "./db.ts";
import type { Role } from "../shared/types.ts";

export interface SessionUser {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  must_change: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { user?: SessionUser }
  }
}

// Sipariş paneli ve e-ticaret müşteri girişi "remaks_oturum" kullanıyor; çerezler porta göre ayrılmadığı için ad ayrı olmalı.
const COOKIE = "remaks_maliyet_oturum";
const SESSION_DAYS = 7;

export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 32);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const hash = crypto.scryptSync(pw, Buffer.from(saltHex, "hex"), 32);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, "hex"));
}

export function randomPassword(): string {
  // karışması kolay karakterler (0/O, 1/l/I) çıkarıldı
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(10);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export function createSession(userId: number): string {
  const token = crypto.randomBytes(32).toString("hex");
  const exp = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  db.prepare("INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)").run(token, userId, exp);
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(new Date().toISOString());
  return token;
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: "strict", maxAge: SESSION_DAYS * 864e5, path: "/" });
}

export function clearSession(req: Request, res: Response) {
  const t = readToken(req);
  if (t) db.prepare("DELETE FROM sessions WHERE token=?").run(t);
  res.clearCookie(COOKIE, { path: "/" });
}

function readToken(req: Request): string | null {
  const raw = req.headers.cookie ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return decodeURIComponent(v.join("="));
  }
  return null;
}

export function loadUser(req: Request, _res: Response, next: NextFunction) {
  const t = readToken(req);
  if (t) {
    const row = db.prepare(`SELECT u.id, u.username, u.full_name, u.role, u.must_change FROM sessions s
      JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ? AND u.active = 1`)
      .get(t, new Date().toISOString()) as Record<string, unknown> | undefined;
    if (row) {
      req.user = { id: row.id as number, username: row.username as string, full_name: row.full_name as string,
        role: row.role as Role, must_change: !!row.must_change };
    }
  }
  next();
}

export function requireLogin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Oturum açmanız gerekiyor" });
  next();
}

const LEVEL: Record<Role, number> = { personel: 1, yonetici: 2, superadmin: 3 };

export function requireRole(min: Role) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "Oturum açmanız gerekiyor" });
    if (LEVEL[req.user.role] < LEVEL[min]) return res.status(403).json({ error: "Bu işlem için yetkiniz yok" });
    next();
  };
}

export function can(user: SessionUser | undefined, min: Role): boolean {
  return !!user && LEVEL[user.role] >= LEVEL[min];
}
