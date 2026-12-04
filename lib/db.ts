import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AccountType } from './plans.ts';

export interface DbUser {
  id: number;
  email: string;
  name: string;
  phone: string | null;
  account_type: AccountType;
  membership_status: 'pending' | 'active';
  plan_id: string | null;
  token_balance: number;
  overage_seconds: number;
  total_used_seconds: number;
  paid_at: string | null;
  created_at: string;
}

export interface DbOrder {
  order_id: string;
  user_id: number;
  plan_id: string;
  order_name: string;
  amount: number;
  tokens_granted: number;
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
    account_type TEXT NOT NULL DEFAULT 'personal',
    password_hash TEXT NOT NULL,
    membership_status TEXT NOT NULL DEFAULT 'pending',
    plan_id TEXT,
    token_balance INTEGER NOT NULL DEFAULT 0,
    overage_seconds INTEGER NOT NULL DEFAULT 0,
    total_used_seconds INTEGER NOT NULL DEFAULT 0,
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
    tokens_granted INTEGER NOT NULL DEFAULT 0,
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

// Safe migrations for existing SQLite databases
const safeMigrations = [
  `ALTER TABLE users ADD COLUMN phone TEXT;`,
  `ALTER TABLE users ADD COLUMN account_type TEXT NOT NULL DEFAULT 'personal';`,
  `ALTER TABLE users ADD COLUMN token_balance INTEGER NOT NULL DEFAULT 0;`,
  `ALTER TABLE users ADD COLUMN overage_seconds INTEGER NOT NULL DEFAULT 0;`,
  `ALTER TABLE users ADD COLUMN total_used_seconds INTEGER NOT NULL DEFAULT 0;`,
  `ALTER TABLE orders ADD COLUMN tokens_granted INTEGER NOT NULL DEFAULT 0;`,
];
for (const sql of safeMigrations) {
  try {
    db.exec(sql);
  } catch {
    // column already exists
  }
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

const USER_SELECT_FIELDS = `
  id, email, name, phone, account_type, membership_status, plan_id,
  token_balance, overage_seconds, total_used_seconds, paid_at, created_at
`;

export function createUser(
  email: string,
  name: string,
  phone: string,
  password: string,
  accountType: AccountType = 'personal'
): DbUser {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPhone = phone.trim();
  const passwordHash = hashPassword(password);
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO users (email, name, phone, account_type, password_hash, membership_status, token_balance, overage_seconds, total_used_seconds, created_at)
    VALUES (?, ?, ?, ?, ?, 'pending', 0, 0, 0, ?)
  `);
  const result = stmt.run(normalizedEmail, name.trim(), normalizedPhone, accountType, passwordHash, now);
  return getUserById(Number(result.lastInsertRowid))!;
}

export function authenticateUser(email: string, password: string): DbUser | null {
  const normalizedEmail = email.trim().toLowerCase();
  const row = db
    .prepare(
      `SELECT ${USER_SELECT_FIELDS}, password_hash FROM users WHERE email = ?`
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
    account_type: row.account_type === 'enterprise' ? 'enterprise' : 'personal',
    membership_status: row.membership_status,
    plan_id: row.plan_id,
    token_balance: row.token_balance ?? 0,
    overage_seconds: row.overage_seconds ?? 0,
    total_used_seconds: row.total_used_seconds ?? 0,
    paid_at: row.paid_at,
    created_at: row.created_at,
  };
}

export function getUserById(id: number): DbUser | null {
  const row = db
    .prepare(`SELECT ${USER_SELECT_FIELDS} FROM users WHERE id = ?`)
    .get(id) as DbUser | undefined;
  return row ?? null;
}

export function updateUserAccountType(userId: number, accountType: AccountType): DbUser {
  db.prepare(`UPDATE users SET account_type = ? WHERE id = ?`).run(accountType, userId);
  return getUserById(userId)!;
}

export function createSession(userId: number): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 14);
  db.prepare(
    `INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`
  ).run(token, userId, expires.toISOString(), now.toISOString());
  return token;
}

export function getUserBySessionToken(token: string | undefined): DbUser | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.phone, u.account_type, u.membership_status, u.plan_id,
              u.token_balance, u.overage_seconds, u.total_used_seconds, u.paid_at, u.created_at, s.expires_at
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
    account_type: row.account_type === 'enterprise' ? 'enterprise' : 'personal',
    membership_status: row.membership_status,
    plan_id: row.plan_id,
    token_balance: row.token_balance ?? 0,
    overage_seconds: row.overage_seconds ?? 0,
    total_used_seconds: row.total_used_seconds ?? 0,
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
  tokensGranted: number;
}): DbOrder {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO orders (order_id, user_id, plan_id, order_name, amount, tokens_granted, currency, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'KRW', 'READY', ?)`
  ).run(
    params.orderId,
    params.userId,
    params.planId,
    params.orderName,
    params.amount,
    params.tokensGranted,
    now
  );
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

  if (order.plan_id === 'overage_settlement') {
    // Clear accumulated overage seconds when settled
    db.prepare(
      `UPDATE users
       SET membership_status = 'active', overage_seconds = 0, paid_at = ?
       WHERE id = ?`
    ).run(now, order.user_id);
  } else {
    db.prepare(
      `UPDATE users
       SET membership_status = 'active',
           plan_id = ?,
           token_balance = COALESCE(token_balance, 0) + ?,
           paid_at = ?
       WHERE id = ?`
    ).run(order.plan_id, order.tokens_granted ?? 0, now, order.user_id);
  }

  return {
    order: getOrderById(params.orderId)!,
    user: getUserById(order.user_id)!,
  };
}

/**
 * Consumes usage seconds from the user's token balance (1 token = 60 seconds).
 * When tokens reach 0, additional seconds accumulate in overage_seconds.
 */
export function consumeUsageSeconds(userId: number, seconds: number): DbUser {
  const user = getUserById(userId);
  if (!user) throw new Error('사용자를 찾을 수 없습니다.');

  const safeSeconds = Math.max(0, Math.min(3600, Math.floor(seconds)));
  if (safeSeconds === 0) return user;

  const prevTotal = user.total_used_seconds ?? 0;
  const newTotal = prevTotal + safeSeconds;

  // Calculate how many whole minutes crossed in this interval (1 token per minute)
  const prevMinutes = Math.floor(prevTotal / 60);
  const newMinutes = Math.floor(newTotal / 60);
  const elapsedWholeMinutes = Math.max(0, newMinutes - prevMinutes);

  let tokenBalance = user.token_balance ?? 0;
  let overageSeconds = user.overage_seconds ?? 0;

  if (tokenBalance > 0) {
    if (elapsedWholeMinutes > 0) {
      if (tokenBalance >= elapsedWholeMinutes) {
        tokenBalance -= elapsedWholeMinutes;
      } else {
        const uncoveredMinutes = elapsedWholeMinutes - tokenBalance;
        tokenBalance = 0;
        overageSeconds += uncoveredMinutes * 60;
      }
    }
  } else {
    overageSeconds += safeSeconds;
  }

  db.prepare(
    `UPDATE users
     SET token_balance = ?, overage_seconds = ?, total_used_seconds = ?
     WHERE id = ?`
  ).run(tokenBalance, overageSeconds, newTotal, userId);

  return getUserById(userId)!;
}
