import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AccountType, calculateRequiredTokens } from './plans.ts';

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
  referral_code: string;
  referred_by_user_id: number | null;
  referral_count: number;
  referral_bonus_tokens: number;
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

  CREATE TABLE IF NOT EXISTS settlement_accounts (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    dev_bank_name TEXT NOT NULL DEFAULT '',
    dev_account_number TEXT NOT NULL DEFAULT '',
    dev_account_holder TEXT NOT NULL DEFAULT '',
    dist_bank_name TEXT NOT NULL DEFAULT '',
    dist_account_number TEXT NOT NULL DEFAULT '',
    dist_account_holder TEXT NOT NULL DEFAULT '',
    is_locked INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS settlement_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL UNIQUE,
    total_amount INTEGER NOT NULL,
    dev_amount INTEGER NOT NULL,
    dist_amount INTEGER NOT NULL,
    dev_account_snapshot TEXT NOT NULL,
    dist_account_snapshot TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

// Safe migrations for existing SQLite databases
const safeMigrations = [
  `ALTER TABLE users ADD COLUMN phone TEXT;`,
  `ALTER TABLE users ADD COLUMN account_type TEXT NOT NULL DEFAULT 'personal';`,
  `ALTER TABLE users ADD COLUMN token_balance INTEGER NOT NULL DEFAULT 0;`,
  `ALTER TABLE users ADD COLUMN overage_seconds INTEGER NOT NULL DEFAULT 0;`,
  `ALTER TABLE users ADD COLUMN total_used_seconds INTEGER NOT NULL DEFAULT 0;`,
  `ALTER TABLE users ADD COLUMN referral_code TEXT;`,
  `ALTER TABLE users ADD COLUMN referred_by_user_id INTEGER;`,
  `ALTER TABLE users ADD COLUMN referral_count INTEGER NOT NULL DEFAULT 0;`,
  `ALTER TABLE users ADD COLUMN referral_bonus_tokens INTEGER NOT NULL DEFAULT 0;`,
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
  token_balance, overage_seconds, total_used_seconds,
  referral_code, referred_by_user_id, referral_count, referral_bonus_tokens,
  paid_at, created_at
`;

function generateReferralCode(): string {
  return `LEC${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export function getUserByReferralCode(code: string): DbUser | null {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return null;
  const row = db
    .prepare(`SELECT ${USER_SELECT_FIELDS} FROM users WHERE UPPER(referral_code) = ?`)
    .get(normalized) as DbUser | undefined;
  return row ?? null;
}

export function createUser(
  email: string,
  name: string,
  phone: string,
  password: string,
  accountType: AccountType = 'personal',
  referralCodeInput?: string
): DbUser {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPhone = phone.trim();
  const passwordHash = hashPassword(password);
  const now = new Date().toISOString();
  const myReferralCode = generateReferralCode();
  const referrer = referralCodeInput ? getUserByReferralCode(referralCodeInput) : null;

  const stmt = db.prepare(`
    INSERT INTO users (
      email, name, phone, account_type, password_hash, membership_status,
      token_balance, overage_seconds, total_used_seconds,
      referral_code, referred_by_user_id, referral_count, referral_bonus_tokens, created_at
    )
    VALUES (?, ?, ?, ?, ?, 'pending', 0, 0, 0, ?, ?, 0, 0, ?)
  `);
  const result = stmt.run(
    normalizedEmail,
    name.trim(),
    normalizedPhone,
    accountType,
    passwordHash,
    myReferralCode,
    referrer ? referrer.id : null,
    now
  );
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
    referral_code: row.referral_code || `LEC${String(row.id).padStart(5, '0')}`,
    referred_by_user_id: row.referred_by_user_id ?? null,
    referral_count: row.referral_count ?? 0,
    referral_bonus_tokens: row.referral_bonus_tokens ?? 0,
    paid_at: row.paid_at,
    created_at: row.created_at,
  };
}

export function getUserById(id: number): DbUser | null {
  const row = db
    .prepare(`SELECT ${USER_SELECT_FIELDS} FROM users WHERE id = ?`)
    .get(id) as DbUser | undefined;
  if (!row) return null;
  if (!row.referral_code) {
    const code = generateReferralCode();
    db.prepare(`UPDATE users SET referral_code = ? WHERE id = ?`).run(code, row.id);
    row.referral_code = code;
  }
  return row;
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
              u.token_balance, u.overage_seconds, u.total_used_seconds,
              u.referral_code, u.referred_by_user_id, u.referral_count, u.referral_bonus_tokens,
              u.paid_at, u.created_at, s.expires_at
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

  let referralCode = row.referral_code;
  if (!referralCode) {
    referralCode = generateReferralCode();
    db.prepare(`UPDATE users SET referral_code = ? WHERE id = ?`).run(referralCode, row.id);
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
    referral_code: referralCode,
    referred_by_user_id: row.referred_by_user_id ?? null,
    referral_count: row.referral_count ?? 0,
    referral_bonus_tokens: row.referral_bonus_tokens ?? 0,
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
  const existingUser = getUserById(order.user_id);
  const isFirstPaidActivation = existingUser?.membership_status !== 'active';

  db.prepare(
    `UPDATE orders
     SET status = 'PAID', payment_key = ?, method = ?, receipt_url = ?, approved_at = ?
     WHERE order_id = ?`
  ).run(params.paymentKey, params.method, params.receiptUrl, now, params.orderId);

  if (order.plan_id === 'overage_settlement') {
    db.prepare(
      `UPDATE users
       SET membership_status = 'active',
           token_balance = COALESCE(token_balance, 0) + ?,
           overage_seconds = 0,
           paid_at = ?
       WHERE id = ?`
    ).run(order.tokens_granted ?? 0, now, order.user_id);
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

  // Referral reward on first paid activation: +5 tokens to referrer, +3 welcome tokens to new user
  if (isFirstPaidActivation && existingUser?.referred_by_user_id && existingUser.referred_by_user_id !== existingUser.id) {
    db.prepare(
      `UPDATE users
       SET token_balance = COALESCE(token_balance, 0) + 5,
           referral_count = COALESCE(referral_count, 0) + 1,
           referral_bonus_tokens = COALESCE(referral_bonus_tokens, 0) + 5
       WHERE id = ?`
    ).run(existingUser.referred_by_user_id);

    db.prepare(
      `UPDATE users
       SET token_balance = COALESCE(token_balance, 0) + 3
       WHERE id = ?`
    ).run(existingUser.id);
  }

  // Automatically split paid amount: 20% Developer / 80% Distributor into settlement_ledger
  const accounts = getSettlementAccounts();
  const devAmount = Math.round(order.amount * 0.2);
  const distAmount = order.amount - devAmount;
  const devSnapshot = accounts.dev_account_number
    ? `${accounts.dev_bank_name} ${accounts.dev_account_number} (${accounts.dev_account_holder})`
    : '미등록';
  const distSnapshot = accounts.dist_account_number
    ? `${accounts.dist_bank_name} ${accounts.dist_account_number} (${accounts.dist_account_holder})`
    : '미등록';

  db.prepare(
    `INSERT OR IGNORE INTO settlement_ledger (
       order_id, total_amount, dev_amount, dist_amount,
       dev_account_snapshot, dist_account_snapshot, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(order.order_id, order.amount, devAmount, distAmount, devSnapshot, distSnapshot, now);

  return {
    order: getOrderById(params.orderId)!,
    user: getUserById(order.user_id)!,
  };
}

/**
 * Deducts tokens upfront when starting a timer based on its configured duration:
 * - Under 1 hour (< 3600s): 1 token per 30 minutes
 * - 1 hour or more (>= 3600s): 1 token per 1 hour
 */
export function deductTimerTokens(
  userId: number,
  durationSeconds: number,
  isContinuous = false
): { ok: boolean; user: DbUser; requiredTokens: number; shortageTokens: number } {
  const user = getUserById(userId);
  if (!user) throw new Error('사용자를 찾을 수 없습니다.');

  const requiredTokens = calculateRequiredTokens(durationSeconds, isContinuous);
  const currentBalance = user.token_balance ?? 0;

  if (currentBalance < requiredTokens) {
    return {
      ok: false,
      user,
      requiredTokens,
      shortageTokens: requiredTokens - currentBalance,
    };
  }

  const newBalance = currentBalance - requiredTokens;
  const addedSeconds = isContinuous ? 1800 : Math.max(0, Math.floor(durationSeconds));
  const newTotalUsed = (user.total_used_seconds ?? 0) + addedSeconds;

  db.prepare(
    `UPDATE users
     SET token_balance = ?, total_used_seconds = ?
     WHERE id = ?`
  ).run(newBalance, newTotalUsed, userId);

  return {
    ok: true,
    user: getUserById(userId)!,
    requiredTokens,
    shortageTokens: 0,
  };
}

export interface SettlementAccounts {
  dev_bank_name: string;
  dev_account_number: string;
  dev_account_holder: string;
  dist_bank_name: string;
  dist_account_number: string;
  dist_account_holder: string;
  is_locked: boolean;
  updated_at: string;
}

export function getSettlementAccounts(): SettlementAccounts {
  const row = db
    .prepare(`SELECT * FROM settlement_accounts WHERE id = 1`)
    .get() as
    | {
        dev_bank_name: string;
        dev_account_number: string;
        dev_account_holder: string;
        dist_bank_name: string;
        dist_account_number: string;
        dist_account_holder: string;
        is_locked: number;
        updated_at: string;
      }
    | undefined;

  if (!row) {
    return {
      dev_bank_name: '',
      dev_account_number: '',
      dev_account_holder: '',
      dist_bank_name: '',
      dist_account_number: '',
      dist_account_holder: '',
      is_locked: false,
      updated_at: '',
    };
  }

  return {
    dev_bank_name: row.dev_bank_name,
    dev_account_number: row.dev_account_number,
    dev_account_holder: row.dev_account_holder,
    dist_bank_name: row.dist_bank_name,
    dist_account_number: row.dist_account_number,
    dist_account_holder: row.dist_account_holder,
    is_locked: Boolean(row.is_locked),
    updated_at: row.updated_at,
  };
}

export function saveSettlementAccounts(params: {
  dev_bank_name: string;
  dev_account_number: string;
  dev_account_holder: string;
  dist_bank_name: string;
  dist_account_number: string;
  dist_account_holder: string;
}): SettlementAccounts {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO settlement_accounts (
       id, dev_bank_name, dev_account_number, dev_account_holder,
       dist_bank_name, dist_account_number, dist_account_holder,
       is_locked, updated_at
     ) VALUES (1, ?, ?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT(id) DO UPDATE SET
       dev_bank_name = excluded.dev_bank_name,
       dev_account_number = excluded.dev_account_number,
       dev_account_holder = excluded.dev_account_holder,
       dist_bank_name = excluded.dist_bank_name,
       dist_account_number = excluded.dist_account_number,
       dist_account_holder = excluded.dist_account_holder,
       is_locked = 1,
       updated_at = excluded.updated_at`
  ).run(
    params.dev_bank_name.trim(),
    params.dev_account_number.trim(),
    params.dev_account_holder.trim(),
    params.dist_bank_name.trim(),
    params.dist_account_number.trim(),
    params.dist_account_holder.trim(),
    now
  );
  return getSettlementAccounts();
}

export interface SettlementLedgerEntry {
  id: number;
  order_id: string;
  total_amount: number;
  dev_amount: number;
  dist_amount: number;
  dev_account_snapshot: string;
  dist_account_snapshot: string;
  created_at: string;
}

export function getSettlementLedger(): {
  entries: SettlementLedgerEntry[];
  summary: { totalSales: number; totalDev20: number; totalDist80: number };
} {
  const entries = db
    .prepare(`SELECT * FROM settlement_ledger ORDER BY id DESC LIMIT 50`)
    .all() as unknown as SettlementLedgerEntry[];

  const agg = db
    .prepare(
      `SELECT
         COALESCE(SUM(total_amount), 0) AS totalSales,
         COALESCE(SUM(dev_amount), 0) AS totalDev20,
         COALESCE(SUM(dist_amount), 0) AS totalDist80
       FROM settlement_ledger`
    )
    .get() as { totalSales: number; totalDev20: number; totalDist80: number };

  return { entries, summary: agg };
}
