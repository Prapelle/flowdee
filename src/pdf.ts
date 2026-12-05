// สร้าง PDF จากหน้าแบบฟอร์ม HTML (ขนาด A4) ด้วย html2canvas + jsPDF แบบโหลดเมื่อใช้ครั้งแรก
// หน้าตาแบบฟอร์มตาม mockup (FM-HR-01, FM-HR-05, Logbook)

export const PF_CSS = `
.pfroot{--paper:#fff;--ink:#1c2420;--form-peach:#fbe3d3;--form-blue:#d8e4f1;--form-green:#dcefe3;--form-head:#eef0ec;--form-red:#c0281c;--log-purple:#5b5a7d;--log-band:#dfe4ea;--log-body:#eef1f4;--log-line:#b5bcc5}
.pf{background:var(--paper);color:var(--ink);font-family:"IBM Plex Sans Thai","Noto Sans Thai","Leelawadee UI",Tahoma,sans-serif;position:relative;box-sizing:border-box;padding:28px 34px;font-size:11.5px;line-height:1.4;flex:none;box-shadow:0 1px 3px rgba(0,0,0,.15)}
.pf.land{width:1123px;height:794px}
.pf.port{width:794px;height:1123px;padding:40px 46px}
.pf-top{text-align:right;font-size:11px}
.pf h4{text-align:center;font-size:15px;margin:4px 0 12px;font-weight:700}
.pf h4 small{font-size:12px;font-weight:400}
.pft{border-collapse:collapse;width:100%;margin-bottom:12px;table-layout:fixed}
.pft th,.pft td{border:1px solid var(--ink);padding:4px 6px;white-space:normal;vertical-align:middle;color:var(--ink);background:transparent;font-size:11.5px;word-wrap:break-word}
.pft th{background:var(--form-head);font-weight:600;text-align:center}
.pft tr.peach td{background:var(--form-peach)}
.pft tr.blue td{background:var(--form-blue)}
.pft tr.green td{background:var(--form-green)}
.pft .c{text-align:center}
.pft .ip{color:var(--form-red)}
.pft .pre{white-space:pre-line}
.pft .lab{font-weight:600;width:13%}
.pf-sec{text-align:center;font-weight:700;background:var(--form-head);border:1px solid var(--ink);border-bottom:0;padding:3px}
.pf-sign{position:absolute;left:34px;right:34px;bottom:44px;display:flex;justify-content:space-around}
.pf-page{position:absolute;left:0;right:0;bottom:22px;text-align:center;font-size:11px}
.pf .lg-bar{background:var(--log-purple);color:#fff;text-align:center;font-weight:700;font-size:16px;padding:9px}
.pf .lg-band{background:var(--log-band);display:flex;justify-content:space-between;gap:16px;padding:9px 16px;margin-bottom:14px;font-size:12.5px}
.pft.lgt th{background:var(--log-purple);color:#fff;border:1px solid var(--log-line);padding:7px 5px}
.pft.lgt td{background:var(--log-body);border:1px solid var(--log-line);padding:6px;vertical-align:top}
.pfview{display:flex;flex-direction:column;gap:16px;align-items:flex-start;overflow:auto;background:#e9eeeb;padding:16px;max-height:70vh}
`;
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

let libs: Promise<[typeof import('html2canvas').default, typeof import('jspdf').jsPDF]> | null = null;
const loadLibs = () => (libs ??= Promise.all([import('html2canvas').then((m) => m.default), import('jspdf').then((m) => m.jsPDF)]).catch((e) => { libs = null; throw e; }));

/** แปลงหน้า .pf เป็น PDF แล้วดาวน์โหลด */
export async function savePdf(pagesHtml: string, landscape: boolean, filename: string) {
  const [html2canvas, JsPDF] = await loadLibs();
  if (document.fonts) await document.fonts.ready;
  const host = document.createElement('div');
  host.className = 'pfroot';
  host.style.cssText = 'position:fixed;left:-20000px;top:0;display:flex;flex-direction:column;gap:20px';
  host.innerHTML = `<style>${PF_CSS}</style>${pagesHtml}`;
  document.body.appendChild(host);
  try {
    const nodes = [...host.querySelectorAll<HTMLElement>('.pf')];
    const pdf = new JsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
    const W = landscape ? 297 : 210, H = landscape ? 210 : 297;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      n.style.boxShadow = 'none';
      const canvas = await html2canvas(n, { scale: 2, backgroundColor: '#ffffff', logging: false, windowWidth: Math.max(1400, n.scrollWidth + 100) });
      if (i) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, W, H);
    }
    const url = URL.createObjectURL(pdf.output('blob'));
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  } finally {
    host.remove();
  }
}

/**
 * แบ่งหน้าตามความสูงจริงของแถว: วาดทุกแถวลงหน้าเดียวนอกจอ วัดความสูงแต่ละแถว (tr[data-r])
 * แล้วตัดหน้าเมื่อเกินพื้นที่ — build ต้องคืน HTML ของ 1 หน้า (.pf) จากรายการ index แถว
 */
export function paginate(build: (idx: number[], pi: number, total: number) => string, n: number, reserve = 44): string[] {
  if (!n || typeof document === 'undefined') return [build([], 0, 1)];
  const all = Array.from({ length: n }, (_, i) => i);
  const host = document.createElement('div');
  host.className = 'pfroot';
  host.style.cssText = 'position:fixed;left:-20000px;top:0;visibility:hidden';
  host.innerHTML = `<style>${PF_CSS}</style>${build(all, 0, 2)}`;
  document.body.appendChild(host);
  let hs: number[] = [], avail = Infinity;
  try {
    const pf = host.querySelector<HTMLElement>('.pf')!;
    const rows = [...pf.querySelectorAll<HTMLElement>('tr[data-r]')];
    const pr = pf.getBoundingClientRect();
    hs = rows.map((r) => r.getBoundingClientRect().height);
    if (rows[0]) avail = pr.bottom - reserve - rows[0].getBoundingClientRect().top;
  } finally { host.remove(); }
  const chunks: number[][] = [[]];
  let h = 0;
  hs.forEach((x, i) => {
    if (h + x > avail && chunks[chunks.length - 1].length) { chunks.push([]); h = 0; }
    chunks[chunks.length - 1].push(i); h += x;
  });
  return chunks.map((c, pi) => build(c, pi, chunks.length));
}
