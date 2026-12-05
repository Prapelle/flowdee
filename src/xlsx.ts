// อ่านไฟล์ Excel (.xlsx) หรือ CSV เป็นตาราง โดยไม่ต้องพึ่งไลบรารีเพิ่ม (ใช้ fflate ที่มีอยู่แล้ว)
import { strFromU8, unzipSync } from 'fflate';

function colIndex(ref: string) {
  let n = 0;
  for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
function excelDate(serial: number) {
  return new Date(Date.UTC(1899, 11, 30) + serial * 864e5).toISOString().slice(0, 10);
}

export function parseXlsx(buf: ArrayBuffer): string[][] {
  const z = unzipSync(new Uint8Array(buf));
  const xml = (p: string) => (z[p] ? new DOMParser().parseFromString(strFromU8(z[p]), 'application/xml') : null);
  const shared: string[] = [];
  const ss = xml('xl/sharedStrings.xml');
  ss?.querySelectorAll('si').forEach((si) => shared.push(Array.from(si.querySelectorAll('t')).map((t) => t.textContent ?? '').join('')));
  // แผ่นงานแรกตามลำดับใน workbook
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = xml('xl/workbook.xml'), rels = xml('xl/_rels/workbook.xml.rels');
  const first = wb?.querySelector('sheet');
  const rid = first?.getAttribute('r:id') ?? first?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const target = rid ? Array.from(rels?.querySelectorAll('Relationship') ?? []).find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target') : null;
  if (target) sheetPath = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  // คอลัมน์ที่จัดรูปแบบเป็นวันที่
  const styles = xml('xl/styles.xml');
  const dateFmtIds = new Set([14, 15, 16, 17, 22]);
  styles?.querySelectorAll('numFmts numFmt').forEach((f) => { if (/[dmy]/i.test(f.getAttribute('formatCode') ?? '') && !/[h]/i.test(f.getAttribute('formatCode') ?? '')) dateFmtIds.add(Number(f.getAttribute('numFmtId'))); });
  const xfs = Array.from(styles?.querySelectorAll('cellXfs xf') ?? []).map((x) => dateFmtIds.has(Number(x.getAttribute('numFmtId'))));
  const sheet = xml(sheetPath);
  if (!sheet) throw new Error('ไม่พบแผ่นงานในไฟล์');
  const rows: string[][] = [];
  sheet.querySelectorAll('sheetData row').forEach((row) => {
    const r: string[] = [];
    row.querySelectorAll('c').forEach((c) => {
      const idx = colIndex(c.getAttribute('r') ?? 'A');
      const t = c.getAttribute('t');
      const v = c.querySelector('v')?.textContent ?? '';
      let val = '';
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = Array.from(c.querySelectorAll('is t')).map((x) => x.textContent ?? '').join('');
      else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else if (v && xfs[Number(c.getAttribute('s') ?? 0)] && !Number.isNaN(Number(v))) val = excelDate(Number(v));
      else val = v;
      r[idx] = val;
    });
    rows.push(Array.from(r, (x) => (x ?? '').trim()));
  });
  return rows;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some((x) => x));
}

export async function readTable(file: File): Promise<string[][]> {
  if (/\.csv$/i.test(file.name)) return parseCsv(await file.text());
  if (/\.xlsx$/i.test(file.name)) return parseXlsx(await file.arrayBuffer());
  throw new Error('รองรับไฟล์ .xlsx หรือ .csv (ถ้าเป็น .xls ให้บันทึกเป็น .xlsx ก่อน)');
}

/** ดาวน์โหลดตารางเป็น CSV (เปิดใน Excel ได้ ภาษาไทยไม่เพี้ยน) */
export function downloadCsv(name: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob(['﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
