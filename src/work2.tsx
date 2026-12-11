// เฟส 1: รับ-ส่งเอกสาร (FM-02-01/02/05) · งานประจำเดือน (FM-03-01) · ปิดงบ (FM-07-01) · วันยื่นงบ (FM-08-01)
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  App, Button, Card, Checkbox, Col, DatePicker, Descriptions, Divider, Drawer, Empty, Form, Grid, Input, InputNumber, List, Modal, Popconfirm, Radio, Row, Select, Space, Statistic, Table, Tabs, Tag, Tooltip, Typography,
} from 'antd';
import { CopyOutlined, DeleteOutlined, EditOutlined, PlusOutlined, PrinterOutlined, SettingOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from './api';
import { useAuth } from './auth';
const DocreqPanel = lazy(() => import('./docreq').then((m) => ({ default: m.DocreqPanel })));
const MonthlyInvoiceButton = lazy(() => import('./sales').then((m) => ({ default: m.MonthlyInvoiceButton })));
import { PageHead } from './shell';
import { firmShort, useCanWrite, useFirmPath, useLoad, useManager, useMeta, useModule, userName, activeUsers } from './hooks';
import { copyText, errMsg, fdate, ThDate } from './ui';
import { FormModal } from './ui';
import { MissingTable, TONE_COLOR, type ClientRow } from './work';
import {
  baht, CHECKLIST, clientName, DELIVERY_METHODS, FORMS, formApplies, PERSON_FORMS, INCENTIVE, M_DOCS, M_DONE, M_OFFICE, M_STATUS, MONTH_SHORT, monthlyCalc, monthlyMessage, mTone, periodLabel, TAX_FIELDS, thDate, Y_GROUPS, Y_STATUS, type FormInfo,
} from '../shared/accounting';

/* ---------- ชิ้นส่วนแสดงผลร่วม ---------- */
export const MonthlyStatusTag = ({ s }: { s: string }) => <Tag color={TONE_COLOR[mTone(s)]}>{s}</Tag>;
const STEP_COLOR: Record<string, string> = { Finish: 'green', 'On process': 'blue', รอตรวจ: 'blue', รอเอกสาร: 'gold', ติดตาม: 'gold', x: 'default' };
export const StepTag = ({ label, v }: { label: string; v: string }) => (
  <Tag color={STEP_COLOR[v]} style={{ opacity: v === 'x' ? 0.45 : 1, textDecoration: v === 'x' ? 'line-through' : undefined }}>{label}{v && v !== 'x' && v !== 'Finish' ? ` · ${v}` : ''}</Tag>
);
/** ช่องวันยื่นแต่ละแบบ: ยื่นแล้ว / นัดยื่น / ค่าปรับ / นัดยื่นเกินกำหนด / ยังไม่กำหนด */
export function FormCell({ f, today }: { f: FormInfo; today: string }) {
  if (f.state === 'na') return <Tag style={{ marginInlineEnd: 0 }}>ไม่ต้องยื่น</Tag>;
  const dl = f.due ? `ช้าสุด ${thDate(f.due)}` : 'ไม่มีกำหนดในระบบ';
  let chip: { color: string; label: string };
  if (f.state === 'late') chip = { color: 'red', label: 'ค่าปรับ' };
  else if (f.state === 'planned_late') chip = { color: 'volcano', label: 'นัดยื่นเกินกำหนด' };
  else if (f.state === 'filed') chip = { color: 'green', label: 'ยื่นแล้ว' };
  else if (f.state === 'planned') chip = { color: 'blue', label: 'นัดยื่น' };
  else {
    const left = f.due ? Math.round((Date.parse(f.due) - Date.parse(today)) / 864e5) : null;
    chip = left === null ? { color: 'default', label: 'ยังไม่กำหนดวัน' } : left < 0 ? { color: 'red', label: `เลยกำหนด ${-left} วัน` } : { color: left <= 30 ? 'gold' : 'default', label: `อีก ${left} วัน` };
  }
  return (
    <Space direction="vertical" size={0}>
      <Tag color={chip.color} style={{ marginInlineEnd: 0 }}>{chip.label}</Tag>
      <Typography.Text type="secondary" style={{ fontSize: 11 }}>{f.date ? `${thDate(f.date)} · ` : ''}{dl}</Typography.Text>
    </Space>
  );
}
export const drawerWidth = (w: number) => `min(${w}px, 100vw)`;
const useClients = () => useLoad<{ clients: ClientRow[] }>(useFirmPath('/work/clients'));

/* ====================== รับ-ส่งเอกสาร ====================== */
function printReceipt(r: any, clientLabel: string, firmName: string, receiver: string) {
  const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
  const rows = r.items.map((i: any, n: number) => `<tr><td>${n + 1}</td><td>${esc(i.category ?? '')}</td><td>${esc(i.item)}</td><td>${esc(i.kind ?? '')}</td><td style="text-align:right">${i.qty}</td><td>${esc(i.remark ?? '')}</td></tr>`).join('');
  const w = window.open('', '_blank', 'width=820,height=900');
  if (!w) return;
  w.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${esc(r.doc_no)}</title>
  <style>body{font-family:"IBM Plex Sans Thai",Tahoma,sans-serif;margin:32px;color:#111;font-size:14px}h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #999;padding:6px 8px;text-align:left}th{background:#eef3f1}.top{display:flex;justify-content:space-between;align-items:flex-start}.sig{display:flex;justify-content:space-between;margin-top:56px}.sig div{width:40%;text-align:center;border-top:1px solid #333;padding-top:6px}@media print{body{margin:12mm}}</style></head><body>
  <div class="top"><div><h1>${r.direction === 'out' ? 'ใบส่งเอกสาร' : 'ใบรับเอกสาร'}</h1><div>${esc(firmName)}</div></div><div style="text-align:right">เลขที่ <b>${esc(r.doc_no)}</b><br>วันที่ ${esc(thDate(r.doc_date))}</div></div>
  <p>ลูกค้า: <b>${esc(clientLabel)}</b>${r.period ? ` · ประจำเดือน ${esc(periodLabel(r.period))}` : ''}${r.method ? ` · ${esc(r.method)}` : ''}</p>
  <table><thead><tr><th>#</th><th>หมวด</th><th>รายการ</th><th>ชนิด</th><th>จำนวน</th><th>หมายเหตุ</th></tr></thead><tbody>${rows}</tbody></table>
  ${r.note ? `<p>หมายเหตุ: ${esc(r.note)}</p>` : ''}
  <div class="sig"><div>ผู้ส่งเอกสาร</div><div>ผู้รับเอกสาร<br>${esc(receiver)}</div></div>
  <script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
}

export function ReceiptTable({ rows, clients, loading, client }: { rows: any[]; clients?: ClientRow[]; loading?: boolean; client?: ClientRow }) {
  const meta = useMeta();
  const name = (id: string) => { const c = client ?? clients?.find((x) => x.id === id); return c ? clientName(c) : ''; };
  return (
    <Table
      size="small" rowKey="id" dataSource={rows} loading={loading} pagination={{ pageSize: 50, hideOnSinglePage: true }} scroll={{ x: 900 }} locale={{ emptyText: 'ยังไม่มีใบรับ-ส่งเอกสาร' }}
      columns={[
        { title: 'เลขที่', dataIndex: 'doc_no', width: 130, render: (v: string) => <Typography.Text strong style={{ fontFamily: 'monospace' }}>{v}</Typography.Text> },
        { title: 'วันที่', dataIndex: 'doc_date', width: 100, render: fdate },
        ...(client ? [] : [{ title: 'บริษัท', key: 'c', width: 180, render: (_: unknown, r: any) => <Space direction="vertical" size={0}><span>{name(r.client_id)}</span><Typography.Text type="secondary" style={{ fontSize: 11 }}>{firmShort(meta, r.firm_id)}</Typography.Text></Space> }]),
        { title: 'รับ/ส่ง', dataIndex: 'direction', width: 70, render: (v: string) => <Tag color={v === 'out' ? 'default' : 'blue'}>{v === 'out' ? 'ส่ง' : 'รับ'}</Tag> },
        { title: 'ประจำเดือน', dataIndex: 'period', width: 110, render: (v: string) => (v ? periodLabel(v) : '–') },
        { title: 'รายการ · หมายเหตุ', key: 'items', render: (_: unknown, r: any) => (
          <div>{r.items.map((i: any, n: number) => (
            <div key={n}>{i.item} <Typography.Text type="secondary">({i.kind ?? ''} {i.qty} ฉบับ)</Typography.Text>{i.remark && <div><Typography.Text type="warning" style={{ fontSize: 12 }}>หมายเหตุ: {i.remark}</Typography.Text></div>}</div>
          ))}</div>
        ) },
        { title: 'วิธีจัดส่ง', dataIndex: 'method', width: 110, responsive: ['md'] },
        { title: 'ผู้รับเอกสาร', key: 'rv', width: 100, responsive: ['md'], render: (_: unknown, r: any) => userName(meta, r.receiver_id) },
        { title: 'หมายเหตุใบรับ', dataIndex: 'note', width: 120, responsive: ['lg'], render: (v: string) => v || '–' },
        { title: '', key: 'p', width: 44, render: (_: unknown, r: any) => <Tooltip title="พิมพ์ใบรับ"><Button size="small" type="text" icon={<PrinterOutlined />} aria-label="พิมพ์" onClick={() => printReceipt(r, name(r.client_id), meta?.firms.find((f) => f.id === r.firm_id)?.name ?? '', userName(meta, r.receiver_id))} /></Tooltip> },
      ]}
    />
  );
}

interface ItemState { on: boolean; kind: string; qty: number; remark: string }
export function ReceiptModal(props: { open: boolean; onClose: () => void; clients: ClientRow[]; clientId?: string; onDone: (no: string) => void }) {
  return (
    <Modal open={props.open} onCancel={props.onClose} title="บันทึกใบรับ-ส่งเอกสาร" width={900} footer={null} destroyOnClose>
      {props.open && <ReceiptBody {...props} />}
    </Modal>
  );
}
function ReceiptBody({ onClose, clients, clientId, onDone }: { open: boolean; onClose: () => void; clients: ClientRow[]; clientId?: string; onDone: (no: string) => void }) {
  const meta = useMeta();
  const [form] = Form.useForm();
  const [items, setItems] = useState<Record<string, ItemState>>({});
  const [extra, setExtra] = useState<{ item: string; kind: string; qty: number; remark: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const { message } = App.useApp();
  const set = (k: string, p: Partial<ItemState>) => setItems((s) => ({ ...s, [k]: { ...{ on: false, kind: 'ต้นฉบับ', qty: 1, remark: '' }, ...s[k], ...p } }));
  const submit = async (v: any) => {
    const list = [
      ...CHECKLIST.flatMap(([cat, its]) => its.map((it) => ({ k: `${cat}|${it}`, cat, it }))).filter((x) => items[x.k]?.on).map((x) => ({ category: x.cat, item: x.it, kind: items[x.k].kind, qty: items[x.k].qty, remark: items[x.k].remark })),
      ...extra.filter((e) => e.item.trim()).map((e) => ({ category: 'อื่นๆ', ...e })),
    ];
    if (!list.length) { message.warning('เลือกรายการเอกสารอย่างน้อย 1 รายการ'); return; }
    setSaving(true);
    try {
      const r = await api.post('/work/receipts', { ...v, doc_date: v.doc_date.format('YYYY-MM-DD'), period: v.period?.format('YYYY-MM'), items: list });
      onDone(r.doc_no);
    } catch (e) { message.error(errMsg(e)); } finally { setSaving(false); }
  };
  const selected = Form.useWatch('client_id', form);
  const cl = clients.find((c) => c.id === selected);
  return (
    <>
      <Form form={form} layout="vertical" onFinish={submit}
        initialValues={{ client_id: clientId, direction: 'in', doc_date: dayjs(meta?.today), period: dayjs((meta?.defaultPeriod ?? dayjs().format('YYYY-MM')) + '-01'), method: 'ลูกค้านำมาส่ง' }}>
        <Row gutter={12}>
          <Col xs={24} md={10}><Form.Item name="client_id" label="บริษัท" rules={[{ required: true, message: 'เลือกบริษัท' }]} extra={cl ? `เลขที่ใบรับจะรันตาม ${firmShort(meta, cl.firm_id)}` : undefined}><Select showSearch optionFilterProp="label" options={clients.filter((c) => c.active).map((c) => ({ value: c.id, label: clientName(c) }))} /></Form.Item></Col>
          <Col xs={12} md={4}><Form.Item name="direction" label="ประเภท"><Radio.Group optionType="button" options={[{ value: 'in', label: 'รับ' }, { value: 'out', label: 'ส่งคืน' }]} /></Form.Item></Col>
          <Col xs={12} md={5}><Form.Item name="doc_date" label="วันที่" rules={[{ required: true, message: 'เลือกวันที่' }]}><ThDate style={{ width: '100%' }} allowClear={false} /></Form.Item></Col>
          <Col xs={12} md={5}><Form.Item name="period" label="ประจำเดือน"><DatePicker picker="month" format="MMM BBBB" style={{ width: '100%' }} /></Form.Item></Col>
          <Col xs={12} md={6}><Form.Item name="method" label="วิธีจัดส่ง"><Select options={DELIVERY_METHODS.map((m) => ({ value: m, label: m }))} /></Form.Item></Col>
          <Col xs={12} md={6}><Form.Item name="receiver_id" label="ผู้รับเอกสาร"><Select allowClear placeholder="ตัวเอง" options={activeUsers(meta).map((u) => ({ value: u.id, label: u.name }))} /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="note" label="หมายเหตุใบรับ"><Input /></Form.Item></Col>
        </Row>
      </Form>
      <Typography.Text strong>Checklist เอกสาร</Typography.Text>
      <div style={{ maxHeight: 380, overflow: 'auto', marginTop: 8 }}>
        {CHECKLIST.map(([cat, its]) => (
          <div key={cat} style={{ marginBottom: 8 }}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{cat}</Typography.Text>
            {its.map((it) => {
              const k = `${cat}|${it}`, s = items[k];
              return (
                <Row key={k} gutter={8} align="middle" style={{ padding: '3px 0', background: s?.on ? '#f0f7f4' : undefined }}>
                  <Col xs={24} md={9}><Checkbox checked={!!s?.on} onChange={(e) => set(k, { on: e.target.checked })}>{it}</Checkbox></Col>
                  <Col xs={8} md={4}><Select size="small" value={s?.kind ?? 'ต้นฉบับ'} onChange={(v) => set(k, { kind: v, on: true })} style={{ width: '100%' }} options={[{ value: 'ต้นฉบับ' }, { value: 'สำเนา' }]} aria-label={`ชนิด ${it}`} /></Col>
                  <Col xs={6} md={3}><InputNumber size="small" min={1} value={s?.qty ?? 1} onChange={(v) => set(k, { qty: v ?? 1, on: true })} style={{ width: '100%' }} aria-label={`จำนวน ${it}`} /></Col>
                  <Col xs={10} md={8}><Input size="small" placeholder="หมายเหตุ" value={s?.remark ?? ''} onChange={(e) => set(k, { remark: e.target.value, on: true })} aria-label={`หมายเหตุ ${it}`} /></Col>
                </Row>
              );
            })}
          </div>
        ))}
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>อื่นๆ</Typography.Text>
        {extra.map((e, i) => (
          <Row key={i} gutter={8} style={{ padding: '3px 0' }}>
            <Col xs={24} md={9}><Input size="small" placeholder="ชื่อเอกสาร" value={e.item} onChange={(ev) => setExtra((x) => x.map((y, j) => (j === i ? { ...y, item: ev.target.value } : y)))} /></Col>
            <Col xs={8} md={4}><Select size="small" value={e.kind} onChange={(v) => setExtra((x) => x.map((y, j) => (j === i ? { ...y, kind: v } : y)))} style={{ width: '100%' }} options={[{ value: 'ต้นฉบับ' }, { value: 'สำเนา' }]} /></Col>
            <Col xs={6} md={3}><InputNumber size="small" min={1} value={e.qty} onChange={(v) => setExtra((x) => x.map((y, j) => (j === i ? { ...y, qty: v ?? 1 } : y)))} style={{ width: '100%' }} /></Col>
            <Col xs={10} md={8}><Input size="small" placeholder="หมายเหตุ" value={e.remark} onChange={(ev) => setExtra((x) => x.map((y, j) => (j === i ? { ...y, remark: ev.target.value } : y)))} /></Col>
          </Row>
        ))}
        <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => setExtra((x) => [...x, { item: '', kind: 'ต้นฉบับ', qty: 1, remark: '' }])} style={{ marginTop: 4 }}>เพิ่มเอกสารอื่น</Button>
      </div>
      <Space style={{ width: '100%', justifyContent: 'flex-end', marginTop: 12 }}>
        <Button onClick={onClose}>ยกเลิก</Button>
        <Button type="primary" loading={saving} onClick={() => form.submit()}>บันทึกและออกเลขที่</Button>
      </Space>
    </>
  );
}

export function Intake() {
  const [sp, setSp] = useSearchParams();
  const meta = useMeta();
  const clients = useClients();
  const receipts = useLoad<{ receipts: any[] }>(useFirmPath('/work/receipts'));
  const missing = useLoad<{ missing: any[] }>(useFirmPath('/work/missing'));
  const [open, setOpen] = useState(sp.get('new') === '1');
  const [q, setQ] = useState('');
  const [owner, setOwner] = useState<string | undefined>();
  const canWrite = useCanWrite();
  const { message } = App.useApp();
  const presetClient = sp.get('client') || undefined;
  const cl = clients.data?.clients ?? [];
  const filterRows = <T extends { client_id: string }>(rows: T[]) => rows.filter((r) => {
    if (presetClient && r.client_id !== presetClient) return false;
    const c = cl.find((x) => x.id === r.client_id);
    if (owner && c?.owner_id !== owner) return false;
    const ql = q.toLowerCase();
    return !q || (!!c && clientName(c).toLowerCase().includes(ql)) || String((r as { doc_no?: string }).doc_no ?? '').toLowerCase().includes(ql) || String((r as { item?: string }).item ?? '').toLowerCase().includes(ql);
  });
  const setParam = (k: string, v: string | null) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const tab = ['missing', 'docreq'].includes(sp.get('tab') ?? '') ? sp.get('tab')! : 'receipts';
  const missRows = filterRows(missing.data?.missing ?? []).sort((a, b) => (a.done - b.done) || (a.due_date ?? '9').localeCompare(b.due_date ?? '9'));
  return (
    <>
      <PageHead
        title="รับ-ส่งเอกสาร" sub="ทะเบียนคุมการรับเอกสาร Checklist ขอเอกสารรายเดือน และรายการที่ยังไม่ได้รับจากลูกค้า · เลขที่ใบรับรันแยกตาม บ.บัญชีของลูกค้า"
        extra={<>
          {presetClient && <Tag closable onClose={() => setParam('client', null)}>{clientName(cl.find((c) => c.id === presetClient) ?? { prefix: '', name: '' })}</Tag>}
          <Input.Search placeholder="ค้นหาบริษัท / เลขที่ / รายการ" allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} />
          <Select placeholder="ผู้รับผิดชอบ" allowClear style={{ width: 150 }} value={owner} onChange={setOwner} options={activeUsers(meta).map((u) => ({ value: u.id, label: u.name }))} />
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)} disabled={!canWrite}>บันทึกใบรับ-ส่งเอกสาร</Button>
        </>}
      />
      <Card>
        <Tabs activeKey={tab} onChange={(k) => setParam('tab', k === 'receipts' ? null : k)} items={[
          { key: 'receipts', label: 'ทะเบียนคุมการรับ-ส่ง', children: <ReceiptTable rows={filterRows(receipts.data?.receipts ?? [])} clients={cl} loading={receipts.loading} /> },
          { key: 'missing', label: `เอกสารที่ยังไม่ได้รับ (${missRows.filter((m) => !m.done).length})`, children: <MissingTable rows={missRows} onChange={missing.reload} clients={cl} clientId={presetClient} /> },
          { key: 'docreq', label: 'ขอเอกสารรายเดือน', children: <Suspense fallback={<Card loading bordered={false} />}><DocreqPanel clientId={presetClient} owner={owner} q={q} /></Suspense> },
        ]} />
      </Card>
      <ReceiptModal open={open} onClose={() => { setOpen(false); setParam('new', null); }} clients={cl} clientId={presetClient}
        onDone={(no) => { setOpen(false); setParam('new', null); message.success(`บันทึกแล้ว เลขที่ ${no}`); receipts.reload(); missing.reload(); }} />
    </>
  );
}

/* ====================== งานประจำเดือนภาษี ====================== */
const moneyInput = { min: 0, step: 0.01, precision: 2, style: { width: '100%' }, formatter: (v: any) => `${v ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ','), parser: (v: any) => Number(String(v ?? '').replace(/,/g, '')) as unknown as 0 };

export const REVIEW_TAG: Record<string, [string, string]> = { submitted: ['รอผู้ตรวจ', 'processing'], approved: ['ผ่านการตรวจ', 'success'], returned: ['ตีกลับให้แก้', 'error'] };

/** ผู้ทำ → ผู้ตรวจ: ส่งตรวจ / อนุมัติ / ตีกลับ */
function ReviewBox({ row, period, onDone }: { row: any; period: string; onDone: () => void }) {
  const meta = useMeta();
  const { me } = useAuth();
  const manager = useManager();
  const canWrite = useCanWrite();
  const { message } = App.useApp();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const m = row.m, uid = me?.user.id;
  const st: string = m.review_state || '';
  const reviewer = row.client.reviewer_id ? userName(meta, row.client.reviewer_id) : 'ผู้ดูแลสำนักงาน';
  const isReviewer = manager || row.client.reviewer_id === uid;
  const selfPrepared = m.prepared_by === uid && !manager;
  const closed = M_DONE.includes(m.status) && m.status !== 'ไม่มีรายการ';
  const act = async (a: 'submit' | 'approve' | 'return') => {
    if (a === 'return' && !note.trim()) { message.warning('ระบุสิ่งที่ต้องแก้ไข'); return; }
    setBusy(a);
    try { await api.post(`/work/monthly/${row.client.id}/${period}/${a}`, { note: note.trim() || null }); message.success(a === 'submit' ? `ส่งให้ ${reviewer} ตรวจแล้ว` : a === 'approve' ? 'อนุมัติแล้ว' : 'ตีกลับให้ผู้ทำแก้ไขแล้ว'); setNote(''); onDone(); }
    catch (e) { message.error(errMsg(e)); } finally { setBusy(null); }
  };
  const who = (id: string | null, at: string | null) => (id ? `${userName(meta, id)}${at ? ` · ${fdate(at.slice(0, 10))}` : ''}` : '–');
  return (
    <Card size="small" style={{ margin: '4px 0 8px', background: st === 'returned' ? '#fff2f0' : st === 'approved' ? '#f6ffed' : '#fafafa' }}>
      <Space direction="vertical" style={{ width: '100%' }} size={6}>
        <Space wrap>
          <Typography.Text strong>ผู้ทำ → ผู้ตรวจ</Typography.Text>
          {REVIEW_TAG[st] ? <Tag color={REVIEW_TAG[st][1]}>{REVIEW_TAG[st][0]}</Tag> : <Tag>ยังไม่ส่งตรวจ</Tag>}
          <Typography.Text type="secondary">ผู้ตรวจ: {reviewer}</Typography.Text>
        </Space>
        {(m.prepared_by || m.reviewed_by) && <Typography.Text type="secondary" style={{ fontSize: 12 }}>ส่งตรวจ: {who(m.prepared_by, m.prepared_at)} · ตรวจ: {who(m.reviewed_by, m.reviewed_at)}</Typography.Text>}
        {m.review_note && <Typography.Text type={st === 'returned' ? 'danger' : undefined}>{st === 'returned' ? 'ต้องแก้: ' : 'หมายเหตุ: '}{m.review_note}</Typography.Text>}
        {canWrite && !closed && (
          <>
            <Input.TextArea value={note} onChange={(e) => setNote(e.target.value)} autoSize={{ minRows: 1, maxRows: 4 }} maxLength={500}
              placeholder={st === 'submitted' && isReviewer && !selfPrepared ? 'ความเห็นผู้ตรวจ (จำเป็นเมื่อตีกลับ)' : 'ข้อความถึงผู้ตรวจ (ถ้ามี)'} aria-label="ข้อความการตรวจ" />
            <Space wrap>
              {st !== 'submitted' && st !== 'approved' && <Button type="primary" loading={busy === 'submit'} onClick={() => act('submit')}>{st === 'returned' ? 'แก้แล้ว ส่งตรวจอีกครั้ง' : 'ส่งตรวจ'}</Button>}
              {st === 'submitted' && isReviewer && !selfPrepared && <>
                <Button type="primary" loading={busy === 'approve'} onClick={() => act('approve')}>อนุมัติ</Button>
                <Button danger loading={busy === 'return'} onClick={() => act('return')}>ตีกลับให้แก้</Button>
              </>}
              {st === 'submitted' && (!isReviewer || selfPrepared) && <Typography.Text type="secondary">รอ {reviewer} ตรวจ</Typography.Text>}
              {st === 'approved' && <Typography.Text type="secondary">ผ่านการตรวจแล้ว ยื่นและเปลี่ยนสถานะต่อได้ (ถ้าแก้ยอดภาษีต้องส่งตรวจใหม่)</Typography.Text>}
            </Space>
          </>
        )}
      </Space>
    </Card>
  );
}

export function MonthlyDrawer({ row, period, onClose, onSaved }: { row: any | null; period: string; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const { message } = App.useApp();
  const canWrite = useCanWrite();
  const vals = Form.useWatch([], form);
  useEffect(() => {
    if (row) form.setFieldsValue({ ...Object.fromEntries(TAX_FIELDS.map((f) => [f.key, row.m[f.key] / 100])), pay_by: row.m.pay_by ?? row.client.pay_by, note: row.m.note, status: row.m.status, docs: row.m.docs, fee_paid: !!row.m.fee_paid });
  }, [row, form]);
  const [ivNo, setIvNo] = useState<{ no: string; due: string | null } | null>(null);
  const m7 = useModule('M7');
  useEffect(() => setIvNo(null), [row?.client.id, period]);
  if (!row) return null;
  const cur = { ...row.m, ...Object.fromEntries(TAX_FIELDS.map((f) => [f.key, Math.round(((vals?.[f.key] as number) ?? row.m[f.key] / 100) * 100)])), pay_by: vals?.pay_by ?? row.m.pay_by };
  const calc = monthlyCalc(cur, row.client);
  const msg = monthlyMessage(row.client, cur, period) + (ivNo ? `\nอ้างอิงใบแจ้งหนี้เลขที่ ${ivNo.no}${ivNo.due ? `\n\n***ชำระภายในวันที่ ${thDate(ivNo.due)} ก่อน 15.00 น. นะคะ` : ''}` : '');
  const save = async () => {
    const v = form.getFieldsValue();
    setSaving(true);
    try {
      await api.put(`/work/monthly/${row.client.id}/${period}`, { ...Object.fromEntries(TAX_FIELDS.map((f) => [f.key, Math.round((v[f.key] ?? 0) * 100)])), pay_by: v.pay_by, note: v.note ?? null, status: v.status, docs: v.docs, fee_paid: !!v.fee_paid });
      message.success('บันทึกแล้ว'); onSaved();
    } catch (e) { message.error(errMsg(e)); } finally { setSaving(false); }
  };
  const group = (g: string, title: string) => (
    <>
      <Divider orientation="left" plain style={{ margin: '8px 0' }}>{title}</Divider>
      <Row gutter={12}>
        {TAX_FIELDS.filter((f) => f.group === g).map((f) => (
          <Col span={12} key={f.key}><Form.Item name={f.key} label={f.label} style={{ marginBottom: 8 }}><InputNumber {...moneyInput} disabled={!canWrite} /></Form.Item></Col>
        ))}
      </Row>
    </>
  );
  return (
    <Drawer open={!!row} onClose={onClose} width={drawerWidth(540)} title={`แจ้งยอด ${clientName(row.client)} · ${periodLabel(period)}`} extra={<Button type="primary" onClick={save} loading={saving} disabled={!canWrite}>บันทึก</Button>}>
      <Form form={form} layout="vertical">
        <Row gutter={12}>
          <Col span={12}><Form.Item name="status" label="สถานะงาน" style={{ marginBottom: 8 }}><Select disabled={!canWrite} options={M_STATUS.map((s) => ({ value: s, label: s }))} /></Form.Item></Col>
          <Col span={12}><Form.Item name="docs" label="เอกสาร" style={{ marginBottom: 8 }}><Select disabled={!canWrite} options={M_DOCS.map((s) => ({ value: s, label: s }))} /></Form.Item></Col>
        </Row>
        <ReviewBox row={row} period={period} onDone={onSaved} />
        {group('wht', 'ภาษีหัก ณ ที่จ่าย')}
        {group('vat', 'ภาษีมูลค่าเพิ่ม')}
        <Typography.Text type="secondary">ภ.พ.30 = ภาษีขาย − ภาษีซื้อ − เครดิตยกมา = {calc.vatRaw < 0 ? `ไม่มีภาษีชำระ (เครดิตยกไป ${baht(-calc.vatRaw)})` : baht(calc.vat)}</Typography.Text>
        {group('other', 'ภาษีอื่น')}
        {group('emp', 'เงินนำส่งแทนนายจ้าง')}
        <Row gutter={12}>
          <Col span={12}><Form.Item name="pay_by" label="ผู้ชำระภาษี"><Select disabled={!canWrite} options={[{ value: 'self', label: 'ลูกค้าชำระเอง' }, { value: 'office', label: 'สนง.ชำระให้' }]} /></Form.Item></Col>
          <Col span={12}><Form.Item name="fee_paid" label="ค่าบริการเดือนนี้" valuePropName="checked"><Checkbox disabled={!canWrite}>ชำระแล้ว</Checkbox></Form.Item></Col>
          <Col span={24}><Form.Item name="note" label="หมายเหตุ"><Input disabled={!canWrite} /></Form.Item></Col>
        </Row>
      </Form>
      <Descriptions size="small" column={1} bordered style={{ marginBottom: 12 }}>
        <Descriptions.Item label="รวมภาษีและเงินนำส่ง">{baht(calc.tax)} บาท</Descriptions.Item>
        <Descriptions.Item label="ค่าบริการสุทธิ">{baht(calc.feeNet)} บาท{calc.cut ? ` (หัก 3% ${baht(calc.cut)})` : ''}</Descriptions.Item>
        <Descriptions.Item label="ยอดโอนให้สำนักงาน"><Typography.Text strong>{baht(calc.transfer)} บาท</Typography.Text></Descriptions.Item>
      </Descriptions>
      <Typography.Text strong>ข้อความแจ้งลูกค้า (คัดลอกไปวางใน LINE ได้)</Typography.Text>
      <Input.TextArea value={msg} readOnly autoSize={{ minRows: 8 }} style={{ marginTop: 6, fontSize: 13 }} />
      <Space wrap style={{ marginTop: 8 }}>
        <Button icon={<CopyOutlined />} onClick={() => copyText(msg)}>คัดลอกข้อความ</Button>
        {m7 && <Suspense fallback={null}><MonthlyInvoiceButton clientId={row.client.id} period={period} onIv={setIvNo} dirty={TAX_FIELDS.some((f) => cur[f.key] !== row.m[f.key]) || (cur.pay_by ?? row.client.pay_by) !== (row.m.pay_by ?? row.client.pay_by)} /></Suspense>}
      </Space>
    </Drawer>
  );
}

export function Monthly() {
  const meta = useMeta();
  const [period, setPeriod] = useState<string | null>(null);
  const p = period ?? meta?.defaultPeriod ?? null;
  const { data, loading, reload, setData } = useLoad<{ period: string; due: string; rows: any[] }>(useFirmPath(p ? `/work/monthly?period=${p}` : null));
  const [owner, setOwner] = useState<string | undefined>();
  const [tone, setTone] = useState<string>('all');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<any | null>(null);
  const canWrite = useCanWrite();
  const { message } = App.useApp();
  const nav = useNavigate();
  const screens = Grid.useBreakpoint();
  const byOwner = (data?.rows ?? []).filter((r) => (!owner || r.client.owner_id === owner) && (!q || clientName(r.client).toLowerCase().includes(q.toLowerCase())));
  const rows = byOwner.filter((r) => tone === 'all' || mTone(r.m.status) === tone);
  const patch = async (r: any, body: Record<string, unknown>) => {
    try {
      const res = await api.put(`/work/monthly/${r.client.id}/${p}`, body);
      setData((d) => d && { ...d, rows: d.rows.map((x) => (x.client.id === r.client.id ? { ...x, m: res.m, calc: res.calc } : x)) });
    } catch (e) { message.error(errMsg(e)); }
  };
  const count = (t: string) => byOwner.filter((r) => mTone(r.m.status) === t).length;
  const sum = (f: (r: any) => number) => rows.reduce((a, r) => a + f(r), 0);
  const fee = byOwner.reduce((a, r) => a + r.calc.feeNet, 0), got = byOwner.filter((r) => r.m.fee_paid).reduce((a, r) => a + r.calc.feeNet, 0);
  const num = (v: number) => (v ? baht(v) : <Typography.Text type="secondary">–</Typography.Text>);
  return (
    <>
      <PageHead
        title="งานประจำเดือนภาษี" sub={data ? `สถานะยื่นภาษี ยอดที่ต้องแจ้งลูกค้า และการเก็บค่าบริการ · ยื่นออนไลน์ภายใน ${thDate(data.due)}` : undefined}
        extra={<>
          <DatePicker picker="month" format="เดือนภาษี MMMM BBBB" allowClear={false} value={p ? dayjs(p + '-01') : null} onChange={(d) => d && setPeriod(d.format('YYYY-MM'))} style={{ width: 210 }} />
          <Select placeholder="ผู้รับผิดชอบ" allowClear style={{ width: 150 }} value={owner} onChange={setOwner} options={activeUsers(meta).map((u) => ({ value: u.id, label: u.name }))} />
          <Input.Search placeholder="ค้นหาบริษัท" allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 180 }} />
        </>}
      />
      <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
        <Col xs={12} md={6}><Card size="small" hoverable onClick={() => setTone('good')}><Statistic title="ปิดงานแล้ว" value={byOwner.filter((r) => M_DONE.includes(r.m.status)).length} suffix={`/ ${byOwner.length}`} /></Card></Col>
        <Col xs={12} md={6}><Card size="small" hoverable onClick={() => setTone('customer')}><Statistic title="รอลูกค้า" value={count('customer')} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>เอกสาร คอนเฟิร์ม หรือโอนเงิน</Typography.Text></Card></Col>
        <Col xs={12} md={6}><Card size="small" hoverable onClick={() => setTone('office')}><Statistic title="รอสำนักงาน" value={byOwner.filter((r) => M_OFFICE.includes(r.m.status)).length} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>ตรวจก่อนยื่น หรือชำระภาษี</Typography.Text></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="ค่าบริการเก็บแล้ว" value={baht(got)} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>จาก {baht(fee)} บาท</Typography.Text></Card></Col>
      </Row>
      <Space wrap style={{ marginBottom: 12 }}>
        <Radio.Group value={tone} onChange={(e) => setTone(e.target.value)} optionType="button" buttonStyle="solid" options={[
          { value: 'all', label: `ทั้งหมด ${byOwner.length}` },
          { value: 'customer', label: `รอลูกค้า ${count('customer')}` },
          { value: 'office', label: `รอสำนักงาน ${count('office')}` },
          { value: 'good', label: `เสร็จ ${count('good')}` },
          { value: 'idle', label: `ไม่มีรายการ ${count('idle')}` },
        ]} />
      </Space>
      {!screens.md ? (
        <Card styles={{ body: { padding: 0 } }} loading={loading && !data}>
          <List dataSource={rows} locale={{ emptyText: 'ไม่มีรายการ' }} renderItem={(r: any) => (
            <List.Item onClick={() => setEdit(r)} className="fd-row" style={{ cursor: 'pointer', padding: '12px 16px', display: 'block' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <Typography.Text strong style={{ minWidth: 0 }} ellipsis>{clientName(r.client)}</Typography.Text>
                <Typography.Text strong style={{ flex: 'none' }}>{baht(r.calc.tax)}</Typography.Text>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 6 }}>
                <Space size={4} wrap>
                  <Tag color={TONE_COLOR[mTone(r.m.status)]} style={{ marginInlineEnd: 0 }}>{r.m.status}</Tag>
                  {REVIEW_TAG[r.m.review_state] && <Tag color={REVIEW_TAG[r.m.review_state][1]} style={{ marginInlineEnd: 0 }}>{REVIEW_TAG[r.m.review_state][0]}</Tag>}
                </Space>
                <Typography.Text type={r.m.fee_paid ? 'success' : 'secondary'} style={{ fontSize: 12, flex: 'none' }}>{r.m.fee_paid ? 'ค่าบริการชำระแล้ว' : 'ค่าบริการค้าง'}</Typography.Text>
              </div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>{userName(meta, r.client.owner_id)} · เอกสาร: {r.m.docs}</Typography.Text>
            </List.Item>
          )} />
        </Card>
      ) : (
      <Card styles={{ body: { padding: 0 } }}>
        <Table
          rowKey={(r) => r.client.id} loading={loading} dataSource={rows} size="small" scroll={{ x: 1580 }} pagination={false}
          footer={() => rows.length ? (
            <Space wrap size={[16, 4]}>
              <Typography.Text strong>รวม {rows.length} ราย</Typography.Text>
              <span>หัก ณ ที่จ่าย {baht(sum((r) => r.calc.wht))}</span><span>ภ.พ.30 {baht(sum((r) => r.calc.vat))}</span>
              <span>ภ.พ.36/ภ.ธ.40 {baht(sum((r) => r.calc.other))}</span><span>ปกส./กยศ./กองทุนฯ {baht(sum((r) => r.calc.emp))}</span>
              <Typography.Text strong>รวมภาษี + นำส่ง {baht(sum((r) => r.calc.tax))}</Typography.Text><Typography.Text strong>ยอดโอนให้ สนง. {baht(sum((r) => r.calc.transfer))}</Typography.Text>
            </Space>
          ) : null}
          columns={[
            { title: 'บริษัท', key: 'c', fixed: screens.md ? 'left' : undefined, width: 200, render: (_: unknown, r: any) => <Space direction="vertical" size={0}><Typography.Link onClick={() => nav(`/clients/${r.client.id}`)}>{clientName(r.client)}</Typography.Link><Typography.Text type="secondary" style={{ fontSize: 11 }}>{userName(meta, r.client.owner_id)} · {firmShort(meta, r.client.firm_id)}</Typography.Text></Space> },
            { title: 'เอกสาร', key: 'd', width: 140, render: (_: unknown, r: any) => <Select size="small" value={r.m.docs} disabled={!canWrite} style={{ width: 130 }} onChange={(v) => patch(r, { docs: v })} options={M_DOCS.map((s) => ({ value: s, label: s }))} aria-label="สถานะเอกสาร" /> },
            { title: <Tooltip title="ภ.ง.ด.1 + 3 + 53 + 54">หัก ณ ที่จ่าย (1/3/53/54)</Tooltip>, key: 'w', align: 'right', width: 100, render: (_: unknown, r: any) => num(r.calc.wht) },
            { title: 'ภ.ง.ด.54', key: 'p54', align: 'right', width: 80, render: (_: unknown, r: any) => num(r.m.pnd54) },
            { title: 'ภ.พ.30', key: 'v', align: 'right', width: 90, render: (_: unknown, r: any) => num(r.calc.vat) },
            { title: 'ภ.พ.36', key: 'pp36', align: 'right', width: 80, render: (_: unknown, r: any) => num(r.m.pp36) },
            { title: 'ภ.ธ.40', key: 'pt40', align: 'right', width: 80, render: (_: unknown, r: any) => num(r.m.pt40) },
            { title: 'ประกันสังคม', key: 'sso', align: 'right', width: 90, render: (_: unknown, r: any) => num(r.m.sso) },
            { title: 'กยศ.', key: 'sly', align: 'right', width: 80, render: (_: unknown, r: any) => num(r.m.sly) },
            { title: 'กองทุนสงเคราะห์', key: 'ef', align: 'right', width: 100, render: (_: unknown, r: any) => num(r.m.efund) },
            { title: 'รวมภาษี + นำส่ง', key: 't', align: 'right', width: 110, render: (_: unknown, r: any) => <Typography.Text strong>{baht(r.calc.tax)}</Typography.Text> },
            { title: 'ยอดโอนให้ สนง.', key: 'tr', align: 'right', width: 110, render: (_: unknown, r: any) => <span>{baht(r.calc.transfer)}<br /><Typography.Text type="secondary" style={{ fontSize: 11 }}>{r.calc.payBy === 'office' ? 'สนง.ชำระภาษี' : 'ลูกค้าชำระภาษีเอง'}</Typography.Text></span> },
            { title: 'สถานะงาน', key: 's', width: 220, render: (_: unknown, r: any) => (<>
              <Select size="small" value={r.m.status} disabled={!canWrite} style={{ width: 210 }} onChange={(v) => patch(r, { status: v })} aria-label="สถานะงาน"
                options={M_STATUS.map((s) => ({ value: s, label: <Tag color={TONE_COLOR[mTone(s)]} style={{ marginInlineEnd: 0 }}>{s}</Tag> }))} />
              {REVIEW_TAG[r.m.review_state] && <div style={{ marginTop: 4 }}><Tooltip title={r.m.review_note || undefined}><Tag color={REVIEW_TAG[r.m.review_state][1]} style={{ cursor: 'pointer' }} onClick={() => setEdit(r)}>{REVIEW_TAG[r.m.review_state][0]}</Tag></Tooltip></div>}
            </>) },
            { title: 'ค่าบริการ', key: 'f', width: 100, render: (_: unknown, r: any) => <Checkbox checked={!!r.m.fee_paid} disabled={!canWrite} onChange={(e) => patch(r, { fee_paid: e.target.checked })}>{r.m.fee_paid ? 'ชำระแล้ว' : 'ค้างชำระ'}</Checkbox> },
            { title: '', key: 'e', width: 110, fixed: screens.md ? 'right' : undefined, render: (_: unknown, r: any) => <Button size="small" icon={<EditOutlined />} onClick={() => setEdit(r)}>รายละเอียด</Button> },
          ]}
        />
      </Card>
      )}
      <MonthlyDrawer row={edit} period={p ?? ''} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />
    </>
  );
}

/* ====================== ปิดงบประจำปี ====================== */
/** ตารางขั้นตอนปิดงบ 8 กลุ่ม แก้สถานะรายข้อ */
export function StepsEditor({ clientId, fy, steps, onSaved }: { clientId: string; fy: number; steps: Record<string, string> | null; onSaved: (r: { steps: Record<string, string>; progress: any }) => void }) {
  const canWrite = useCanWrite();
  const { message } = App.useApp();
  const [st, setSt] = useState<Record<string, string>>(steps ?? {});
  useEffect(() => { setSt(steps ?? {}); }, [steps]);
  const put = async (k: string, v: string) => {
    try { const r = await api.put(`/work/yearly/${clientId}/${fy}`, { steps: { [k]: v } }); setSt(r.steps); onSaved(r); }
    catch (e) { message.error(errMsg(e)); }
  };
  if (!steps) return (
    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="ยังไม่เริ่มติดตามปิดงบ">
      <Button disabled={!canWrite} onClick={async () => { try { const r = await api.put(`/work/yearly/${clientId}/${fy}`, {}); onSaved(r); } catch (e) { message.error(errMsg(e)); } }}>เริ่มติดตามปิดงบ</Button>
    </Empty>
  );
  return (
    <Row gutter={[16, 8]}>
      {Y_GROUPS.map((g, gi) => (
        <Col xs={24} md={12} xl={8} key={gi}>
          <Typography.Text strong>{gi + 1}. {g[1]}</Typography.Text>
          {g[2].map((s, si) => {
            const k = `${gi}-${si}`, v = st[k] ?? '';
            return (
              <Row key={k} align="middle" wrap={false} style={{ padding: '3px 0', borderBottom: '1px solid #f0f0f0' }}>
                <Col flex="auto" style={{ opacity: v === 'x' ? 0.45 : 1 }}>{s}</Col>
                <Col flex="140px"><Select size="small" style={{ width: 140 }} value={v} disabled={!canWrite} onChange={(nv) => put(k, nv)} aria-label={s}
                  options={Y_STATUS.map((x) => ({ value: x, label: x ? <Tag color={STEP_COLOR[x]} style={{ marginInlineEnd: 0 }}>{x === 'x' ? 'ไม่ต้องทำ' : x}</Tag> : '–' }))} /></Col>
              </Row>
            );
          })}
        </Col>
      ))}
    </Row>
  );
}

/** สรุปความคืบหน้ารายกลุ่ม: เสร็จ/ทั้งหมด */
function groupPill(steps: Record<string, string> | null, gi: number) {
  if (!steps) return <Typography.Text type="secondary">–</Typography.Text>;
  const v = Y_GROUPS[gi][2].map((_, si) => steps[`${gi}-${si}`] ?? '').filter((s) => s !== 'x');
  const f = v.filter((s) => s === 'Finish').length;
  if (!v.length) return <Tag>ไม่มี</Tag>;
  const color = f === v.length ? 'green' : v.some((s) => s === 'รอเอกสาร' || s === 'ติดตาม') ? 'gold' : f || v.some((s) => s) ? 'blue' : 'default';
  return <Tag color={color} style={{ marginInlineEnd: 0 }}>{f}/{v.length}</Tag>;
}

export function Yearly() {
  const meta = useMeta();
  const [sp] = useSearchParams();
  const [fy, setFy] = useState<number | null>(null);
  const year = fy ?? meta?.defaultFy ?? null;
  const { data, loading, reload } = useLoad<{ fy: number; groups: any[]; rows: any[]; incentive: any[]; rates: Record<string, number> }>(useFirmPath(year ? `/work/yearly?fy=${year}` : null));
  const [edit, setEdit] = useState<string | null>(sp.get('client'));
  const isMgr = useManager();
  const [owner, setOwner] = useState<string | undefined>();
  const [q, setQ] = useState('');
  const canWrite = useCanWrite();
  const { message } = App.useApp();
  const nav = useNavigate();
  const screens = Grid.useBreakpoint();
  const today = meta?.today ?? '';
  const rows = (data?.rows ?? []).filter((r) => (!owner || r.closer_id === owner) && (!q || clientName(r.client).toLowerCase().includes(q.toLowerCase())));
  const shownForms = FORMS.map((f, i) => ({ f, i })).filter(({ f }) => (rows.length ? rows : data?.rows ?? []).some((r: any) => formApplies(r.client.prefix, f.key)));
  const years = useMemo(() => { const y = meta?.defaultFy ?? new Date().getFullYear(); return [y + 1, y, y - 1, y - 2]; }, [meta]);
  const setGroup = async (r: any, g: string | null) => { try { await api.put(`/work/yearly/${r.client.id}/${year}`, { group_id: g }); reload(); } catch (e) { message.error(errMsg(e)); } };
  const editRow = data?.rows.find((r) => r.client.id === edit) ?? null;
  const nameCol = { title: 'บริษัท', key: 'c', fixed: screens.md ? ('left' as const) : undefined, width: 210, render: (_: unknown, r: any) => <Space direction="vertical" size={0}><Typography.Link onClick={(e) => { e.stopPropagation(); nav(`/clients/${r.client.id}`); }}>{clientName(r.client)}</Typography.Link><Typography.Text type="secondary" style={{ fontSize: 11 }}>{firmShort(meta, r.client.firm_id)} · สิ้นงวด {thDate(r.end)}</Typography.Text></Space> };
  const groupOpts = [{ value: '', label: 'ยังไม่เลือก' }, ...(data?.groups ?? []).map((g) => ({ value: g.id, label: g.name }))];
  return (
    <>
      <PageHead
        title={`ปิดงบประจำปี ${year ? year + 543 : ''}`} sub={year ? `งบสิ้นงวดปี ${year + 543} ยื่นภายในปี ${year + 544} · วันที่ยื่นมาจากรอบปิดงบที่ลูกค้าอยู่` : undefined}
        extra={<>
          <Select value={year ?? undefined} onChange={setFy} style={{ width: 130 }} options={years.map((y) => ({ value: y, label: `งบปี ${y + 543}` }))} aria-label="ปีบัญชี" />
          <Select placeholder="ผู้ปิดงบ" allowClear style={{ width: 150 }} value={owner} onChange={setOwner} options={activeUsers(meta).map((u) => ({ value: u.id, label: u.name }))} />
          <Input.Search placeholder="ค้นหาบริษัท" allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 180 }} />
          <Button icon={<SettingOutlined />} onClick={() => nav(`/settings?tab=groups&fy=${year}`)}>ตั้งวันที่รอบปิดงบ</Button>
        </>}
      />
      <Card>
        <Tabs items={[
          { key: 'due', label: 'กำหนดยื่นและผลค่าปรับ', children: (
            <>
              <Typography.Paragraph type="secondary">บริษัท: ประกาศหนังสือพิมพ์ → ประชุมผู้ถือหุ้น → สบช.3 → ภ.ง.ด.51 → ภ.ง.ด.50 → ภ.ธ.40 · หจก. ไม่ต้องประกาศ/ประชุม · บุคคลธรรมดา: ภ.ง.ด.94 → ภ.ง.ด.90 → ภ.ง.ด.91 · ภ.ธ.40 ภ.ง.ด.94 ภ.ง.ด.91 นับเฉพาะรอบที่กรอกวันที่ (ไม่ต้องยื่นปล่อยว่าง)</Typography.Paragraph>
              {!data?.groups.length && !loading && <Typography.Paragraph type="warning">ยังไม่มีรอบปิดงบของปีนี้ กด "ตั้งวันที่รอบปิดงบ" เพื่อสร้าง</Typography.Paragraph>}
              <Table rowKey={(r) => r.client.id} loading={loading} dataSource={rows} size="small" scroll={{ x: 300 + 140 * shownForms.length }} pagination={false} columns={[
                nameCol,
                { title: 'รอบปิดงบ', key: 'g', width: 140, render: (_: unknown, r: any) => <Select size="small" style={{ width: 130 }} value={r.group_id ?? ''} disabled={!canWrite} onChange={(v) => setGroup(r, v || null)} options={groupOpts} status={!r.group_id && r.client.prefix !== 'บุคคล' ? 'warning' : undefined} aria-label="รอบปิดงบ" /> },
                ...shownForms.map(({ f, i }) => ({ title: f.name, key: f.key, width: 140, render: (_: unknown, r: any) => (formApplies(r.client.prefix, f.key) ? <FormCell f={r.forms[i]} today={today} /> : <Typography.Text type="secondary">–</Typography.Text>) })),
              ]} />
            </>
          ) },
          { key: 'progress', label: 'ความคืบหน้าแต่ละขั้น', children: (
            <>
              <Typography.Paragraph type="secondary">ตัวเลขคือ เสร็จ/ทั้งหมด คลิกแถวเพื่อแก้สถานะรายข้อ</Typography.Paragraph>
              <Table rowKey={(r) => r.client.id} loading={loading} dataSource={rows} size="small" scroll={{ x: 1150 }} pagination={false}
                onRow={(r) => ({ onClick: () => setEdit(r.client.id), style: { cursor: 'pointer' } })}
                columns={[
                  nameCol,
                  { title: 'ผู้ปิดงบ', key: 'cl', width: 100, render: (_: unknown, r: any) => userName(meta, r.closer_id) },
                  ...Y_GROUPS.map((g, gi) => ({ title: g[0], key: `g${gi}`, width: 86, align: 'center' as const, render: (_: unknown, r: any) => groupPill(r.steps, gi) })),
                  { title: 'เดือนที่ยื่นครบ', key: 'dm', width: 100, render: (_: unknown, r: any) => (r.doneMonth ? <Tag color="green">{MONTH_SHORT[r.doneMonth - 1]}</Tag> : '–') },
                ]} />
            </>
          ) },
          { key: 'incentive', label: 'Incentive ปิดงบเร็ว', children: (
            <>
              <Typography.Paragraph type="secondary">นับรายที่ยื่นครบทุกแบบแล้ว ตามเดือนที่ยื่นครบ: {Object.entries(data?.rates ?? INCENTIVE).sort((a, b) => Number(a[0]) - Number(b[0])).map(([m, v]) => `${MONTH_SHORT[Number(m) - 1]} ${Number(v).toLocaleString('th-TH')}`).join(' · ') || 'ยังไม่ได้ตั้งอัตรา'} บาทต่อราย {isMgr && <Typography.Link onClick={() => nav('/settings?tab=incentive')}>ตั้งค่า</Typography.Link>}</Typography.Paragraph>
              <Table size="small" rowKey="closer_id" pagination={false} dataSource={activeUsers(meta).map((u) => data?.incentive.find((i) => i.closer_id === u.id) ?? { closer_id: u.id, count: 0, amount: 0 })} columns={[
                { title: 'ผู้ปิดงบ', key: 'n', render: (_: unknown, r: any) => userName(meta, r.closer_id) },
                { title: 'ยื่นครบแล้ว (ราย)', dataIndex: 'count', align: 'right' },
                { title: 'Incentive (บาท)', dataIndex: 'amount', align: 'right', render: (v: number) => v.toLocaleString('th-TH') },
              ]} />
            </>
          ) },
        ]} />
      </Card>
      <Drawer open={!!editRow} onClose={() => setEdit(null)} width={drawerWidth(1000)} title={editRow ? `ปิดงบปี ${(year ?? 0) + 543} · ${clientName(editRow.client)}` : ''}>
        {editRow && year && (
          <Space direction="vertical" style={{ width: '100%' }} size="middle">
            <Row gutter={12}>
              <Col xs={24} sm={12}><Typography.Text type="secondary">รอบปิดงบ</Typography.Text><Select style={{ width: '100%' }} value={editRow.group_id ?? ''} disabled={!canWrite} onChange={(v) => setGroup(editRow, v || null)} options={groupOpts} aria-label="รอบปิดงบ" /></Col>
              <Col xs={24} sm={12}><Typography.Text type="secondary">ผู้ปิดงบ</Typography.Text><Select style={{ width: '100%' }} allowClear value={editRow.closer_id ?? undefined} disabled={!canWrite} aria-label="ผู้ปิดงบ"
                onChange={async (v) => { try { await api.put(`/work/yearly/${editRow.client.id}/${year}`, { closer_id: v ?? null }); reload(); } catch (e) { message.error(errMsg(e)); } }} options={activeUsers(meta).map((u) => ({ value: u.id, label: u.name }))} /></Col>
            </Row>
            <StepsEditor clientId={editRow.client.id} fy={year} steps={editRow.steps} onSaved={() => reload()} />
          </Space>
        )}
      </Drawer>
    </>
  );
}

/* ====================== รอบปิดงบ (ใช้ในหน้าตั้งค่า) ====================== */
export function GroupsPanel({ fy }: { fy: number }) {
  const manager = useManager();
  const canAssign = useCanWrite();
  const canWrite = canAssign && manager;
  const meta = useMeta();
  const { data, loading, reload } = useLoad<{ groups: any[]; members: any[] }>(useFirmPath(`/work/groups?fy=${fy}`));
  const [edit, setEdit] = useState<any | null>(null);
  const { message } = App.useApp();
  const keys = FORMS.map((f) => f.key);
  const save = async (v: any) => {
    const body: any = { name: v.name, fiscal_year: fy };
    for (const k of keys) body[k] = v[k] ? v[k].format('YYYY-MM-DD') : null;
    try {
      if (edit.id) await api.put(`/work/groups/${edit.id}`, body); else await api.post('/work/groups', body);
      setEdit(null); reload();
    } catch (e) { message.error(errMsg(e)); }
  };
  const del = async (g: any) => { try { await api.del(`/work/groups/${g.id}`); reload(); } catch (e) { message.error(errMsg(e)); } };
  const assign = async (m: any, g: string) => { try { await api.put(`/work/yearly/${m.id}/${fy}`, { group_id: g || null }); reload(); } catch (e) { message.error(errMsg(e)); } };
  return (
    <Space direction="vertical" style={{ width: '100%' }} size="large">
      <div>
        <Space style={{ marginBottom: 12 }} wrap>
          <Button icon={<PlusOutlined />} disabled={!canWrite} onClick={() => setEdit({})}>เพิ่มรอบปิดงบ</Button>
          <Typography.Text type="secondary">วันที่ของแต่ละรอบใช้กับลูกค้าทุกรายในรอบนั้น และแสดงในหน้าปิดงบประจำปี ลูกค้าเลือกรอบได้ใน Profile หรือในตารางด้านล่าง</Typography.Text>
        </Space>
        <Table size="small" rowKey="id" loading={loading} dataSource={data?.groups} pagination={false} scroll={{ x: 900 }} locale={{ emptyText: `ยังไม่มีรอบปิดงบของปี ${fy + 543}` }} columns={[
          { title: 'ชื่อรอบ', dataIndex: 'name' },
          ...FORMS.map((f) => ({ title: f.name, dataIndex: f.key, render: (v: string) => (v ? fdate(v) : '–') })),
          { title: 'ลูกค้า', dataIndex: 'clients', align: 'right' as const },
          { title: '', key: 'e', render: (_: unknown, g: any) => canWrite && (
            <Space>
              <Button size="small" icon={<EditOutlined />} aria-label="แก้ไขรอบ" onClick={() => setEdit(g)} />
              <Popconfirm title="ลบรอบนี้? ลูกค้าในรอบจะกลับเป็นยังไม่เลือกรอบ" onConfirm={() => del(g)} okText="ลบ" cancelText="ยกเลิก"><Button size="small" danger icon={<DeleteOutlined />} aria-label="ลบรอบ" /></Popconfirm>
            </Space>
          ) },
        ]} />
      </div>
      <div>
        <Typography.Title level={5}>ลูกค้าในแต่ละรอบ</Typography.Title>
        <Table size="small" rowKey="id" loading={loading} dataSource={data?.members} pagination={{ pageSize: 50, hideOnSinglePage: true }} scroll={{ x: 640 }} columns={[
          { title: 'บริษัท', key: 'n', render: (_: unknown, m: any) => clientName(m) },
          { title: 'บ.บัญชี', key: 'f', render: (_: unknown, m: any) => <Tag>{firmShort(meta, m.firm_id)}</Tag> },
          { title: 'ผู้รับผิดชอบ', key: 'o', render: (_: unknown, m: any) => userName(meta, m.owner_id) },
          { title: 'รอบปิดงบ', key: 'g', render: (_: unknown, m: any) => (
            <Select size="small" style={{ width: 160 }} value={m.group_id ?? ''} disabled={!canAssign} onChange={(v) => assign(m, v)} aria-label={`รอบปิดงบ ${clientName(m)}`}
              options={[{ value: '', label: 'ยังไม่เลือก' }, ...(data?.groups ?? []).map((g) => ({ value: g.id, label: g.name }))]} />
          ) },
        ]} />
      </div>
      <FormModal open={!!edit} title={edit?.id ? 'แก้ไขรอบปิดงบ' : `เพิ่มรอบปิดงบปี ${fy + 543}`} onCancel={() => setEdit(null)} onFinish={save}
        initialValues={edit?.id ? { name: edit.name, ...Object.fromEntries(keys.map((k) => [k, edit[k] ? dayjs(edit[k]) : null])) } : undefined}>
        <Form.Item name="name" label="ชื่อรอบ" rules={[{ required: true, message: 'ตั้งชื่อรอบ' }]}><Input placeholder="เช่น รอบ 1 (ประชุม 20 เม.ย.)" /></Form.Item>
        <Typography.Text strong>บริษัท</Typography.Text>
        <Row gutter={12} style={{ marginTop: 8 }}>{FORMS.filter((f) => !PERSON_FORMS.includes(f.key)).map((f, i) => (
          <Col span={12} key={f.key}><Form.Item name={f.key} label={`${i + 1}. ${f.name}`} extra={f.key === 'pt40' ? 'เว้นว่างถ้ากิจการในรอบนี้ไม่ต้องยื่น' : undefined}><ThDate style={{ width: '100%' }} /></Form.Item></Col>
        ))}</Row>
        <Typography.Text strong>บุคคลธรรมดา</Typography.Text>
        <Row gutter={12} style={{ marginTop: 8 }}>{FORMS.filter((f) => PERSON_FORMS.includes(f.key)).map((f, i) => (
          <Col span={12} key={f.key}><Form.Item name={f.key} label={`${i + 1}. ${f.name}`} extra={f.key === 'pnd94' ? 'ครึ่งปี เฉพาะผู้มีเงินได้ 40(5)–(8) เว้นว่างถ้าไม่ต้องยื่น' : f.key === 'pnd91' ? 'เฉพาะผู้มีเงินเดือนอย่างเดียว เว้นว่างถ้าไม่ต้องยื่น' : undefined}><ThDate style={{ width: '100%' }} /></Form.Item></Col>
        ))}</Row>
      </FormModal>
    </Space>
  );
}
