// SQL ของเฟส 3: ประกาศ/ประชุม คำศัพท์ เอกสารคุณภาพ HR และ Logbook (กรอง tenant_id ทุกคำสั่ง)
import { newId, nowIso } from './util';
import { QA_DEFAULTS } from '../../shared/km';

type DB = D1Database;
const one = <T>(db: DB, sql: string, ...a: unknown[]) => db.prepare(sql).bind(...a).first<T>();
const all = async <T>(db: DB, sql: string, ...a: unknown[]) => (await db.prepare(sql).bind(...a).all<T>()).results;
const run = (db: DB, sql: string, ...a: unknown[]) => db.prepare(sql).bind(...a).run();
const ins = (table: string, row: Record<string, unknown>) => {
  const k = Object.keys(row);
  return { sql: `INSERT INTO ${table} (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`, args: k.map((x) => row[x]) };
};
const upd = (table: string, row: Record<string, unknown>, where: string) => {
  const k = Object.keys(row);
  return { sql: `UPDATE ${table} SET ${k.map((x) => `${x} = ?`).join(', ')} WHERE ${where}`, args: k.map((x) => row[x]) };
};

/* ---------- ประกาศ / รายงานการประชุม ---------- */
export interface PostRow { id: string; tenant_id: string; firm_id: string; kind: string; doc_no: string; doc_date: string; type: string; title: string; body: string; attendees: string | null; author_id: string | null; author: string; created_at: string; updated_at: string }
export const posts = {
  list: (db: DB, tenantId: string, kind: string, userId: string) =>
    all<PostRow & { is_read: number }>(db, `SELECT p.*, (SELECT COUNT(*) FROM post_reads r WHERE r.post_id = p.id AND r.user_id = ?) AS is_read
      FROM posts p WHERE p.tenant_id = ? AND p.kind = ? ORDER BY p.doc_date DESC, p.created_at DESC LIMIT 500`, userId, tenantId, kind),
  get: (db: DB, tenantId: string, id: string) => one<PostRow>(db, 'SELECT * FROM posts WHERE id = ? AND tenant_id = ?', id, tenantId),
  async create(db: DB, p: Omit<PostRow, 'id' | 'created_at' | 'updated_at'>) {
    const id = newId('p_'), ts = nowIso();
    const q = ins('posts', { id, ...p, created_at: ts, updated_at: ts });
    await run(db, q.sql, ...q.args);
    return id;
  },
  async update(db: DB, tenantId: string, id: string, f: Partial<PostRow>) {
    const q = upd('posts', { ...f, updated_at: nowIso() }, 'id = ? AND tenant_id = ?');
    await run(db, q.sql, ...q.args, id, tenantId);
  },
  remove: (db: DB, tenantId: string, id: string) => db.batch([
    db.prepare('DELETE FROM post_reads WHERE post_id IN (SELECT id FROM posts WHERE id = ? AND tenant_id = ?)').bind(id, tenantId),
    db.prepare('DELETE FROM posts WHERE id = ? AND tenant_id = ?').bind(id, tenantId),
  ]),
  markRead: (db: DB, id: string, userId: string) => run(db, 'INSERT OR IGNORE INTO post_reads (post_id, user_id, read_at) VALUES (?,?,?)', id, userId, nowIso()),
  unreadNews: async (db: DB, tenantId: string, userId: string) =>
    (await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM posts p WHERE p.tenant_id = ? AND p.kind = 'news' AND NOT EXISTS (SELECT 1 FROM post_reads r WHERE r.post_id = p.id AND r.user_id = ?)`, tenantId, userId))?.n ?? 0,
  readers: (db: DB, id: string) => all<{ user_id: string; read_at: string }>(db, 'SELECT user_id, read_at FROM post_reads WHERE post_id = ? ORDER BY read_at', id),
};

/* ---------- คำศัพท์ภาษาอังกฤษ ---------- */
export interface WordRow { id: string; tenant_id: string; word: string; pos: string; cat: string; meaning: string; example: string | null; user_id: string | null; author: string; created_at: string }
export const words = {
  list: (db: DB, tenantId: string) => all<WordRow>(db, 'SELECT * FROM eng_words WHERE tenant_id = ? ORDER BY word COLLATE NOCASE LIMIT 5000', tenantId),
  get: (db: DB, tenantId: string, id: string) => one<WordRow>(db, 'SELECT * FROM eng_words WHERE id = ? AND tenant_id = ?', id, tenantId),
  findWord: (db: DB, tenantId: string, word: string) => one<WordRow>(db, 'SELECT * FROM eng_words WHERE tenant_id = ? AND word = ? COLLATE NOCASE', tenantId, word),
  async create(db: DB, w: Omit<WordRow, 'id' | 'created_at'>) {
    const id = newId('w_');
    const q = ins('eng_words', { id, ...w, created_at: nowIso() });
    await run(db, q.sql, ...q.args);
    return id;
  },
  async update(db: DB, tenantId: string, id: string, f: Partial<WordRow>) { const q = upd('eng_words', f, 'id = ? AND tenant_id = ?'); await run(db, q.sql, ...q.args, id, tenantId); },
  remove: (db: DB, tenantId: string, id: string) => run(db, 'DELETE FROM eng_words WHERE id = ? AND tenant_id = ?', id, tenantId),
};

/* ---------- เอกสารคุณภาพ ---------- */
export interface QaRow { id: string; tenant_id: string; cat: string; code: string; name: string; rev: string | null; eff_date: string | null; url: string | null; page: string | null; sort: number; created_at: string }
export const qa = {
  /** สำนักงานใหม่ได้รายการตั้งต้นตาม mockup ครั้งแรกที่เปิด */
  async list(db: DB, tenantId: string) {
    let rows = await all<QaRow>(db, 'SELECT * FROM qa_docs WHERE tenant_id = ? ORDER BY sort, code', tenantId);
    if (!rows.length) {
      const seeded = await one<{ value: string }>(db, 'SELECT value FROM app_settings WHERE key = ?', `qa_seeded:${tenantId}`);
      if (!seeded) {
        const ts = nowIso();
        await db.batch([
          ...QA_DEFAULTS.map(([cat, code, name, rev, url, page], i) => db.prepare('INSERT INTO qa_docs (id, tenant_id, cat, code, name, rev, eff_date, url, page, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
            .bind(newId('q_'), tenantId, cat, code, name, rev || null, null, url || null, page || null, i, ts)),
          db.prepare('INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)').bind(`qa_seeded:${tenantId}`, ts),
        ]);
        rows = await all<QaRow>(db, 'SELECT * FROM qa_docs WHERE tenant_id = ? ORDER BY sort, code', tenantId);
      }
    }
    return rows;
  },
  get: (db: DB, tenantId: string, id: string) => one<QaRow>(db, 'SELECT * FROM qa_docs WHERE id = ? AND tenant_id = ?', id, tenantId),
  async create(db: DB, tenantId: string, d: Partial<QaRow>) {
    const id = newId('q_');
    const sort = ((await one<{ n: number }>(db, 'SELECT MAX(sort) AS n FROM qa_docs WHERE tenant_id = ?', tenantId))?.n ?? 0) + 1;
    const q = ins('qa_docs', { id, tenant_id: tenantId, cat: d.cat, code: d.code, name: d.name, rev: d.rev ?? null, eff_date: d.eff_date ?? null, url: d.url ?? null, page: d.page ?? null, sort, created_at: nowIso() });
    await run(db, q.sql, ...q.args);
    return id;
  },
  async update(db: DB, tenantId: string, id: string, f: Partial<QaRow>) { const q = upd('qa_docs', f, 'id = ? AND tenant_id = ?'); await run(db, q.sql, ...q.args, id, tenantId); },
  remove: (db: DB, tenantId: string, id: string) => run(db, 'DELETE FROM qa_docs WHERE id = ? AND tenant_id = ?', id, tenantId),
};

/* ---------- บุคลากร ---------- */
export interface ProfileRow { user_id: string; tenant_id: string; full_name: string | null; position: string | null; short_pos: string | null; start_date: string | null; jd_no: string | null; boss: string | null; tone: string; updated_at: string }
export interface BasicRow { id: string; tenant_id: string; user_id: string; date: string; topic: string; by_whom: string | null; result: string | null; created_at: string }
export interface PlanRow { id: string; tenant_id: string; year: number; user_id: string; type: string; act: string; course: string; date: string; end_date: string | null; date_mode: string; budget: number; status: string; by_whom: string | null; acc: number; eth: number; oth: number; result: string | null; created_at: string; updated_at: string }
export const hr = {
  profiles: (db: DB, tenantId: string) => all<ProfileRow>(db, 'SELECT * FROM hr_profiles WHERE tenant_id = ?', tenantId),
  async saveProfile(db: DB, p: Omit<ProfileRow, 'updated_at'>) {
    await run(db, `INSERT INTO hr_profiles (user_id, tenant_id, full_name, position, short_pos, start_date, jd_no, boss, tone, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET full_name = excluded.full_name, position = excluded.position, short_pos = excluded.short_pos, start_date = excluded.start_date, jd_no = excluded.jd_no, boss = excluded.boss, tone = excluded.tone, updated_at = excluded.updated_at`,
      p.user_id, p.tenant_id, p.full_name, p.position, p.short_pos, p.start_date, p.jd_no, p.boss, p.tone, nowIso());
  },
  basics: (db: DB, tenantId: string) => all<BasicRow>(db, 'SELECT * FROM hr_basic WHERE tenant_id = ? ORDER BY date, created_at', tenantId),
  async addBasic(db: DB, b: Omit<BasicRow, 'id' | 'created_at'>) {
    const id = newId('hb_');
    const q = ins('hr_basic', { id, ...b, created_at: nowIso() });
    await run(db, q.sql, ...q.args);
    return id;
  },
  removeBasic: (db: DB, tenantId: string, id: string) => run(db, 'DELETE FROM hr_basic WHERE id = ? AND tenant_id = ?', id, tenantId),
  plans: (db: DB, tenantId: string, year: number) => all<PlanRow>(db, 'SELECT * FROM hr_plans WHERE tenant_id = ? AND year = ? ORDER BY user_id, type, date, created_at', tenantId, year),
  getPlan: (db: DB, tenantId: string, id: string) => one<PlanRow>(db, 'SELECT * FROM hr_plans WHERE id = ? AND tenant_id = ?', id, tenantId),
  years: async (db: DB, tenantId: string) => (await all<{ year: number }>(db, 'SELECT DISTINCT year FROM hr_plans WHERE tenant_id = ? ORDER BY year DESC', tenantId)).map((r) => r.year),
  async addPlan(db: DB, p: Omit<PlanRow, 'id' | 'created_at' | 'updated_at'>) {
    const id = newId('hp_'), ts = nowIso();
    const q = ins('hr_plans', { id, ...p, created_at: ts, updated_at: ts });
    await run(db, q.sql, ...q.args);
    return id;
  },
  async updatePlan(db: DB, tenantId: string, id: string, f: Partial<PlanRow>) { const q = upd('hr_plans', { ...f, updated_at: nowIso() }, 'id = ? AND tenant_id = ?'); await run(db, q.sql, ...q.args, id, tenantId); },
  removePlan: (db: DB, tenantId: string, id: string) => run(db, 'DELETE FROM hr_plans WHERE id = ? AND tenant_id = ?', id, tenantId),
};

/* ---------- Logbook ---------- */
export interface LogRow { id: string; tenant_id: string; user_id: string; date: string; cat: string; detail: string; client_id: string | null; unit: string | null; people: string | null; status: string; follow: string | null; note: string | null; created_by: string | null; created_at: string; updated_at: string }
export const logbook = {
  list: (db: DB, tenantId: string, userId: string, month: string) =>
    all<LogRow>(db, "SELECT * FROM logbook WHERE tenant_id = ? AND user_id = ? AND substr(date, 1, 7) = ? ORDER BY date, created_at", tenantId, userId, month),
  months: async (db: DB, tenantId: string, userId: string) => (await all<{ m: string }>(db, 'SELECT DISTINCT substr(date, 1, 7) AS m FROM logbook WHERE tenant_id = ? AND user_id = ? ORDER BY m DESC', tenantId, userId)).map((r) => r.m),
  suggestions: (db: DB, tenantId: string) => all<{ cat: string; people: string | null }>(db, 'SELECT DISTINCT cat, people FROM logbook WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 300', tenantId),
  get: (db: DB, tenantId: string, id: string) => one<LogRow>(db, 'SELECT * FROM logbook WHERE id = ? AND tenant_id = ?', id, tenantId),
  async create(db: DB, l: Omit<LogRow, 'id' | 'created_at' | 'updated_at'>) {
    const id = newId('lg_'), ts = nowIso();
    const q = ins('logbook', { id, ...l, created_at: ts, updated_at: ts });
    await run(db, q.sql, ...q.args);
    return id;
  },
  async update(db: DB, tenantId: string, id: string, f: Partial<LogRow>) { const q = upd('logbook', { ...f, updated_at: nowIso() }, 'id = ? AND tenant_id = ?'); await run(db, q.sql, ...q.args, id, tenantId); },
  remove: (db: DB, tenantId: string, id: string) => run(db, 'DELETE FROM logbook WHERE id = ? AND tenant_id = ?', id, tenantId),
};

export const PHASE3_TABLES = ['attendance', 'sales_docs', 'logbook', 'hr_plans', 'hr_basic', 'hr_profiles', 'qa_docs', 'eng_words', 'posts'];

/* ---------------- M10 บุคคล ---------------- */
export const ATT_NUM = ['present', 'late', 'absent', 'leave_req', 'leave_ok', 'sick_q', 'sick_used', 'personal_q', 'personal_used', 'vac_q', 'vac_used', 'score'] as const;
export type AttRow = { tenant_id: string; user_id: string; cycle: string; note: string | null; updated_by: string | null; updated_at: string } & Record<(typeof ATT_NUM)[number], number | null>;
export const attendance = {
  forCycle: (db: DB, tenantId: string, cycle: string) => all<AttRow>(db, 'SELECT * FROM attendance WHERE tenant_id = ? AND cycle = ?', tenantId, cycle),
  cycles: async (db: DB, tenantId: string) => (await all<{ cycle: string }>(db, 'SELECT DISTINCT cycle FROM attendance WHERE tenant_id = ? ORDER BY cycle DESC', tenantId)).map((r) => r.cycle),
  save: (db: DB, r: AttRow) => run(db, `INSERT INTO attendance (tenant_id, user_id, cycle, ${ATT_NUM.join(', ')}, note, updated_by, updated_at) VALUES (?,?,?,${ATT_NUM.map(() => '?').join(',')},?,?,?)
      ON CONFLICT(tenant_id, user_id, cycle) DO UPDATE SET ${ATT_NUM.map((k) => `${k} = excluded.${k}`).join(', ')}, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    r.tenant_id, r.user_id, r.cycle, ...ATT_NUM.map((k) => r[k]), r.note, r.updated_by, r.updated_at),
};
