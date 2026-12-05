// ชั้นที่เก็บไฟล์: ส่วนอื่นของระบบเรียกผ่านฟังก์ชันเหล่านี้เท่านั้น ไม่เรียก R2 ตรง
// ถ้าย้ายไปที่เก็บอื่น (S3 ฯลฯ) แก้เฉพาะไฟล์นี้
import type { Env } from '../env';

export interface StoredObject {
  body: ReadableStream;
  size: number;
  contentType: string;
}

export const storage = {
  /** key รูปแบบ tenants/<tenantId>/<fileId> แยกโฟลเดอร์ราย Tenant */
  keyFor(tenantId: string, fileId: string) {
    return `tenants/${tenantId}/${fileId}`;
  },
  async put(env: Env, key: string, body: ArrayBuffer | ReadableStream, contentType: string) {
    await env.FILES.put(key, body, { httpMetadata: { contentType } });
  },
  async get(env: Env, key: string): Promise<StoredObject | null> {
    const o = await env.FILES.get(key);
    if (!o) return null;
    return { body: o.body, size: o.size, contentType: o.httpMetadata?.contentType || 'application/octet-stream' };
  },
  async getBytes(env: Env, key: string): Promise<Uint8Array | null> {
    const o = await env.FILES.get(key);
    return o ? new Uint8Array(await o.arrayBuffer()) : null;
  },
  async remove(env: Env, keys: string[]) {
    for (let i = 0; i < keys.length; i += 1000) await env.FILES.delete(keys.slice(i, i + 1000));
  },
};
