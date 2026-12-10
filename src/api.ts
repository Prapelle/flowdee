// เรียก API: ใส่ header ของแอปทุกครั้ง (กันคำขอข้ามเว็บ) และแปลงข้อผิดพลาดเป็นข้อความไทย
export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'x-flowdee': '1' };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const r = await fetch('/api' + path, { method, headers, body: payload, credentials: 'same-origin' });
  if (!r.ok) {
    let msg = 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง';
    let code: string | undefined;
    try {
      const j = await r.json();
      msg = j.error || msg;
      code = j.code;
    } catch { /* ไม่ใช่ JSON */ }
    if (r.status === 401 && code === 'no_session' && !path.startsWith('/auth/')) window.dispatchEvent(new Event('flowdee:logout'));
    throw new ApiError(r.status, msg, code);
  }
  const ct = r.headers.get('content-type') || '';
  return (ct.includes('json') ? r.json() : r.blob()) as Promise<T>;
}

export const api = {
  get: <T = any>(p: string) => request<T>('GET', p),
  post: <T = any>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
  put: <T = any>(p: string, b?: unknown) => request<T>('PUT', p, b ?? {}),
  patch: <T = any>(p: string, b?: unknown) => request<T>('PATCH', p, b ?? {}),
  del: <T = any>(p: string, body?: unknown) => request<T>('DELETE', p, body),
  upload: <T = any>(p: string, form: FormData) => request<T>('POST', p, form),
};

/** ดาวน์โหลดไฟล์ผ่าน fetch (ส่ง cookie) แล้วบันทึกลงเครื่อง */
export async function downloadFile(path: string, fallbackName: string) {
  const r = await fetch('/api' + path, { credentials: 'same-origin' });
  if (!r.ok) {
    let msg = 'ดาวน์โหลดไม่สำเร็จ';
    try { msg = (await r.json()).error || msg; } catch { /* ignore */ }
    throw new ApiError(r.status, msg);
  }
  const cd = r.headers.get('content-disposition') || '';
  const m = cd.match(/filename\*=UTF-8''([^;]+)/);
  const name = m ? decodeURIComponent(m[1]) : fallbackName;
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
