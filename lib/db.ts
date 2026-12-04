import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface DbUser {
  id: number;
  email: string;
  name: string;
  phone: string | null;
  membership_status: 'pending' | 'active';
  plan_id: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface DbOrder {
  order_id: string;
  user_id: number;
  plan_id: string;
  order_name: string;
  amount: number;
  currency: string;
  status: 'READY' | 'PAID' | 'FAILED';
  payment_key: string | null;
  method: string | null;
  receipt_url: string | null;
  approved_at: string | null;
  created_at: string;
}

const dbPath = process.env.DB_PATH || path.join(process.cwd(), 'data', 'life-energy.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    phone TEXT,
    password_hash TEXT NOT NULL,
    membership_status TEXT NOT NULL DEFAULT 'pending',
    plan_id TEXT,
    paid_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS orders (
    order_id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    plan_id TEXT NOT NULL,
    order_name TEXT NOT NULL,
    amount INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'KRW',
    status TEXT NOT NULL DEFAULT 'READY',
    payment_key TEXT,
    method TEXT,
    receipt_url TEXT,
    approved_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// Safe migration if users table existed before phone column was added
try {
  db.exec(`ALTER TABLE users ADD COLUMN phone TEXT;`);
} catch {
  // column already exists
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function createUser(email: string, name: string, phone: string, password: string): DbUser {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPhone = phone.trim();
  const passwordHash = hashPassword(password);
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO users (email, name, phone, password_hash, membership_status, created_at)
    VALUES (?, ?, ?, ?, 'pending', ?)
  `);
  const result = stmt.run(normalizedEmail, name.trim(), normalizedPhone, passwordHash, now);
  return getUserById(Number(result.lastInsertRowid))!;
}

export function authenticateUser(email: string, password: string): DbUser | null {
  const normalizedEmail = email.trim().toLowerCase();
  const row = db
    .prepare(
      `SELECT id, email, name, phone, password_hash, membership_status, plan_id, paid_at, created_at
       FROM users WHERE email = ?`
    )
    .get(normalizedEmail) as (DbUser & { password_hash: string }) | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    return null;
  }

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    phone: row.phone ?? null,
    membership_status: row.membership_status,
    plan_id: row.plan_id,
    paid_at: row.paid_at,
    created_at: row.created_at,
  };
}

export function getUserById(id: number): DbUser | null {
  const row = db
    .prepare(
      `SELECT id, email, name, phone, membership_status, plan_id, paid_at, created_at
       FROM users WHERE id = ?`
    )
    .get(id) as DbUser | undefined;
  return row ?? null;
}

export function createSession(userId: number): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 14); // 14 days
  db.prepare(
    `INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`
  ).run(token, userId, expires.toISOString(), now.toISOString());
  return token;
}

export function getUserBySessionToken(token: string | undefined): DbUser | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.phone, u.membership_status, u.plan_id, u.paid_at, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token) as (DbUser & { expires_at: string }) | undefined;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    deleteSession(token);
    return null;
  }

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    phone: row.phone ?? null,
    membership_status: row.membership_status,
    plan_id: row.plan_id,
    paid_at: row.paid_at,
    created_at: row.created_at,
  };
}

export function deleteSession(token: string): void {
  db.prepare(`DELETE FROM sessions WHERE token = ?`).run(token);
}

export function createOrder(params: {
  orderId: string;
  userId: number;
  planId: string;
  orderName: string;
  amount: number;
}): DbOrder {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO orders (order_id, user_id, plan_id, order_name, amount, currency, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'KRW', 'READY', ?)`
  ).run(params.orderId, params.userId, params.planId, params.orderName, params.amount, now);
  return getOrderById(params.orderId)!;
}

export function getOrderById(orderId: string): DbOrder | null {
  const row = db
    .prepare(`SELECT * FROM orders WHERE order_id = ?`)
    .get(orderId) as DbOrder | undefined;
  return row ?? null;
}

export function getOrdersByUserId(userId: number): DbOrder[] {
  return db
    .prepare(`SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`)
    .all(userId) as unknown as DbOrder[];
}

export function markOrderPaid(params: {
  orderId: string;
  paymentKey: string;
  method: string;
  receiptUrl: string | null;
}): { order: DbOrder; user: DbUser } {
  const now = new Date().toISOString();
  const order = getOrderById(params.orderId);
  if (!order) {
    throw new Error('주문을 찾을 수 없습니다.');
  }

  db.prepare(
    `UPDATE orders
     SET status = 'PAID', payment_key = ?, method = ?, receipt_url = ?, approved_at = ?
     WHERE order_id = ?`
  ).run(params.paymentKey, params.method, params.receiptUrl, now, params.orderId);

  db.prepare(
    `UPDATE users
     SET membership_status = 'active', plan_id = ?, paid_at = ?
     WHERE id = ?`
  ).run(order.plan_id, now, order.user_id);

  return {
    order: getOrderById(params.orderId)!,
    user: getUserById(order.user_id)!,
  };
}
