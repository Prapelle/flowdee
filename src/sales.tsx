// เฟส 2 · M7 เอกสารขายและค่าใช้จ่าย: ใบเสนอราคา → ใบแจ้งหนี้ → ใบวางบิล → ใบเสร็จ และใบสำคัญจ่าย
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert, App, Button, Card, Checkbox, Col, DatePicker, Descriptions, Empty, Grid, Input, InputNumber, List, Modal, Row, Select, Space, Statistic, Table, Tabs, Tag, Typography, Upload,
} from 'antd';
import { DeleteOutlined, FilePdfOutlined, PaperClipOutlined, PlusOutlined, UploadOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { api, downloadFile } from './api';
import { PageHead } from './shell';
import { useCanWrite, useFirm, useFirmPath, useLoad, useManager, useMeta, userName } from './hooks';
import { errMsg, ThDate } from './ui';
import { esc, paginate, PF_CSS, savePdf } from './pdf';
import { baht, periodLabel, thDate } from '../shared/accounting';
import { bahtText, defaultDueDays, EXP_CATS, PAY_VIA, saleTotals, saleType, SALE_TYPES, WHT_RATES, type SaleItem, type SaleType, type Tone } from '../shared/sales';

export interface SaleDoc {
  id: string; firm_id: string; type: SaleType; doc_no: string; doc_date: string; due_date: string | null; client_id: string | null; client_name: string | null;
  vendor: string | null; cat: string | null; items: SaleItem[]; vat: number; sub: number; vat_amt: number; wht: number; net: number; label: string | null; note: string | null;
  status: string; status_text: string; tone: Tone; paid: number; paid_at: string | null; via: string | null; period: string | null; refs: string[];
  voided: number; void_reason: string | null; created_by: string | null; approved_by: string | null; created_at: string;
}
interface DocDetail {
  doc: SaleDoc; firm: { name: string; short_name: string; tax_id: string | null; address: string | null } | null;
  client: { id: string; name: string; tax_id: string | null; branch: string | null; address: string | null; contact_name: string | null } | null;
  refs: { id: string; type: SaleType; doc_no: string; net: number; paid: number; label: string | null }[];
  children: { id: string; type: SaleType; doc_no: string; net: number; doc_date: string }[];
  files: { id: string; name: string; size: number; content_type: string }[];
  canEdit: boolean;
}
const TONE: Record<Tone, string> = { good: 'success', warn: 'warning', bad: 'error', info: 'processing', idle: 'default' };
const B = (s: number) => baht(s);
const fd = (d: string | null) => (d ? thDate(d) : '–');

/* ====================== หน้าเอกสาร (HTML สำหรับดูและ PDF) ====================== */
const SD_CSS = `
.sd{padding:44px 50px 40px}
.sd .hd{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid #127A5E;padding-bottom:14px}
.sd .hd b{font-size:15px;display:block}
.sd .hd small{display:block;color:#4a5852;font-size:11px;line-height:1.5}
.sd .tt{text-align:right;flex:none}
.sd .tt h2{margin:0;font-size:22px;color:#127A5E;letter-spacing:.01em}
.sd .tt small{color:#4a5852;letter-spacing:.12em}
.sd .pt{display:flex;justify-content:space-between;gap:20px;margin:16px 0 14px}
.sd .pt .who{flex:1;min-width:0}
.sd .pt .who span{display:block;color:#6b7a73;font-size:10.5px}
.sd .pt .who b{display:block;font-size:13px;margin:1px 0 2px}
.sd .pt .who small{display:block;color:#4a5852;font-size:11px;line-height:1.5}
.sd .pt table{border-collapse:collapse;font-size:11.5px;flex:none}
.sd .pt td{padding:2px 0 2px 14px}
.sd .pt td:first-child{color:#6b7a73;padding-left:0}
.sd .pft th{background:#EEF6F2;border-color:#9cb3a9}
.sd .pft td{border-color:#9cb3a9;vertical-align:top}
.sd .pft .n{text-align:right;font-variant-numeric:tabular-nums}
.sd .sm{display:flex;justify-content:space-between;gap:24px;align-items:flex-start}
.sd .sm .wd{flex:1;background:#F4F8F6;border:1px solid #d6e3dd;padding:8px 10px;font-size:11.5px}
.sd .sm table{border-collapse:collapse;min-width:280px;font-size:12px}
.sd .sm td{padding:3px 0}
.sd .sm td.n{text-align:right;font-variant-numeric:tabular-nums}
.sd .sm tr.g td{border-top:1.5px solid #18241F;font-weight:700;font-size:13.5px;padding-top:6px}
.sd .nt{margin-top:12px;font-size:11.5px;color:#33423b}
.sd .sg{position:absolute;left:50px;right:50px;bottom:56px;display:flex;justify-content:space-between;gap:40px}
.sd .sg div{flex:1;text-align:center;font-size:11.5px;padding-top:42px;border-bottom:0}
.sd .sg div::before{content:'';display:block;border-top:1px dotted #18241F;margin:0 18px 6px}
.sd .vd{position:absolute;top:340px;left:0;right:0;text-align:center;font-size:96px;font-weight:700;color:rgba(200,55,45,.16);transform:rotate(-18deg)}
`;
function docPages(x: DocDetail) {
  const d = x.doc, t = saleType(d.type), pv = d.type === 'PV', tot = saleTotals(d.items, !!d.vat);
  const head = `<div class="hd"><div><b>${esc(x.firm?.name ?? '')}</b>${x.firm?.address ? `<small>${esc(x.firm.address)}</small>` : ''}${x.firm?.tax_id ? `<small>เลขประจำตัวผู้เสียภาษี ${esc(x.firm.tax_id)}</small>` : ''}</div>
    <div class="tt"><h2>${t.name}</h2><small>${t.en}</small></div></div>
   <div class="pt"><div class="who"><span>${pv ? 'จ่ายให้' : 'ลูกค้า'}</span><b>${esc(pv ? d.vendor ?? '' : x.client?.name ?? '–')}</b>
     ${!pv && x.client?.address ? `<small>${esc(x.client.address)}</small>` : ''}${!pv && x.client?.tax_id ? `<small>เลขประจำตัวผู้เสียภาษี ${esc(x.client.tax_id)}${x.client.branch ? ` (${esc(x.client.branch)})` : ''}</small>` : ''}
     ${pv ? `<small>หมวด ${esc(d.cat ?? '')}${x.client ? ` · ลูกค้า ${esc(x.client.name)}` : ''}</small>` : ''}</div>
    <table><tr><td>เลขที่</td><td><b>${esc(d.doc_no)}</b></td></tr><tr><td>วันที่</td><td>${fd(d.doc_date)}</td></tr>
     ${d.due_date ? `<tr><td>${d.type === 'QT' ? 'ยืนราคาถึง' : 'ครบกำหนดชำระ'}</td><td>${fd(d.due_date)}</td></tr>` : ''}
     ${x.refs.length ? `<tr><td>อ้างอิง</td><td>${x.refs.map((r) => esc(r.doc_no)).join(', ')}</td></tr>` : ''}</table></div>`;
  const tail = `<div class="sm"><div class="wd">(${bahtText(tot.net)})</div><table>
    <tr><td>รวมเป็นเงิน</td><td class="n">${B(tot.sub)}</td></tr>
    ${d.vat ? `<tr><td>ภาษีมูลค่าเพิ่ม 7%</td><td class="n">${B(tot.vat)}</td></tr><tr><td>รวมทั้งสิ้น</td><td class="n">${B(tot.total)}</td></tr>` : ''}
    ${tot.wht ? `<tr><td>หัก ณ ที่จ่าย</td><td class="n">-${B(tot.wht)}</td></tr>` : ''}
    <tr class="g"><td>${pv ? 'ยอดจ่ายสุทธิ' : 'ยอดชำระสุทธิ'}</td><td class="n">${B(tot.net)}</td></tr></table></div>
   ${d.note ? `<div class="nt">หมายเหตุ: ${esc(d.note)}</div>` : ''}${d.via ? `<div class="nt">รับชำระทาง ${esc(d.via)}${d.paid_at ? '' : ''}</div>` : ''}`;
  const sign = `<div class="sg"><div>${pv ? 'ผู้รับเงิน' : d.type === 'RC' ? 'ผู้จ่ายเงิน' : 'ผู้รับเอกสาร / ลูกค้า'}</div><div>${pv ? 'ผู้อนุมัติจ่าย' : d.type === 'RC' ? 'ผู้รับเงิน' : 'ผู้มีอำนาจลงนาม'}</div></div>`;
  return paginate((idx, pi, total) => `<div class="pf port sd">${head}
   <table class="pft"><colgroup><col style="width:7%"><col><col style="width:11%"><col style="width:16%"><col style="width:17%"></colgroup>
    <tr><th>#</th><th>รายการ</th><th>จำนวน</th><th>ราคา/หน่วย</th><th>จำนวนเงิน</th></tr>
    ${idx.map((i) => { const it = d.items[i]; return `<tr data-r><td class="c">${i + 1}</td><td>${esc(it.d)}${it.w ? ` <span style="color:#6b7a73">(หัก ณ ที่จ่าย ${it.w}%)</span>` : ''}</td><td class="n">${it.q.toLocaleString('th-TH')}</td><td class="n">${B(it.p)}</td><td class="n">${B(Math.round(it.q * it.p))}</td></tr>`; }).join('')}
   </table>${pi === total - 1 ? tail : '<div class="nt">มีต่อหน้าถัดไป</div>'}${sign}
   ${total > 1 ? `<div class="pf-page">หน้า ${pi + 1} / ${total}</div>` : ''}${d.voided ? '<div class="vd">ยกเลิก</div>' : ''}</div>`, d.items.length, 330);
}

/* ====================== ดูเอกสาร ====================== */
export function DocView({ id, onClose, onChanged, onOpen, onEdit }: { id: string | null; onClose: () => void; onChanged: () => void; onOpen: (id: string) => void; onEdit: (d: Draft) => void }) {
  const { message, modal } = App.useApp();
  const manager = useManager();
  const canWrite = useCanWrite();
  const meta = useMeta();
  const screens = Grid.useBreakpoint();
  const [x, setX] = useState<DocDetail | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const load = () => id && api.get<DocDetail>(`/sales/${id}`).then(setX).catch((e) => message.error(errMsg(e)));
  useEffect(() => { setX(null); load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); message.success(ok); await load(); onChanged(); } catch (e) { message.error(errMsg(e)); } finally { setBusy(null); }
  };
  const voidDoc = () => {
    let reason = '';
    modal.confirm({
      title: `ยกเลิก ${x!.doc.doc_no}?`, okText: 'ยกเลิกเอกสาร', okButtonProps: { danger: true }, cancelText: 'ไม่ยกเลิก',
      content: <Space direction="vertical" style={{ width: '100%' }}><Typography.Text type="secondary">เลขที่นี้จะถูกเก็บไว้และแสดงว่ายกเลิก{x!.doc.type === 'RC' ? ' ใบแจ้งหนี้ที่อ้างอิงจะกลับเป็นยังไม่ชำระ' : ''}</Typography.Text><Input.TextArea placeholder="เหตุผลที่ยกเลิก" onChange={(e) => { reason = e.target.value; }} autoFocus /></Space>,
      onOk: () => (reason.trim() ? act('void', () => api.post(`/sales/${id}/void`, { reason }), 'ยกเลิกเอกสารแล้ว') : (message.warning('ระบุเหตุผลที่ยกเลิก'), Promise.reject())),
    });
  };
  const pdf = async () => { setBusy('pdf'); try { await savePdf(`<style>${SD_CSS}</style>${docPages(x!).join('')}`, false, `${x!.doc.doc_no}.pdf`); } catch { message.error('สร้าง PDF ไม่สำเร็จ ลองใหม่อีกครั้ง'); } finally { setBusy(null); } };
  const upload = async (f: File) => { const form = new FormData(); form.append('file', f); form.append('ref_type', 'sdoc'); form.append('ref_id', id!); form.append('category', 'เอกสารขาย/ค่าใช้จ่าย'); await act('up', () => api.upload('/app/files', form), 'แนบไฟล์แล้ว'); return false; };
  const d = x?.doc;
  const acts = d && !d.voided && canWrite ? (
    <Space wrap>
      {d.type === 'QT' && d.status === 'ส่งแล้ว' && <><Button loading={busy === 'qa'} onClick={() => act('qa', () => api.post(`/sales/${id}/qt`, { status: 'อนุมัติแล้ว' }), 'บันทึกลูกค้าอนุมัติแล้ว')}>ลูกค้าอนุมัติ</Button><Button onClick={() => act('qr', () => api.post(`/sales/${id}/qt`, { status: 'ไม่อนุมัติ' }), 'บันทึกแล้ว')}>ไม่อนุมัติ</Button></>}
      {d.type === 'QT' && ['ส่งแล้ว', 'อนุมัติแล้ว'].includes(d.status) && <Button type="primary" onClick={() => onEdit({ ...draftFrom(x!), id: '', type: 'IV', refs: [d.id], refNos: [d.doc_no], due_date: null, doc_date: meta!.today })}>สร้างใบแจ้งหนี้จากใบเสนอราคา</Button>}
      {d.type === 'IV' && !d.paid && <><Button type="primary" onClick={() => setPayOpen(true)}>รับชำระและออกใบเสร็จ</Button>
        <Button onClick={() => onEdit({ ...draftFrom(x!), id: '', type: 'BL', refs: [d.id], refNos: [d.doc_no], vat: false, due_date: d.due_date, doc_date: meta!.today, note: '', items: [{ d: `${d.doc_no} ${d.label ?? ''}`.trim(), q: 1, p: d.net, w: 0 }] })}>สร้างใบวางบิล</Button></>}
      {d.type === 'PV' && d.status === 'รออนุมัติ' && manager && <><Button type="primary" loading={busy === 'pa'} onClick={() => act('pa', () => api.post(`/sales/${id}/pv`, { action: 'approve' }), 'อนุมัติแล้ว')}>อนุมัติ</Button><Button danger onClick={() => act('pr', () => api.post(`/sales/${id}/pv`, { action: 'reject' }), 'ไม่อนุมัติ')}>ไม่อนุมัติ</Button></>}
      {d.type === 'PV' && d.status === 'อนุมัติแล้ว' && <Button type="primary" loading={busy === 'pp'} onClick={() => act('pp', () => api.post(`/sales/${id}/pv`, { action: 'paid' }), 'บันทึกจ่ายแล้ว')}>บันทึกจ่ายแล้ว</Button>}
      {x!.canEdit && <Button onClick={() => onEdit(draftFrom(x!))}>แก้ไข</Button>}
      {manager && <Button danger type="text" onClick={voidDoc}>ยกเลิกเอกสาร</Button>}
    </Space>
  ) : null;
  return (
    <Modal open={!!id} onCancel={onClose} width={screens.md ? 900 : '100%'} style={{ top: 16 }} destroyOnClose
      title={d ? <Space wrap>{saleType(d.type).name} {d.doc_no}<Tag color={TONE[d.tone]}>{d.status_text}</Tag></Space> : 'กำลังโหลด…'}
      footer={d && <Space wrap style={{ justifyContent: 'space-between', width: '100%' }}><Button icon={<FilePdfOutlined />} loading={busy === 'pdf'} onClick={pdf}>ดาวน์โหลด PDF</Button><Button onClick={onClose}>ปิด</Button></Space>}>
      {!x ? <Card loading bordered={false} /> : (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          {d!.voided ? <Alert type="error" showIcon message={`เอกสารนี้ยกเลิกแล้ว: ${d!.void_reason ?? ''}`} /> : acts}
          {(x.refs.length > 0 || x.children.length > 0) && (
            <Space wrap size={[8, 4]}>
              {x.refs.map((r) => <Button key={r.id} size="small" type="link" style={{ paddingInline: 0 }} onClick={() => onOpen(r.id)}>อ้างอิง {saleType(r.type).name} {r.doc_no}{r.type === 'IV' ? (r.paid ? ' (ชำระแล้ว)' : ' (รอชำระ)') : ''}</Button>)}
              {x.children.map((r) => <Button key={r.id} size="small" type="link" style={{ paddingInline: 0 }} onClick={() => onOpen(r.id)}>{saleType(r.type).name} {r.doc_no}</Button>)}
            </Space>
          )}
          <div className="pfroot"><style>{PF_CSS + SD_CSS}</style>
            <div className="pfview" style={{ maxHeight: '62vh' }}>
              <div style={{ zoom: screens.md ? 1 : 0.45 } as React.CSSProperties} dangerouslySetInnerHTML={{ __html: docPages(x).join('') }} />
            </div>
          </div>
          <Space wrap align="center">
            <Typography.Text strong>ไฟล์แนบ</Typography.Text>
            {x.files.map((f) => <Button key={f.id} size="small" icon={<PaperClipOutlined />} onClick={() => downloadFile(`/app/files/${f.id}`, f.name).catch((e) => message.error(errMsg(e)))}>{f.name}</Button>)}
            {!x.files.length && <Typography.Text type="secondary">ไม่มี</Typography.Text>}
            {canWrite && !d!.voided && <Upload beforeUpload={(f) => { upload(f); return false; }} showUploadList={false}><Button size="small" icon={<UploadOutlined />} loading={busy === 'up'}>{d!.type === 'PV' ? 'แนบใบเสร็จ/บิล' : 'แนบไฟล์'}</Button></Upload>}
          </Space>
          {d!.created_by && <Typography.Text type="secondary" style={{ fontSize: 12 }}>สร้างโดย {userName(meta, d!.created_by)}{d!.approved_by ? ` · ${d!.type === 'PV' ? 'อนุมัติ/พิจารณาโดย' : 'โดย'} ${userName(meta, d!.approved_by)}` : ''}</Typography.Text>}
        </Space>
      )}
      {payOpen && d && <PayModal first={d} onClose={() => setPayOpen(false)} onDone={(rcId) => { setPayOpen(false); onChanged(); onOpen(rcId); }} />}
    </Modal>
  );
}

/** รับชำระ: เลือกใบแจ้งหนี้ที่ค้างของลูกค้าเดียวกันได้หลายใบ */
function PayModal({ first, onClose, onDone }: { first: SaleDoc; onClose: () => void; onDone: (rcId: string) => void }) {
  const meta = useMeta();
  const { message } = App.useApp();
  const open = useLoad<{ docs: SaleDoc[] }>(`/sales?type=IV&client=${first.client_id}`);
  const list = (open.data?.docs ?? []).filter((v) => !v.paid && !v.voided && v.firm_id === first.firm_id);
  const [sel, setSel] = useState<string[]>([first.id]);
  const [date, setDate] = useState<Dayjs>(dayjs(meta?.today));
  const [via, setVia] = useState('โอนเงิน');
  const [busy, setBusy] = useState(false);
  const total = list.filter((v) => sel.includes(v.id)).reduce((a, v) => a + v.net, 0);
  const go = async () => {
    setBusy(true);
    try { const r = await api.post<{ id: string; doc_no: string }>('/sales/pay', { ids: sel, date: date.format('YYYY-MM-DD'), via }); message.success(`ออกใบเสร็จ ${r.doc_no} แล้ว`); onDone(r.id); }
    catch (e) { message.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open onCancel={onClose} title={`รับชำระ · ${first.client_name ?? ''}`} okText={`ออกใบเสร็จ ${B(total)} บาท`} onOk={go} okButtonProps={{ loading: busy, disabled: !sel.length }} cancelText="ยกเลิก" width={640}>
      <Typography.Paragraph type="secondary">เลือกใบแจ้งหนี้ที่ลูกค้าโอนมา (รวมหลายใบเป็นใบเสร็จใบเดียวได้)</Typography.Paragraph>
      <Table size="small" rowKey="id" pagination={false} loading={open.loading} dataSource={list}
        rowSelection={{ selectedRowKeys: sel, onChange: (k) => setSel(k as string[]) }}
        columns={[{ title: 'เลขที่', dataIndex: 'doc_no', width: 120 }, { title: 'รายการ', dataIndex: 'label', ellipsis: true }, { title: 'ครบกำหนด', dataIndex: 'due_date', width: 110, render: fd }, { title: 'ยอดสุทธิ', dataIndex: 'net', align: 'right', width: 110, render: B }]} />
      <Row gutter={12} style={{ marginTop: 12 }}>
        <Col span={12}><Typography.Text type="secondary">วันที่รับชำระ</Typography.Text><ThDate value={date} onChange={(v) => v && setDate(v as Dayjs)} allowClear={false} style={{ width: '100%' }} /></Col>
        <Col span={12}><Typography.Text type="secondary">รับชำระทาง</Typography.Text><Select value={via} onChange={setVia} style={{ width: '100%' }} options={PAY_VIA.map((v) => ({ value: v, label: v }))} /></Col>
      </Row>
    </Modal>
  );
}

/* ====================== ฟอร์มสร้าง/แก้ไขเอกสาร ====================== */
interface Draft { id: string; doc_no?: string; type: SaleType; firm_id: string; client_id: string | null; vendor: string; cat: string; doc_date: string; due_date: string | null; items: SaleItem[]; vat: boolean; note: string; refs: string[]; refNos: string[] }
export function newDraft(type: SaleType, firm: string, today: string, client?: { id: string; firm_id: string } | null): Draft {
  return { id: '', type, firm_id: client?.firm_id || firm, client_id: client?.id ?? null, vendor: '', cat: EXP_CATS[0], doc_date: today, due_date: null, items: [{ d: '', q: 1, p: 0, w: type === 'PV' ? 0 : 3 }], vat: false, note: '', refs: [], refNos: [] };
}
export const draftFrom = (x: DocDetail): Draft => ({
  id: x.doc.id, doc_no: x.doc.doc_no, type: x.doc.type, firm_id: x.doc.firm_id, client_id: x.doc.client_id, vendor: x.doc.vendor ?? '', cat: x.doc.cat ?? EXP_CATS[0], doc_date: x.doc.doc_date,
  due_date: x.doc.due_date, items: x.doc.items.map((i) => ({ ...i })), vat: !!x.doc.vat, note: x.doc.note ?? '', refs: x.doc.refs, refNos: x.refs.map((r) => r.doc_no),
});

export function DocForm({ draft, onClose, onSaved }: { draft: Draft | null; onClose: () => void; onSaved: (id: string) => void }) {
  const meta = useMeta();
  const { message } = App.useApp();
  const screens = Grid.useBreakpoint();
  const [f, setF] = useState<Draft | null>(draft);
  const [nextNo, setNextNo] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<File[]>([]);
  const clients = useLoad<{ clients: { id: string; prefix: string; name: string; firm_id: string }[] }>(draft ? '/work/clients' : null);
  useEffect(() => { setF(draft); setPending([]); }, [draft]);
  const isNew = !!f && !f.id;
  useEffect(() => {
    if (!f || !isNew || !f.firm_id) return;
    api.get<{ doc_no: string }>(`/sales/next?type=${f.type}&firm=${f.firm_id}&date=${f.doc_date}`).then((r) => setNextNo(r.doc_no)).catch(() => setNextNo(''));
  }, [f?.type, f?.firm_id, f?.doc_date, isNew]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!f) return null;
  const set = (p: Partial<Draft>) => setF({ ...f, ...p });
  const setItem = (i: number, p: Partial<SaleItem>) => set({ items: f.items.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  const pv = f.type === 'PV', hasDue = ['QT', 'IV', 'BL'].includes(f.type);
  const tot = saleTotals(f.items.filter((i) => i.d.trim() || i.p), f.vat);
  const multiFirm = (meta?.firms.length ?? 0) > 1;
  const cl = (clients.data?.clients ?? []).filter((c) => !multiFirm || c.firm_id === f.firm_id);
  const save = async () => {
    const items = f.items.filter((i) => i.d.trim() || i.p);
    if (!pv && !f.client_id) return message.warning('เลือกลูกค้า');
    if (pv && !f.vendor.trim()) return message.warning('กรอกชื่อผู้รับเงิน');
    if (!items.length || items.some((i) => !i.d.trim())) return message.warning('กรอกรายละเอียดของทุกรายการ');
    if (tot.net <= 0) return message.warning('ยอดสุทธิต้องมากกว่า 0');
    setBusy(true);
    try {
      const body = { type: f.type, firm_id: f.firm_id, client_id: f.client_id, vendor: f.vendor, cat: f.cat, doc_date: f.doc_date, due_date: hasDue ? f.due_date || dayjs(f.doc_date).add(defaultDueDays(f.type), 'day').format('YYYY-MM-DD') : null, items, vat: f.vat, note: f.note, refs: f.refs };
      let id = f.id;
      if (id) await api.put(`/sales/${id}`, body);
      else id = (await api.post<{ id: string; doc_no: string }>('/sales', body)).id;
      for (const file of pending) { const form = new FormData(); form.append('file', file); form.append('ref_type', 'sdoc'); form.append('ref_id', id); form.append('category', 'เอกสารขาย/ค่าใช้จ่าย'); await api.upload('/app/files', form); }
      message.success('บันทึกแล้ว');
      onSaved(id);
    } catch (e) { message.error(errMsg(e)); } finally { setBusy(false); }
  };
  const lbl = (t: string) => <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{t}</Typography.Text>;
  return (
    <Modal open onCancel={onClose} width={screens.md ? 920 : '100%'} style={{ top: 16 }} title={isNew ? `สร้าง${saleType(f.type).name}` : `แก้ไข${saleType(f.type).name}`}
      okText={pv && isNew ? 'บันทึกและส่งอนุมัติ' : 'บันทึก'} cancelText="ยกเลิก" onOk={save} okButtonProps={{ loading: busy }} destroyOnClose>
      <Row gutter={[12, 10]}>
        {isNew && !f.refs.length && <Col xs={24} sm={8}>{lbl('ประเภทเอกสาร')}<Select value={f.type} onChange={(t) => set({ type: t, items: f.items.map((i) => ({ ...i, w: t === 'PV' ? i.w : i.w })) })} style={{ width: '100%' }}
          options={SALE_TYPES.filter((t) => t.id !== 'RC').map((t) => ({ value: t.id, label: t.name }))} aria-label="ประเภทเอกสาร" /></Col>}
        <Col xs={24} sm={isNew && !f.refs.length ? 8 : 12}>{lbl('บ.บัญชีที่ออกเอกสาร')}<Select value={f.firm_id} disabled={!isNew || f.refs.length > 0} onChange={(v) => set({ firm_id: v, client_id: (clients.data?.clients ?? []).find((c) => c.id === f.client_id)?.firm_id === v ? f.client_id : null })} style={{ width: '100%' }} options={meta?.firms.map((x) => ({ value: x.id, label: x.name }))} aria-label="บ.บัญชี" /></Col>
        <Col xs={24} sm={isNew && !f.refs.length ? 8 : 12}>{lbl('เลขที่')}<Input value={isNew ? nextNo || '(ออกให้ตอนบันทึก)' : f.doc_no} disabled style={{ fontFamily: 'monospace' }} aria-label="เลขที่" /></Col>
        {pv ? <>
          <Col xs={24} sm={8}>{lbl('ผู้รับเงิน')}<Input value={f.vendor} onChange={(e) => set({ vendor: e.target.value })} placeholder="ชื่อร้าน/บริษัท/บุคคล" aria-label="ผู้รับเงิน" /></Col>
          <Col xs={24} sm={8}>{lbl('หมวดค่าใช้จ่าย')}<Select value={f.cat} onChange={(v) => set({ cat: v })} style={{ width: '100%' }} options={EXP_CATS.map((c) => ({ value: c, label: c }))} aria-label="หมวดค่าใช้จ่าย" /></Col>
          <Col xs={24} sm={8}>{lbl('เกี่ยวกับลูกค้า (ถ้ามี)')}<Select allowClear showSearch optionFilterProp="label" value={f.client_id ?? undefined} onChange={(v) => set({ client_id: v ?? null })} style={{ width: '100%' }} placeholder="ไม่เกี่ยวกับลูกค้า" options={cl.map((c) => ({ value: c.id, label: `${c.prefix} ${c.name}` }))} /></Col>
        </> : (
          <Col xs={24} sm={12}>{lbl('ลูกค้า')}<Select showSearch optionFilterProp="label" disabled={f.refs.length > 0} value={f.client_id ?? undefined} placeholder="เลือกลูกค้า" style={{ width: '100%' }} aria-label="ลูกค้า"
            onChange={(v) => set({ client_id: v })} notFoundContent={multiFirm ? 'ไม่มีลูกค้าใน บ.บัญชีนี้' : undefined} options={cl.map((c) => ({ value: c.id, label: `${c.prefix} ${c.name}` }))} /></Col>
        )}
        <Col xs={12} sm={6}>{lbl('วันที่')}<ThDate value={dayjs(f.doc_date)} onChange={(v) => v && set({ doc_date: (v as Dayjs).format('YYYY-MM-DD') })} allowClear={false} style={{ width: '100%' }} /></Col>
        {hasDue && <Col xs={12} sm={6}>{lbl(f.type === 'QT' ? 'ยืนราคาถึง' : 'ครบกำหนดชำระ')}<ThDate value={dayjs(f.due_date ?? dayjs(f.doc_date).add(defaultDueDays(f.type), 'day').format('YYYY-MM-DD'))} onChange={(v) => set({ due_date: v ? (v as Dayjs).format('YYYY-MM-DD') : null })} allowClear={false} style={{ width: '100%' }} /></Col>}
      </Row>
      {f.refNos.length > 0 && <Typography.Paragraph type="secondary" style={{ margin: '8px 0 0' }}>อ้างอิง {f.refNos.join(', ')}</Typography.Paragraph>}
      <Table size="small" rowKey={(_, i) => String(i)} pagination={false} dataSource={f.items} style={{ marginTop: 12 }} scroll={{ x: 640 }}
        columns={[
          { title: 'รายการ', key: 'd', render: (_: unknown, it, i) => <Input value={it.d} onChange={(e) => setItem(i, { d: e.target.value })} placeholder="รายละเอียด" aria-label={`รายการที่ ${i + 1}`} /> },
          { title: 'จำนวน', key: 'q', width: 90, render: (_: unknown, it, i) => <InputNumber value={it.q} min={0} onChange={(v) => setItem(i, { q: Number(v) || 0 })} style={{ width: '100%' }} aria-label="จำนวน" /> },
          { title: 'ราคา/หน่วย (บาท)', key: 'p', width: 150, render: (_: unknown, it, i) => <InputNumber value={it.p / 100} min={0} step={100} precision={2} onChange={(v) => setItem(i, { p: Math.round((Number(v) || 0) * 100) })} style={{ width: '100%' }} aria-label="ราคา" /> },
          { title: 'หัก ณ ที่จ่าย', key: 'w', width: 110, render: (_: unknown, it, i) => <Select value={it.w} onChange={(v) => setItem(i, { w: v })} style={{ width: '100%' }} options={WHT_RATES.map((r) => ({ value: r, label: r ? `${r}%` : 'ไม่หัก' }))} aria-label="หัก ณ ที่จ่าย" /> },
          { title: 'จำนวนเงิน', key: 'a', width: 120, align: 'right', render: (_: unknown, it) => B(Math.round(it.q * it.p)) },
          { title: '', key: 'x', width: 44, render: (_: unknown, __, i) => f.items.length > 1 && <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => set({ items: f.items.filter((_x, k) => k !== i) })} aria-label="ลบรายการ" /> },
        ]} />
      <Space style={{ marginTop: 8 }} wrap>
        <Button size="small" icon={<PlusOutlined />} onClick={() => set({ items: [...f.items, { d: '', q: 1, p: 0, w: pv ? 0 : 3 }] })} disabled={f.items.length >= 50}>เพิ่มรายการ</Button>
        <Checkbox checked={f.vat} onChange={(e) => set({ vat: e.target.checked })}>มีภาษีมูลค่าเพิ่ม 7%</Checkbox>
      </Space>
      <Row gutter={16} style={{ marginTop: 12 }}>
        <Col xs={24} md={12}>{lbl('หมายเหตุ')}<Input.TextArea value={f.note} onChange={(e) => set({ note: e.target.value })} autoSize={{ minRows: 2 }} />
          {isNew && <div style={{ marginTop: 8 }}><Upload multiple beforeUpload={(file) => { setPending((p) => [...p, file]); return false; }} onRemove={(file) => setPending((p) => p.filter((x) => x.name !== file.name))} fileList={pending.map((p, i) => ({ uid: String(i), name: p.name }))}>
            <Button size="small" icon={<PaperClipOutlined />}>{pv ? 'แนบใบเสร็จ/บิล' : 'แนบไฟล์'}</Button></Upload></div>}
        </Col>
        <Col xs={24} md={12}>
          <Descriptions size="small" column={1} bordered>
            <Descriptions.Item label="รวมเป็นเงิน">{B(tot.sub)}</Descriptions.Item>
            {f.vat && <Descriptions.Item label="ภาษีมูลค่าเพิ่ม 7%">{B(tot.vat)}</Descriptions.Item>}
            {tot.wht > 0 && <Descriptions.Item label="หัก ณ ที่จ่าย">-{B(tot.wht)}</Descriptions.Item>}
            <Descriptions.Item label={pv ? 'ยอดจ่ายสุทธิ' : 'ยอดชำระสุทธิ'}><Typography.Text strong>{B(tot.net)}</Typography.Text></Descriptions.Item>
          </Descriptions>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>({bahtText(tot.net)})</Typography.Text>
        </Col>
      </Row>
    </Modal>
  );
}

/* ====================== ออกใบแจ้งหนี้รายเดือนเป็นชุด ====================== */
interface MRow { client_id: string; name: string; firm_id: string; owner_id: string | null; items: SaleItem[]; net: number; iv: { id: string; doc_no: string; net: number; paid: number } | null }
function MonthlyBatch({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const meta = useMeta();
  const { message } = App.useApp();
  const [period, setPeriod] = useState(meta?.defaultPeriod ?? '');
  const [date, setDate] = useState<Dayjs>(dayjs(meta?.today));
  const [due, setDue] = useState<Dayjs>(dayjs(meta?.today).add(15, 'day'));
  const data = useLoad<{ rows: MRow[] }>(useFirmPath(open && period ? `/sales/monthly?period=${period}` : null));
  const rows = data.data?.rows ?? [];
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setSel(rows.filter((r) => !r.iv && r.net > 0).map((r) => r.client_id)); }, [data.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ created: number; updated: number }>('/sales/monthly', { period, date: date.format('YYYY-MM-DD'), due: due.format('YYYY-MM-DD'), client_ids: sel });
      message.success(`ออกใบแจ้งหนี้ใหม่ ${r.created} ใบ${r.updated ? ` · อัปเดตใบเดิม ${r.updated} ใบ` : ''}`);
      onDone();
    } catch (e) { message.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onCancel={onClose} width={860} style={{ top: 24 }} title="ออกใบแจ้งหนี้ค่าทำบัญชีรายเดือนเป็นชุด" destroyOnClose
      okText={`ออกใบแจ้งหนี้ ${sel.length} ราย`} onOk={go} okButtonProps={{ loading: busy, disabled: !sel.length }} cancelText="ยกเลิก">
      <Typography.Paragraph type="secondary">รายการคิดจากงานประจำเดือน: ค่าภาษีที่ สนง.ชำระแทน (ถ้ามี) + ค่าบริการทำบัญชี (หัก ณ ที่จ่าย 3% ตามที่ตั้งไว้ในลูกค้า) รายที่มีใบแจ้งหนี้งวดนี้แล้วและยังไม่ชำระ เลือกเพื่ออัปเดตยอดได้</Typography.Paragraph>
      <Row gutter={12} style={{ marginBottom: 12 }}>
        <Col xs={24} sm={8}><Typography.Text type="secondary">งวด</Typography.Text><DatePicker picker="month" format="MMMM BBBB" value={period ? dayjs(period + '-01') : null} onChange={(v) => v && setPeriod(v.format('YYYY-MM'))} allowClear={false} style={{ width: '100%' }} /></Col>
        <Col xs={12} sm={8}><Typography.Text type="secondary">วันที่ใบแจ้งหนี้</Typography.Text><ThDate value={date} onChange={(v) => v && setDate(v as Dayjs)} allowClear={false} style={{ width: '100%' }} /></Col>
        <Col xs={12} sm={8}><Typography.Text type="secondary">ครบกำหนดชำระ</Typography.Text><ThDate value={due} onChange={(v) => v && setDue(v as Dayjs)} allowClear={false} style={{ width: '100%' }} /></Col>
      </Row>
      <Table size="small" rowKey="client_id" pagination={false} loading={data.loading} dataSource={rows} scroll={{ y: 360 }}
        rowSelection={{ selectedRowKeys: sel, onChange: (k) => setSel(k as string[]), getCheckboxProps: (r) => ({ disabled: r.net <= 0 || !!r.iv?.paid }) }}
        columns={[
          { title: 'ลูกค้า', dataIndex: 'name', render: (v: string, r) => <>{v}<br /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{userName(meta, r.owner_id)}</Typography.Text></> },
          { title: 'รายการ', key: 'it', render: (_: unknown, r) => (r.items.length ? r.items.map((i) => <div key={i.d} style={{ fontSize: 12.5 }}>{i.d}</div>) : <Typography.Text type="secondary">ไม่มียอด</Typography.Text>) },
          { title: 'ยอดสุทธิ', dataIndex: 'net', align: 'right', width: 110, render: B },
          { title: 'ใบแจ้งหนี้งวดนี้', key: 'iv', width: 150, render: (_: unknown, r) => (r.iv ? <Tag color={r.iv.paid ? 'success' : 'processing'}>{r.iv.doc_no}{r.iv.paid ? ' ชำระแล้ว' : r.iv.net !== r.net ? ' ยอดเปลี่ยน' : ''}</Tag> : '–') },
        ]} />
      {period && <Typography.Text type="secondary" style={{ fontSize: 12 }}>งวด {periodLabel(period)}</Typography.Text>}
    </Modal>
  );
}

/* ====================== หน้ารวมเอกสารขาย ====================== */
export function Billing() {
  const meta = useMeta();
  const nav = useNavigate();
  const [firm] = useFirm();
  const canWrite = useCanWrite();
  const screens = Grid.useBreakpoint();
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as SaleType) || 'IV';
  const [q, setQ] = useState('');
  const [year, setYear] = useState<number | 'all'>(() => Number((meta?.today ?? new Date().toISOString()).slice(0, 4)));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [batch, setBatch] = useState(false);
  const list = useLoad<{ today: string; docs: SaleDoc[] }>(useFirmPath(`/sales?type=${tab}${year === 'all' ? '' : `&year=${year}`}`));
  const stats = useLoad<{ month: string; openIv: { count: number; net: number; overdue: number }; rcMonth: number; pvMonth: number; pvPending: number; counts: Record<string, number>; years: number[] }>(useFirmPath(`/sales/stats${year === 'all' ? '' : `?year=${year}`}`));
  const curY = Number((meta?.today ?? '2026').slice(0, 4));
  const years = [...new Set([curY, ...(stats.data?.years ?? [])])].sort((a, b) => b - a);
  const viewId = sp.get('doc');
  const openDoc = (id: string | null) => { const n = new URLSearchParams(sp); if (id) n.set('doc', id); else n.delete('doc'); setSp(n); };
  const setTab = (t: string) => { const n = new URLSearchParams(sp); n.set('tab', t); n.delete('doc'); setSp(n); };
  useEffect(() => { // ?new=IV&client=… มาจากหน้า Profile ลูกค้า
    const nt = sp.get('new') as SaleType | null;
    if (!nt || !meta) return;
    const cid = sp.get('client');
    api.get<{ clients: { id: string; firm_id: string }[] }>('/work/clients').then((r) => setDraft(newDraft(nt, firm || meta.firms[0]?.id, meta.today, r.clients.find((c) => c.id === cid) ?? null))).catch(() => setDraft(newDraft(nt, firm || meta.firms[0]?.id, meta.today)));
    const n = new URLSearchParams(sp); n.delete('new'); n.delete('client'); setSp(n, { replace: true });
  }, [sp.get('new'), meta]); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = () => { list.reload(); stats.reload(); };
  const ql = q.trim().toLowerCase();
  const docs = (list.data?.docs ?? []).filter((d) => !ql || `${d.doc_no} ${d.client_name ?? ''} ${d.vendor ?? ''} ${d.label ?? ''}`.toLowerCase().includes(ql));
  const s = stats.data;
  const t = saleType(tab);
  const pv = tab === 'PV';
  const multiFirm = (meta?.firms.length ?? 0) > 1;
  const newDoc = () => setDraft(newDraft(tab === 'RC' ? 'IV' : tab, firm || meta!.firms[0]?.id, meta!.today));
  return (
    <>
      <PageHead title="เอกสารขาย/ค่าใช้จ่าย" sub="ใบเสนอราคา → ใบแจ้งหนี้ → ใบวางบิล → ใบเสร็จ และใบสำคัญจ่ายของสำนักงาน เลขที่รันแยกตาม บ.บัญชี"
        extra={<>
          {tab === 'IV' && <Button onClick={() => setBatch(true)} disabled={!canWrite}>ออกใบแจ้งหนี้รายเดือน</Button>}
          <Button type="primary" icon={<PlusOutlined />} onClick={newDoc} disabled={!canWrite || !meta}>สร้าง{tab === 'RC' ? 'ใบแจ้งหนี้' : t.name}</Button>
        </>} />
      <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
        <Col xs={12} md={6}><Card size="small" hoverable onClick={() => setTab('IV')}><Statistic title="ใบแจ้งหนี้รอชำระ" value={s ? B(s.openIv.net) : '–'} /><Typography.Text type={s?.openIv.overdue ? 'danger' : 'secondary'} style={{ fontSize: 12 }}>{s?.openIv.count ?? 0} ใบ · เกินกำหนด {s?.openIv.overdue ?? 0} ใบ</Typography.Text></Card></Col>
        <Col xs={12} md={6}><Card size="small" hoverable onClick={() => setTab('RC')}><Statistic title={`รับชำระ ${s ? periodLabel(s.month) : ''}`} value={s ? B(s.rcMonth) : '–'} valueStyle={{ color: '#127A5E' }} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>จากใบเสร็จ</Typography.Text></Card></Col>
        <Col xs={12} md={6}><Card size="small" hoverable onClick={() => setTab('PV')}><Statistic title={`ค่าใช้จ่าย ${s ? periodLabel(s.month) : ''}`} value={s ? B(s.pvMonth) : '–'} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>ก่อนหัก ณ ที่จ่าย</Typography.Text></Card></Col>
        <Col xs={12} md={6}><Card size="small" hoverable onClick={() => setTab('PV')}><Statistic title="ค่าใช้จ่ายรออนุมัติ" value={s?.pvPending ?? 0} suffix="ใบ" valueStyle={{ color: s?.pvPending ? '#C98A0B' : undefined }} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>ใบสำคัญจ่าย</Typography.Text></Card></Col>
      </Row>
      <Card styles={{ body: { paddingTop: 4 } }}>
        <Tabs activeKey={tab} onChange={setTab} tabBarExtraContent={screens.md ? <Space><Select value={year} onChange={setYear} style={{ width: 120 }} aria-label="ปี" options={[...years.map((y) => ({ value: y, label: `ปี ${y + 543}` })), { value: 'all', label: 'ทุกปี' }]} /><Input.Search allowClear placeholder="ค้นหาเลขที่ ลูกค้า รายการ" onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} /></Space> : undefined}
          items={SALE_TYPES.map((x) => ({ key: x.id, label: `${x.short} ${s?.counts[x.id] ?? ''}` }))} />
        {!screens.md && <Space.Compact style={{ width: '100%', marginBottom: 8 }}><Select value={year} onChange={setYear} style={{ width: 110 }} aria-label="ปี" options={[...years.map((y) => ({ value: y, label: `ปี ${y + 543}` })), { value: 'all', label: 'ทุกปี' }]} /><Input.Search allowClear placeholder="ค้นหาเลขที่ ลูกค้า รายการ" onChange={(e) => setQ(e.target.value)} /></Space.Compact>}
        {!screens.md ? (
          <List loading={list.loading} dataSource={docs} locale={{ emptyText: <Empty description={`ยังไม่มี${t.name}`} /> }} renderItem={(d) => (
            <List.Item onClick={() => openDoc(d.id)} className="fd-row" style={{ cursor: 'pointer', display: 'block', paddingInline: 4, opacity: d.voided ? 0.55 : 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><Typography.Text strong>{pv ? d.vendor : d.client_name}</Typography.Text><Typography.Text strong>{B(d.net)}</Typography.Text></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 4 }}><Typography.Text type="secondary" style={{ fontSize: 12.5 }} ellipsis>{d.doc_no} · {d.label}</Typography.Text><Tag color={TONE[d.tone]} style={{ marginInlineEnd: 0 }}>{d.status_text}</Tag></div>
            </List.Item>
          )} />
        ) : (
          <Table size="middle" rowKey="id" loading={list.loading} dataSource={docs} pagination={{ pageSize: 50, hideOnSinglePage: true }} scroll={{ x: 900 }}
            locale={{ emptyText: <Empty description={`ยังไม่มี${t.name}`}>{canWrite && tab !== 'RC' && <Button onClick={newDoc}>สร้าง{t.name}</Button>}</Empty> }}
            onRow={(d) => ({ onClick: () => openDoc(d.id), style: { cursor: 'pointer', opacity: d.voided ? 0.55 : 1 } })}
            columns={[
              { title: 'เลขที่', dataIndex: 'doc_no', width: 130, render: (v: string) => <Typography.Text strong style={{ fontFamily: 'monospace' }}>{v}</Typography.Text> },
              { title: 'วันที่', dataIndex: 'doc_date', width: 110, render: fd },
              { title: pv ? 'ผู้รับเงิน' : 'ลูกค้า', key: 'who', render: (_: unknown, d: SaleDoc) => (pv ? d.vendor : d.client_name ? <Typography.Link onClick={(e) => { e.stopPropagation(); nav(`/clients/${d.client_id}`); }}>{d.client_name}</Typography.Link> : '–') },
              { title: 'รายการ', key: 'l', ellipsis: true, render: (_: unknown, d: SaleDoc) => <>{d.label}{pv && <><br /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{d.cat}{d.client_name ? ` · ${d.client_name}` : ''}</Typography.Text></>}</> },
              { title: 'ยอดสุทธิ', dataIndex: 'net', align: 'right', width: 120, render: B },
              ...(['QT', 'IV', 'BL'].includes(tab) ? [{ title: tab === 'QT' ? 'ยืนราคาถึง' : 'ครบกำหนด', dataIndex: 'due_date', width: 110, render: fd }] : []),
              { title: 'สถานะ', key: 's', width: 140, render: (_: unknown, d: SaleDoc) => <Tag color={TONE[d.tone]}>{d.status_text}</Tag> },
              ...(multiFirm ? [{ title: 'บ.บัญชี', key: 'f', width: 120, render: (_: unknown, d: SaleDoc) => <Tag>{meta?.firms.find((x) => x.id === d.firm_id)?.short_name}</Tag> }] : []),
            ]} />
        )}
      </Card>
      <DocView id={viewId} onClose={() => openDoc(null)} onChanged={refresh} onOpen={openDoc} onEdit={setDraft} />
      {draft && <DocForm draft={draft} onClose={() => setDraft(null)} onSaved={(id) => { setDraft(null); refresh(); openDoc(id); }} />}
      <MonthlyBatch open={batch} onClose={() => setBatch(false)} onDone={() => { setBatch(false); refresh(); }} />
    </>
  );
}

/* ====================== แท็บการเงินใน Profile ลูกค้า ====================== */
export function ClientFinance({ clientId }: { clientId: string }) {
  const nav = useNavigate();
  const canWrite = useCanWrite();
  const { data, loading } = useLoad<{ docs: SaleDoc[] }>(`/sales?client=${clientId}`);
  const docs = (data?.docs ?? []).filter((d) => d.type !== 'PV');
  const open = docs.filter((d) => d.type === 'IV' && !d.paid && !d.voided);
  const go = (id: string, type: SaleType) => nav(`/billing?tab=${type}&doc=${id}`);
  return (
    <>
      <Space wrap style={{ marginBottom: 12 }}>
        <Button type="primary" disabled={!canWrite} onClick={() => nav(`/billing?tab=IV&new=IV&client=${clientId}`)}>สร้างใบแจ้งหนี้</Button>
        <Button disabled={!canWrite} onClick={() => nav(`/billing?tab=QT&new=QT&client=${clientId}`)}>สร้างใบเสนอราคา</Button>
        <Typography.Text type={open.length ? 'danger' : 'secondary'}>ใบแจ้งหนี้ค้าง {open.length} ใบ · {B(open.reduce((a, d) => a + d.net, 0))} บาท</Typography.Text>
      </Space>
      <Table size="small" rowKey="id" loading={loading} dataSource={docs} pagination={{ pageSize: 20, hideOnSinglePage: true }} scroll={{ x: 640 }}
        locale={{ emptyText: 'ยังไม่มีเอกสาร' }} onRow={(d) => ({ onClick: () => go(d.id, d.type), style: { cursor: 'pointer', opacity: d.voided ? 0.55 : 1 } })}
        columns={[
          { title: 'เอกสาร', key: 't', width: 110, render: (_: unknown, d: SaleDoc) => saleType(d.type).short },
          { title: 'เลขที่', dataIndex: 'doc_no', width: 130 },
          { title: 'วันที่', dataIndex: 'doc_date', width: 110, render: fd },
          { title: 'รายการ', dataIndex: 'label', ellipsis: true },
          { title: 'ยอดสุทธิ', dataIndex: 'net', align: 'right', width: 110, render: B },
          { title: 'สถานะ', key: 's', width: 130, render: (_: unknown, d: SaleDoc) => <Tag color={TONE[d.tone]}>{d.status_text}</Tag> },
        ]} />
    </>
  );
}

/** ปุ่มใบแจ้งหนี้ในหน้ารายละเอียดงานประจำเดือน */
export function MonthlyInvoiceButton({ clientId, period, onIv, dirty }: { clientId: string; period: string; onIv?: (iv: { no: string; due: string | null } | null) => void; dirty?: boolean }) {
  const nav = useNavigate();
  const { message } = App.useApp();
  const canWrite = useCanWrite();
  const { data, reload } = useLoad<{ docs: SaleDoc[] }>(`/sales?type=IV&client=${clientId}`);
  const iv = useMemo(() => (data?.docs ?? []).find((d) => d.period === period && !d.voided) ?? null, [data, period]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { onIv?.(iv ? { no: iv.doc_no, due: iv.due_date } : null); }, [iv?.doc_no, iv?.due_date]); // eslint-disable-line react-hooks/exhaustive-deps
  if (iv?.paid) return <Button onClick={() => nav(`/billing?tab=IV&doc=${iv.id}`)}>ใบแจ้งหนี้ {iv.doc_no} (ชำระแล้ว)</Button>;
  const go = async () => {
    setBusy(true);
    try { const r = await api.post<{ doc_no: string; updated: boolean }>(`/sales/monthly/${clientId}/${period}`, {}); message.success(r.updated ? `อัปเดตใบแจ้งหนี้ ${r.doc_no} ตามยอดล่าสุดแล้ว` : `ออกใบแจ้งหนี้ ${r.doc_no} แล้ว`); reload(); }
    catch (e) { message.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Space wrap>
      <Button loading={busy} disabled={!canWrite || dirty} onClick={go} title={dirty ? 'กดบันทึกยอดก่อน แล้วจึงออกใบแจ้งหนี้' : undefined}>{dirty ? 'บันทึกยอดก่อนออกใบแจ้งหนี้' : iv ? `อัปเดตใบแจ้งหนี้ ${iv.doc_no}` : 'ออกใบแจ้งหนี้'}</Button>
      {iv && <Button type="link" onClick={() => nav(`/billing?tab=IV&doc=${iv.id}`)}>เปิด</Button>}
    </Space>
  );
}
