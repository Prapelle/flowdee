// ชั้นฐานข้อมูล: SQL ทั้งหมดอยู่ที่ไฟล์นี้ ส่วนอื่นเรียกผ่านฟังก์ชันเท่านั้น
// ทุกฟังก์ชันที่อ่าน/เขียนข้อมูลของสำนักงานรับ tenantId และกรองด้วย tenant_id เสมอ
import type { PlanRow, TenantRow, UserRow } from '../env';
import { computeStatus, todayTH, type ModuleId, type TenantStatus } from '../../shared/catalog';
import { newId, nowIso } from './util';
import { PHASE1_TABLES } from './repo-work';
import { PHASE3_TABLES } from './repo-km';

type DB = D1Database;

const one = <T>(db: DB, sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args).first<T>();
const all = async <T>(db: DB, sql: string, ...args: unknown[]) => (await db.prepare(sql).bind(...args).all<T>()).results;
const run = (db: DB, sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args).run();

/* ---------------- plans ---------------- */
export const plans = {
  list: (db: DB) => all<PlanRow>(db, 'SELECT * FROM plans ORDER BY sort'),
  get: (db: DB, id: string) => one<PlanRow>(db, 'SELECT * FROM plans WHERE id = ?', id),
  update: (db: DB, id: string, p: Partial<PlanRow>) =>
    run(
      db,
      `UPDATE plans SET name=?, modules=?, max_users=?, max_clients=?, max_firms=?, storage_mb=?, slip_quota=?, ocr_quota=?, price_month=?, price_year=?, active=? WHERE id=?`,
      p.name, p.modules, p.max_users, p.max_clients, p.max_firms, p.storage_mb, p.slip_quota, p.ocr_quota, p.price_month, p.price_year, p.active, id,
    ),
};

/* ---------------- tenants ---------------- */
export interface Limits {
  max_users: number;
  max_clients: number;
  max_firms: number;
  storage_mb: number;
  slip_quota: number;
  ocr_quota: number;
}

export function effectiveLimits(t: TenantRow, p: PlanRow): Limits {
  return {
    max_users: t.max_users ?? p.max_users,
    max_clients: t.max_clients ?? p.max_clients,
    max_firms: t.max_firms ?? p.max_firms,
    storage_mb: t.storage_mb ?? p.storage_mb,
    slip_quota: t.slip_quota ?? p.slip_quota,
    ocr_quota: t.ocr_quota ?? p.ocr_quota,
  };
}

export const tenants = {
  get: (db: DB, id: string) => one<TenantRow>(db, 'SELECT * FROM tenants WHERE id = ?', id),
  list: (db: DB) => all<TenantRow>(db, 'SELECT * FROM tenants ORDER BY created_at DESC'),
  async create(db: DB, t: Omit<TenantRow, 'id' | 'status' | 'created_at' | 'updated_at' | 'cancelled_at'>) {
    const id = newId('t_');
    const ts = nowIso();
    const status = computeStatus(t).status;
    await run(
      db,
      `INSERT INTO tenants (id,name,owner_email,phone,plan_id,is_trial,starts_at,expires_at,grace_days,manual_status,status,retention_days,
        max_users,max_clients,max_firms,storage_mb,slip_quota,ocr_quota,support_access_until,note,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, t.name, t.owner_email, t.phone, t.plan_id, t.is_trial, t.starts_at, t.expires_at, t.grace_days, t.manual_status, status,
      t.retention_days, t.max_users, t.max_clients, t.max_firms, t.storage_mb, t.slip_quota, t.ocr_quota, null, t.note, ts, ts,
    );
    return id;
  },
  /** แก้เฉพาะคอลัมน์ที่ส่งมา (ชื่อคอลัมน์มาจากรายการที่อนุญาตเท่านั้น) */
  async patch(db: DB, id: string, fields: Partial<TenantRow>) {
    const allowed = [
      'name', 'owner_email', 'phone', 'plan_id', 'is_trial', 'starts_at', 'expires_at', 'grace_days', 'manual_status',
      'cancelled_at', 'retention_days', 'max_users', 'max_clients', 'max_firms', 'storage_mb', 'slip_quota', 'ocr_quota',
      'support_access_until', 'note', 'status',
    ] as const;
    const keys = allowed.filter((k) => k in fields);
    if (!keys.length) return;
    const sets = keys.map((k) => `${k} = ?`).join(', ');
    await run(db, `UPDATE tenants SET ${sets}, updated_at = ? WHERE id = ?`, ...keys.map((k) => (fields as Record<string, unknown>)[k]), nowIso(), id);
  },
  setStatus: (db: DB, id: string, status: TenantStatus) => run(db, 'UPDATE tenants SET status = ?, updated_at = ? WHERE id = ?', status, nowIso(), id),
  async modules(db: DB, t: TenantRow, p: PlanRow): Promise<Record<ModuleId, boolean>> {
    const base = new Set<string>(JSON.parse(p.modules));
    const over = await all<{ module: string; enabled: number }>(db, 'SELECT module, enabled FROM tenant_modules WHERE tenant_id = ?', t.id);
    const out: Record<string, boolean> = {};
    for (const m of ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10', 'M11']) out[m] = base.has(m);
    for (const o of over) out[o.module] = !!o.enabled;
    return out as Record<ModuleId, boolean>;
  },
  moduleOverrides: (db: DB, id: string) => all<{ module: string; enabled: number }>(db, 'SELECT module, enabled FROM tenant_modules WHERE tenant_id = ?', id),
  async setModuleOverride(db: DB, id: string, module: string, enabled: boolean | null) {
    if (enabled === null) await run(db, 'DELETE FROM tenant_modules WHERE tenant_id = ? AND module = ?', id, module);
    else
      await run(
        db,
        'INSERT INTO tenant_modules (tenant_id, module, enabled) VALUES (?,?,?) ON CONFLICT(tenant_id, module) DO UPDATE SET enabled = excluded.enabled',
        id, module, enabled ? 1 : 0,
      );
  },
  /** ลบ Tenant และข้อมูลทั้งหมด (ใช้หลังพ้นระยะเก็บข้อมูลหลังยกเลิก) */
  async purge(db: DB, id: string) {
    const stmts = [
      db.prepare('DELETE FROM notification_reads WHERE user_id IN (SELECT id FROM users WHERE tenant_id = ?)').bind(id),
      db.prepare('DELETE FROM push_subs WHERE user_id IN (SELECT id FROM users WHERE tenant_id = ?)').bind(id),
      db.prepare('DELETE FROM doc_counters WHERE firm_id IN (SELECT id FROM firms WHERE tenant_id = ?)').bind(id),
      db.prepare('DELETE FROM post_reads WHERE post_id IN (SELECT id FROM posts WHERE tenant_id = ?)').bind(id),
      db.prepare("DELETE FROM app_settings WHERE key = 'qa_seeded:' || ?").bind(id),
      db.prepare("DELETE FROM app_settings WHERE key = 'docreq:' || ?").bind(id),
      ...[...PHASE3_TABLES, ...PHASE1_TABLES, 'usage_counters', 'audit_logs', 'payments', 'files', 'firms', 'tenant_modules', 'sessions'].map((tb) =>
        db.prepare(`DELETE FROM ${tb} WHERE tenant_id = ?`).bind(id),
      ),
    ];
    stmts.push(db.prepare('DELETE FROM users WHERE tenant_id = ?').bind(id));
    stmts.push(db.prepare('DELETE FROM tenants WHERE id = ?').bind(id));
    await db.batch(stmts);
  },
};

/* ---------------- users ---------------- */
export const users = {
  byEmail: (db: DB, email: string) => one<UserRow>(db, 'SELECT * FROM users WHERE email = ?', email.toLowerCase()),
  byId: (db: DB, id: string) => one<UserRow>(db, 'SELECT * FROM users WHERE id = ?', id),
  inTenant: (db: DB, tenantId: string, id: string) => one<UserRow>(db, 'SELECT * FROM users WHERE id = ? AND tenant_id = ?', id, tenantId),
  listTenant: (db: DB, tenantId: string) =>
    all<UserRow>(db, `SELECT * FROM users WHERE tenant_id = ? ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, created_at`, tenantId),
  listSuper: (db: DB) => all<UserRow>(db, "SELECT * FROM users WHERE role = 'super_admin' AND deleted_at IS NULL ORDER BY created_at"),
  async softDeleteSuper(db: DB, id: string, passwordHash: string) {
    await db.batch([
      db.prepare('DELETE FROM sessions WHERE user_id = ? OR impersonator_id = ?').bind(id, id),
      db.prepare('DELETE FROM push_subs WHERE user_id = ?').bind(id),
      db.prepare("UPDATE users SET active = 0, deleted_at = ?, email = ?, password_hash = ? WHERE id = ? AND role = 'super_admin'").bind(nowIso(), `deleted.${id}@removed.flowdee`, passwordHash, id),
    ]);
  },
  countActive: async (db: DB, tenantId: string) =>
    (await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM users WHERE tenant_id = ? AND active = 1', tenantId))?.n ?? 0,
  /** ลบผู้ใช้: เก็บแถวไว้ให้ชื่อในงานเดิมยังแสดง ปลดอีเมลให้ใช้ใหม่ได้ และโอนลูกค้าที่รับผิดชอบ/ตรวจให้ผู้อื่น (หรือว่าง) */
  async softDelete(db: DB, tenantId: string, id: string, transferTo: string | null, passwordHash: string) {
    await db.batch([
      db.prepare('UPDATE clients SET owner_id = ? WHERE tenant_id = ? AND owner_id = ?').bind(transferTo, tenantId, id),
      db.prepare('UPDATE clients SET reviewer_id = ? WHERE tenant_id = ? AND reviewer_id = ?').bind(transferTo, tenantId, id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
      db.prepare('DELETE FROM push_subs WHERE user_id = ?').bind(id),
      db.prepare("UPDATE users SET active = 0, deleted_at = ?, email = ?, password_hash = ?, must_change_pw = 0 WHERE id = ? AND tenant_id = ?")
        .bind(nowIso(), `deleted.${id}@removed.flowdee`, passwordHash, id, tenantId),
    ]);
  },
  clientCounts: (db: DB, tenantId: string) =>
    all<{ id: string; n: number }>(db, 'SELECT owner_id AS id, COUNT(*) AS n FROM clients WHERE tenant_id = ? AND owner_id IS NOT NULL GROUP BY owner_id', tenantId),
  countSuper: async (db: DB) => (await one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM users WHERE role = 'super_admin' AND deleted_at IS NULL"))?.n ?? 0,
  async create(db: DB, u: { tenant_id: string | null; email: string; name: string; password_hash: string; role: string; must_change_pw: number }) {
    const id = newId('u_');
    await run(
      db,
      'INSERT INTO users (id, tenant_id, email, name, password_hash, role, active, must_change_pw, created_at) VALUES (?,?,?,?,?,?,1,?,?)',
      id, u.tenant_id, u.email.toLowerCase(), u.name, u.password_hash, u.role, u.must_change_pw, nowIso(),
    );
    return id;
  },
  async patch(db: DB, id: string, f: { name?: string; email?: string; role?: string; active?: number; password_hash?: string; must_change_pw?: number; last_login_at?: string }) {
    const keys = (['name', 'email', 'role', 'active', 'password_hash', 'must_change_pw', 'last_login_at'] as const).filter((k) => k in f);
    if (!keys.length) return;
    await run(db, `UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => f[k]), id);
  },
};

/* ---------------- sessions ---------------- */
export const sessions = {
  create: (db: DB, s: { id: string; user_id: string; tenant_id: string | null; impersonator_id: string | null; expires_at: string; ip: string; user_agent: string }) =>
    run(
      db,
      'INSERT INTO sessions (id, user_id, tenant_id, impersonator_id, expires_at, created_at, ip, user_agent) VALUES (?,?,?,?,?,?,?,?)',
      s.id, s.user_id, s.tenant_id, s.impersonator_id, s.expires_at, nowIso(), s.ip, s.user_agent.slice(0, 300),
    ),
  get: (db: DB, id: string) =>
    one<{ id: string; user_id: string; tenant_id: string | null; impersonator_id: string | null; expires_at: string }>(
      db, 'SELECT id, user_id, tenant_id, impersonator_id, expires_at FROM sessions WHERE id = ?', id,
    ),
  touch: (db: DB, id: string, expires: string) => run(db, 'UPDATE sessions SET expires_at = ? WHERE id = ?', expires, id),
  remove: (db: DB, id: string) => run(db, 'DELETE FROM sessions WHERE id = ?', id),
  removeForUser: (db: DB, userId: string, exceptId = '') => run(db, 'DELETE FROM sessions WHERE user_id = ? AND id != ?', userId, exceptId),
  removeForTenant: (db: DB, tenantId: string) => run(db, 'DELETE FROM sessions WHERE tenant_id = ?', tenantId),
  removeExpired: (db: DB) => run(db, 'DELETE FROM sessions WHERE expires_at < ?', nowIso()),
};

export const loginAttempts = {
  async recent(db: DB, key: string, sinceIso: string) {
    return (await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND created_at > ?', key, sinceIso))?.n ?? 0;
  },
  add: (db: DB, key: string) => run(db, 'INSERT INTO login_attempts (key, created_at) VALUES (?, ?)', key, nowIso()),
  clear: (db: DB, key: string) => run(db, 'DELETE FROM login_attempts WHERE key = ?', key),
  prune: (db: DB, beforeIso: string) => run(db, 'DELETE FROM login_attempts WHERE created_at < ?', beforeIso),
};

/* ---------------- firms (บ.บัญชี) ---------------- */
export interface FirmRow { id: string; tenant_id: string; name: string; short_name: string; tax_id: string | null; address: string | null; created_at: string }
export const firms = {
  list: (db: DB, tenantId: string) => all<FirmRow>(db, 'SELECT * FROM firms WHERE tenant_id = ? ORDER BY created_at', tenantId),
  count: async (db: DB, tenantId: string) => (await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM firms WHERE tenant_id = ?', tenantId))?.n ?? 0,
  get: (db: DB, tenantId: string, id: string) => one<FirmRow>(db, 'SELECT * FROM firms WHERE id = ? AND tenant_id = ?', id, tenantId),
  async create(db: DB, tenantId: string, f: { name: string; short_name: string; tax_id: string | null; address: string | null }) {
    const id = newId('f_');
    await run(db, 'INSERT INTO firms (id, tenant_id, name, short_name, tax_id, address, created_at) VALUES (?,?,?,?,?,?,?)', id, tenantId, f.name, f.short_name, f.tax_id, f.address, nowIso());
    return id;
  },
  update: (db: DB, tenantId: string, id: string, f: { name: string; short_name: string; tax_id: string | null; address: string | null }) =>
    run(db, 'UPDATE firms SET name = ?, short_name = ?, tax_id = ?, address = ? WHERE id = ? AND tenant_id = ?', f.name, f.short_name, f.tax_id, f.address, id, tenantId),
  remove: (db: DB, tenantId: string, id: string) => run(db, 'DELETE FROM firms WHERE id = ? AND tenant_id = ?', id, tenantId),
};

/* ---------------- files ---------------- */
export interface FileRow { id: string; tenant_id: string; storage_key: string; name: string; size: number; content_type: string; category: string | null; ref_type: string | null; ref_id: string | null; period?: string | null; uploaded_by: string | null; created_at: string }
export const files = {
  forRef: (db: DB, tenantId: string, refType: string, refIds: string[]) =>
    refIds.length ? all<FileRow>(db, `SELECT * FROM files WHERE tenant_id = ? AND ref_type = ? AND ref_id IN (${refIds.map(() => '?').join(',')}) ORDER BY created_at DESC`, tenantId, refType, ...refIds) : Promise.resolve([] as FileRow[]),
  list: (db: DB, tenantId: string) => all<FileRow>(db, 'SELECT * FROM files WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 500', tenantId),
  all: (db: DB, tenantId: string) => all<FileRow>(db, 'SELECT * FROM files WHERE tenant_id = ? ORDER BY created_at', tenantId),
  get: (db: DB, tenantId: string, id: string) => one<FileRow>(db, 'SELECT * FROM files WHERE id = ? AND tenant_id = ?', id, tenantId),
  usedBytes: async (db: DB, tenantId: string) => (await one<{ n: number }>(db, 'SELECT COALESCE(SUM(size),0) AS n FROM files WHERE tenant_id = ?', tenantId))?.n ?? 0,
  create: (db: DB, f: Omit<FileRow, 'created_at'>) =>
    run(
      db,
      'INSERT INTO files (id, tenant_id, storage_key, name, size, content_type, category, ref_type, ref_id, period, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      f.id, f.tenant_id, f.storage_key, f.name, f.size, f.content_type, f.category, f.ref_type, f.ref_id, f.period ?? null, f.uploaded_by, nowIso(),
    ),
  remove: (db: DB, tenantId: string, id: string) => run(db, 'DELETE FROM files WHERE id = ? AND tenant_id = ?', id, tenantId),
  keysForTenant: async (db: DB, tenantId: string) => (await all<{ storage_key: string }>(db, 'SELECT storage_key FROM files WHERE tenant_id = ?', tenantId)).map((r) => r.storage_key),
};

/* ---------------- payments (ค่า Subscription) ---------------- */
export interface PaymentRow { id: string; tenant_id: string; amount: number; paid_at: string; period_from: string | null; period_to: string | null; method: string | null; note: string | null; recorded_by: string | null; created_at: string }
export const payments = {
  list: (db: DB, tenantId: string) => all<PaymentRow>(db, 'SELECT * FROM payments WHERE tenant_id = ? ORDER BY paid_at DESC, created_at DESC', tenantId),
  async create(db: DB, p: Omit<PaymentRow, 'id' | 'created_at'>) {
    const id = newId('p_');
    await run(db, 'INSERT INTO payments (id, tenant_id, amount, paid_at, period_from, period_to, method, note, recorded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      id, p.tenant_id, p.amount, p.paid_at, p.period_from, p.period_to, p.method, p.note, p.recorded_by, nowIso());
    return id;
  },
};

/* ---------------- usage ---------------- */
export const usage = {
  month: (db: DB, tenantId: string, month: string) =>
    all<{ metric: string; count: number }>(db, 'SELECT metric, count FROM usage_counters WHERE tenant_id = ? AND month = ?', tenantId, month),
  bump: (db: DB, tenantId: string, metric: string, by = 1) =>
    run(db, `INSERT INTO usage_counters (tenant_id, month, metric, count) VALUES (?,?,?,?)
             ON CONFLICT(tenant_id, month, metric) DO UPDATE SET count = count + excluded.count`, tenantId, todayTH().slice(0, 7), metric, by),
};

/* ---------------- audit ---------------- */
export interface AuditRow { id: string; tenant_id: string | null; user_id: string | null; actor: string; impersonator: string | null; action: string; target: string | null; detail: string | null; ip: string | null; created_at: string }
export const audit = {
  add: (db: DB, a: { tenant_id: string | null; user_id: string | null; actor: string; impersonator?: string | null; action: string; target?: string | null; detail?: unknown; ip?: string | null }) =>
    run(db, 'INSERT INTO audit_logs (id, tenant_id, user_id, actor, impersonator, action, target, detail, ip, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      newId('a_'), a.tenant_id, a.user_id, a.actor, a.impersonator ?? null, a.action, a.target ?? null, a.detail === undefined ? null : JSON.stringify(a.detail), a.ip ?? null, nowIso()),
  listTenant: (db: DB, tenantId: string, limit = 200) => all<AuditRow>(db, 'SELECT * FROM audit_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?', tenantId, limit),
  listPlatform: (db: DB, limit = 300) =>
    all<AuditRow & { tenant_name: string | null }>(db, `SELECT a.*, t.name AS tenant_name FROM audit_logs a LEFT JOIN tenants t ON t.id = a.tenant_id
      WHERE a.tenant_id IS NULL OR a.action LIKE 'admin.%' OR a.impersonator IS NOT NULL ORDER BY a.created_at DESC LIMIT ?`, limit),
};

/* ---------------- export ---------------- */
export async function tenantDump(db: DB, tenantId: string) {
  const q = (sql: string) => all<Record<string, unknown>>(db, sql, tenantId);
  return {
    tenant: await one<Record<string, unknown>>(db, 'SELECT * FROM tenants WHERE id = ?', tenantId),
    users: await q('SELECT id, email, name, role, active, last_login_at, created_at FROM users WHERE tenant_id = ?'),
    firms: await q('SELECT * FROM firms WHERE tenant_id = ?'),
    files: await q('SELECT id, name, size, content_type, category, ref_type, ref_id, uploaded_by, created_at FROM files WHERE tenant_id = ?'),
    payments: await q('SELECT * FROM payments WHERE tenant_id = ?'),
    audit_logs: await q('SELECT * FROM audit_logs WHERE tenant_id = ? ORDER BY created_at'),
    clients: await q('SELECT * FROM clients WHERE tenant_id = ?'),
    client_firm_history: await q('SELECT * FROM client_firm_history WHERE tenant_id = ? ORDER BY client_id, from_period'),
    client_comments: await q('SELECT * FROM client_comments WHERE tenant_id = ?'),
    receipts: await q('SELECT * FROM receipts WHERE tenant_id = ?'),
    receipt_items: await q('SELECT * FROM receipt_items WHERE tenant_id = ?'),
    missing_docs: await q('SELECT * FROM missing_docs WHERE tenant_id = ?'),
    monthly_tax: await q('SELECT * FROM monthly_tax WHERE tenant_id = ?'),
    close_groups: await q('SELECT * FROM close_groups WHERE tenant_id = ?'),
    yearly_close: await q('SELECT * FROM yearly_close WHERE tenant_id = ?'),
    auditors: await q('SELECT * FROM auditors WHERE tenant_id = ?'),
    doc_series: await q('SELECT * FROM doc_series WHERE tenant_id = ?'),
    posts: await q('SELECT * FROM posts WHERE tenant_id = ?'),
    eng_words: await q('SELECT * FROM eng_words WHERE tenant_id = ?'),
    qa_docs: await q('SELECT * FROM qa_docs WHERE tenant_id = ?'),
    hr_profiles: await q('SELECT * FROM hr_profiles WHERE tenant_id = ?'),
    hr_basic: await q('SELECT * FROM hr_basic WHERE tenant_id = ?'),
    hr_plans: await q('SELECT * FROM hr_plans WHERE tenant_id = ?'),
    logbook: await q('SELECT * FROM logbook WHERE tenant_id = ?'),
    attendance: await q('SELECT * FROM attendance WHERE tenant_id = ? ORDER BY cycle, user_id'),
  };
}
