// เฟส 1: รับ-ส่งเอกสาร (FM-02-01/02/05) · งานประจำเดือน (FM-03-01) · ปิดงบ (FM-07-01) · วันยื่นงบ (FM-08-01)
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  App, Button, Card, Checkbox, Col, DatePicker, Descriptions, Divider, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Progress, Radio, Row, Select, Space, Table, Tabs, Tag, Tooltip, Typography,
} from 'antd';
import { CopyOutlined, DeleteOutlined, EditOutlined, PlusOutlined, PrinterOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from './api';
import { PageHead } from './shell';
import { useCanWrite, useLoad, useManager, useMeta, userName } from './hooks';
import { copyText, errMsg, fdate } from './ui';
import { MissingTable, TONE_COLOR, type ClientRow } from './work';
import {
  baht, CHECKLIST, clientName, DELIVERY_METHODS, FORMS, M_DOCS, M_STATUS, monthlyCalc, monthlyMessage, mTone, periodLabel, TAX_FIELDS, Y_GROUPS, Y_STATUS, type FormInfo,
} from '../shared/accounting';

/* ---------- ชิ้นส่วนแสดงผลร่วม ---------- */
export const MonthlyStatusTag = ({ s }: { s: string }) => <Tag color={TONE_COLOR[mTone(s)]}>{s}</Tag>;
const STEP_COLOR: Record<string, string> = { Finish: 'green', 'On process': 'blue', รอตรวจ: 'gold', รอเอกสาร: 'orange', ติดตาม: 'red', x: 'default' };
export const StepTag = ({ label, v }: { label: string; v: string }) => (
  <Tag color={STEP_COLOR[v]} style={{ opacity: v === 'x' ? 0.45 : 1, textDecoration: v === 'x' ? 'line-through' : undefined }}>{label}{v && v !== 'x' && v !== 'Finish' ? ` · ${v}` : ''}</Tag>
);
const FORM_STATE: Record<FormInfo['state'], { color: string; label: string }> = {
  na: { color: 'default', label: '–' }, filed: { color: 'green', label: 'ยื่นแล้ว' }, late: { color: 'red', label: 'ยื่นเกินกำหนด' },
  planned: { color: 'blue', label: 'นัดไว้' }, planned_late: { color: 'volcano', label: 'นัดเกินกำหนด' }, open: { color: 'gold', label: 'ยังไม่ตั้งวัน' },
};
export function FormCell({ f, today }: { f: FormInfo; today: string }) {
  if (f.state === 'na') return <Typography.Text type="secondary">–</Typography.Text>;
  const st = FORM_STATE[f.state];
  const overdue = f.state === 'open' && f.due && f.due < today;
  return (
    <Tooltip title={<>กำหนด {fdate(f.due)}<br />{st.label}</>}>
      <Space direction="vertical" size={0}>
        <Tag color={overdue ? 'red' : st.color} style={{ marginInlineEnd: 0 }}>{f.date ? fdate(f.date) : 'ยังไม่ตั้ง'}</Tag>
        <Typography.Text type="secondary" style={{ fontSize: 11 }}>กำหนด {fdate(f.due)}</Typography.Text>
      </Space>
    </Tooltip>
  );
}
const useClients = () => useLoad<{ clients: ClientRow[] }>('/work/clients');

/* ====================== รับ-ส่งเอกสาร ====================== */
function printReceipt(r: any, clientLabel: string, firmName: string) {
  const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
  const rows = r.items.map((i: any, n: number) => `<tr><td>${n + 1}</td><td>${esc(i.category ?? '')}</td><td>${esc(i.item)}</td><td>${esc(i.kind ?? '')}</td><td style="text-align:right">${i.qty}</td><td>${esc(i.remark ?? '')}</td></tr>`).join('');
  const w = window.open('', '_blank', 'width=820,height=900');
  if (!w) return;
  w.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${esc(r.doc_no)}</title>
  <style>body{font-family:"IBM Plex Sans Thai",Tahoma,sans-serif;margin:32px;color:#111;font-size:14px}h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #999;padding:6px 8px;text-align:left}th{background:#eef3f1}.top{display:flex;justify-content:space-between;align-items:flex-start}.sig{display:flex;justify-content:space-between;margin-top:56px}.sig div{width:40%;text-align:center;border-top:1px solid #333;padding-top:6px}@media print{body{margin:12mm}}</style></head><body>
  <div class="top"><div><h1>${r.direction === 'out' ? 'ใบส่งเอกสาร' : 'ใบรับเอกสาร'}</h1><div>${esc(firmName)}</div></div><div style="text-align:right">เลขที่ <b>${esc(r.doc_no)}</b><br>วันที่ ${esc(fdate(r.doc_date))}</div></div>
  <p>ลูกค้า: <b>${esc(clientLabel)}</b>${r.period ? ` · ประจำเดือน ${esc(periodLabel(r.period))}` : ''}${r.method ? ` · ${esc(r.method)}` : ''}</p>
  <table><thead><tr><th>#</th><th>หมวด</th><th>รายการ</th><th>ชนิด</th><th>จำนวน</th><th>หมายเหตุ</th></tr></thead><tbody>${rows}</tbody></table>
  ${r.note ? `<p>หมายเหตุ: ${esc(r.note)}</p>` : ''}
  <div class="sig"><div>ผู้ส่งเอกสาร</div><div>ผู้รับเอกสาร</div></div>
  <script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
}

export function ReceiptTable({ rows, hideClient, clients, loading }: { rows: any[]; hideClient?: boolean; clients?: ClientRow[]; loading?: boolean }) {
  const meta = useMeta();
  const name = (id: string) => { const c = clients?.find((x) => x.id === id); return c ? clientName(c) : ''; };
  return (
    <Table
      size="small" rowKey="id" dataSource={rows} loading={loading} pagination={{ pageSize: 50, hideOnSinglePage: true }} scroll={{ x: 720 }} locale={{ emptyText: 'ยังไม่มีรายการรับ-ส่งเอกสาร' }}
      expandable={{ expandedRowRender: (r) => (
        <Table size="small" rowKey={(_, i) => String(i)} pagination={false} dataSource={r.items} columns={[
          { title: 'หมวด', dataIndex: 'category' }, { title: 'รายการ', dataIndex: 'item' }, { title: 'ชนิด', dataIndex: 'kind' }, { title: 'จำนวน', dataIndex: 'qty', align: 'right' },
          { title: 'หมายเหตุ', dataIndex: 'remark', render: (v: string) => v && <Typography.Text type="warning">{v}</Typography.Text> },
        ]} />
      ) }}
      columns={[
        { title: 'เลขที่', dataIndex: 'doc_no', render: (v: string, r: any) => <Space size={4}><Tag color={r.direction === 'out' ? 'purple' : 'cyan'}>{r.direction === 'out' ? 'ส่ง' : 'รับ'}</Tag>{v}</Space> },
        { title: 'วันที่', dataIndex: 'doc_date', render: fdate },
        ...(hideClient ? [] : [{ title: 'บริษัท', key: 'c', render: (_: unknown, r: any) => name(r.client_id) }]),
        { title: 'งวด', dataIndex: 'period', render: (v: string) => (v ? periodLabel(v) : '–') },
        { title: 'รายการ', key: 'n', render: (_: unknown, r: any) => <>{r.items.length} รายการ{r.items.some((i: any) => i.remark) && <Tag color="orange" style={{ marginInlineStart: 6 }}>มีหมายเหตุ</Tag>}</> },
        { title: 'ผู้รับ', key: 'rv', responsive: ['md'], render: (_: unknown, r: any) => userName(meta, r.receiver_id) },
        { title: '', key: 'p', width: 48, render: (_: unknown, r: any) => <Button size="small" type="text" icon={<PrinterOutlined />} aria-label="พิมพ์" onClick={() => printReceipt(r, name(r.client_id) || '', meta?.firms.find((f) => f.id === r.firm_id)?.name ?? '')} /> },
      ]}
    />
  );
}

interface ItemState { on: boolean; kind: string; qty: number; remark: string }
function ReceiptModal({ open, onClose, clients, clientId, onDone }: { open: boolean; onClose: () => void; clients: ClientRow[]; clientId?: string; onDone: (no: string) => void }) {
  const meta = useMeta();
  const [form] = Form.useForm();
  const [items, setItems] = useState<Record<string, ItemState>>({});
  const [extra, setExtra] = useState<{ item: string; kind: string; qty: number; remark: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const { message } = App.useApp();
  useEffect(() => { if (open) { setItems({}); setExtra([]); form.resetFields(); if (clientId) form.setFieldValue('client_id', clientId); } }, [open, clientId, form]);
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
  return (
    <Modal open={open} onCancel={onClose} title="บันทึกรับ-ส่งเอกสาร" width={900} okText="บันทึกและออกเลขที่" cancelText="ยกเลิก" onOk={() => form.submit()} confirmLoading={saving} destroyOnClose>
      <Form form={form} layout="vertical" onFinish={submit} initialValues={{ direction: 'in', doc_date: dayjs(meta?.today), period: dayjs((meta?.defaultPeriod ?? dayjs().format('YYYY-MM')) + '-01'), method: 'ลูกค้านำมาส่ง' }}>
        <Row gutter={12}>
          <Col xs={24} md={10}><Form.Item name="client_id" label="บริษัท" rules={[{ required: true, message: 'เลือกบริษัท' }]}><Select showSearch optionFilterProp="label" options={clients.filter((c) => c.active).map((c) => ({ value: c.id, label: clientName(c) }))} /></Form.Item></Col>
          <Col xs={12} md={4}><Form.Item name="direction" label="ประเภท"><Radio.Group optionType="button" options={[{ value: 'in', label: 'รับ' }, { value: 'out', label: 'ส่งคืน' }]} /></Form.Item></Col>
          <Col xs={12} md={5}><Form.Item name="doc_date" label="วันที่" rules={[{ required: true }]}><DatePicker format="D MMM BBBB" style={{ width: '100%' }} allowClear={false} /></Form.Item></Col>
          <Col xs={12} md={5}><Form.Item name="period" label="ประจำเดือน"><DatePicker picker="month" format="MMM BBBB" style={{ width: '100%' }} /></Form.Item></Col>
          <Col xs={12} md={8}><Form.Item name="method" label="วิธีรับ"><Select options={DELIVERY_METHODS.map((m) => ({ value: m, label: m }))} /></Form.Item></Col>
          <Col xs={24} md={16}><Form.Item name="note" label="หมายเหตุใบรับ"><Input /></Form.Item></Col>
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
                  <Col xs={8} md={4}><Select size="small" value={s?.kind ?? 'ต้นฉบับ'} onChange={(v) => set(k, { kind: v, on: true })} style={{ width: '100%' }} options={[{ value: 'ต้นฉบับ' }, { value: 'สำเนา' }]} /></Col>
                  <Col xs={6} md={3}><InputNumber size="small" min={1} value={s?.qty ?? 1} onChange={(v) => set(k, { qty: v ?? 1, on: true })} style={{ width: '100%' }} aria-label="จำนวน" /></Col>
                  <Col xs={10} md={8}><Input size="small" placeholder="หมายเหตุ" value={s?.remark ?? ''} onChange={(e) => set(k, { remark: e.target.value, on: true })} /></Col>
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
    </Modal>
  );
}

export function Intake() {
  const [sp, setSp] = useSearchParams();
  const clients = useClients();
  const receipts = useLoad<{ receipts: any[] }>('/work/receipts');
  const missing = useLoad<{ missing: any[] }>('/work/missing');
  const [open, setOpen] = useState(sp.get('new') === '1');
  const [q, setQ] = useState('');
  const canWrite = useCanWrite();
  const { message } = App.useApp();
  const presetClient = sp.get('client') || undefined;
  const cl = clients.data?.clients ?? [];
  const filterRows = <T extends { client_id: string }>(rows: T[]) => rows.filter((r) => {
    if (presetClient && r.client_id !== presetClient) return false;
    if (!q) return true;
    const c = cl.find((x) => x.id === r.client_id);
    return !!c && clientName(c).toLowerCase().includes(q.toLowerCase());
  });
  const tab = sp.get('tab') === 'missing' ? 'missing' : 'receipts';
  return (
    <>
      <PageHead
        title="รับ-ส่งเอกสาร" sub="ทะเบียนคุมรับเอกสาร · Checklist · เอกสารที่ยังไม่ได้รับ"
        extra={<>
          {presetClient && <Tag closable onClose={() => setSp({})}>{clientName(cl.find((c) => c.id === presetClient) ?? { prefix: '', name: '' })}</Tag>}
          <Input.Search placeholder="ค้นหาบริษัท" allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} />
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)} disabled={!canWrite}>รับเอกสาร</Button>
        </>}
      />
      <Card>
        <Tabs activeKey={tab} onChange={(k) => setSp(k === 'missing' ? { tab: 'missing' } : {})} items={[
          { key: 'receipts', label: 'ทะเบียนรับ-ส่ง', children: <ReceiptTable rows={filterRows(receipts.data?.receipts ?? [])} clients={cl} loading={receipts.loading} /> },
          { key: 'missing', label: `เอกสารที่ยังไม่ได้รับ (${(missing.data?.missing ?? []).filter((m) => !m.done).length})`, children: <MissingTable rows={filterRows(missing.data?.missing ?? [])} onChange={missing.reload} clients={cl} clientId={presetClient} /> },
        ]} />
      </Card>
      <ReceiptModal open={open} onClose={() => setOpen(false)} clients={cl} clientId={presetClient} onDone={(no) => { setOpen(false); message.success(`บันทึกแล้ว เลขที่ ${no}`); receipts.reload(); }} />
    </>
  );
}

/* ====================== งานประจำเดือนภาษี ====================== */
function MonthlyDrawer({ row, period, onClose, onSaved }: { row: any | null; period: string; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const { message } = App.useApp();
  const canWrite = useCanWrite();
  const vals = Form.useWatch([], form);
  useEffect(() => {
    if (row) form.setFieldsValue({ ...Object.fromEntries(TAX_FIELDS.map((f) => [f.key, row.m[f.key] / 100])), pay_by: row.m.pay_by ?? row.client.pay_by, note: row.m.note });
  }, [row, form]);
  if (!row) return null;
  const cur = { ...row.m, ...Object.fromEntries(TAX_FIELDS.map((f) => [f.key, Math.round(((vals?.[f.key] as number) ?? row.m[f.key] / 100) * 100)])), pay_by: vals?.pay_by ?? row.m.pay_by };
  const calc = monthlyCalc(cur, row.client);
  const msg = monthlyMessage(row.client, cur, period);
  const save = async () => {
    const v = form.getFieldsValue();
    setSaving(true);
    try {
      await api.put(`/work/monthly/${row.client.id}/${period}`, { ...Object.fromEntries(TAX_FIELDS.map((f) => [f.key, Math.round((v[f.key] ?? 0) * 100)])), pay_by: v.pay_by, note: v.note ?? null });
      message.success('บันทึกแล้ว'); onSaved();
    } catch (e) { message.error(errMsg(e)); } finally { setSaving(false); }
  };
  const group = (g: string, title: string) => (
    <>
      <Divider orientation="left" plain style={{ margin: '8px 0' }}>{title}</Divider>
      <Row gutter={12}>
        {TAX_FIELDS.filter((f) => f.group === g).map((f) => (
          <Col span={12} key={f.key}><Form.Item name={f.key} label={f.label} style={{ marginBottom: 8 }}><InputNumber min={0} step={0.01} precision={2} style={{ width: '100%' }} disabled={!canWrite} formatter={(v) => `${v ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')} parser={(v) => Number((v ?? '').replace(/,/g, '')) as unknown as 0} /></Form.Item></Col>
        ))}
      </Row>
    </>
  );
  return (
    <Drawer open={!!row} onClose={onClose} width={520} title={`${clientName(row.client)} · ${periodLabel(period)}`} extra={<Button type="primary" onClick={save} loading={saving} disabled={!canWrite}>บันทึก</Button>}>
      <Form form={form} layout="vertical">
        {group('wht', 'ภาษีหัก ณ ที่จ่าย')}
        {group('vat', 'ภาษีมูลค่าเพิ่ม')}
        <Typography.Text type="secondary">ภ.พ.30 = ภาษีขาย − ภาษีซื้อ − เครดิตยกมา = {calc.vatRaw < 0 ? `เครดิตยกไป ${baht(-calc.vatRaw)}` : baht(calc.vat)}</Typography.Text>
        {group('other', 'ภาษีอื่น')}
        {group('emp', 'เงินนำส่งแทนนายจ้าง')}
        <Row gutter={12}>
          <Col span={12}><Form.Item name="pay_by" label="ผู้ชำระภาษี"><Select disabled={!canWrite} options={[{ value: 'self', label: 'ลูกค้าชำระเอง' }, { value: 'office', label: 'สนง.ชำระให้' }]} /></Form.Item></Col>
          <Col span={12}><Form.Item name="note" label="หมายเหตุ"><Input disabled={!canWrite} /></Form.Item></Col>
        </Row>
      </Form>
      <Descriptions size="small" column={1} bordered style={{ marginBottom: 12 }}>
        <Descriptions.Item label="รวมภาษีและเงินนำส่ง">{baht(calc.tax)} บาท</Descriptions.Item>
        <Descriptions.Item label="ค่าทำบัญชีสุทธิ">{baht(calc.feeNet)} บาท{calc.cut ? ` (หัก 3% ${baht(calc.cut)})` : ''}</Descriptions.Item>
        <Descriptions.Item label="ยอดโอนให้สำนักงาน"><Typography.Text strong>{baht(calc.transfer)} บาท</Typography.Text></Descriptions.Item>
      </Descriptions>
      <Typography.Text strong>ข้อความแจ้งลูกค้า (คัดลอกไปวางใน LINE)</Typography.Text>
      <Input.TextArea value={msg} readOnly autoSize={{ minRows: 8 }} style={{ marginTop: 6, fontSize: 13 }} />
      <Button icon={<CopyOutlined />} style={{ marginTop: 8 }} onClick={() => copyText(msg)}>คัดลอกข้อความ</Button>
    </Drawer>
  );
}

export function Monthly() {
  const meta = useMeta();
  const [period, setPeriod] = useState<string | null>(null);
  const p = period ?? meta?.defaultPeriod ?? null;
  const { data, loading, reload, setData } = useLoad<{ period: string; rows: any[] }>(p ? `/work/monthly?period=${p}` : null);
  const [owner, setOwner] = useState<string | undefined>();
  const [tone, setTone] = useState<string>('all');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<any | null>(null);
  const canWrite = useCanWrite();
  const { message } = App.useApp();
  const nav = useNavigate();
  const rows = (data?.rows ?? []).filter((r) => (!owner || r.client.owner_id === owner) && (tone === 'all' || mTone(r.m.status) === tone) && (!q || clientName(r.client).toLowerCase().includes(q.toLowerCase())));
  const patch = async (r: any, body: Record<string, unknown>) => {
    try {
      const res = await api.put(`/work/monthly/${r.client.id}/${p}`, body);
      setData((d) => d && { ...d, rows: d.rows.map((x) => (x.client.id === r.client.id ? { ...x, m: res.m, calc: res.calc } : x)) });
    } catch (e) { message.error(errMsg(e)); }
  };
  const all = data?.rows ?? [];
  const count = (t: string) => all.filter((r) => mTone(r.m.status) === t).length;
  const totals = rows.reduce((a, r) => ({ tax: a.tax + r.calc.tax, fee: a.fee + r.calc.feeNet, tr: a.tr + r.calc.transfer }), { tax: 0, fee: 0, tr: 0 });
  return (
    <>
      <PageHead
        title="งานประจำเดือนภาษี" sub={p ? `งวด ${periodLabel(p)} · ยื่นแบบภายในวันที่ 7 (กระดาษ) / 15 (ออนไลน์) ของเดือนถัดไป` : undefined}
        extra={<>
          <DatePicker picker="month" format="MMMM BBBB" allowClear={false} value={p ? dayjs(p + '-01') : null} onChange={(d) => d && setPeriod(d.format('YYYY-MM'))} />
          <Select placeholder="ผู้รับผิดชอบ" allowClear style={{ width: 150 }} value={owner} onChange={setOwner} options={meta?.users.map((u) => ({ value: u.id, label: u.name }))} />
          <Input.Search placeholder="ค้นหาบริษัท" allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 180 }} />
        </>}
      />
      <Space wrap style={{ marginBottom: 12 }}>
        <Radio.Group value={tone} onChange={(e) => setTone(e.target.value)} optionType="button" buttonStyle="solid" options={[
          { value: 'all', label: `ทั้งหมด ${all.length}` },
          { value: 'customer', label: `รอลูกค้า ${count('customer')}` },
          { value: 'office', label: `รอสำนักงาน ${count('office')}` },
          { value: 'good', label: `เสร็จ ${count('good')}` },
          { value: 'idle', label: `ไม่มีรายการ ${count('idle')}` },
        ]} />
      </Space>
      <Card styles={{ body: { padding: 0 } }}>
        <Table
          rowKey={(r) => r.client.id} loading={loading} dataSource={rows} size="small" scroll={{ x: 1080 }} pagination={false}
          summary={() => rows.length ? (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={4}><Typography.Text strong>รวม {rows.length} ราย</Typography.Text></Table.Summary.Cell>
              <Table.Summary.Cell index={4} align="right"><Typography.Text strong>{baht(totals.tax)}</Typography.Text></Table.Summary.Cell>
              <Table.Summary.Cell index={5} align="right"><Typography.Text strong>{baht(totals.tr)}</Typography.Text></Table.Summary.Cell>
              <Table.Summary.Cell index={6} colSpan={2} />
            </Table.Summary.Row>
          ) : null}
          columns={[
            { title: 'บริษัท', key: 'c', fixed: 'left', width: 220, render: (_: unknown, r: any) => <Typography.Link onClick={() => nav(`/clients/${r.client.id}`)}>{clientName(r.client)}</Typography.Link> },
            { title: 'ผู้รับผิดชอบ', key: 'o', width: 110, render: (_: unknown, r: any) => userName(meta, r.client.owner_id) },
            { title: 'เอกสาร', key: 'd', width: 140, render: (_: unknown, r: any) => <Select size="small" value={r.m.docs} disabled={!canWrite} style={{ width: 130 }} onChange={(v) => patch(r, { docs: v })} options={M_DOCS.map((s) => ({ value: s, label: s }))} /> },
            { title: 'สถานะ', key: 's', width: 220, render: (_: unknown, r: any) => (
              <Select size="small" value={r.m.status} disabled={!canWrite} style={{ width: 210 }} onChange={(v) => patch(r, { status: v })}
                options={M_STATUS.map((s) => ({ value: s, label: <Tag color={TONE_COLOR[mTone(s)]} style={{ marginInlineEnd: 0 }}>{s}</Tag> }))} />
            ) },
            { title: 'ยอดภาษี', key: 't', align: 'right', width: 110, render: (_: unknown, r: any) => <Tooltip title={`หัก ณ ที่จ่าย ${baht(r.calc.wht)} · ภ.พ.30 ${baht(r.calc.vat)} · อื่น ${baht(r.calc.other + r.calc.emp)}`}>{baht(r.calc.tax)}</Tooltip> },
            { title: 'ยอดโอน', key: 'tr', align: 'right', width: 110, render: (_: unknown, r: any) => <span>{baht(r.calc.transfer)}<br /><Typography.Text type="secondary" style={{ fontSize: 11 }}>{r.calc.payBy === 'office' ? 'สนง.ชำระ' : 'ลูกค้าชำระเอง'}</Typography.Text></span> },
            { title: 'รับค่าทำบัญชี', key: 'f', align: 'center', width: 100, render: (_: unknown, r: any) => <Checkbox checked={!!r.m.fee_paid} disabled={!canWrite} onChange={(e) => patch(r, { fee_paid: e.target.checked })} aria-label="รับค่าทำบัญชีแล้ว" /> },
            { title: '', key: 'e', width: 90, render: (_: unknown, r: any) => <Button size="small" icon={<EditOutlined />} onClick={() => setEdit(r)}>ยอด</Button> },
          ]}
        />
      </Card>
      <MonthlyDrawer row={edit} period={p ?? ''} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />
    </>
  );
}

/* ====================== ปิดงบประจำปี + วันยื่นงบ ====================== */
function GroupsPanel({ fy, groups, onChange }: { fy: number; groups: any[]; onChange: () => void }) {
  const manager = useManager();
  const canWrite = useCanWrite() && manager;
  const [edit, setEdit] = useState<any | null>(null);
  const [form] = Form.useForm();
  const { message } = App.useApp();
  const keys = FORMS.map((f) => f.key);
  const save = async (v: any) => {
    const body: any = { name: v.name, fiscal_year: fy };
    for (const k of keys) body[k] = v[k] ? v[k].format('YYYY-MM-DD') : null;
    try {
      if (edit.id) await api.put(`/work/groups/${edit.id}`, body); else await api.post('/work/groups', body);
      setEdit(null); onChange();
    } catch (e) { message.error(errMsg(e)); }
  };
  const del = async (g: any) => { try { await api.del(`/work/groups/${g.id}`); onChange(); } catch (e) { message.error(errMsg(e)); } };
  return (
    <>
      <Space style={{ marginBottom: 12 }}>
        <Button icon={<PlusOutlined />} disabled={!canWrite} onClick={() => { setEdit({}); form.resetFields(); }}>เพิ่มรอบ</Button>
        <Typography.Text type="secondary">กำหนดวันประชุมและวันยื่นแต่ละแบบของแต่ละรอบ แล้วเลือกรอบให้ลูกค้าในตารางปิดงบ</Typography.Text>
      </Space>
      <Table size="small" rowKey="id" dataSource={groups} pagination={false} scroll={{ x: 760 }} locale={{ emptyText: 'ยังไม่มีรอบปิดงบของปีนี้' }} columns={[
        { title: 'รอบ', dataIndex: 'name' },
        ...FORMS.map((f) => ({ title: f.name, dataIndex: f.key, render: (v: string) => (v ? fdate(v) : '–') })),
        { title: '', key: 'e', render: (_: unknown, g: any) => canWrite && (
          <Space>
            <Button size="small" icon={<EditOutlined />} onClick={() => { setEdit(g); form.setFieldsValue({ name: g.name, ...Object.fromEntries(keys.map((k) => [k, g[k] ? dayjs(g[k]) : null])) }); }} />
            <Popconfirm title="ลบรอบนี้? ลูกค้าในรอบจะไม่มีรอบ" onConfirm={() => del(g)} okText="ลบ" cancelText="ยกเลิก"><Button size="small" danger icon={<DeleteOutlined />} /></Popconfirm>
          </Space>
        ) },
      ]} />
      <Modal open={!!edit} title={edit?.id ? 'แก้ไขรอบปิดงบ' : `เพิ่มรอบปิดงบปี ${fy + 543}`} onCancel={() => setEdit(null)} onOk={() => form.submit()} okText="บันทึก" cancelText="ยกเลิก" destroyOnClose>
        <Form form={form} layout="vertical" onFinish={save}>
          <Form.Item name="name" label="ชื่อรอบ" rules={[{ required: true }]}><Input placeholder="เช่น รอบ 1 (ประชุม 20 เม.ย.)" /></Form.Item>
          <Row gutter={12}>{FORMS.map((f) => <Col span={12} key={f.key}><Form.Item name={f.key} label={f.name}><DatePicker format="D MMM BBBB" style={{ width: '100%' }} /></Form.Item></Col>)}</Row>
        </Form>
      </Modal>
    </>
  );
}

function StepsDrawer({ row, fy, groups, onClose, onSaved }: { row: any | null; fy: number; groups: any[]; onClose: () => void; onSaved: (r: any) => void }) {
  const meta = useMeta();
  const canWrite = useCanWrite();
  const { message } = App.useApp();
  const [steps, setSteps] = useState<Record<string, string>>({});
  useEffect(() => { setSteps(row?.steps ?? {}); }, [row]);
  if (!row) return null;
  const put = async (body: any) => {
    try { const r = await api.put(`/work/yearly/${row.client.id}/${fy}`, body); setSteps(r.steps); onSaved({ ...row, ...body, steps: r.steps, progress: r.progress, started: true }); }
    catch (e) { message.error(errMsg(e)); }
  };
  return (
    <Drawer open={!!row} onClose={onClose} width={640} title={`ปิดงบปี ${fy + 543} · ${clientName(row.client)}`}>
      <Row gutter={12} style={{ marginBottom: 12 }}>
        <Col span={12}><Typography.Text type="secondary">รอบปิดงบ</Typography.Text><Select style={{ width: '100%' }} allowClear placeholder="เลือกรอบ" value={row.group_id ?? undefined} disabled={!canWrite} onChange={(v) => put({ group_id: v ?? null })} options={groups.map((g) => ({ value: g.id, label: g.name }))} /></Col>
        <Col span={12}><Typography.Text type="secondary">ผู้ปิดงบ</Typography.Text><Select style={{ width: '100%' }} allowClear value={row.closer_id ?? undefined} disabled={!canWrite} onChange={(v) => put({ closer_id: v ?? null })} options={meta?.users.map((u) => ({ value: u.id, label: u.name }))} /></Col>
      </Row>
      {Y_GROUPS.map((g, gi) => (
        <div key={gi} style={{ marginBottom: 12 }}>
          <Typography.Text strong>{gi + 1}. {g[1]}</Typography.Text>
          {g[2].map((s, si) => {
            const k = `${gi}-${si}`, v = steps[k] ?? '';
            return (
              <Row key={k} align="middle" style={{ padding: '3px 0', borderBottom: '1px solid #f0f0f0' }}>
                <Col flex="auto" style={{ opacity: v === 'x' ? 0.45 : 1 }}>{s}</Col>
                <Col flex="150px"><Select size="small" style={{ width: 150 }} value={v} disabled={!canWrite} onChange={(nv) => put({ steps: { [k]: nv } })}
                  options={Y_STATUS.map((x) => ({ value: x, label: x ? <Tag color={STEP_COLOR[x]} style={{ marginInlineEnd: 0 }}>{x === 'x' ? 'ไม่ต้องทำ' : x}</Tag> : '–' }))} /></Col>
              </Row>
            );
          })}
        </div>
      ))}
      <Typography.Text type="secondary">หมายเหตุ</Typography.Text>
      <Input.TextArea defaultValue={row.note ?? ''} autoSize={{ minRows: 2 }} disabled={!canWrite} onBlur={(e) => e.target.value !== (row.note ?? '') && put({ note: e.target.value })} />
    </Drawer>
  );
}

export function Yearly() {
  const meta = useMeta();
  const [sp] = useSearchParams();
  const [fy, setFy] = useState<number | null>(null);
  const year = fy ?? meta?.defaultFy ?? null;
  const { data, loading, reload, setData } = useLoad<{ fy: number; groups: any[]; rows: any[] }>(year ? `/work/yearly?fy=${year}` : null);
  const [edit, setEdit] = useState<any | null>(null);
  const [owner, setOwner] = useState<string | undefined>();
  const [q, setQ] = useState('');
  const nav = useNavigate();
  const today = meta?.today ?? '';
  useEffect(() => {
    const c = sp.get('client');
    if (c && data && !edit) { const r = data.rows.find((x) => x.client.id === c); if (r) setEdit(r); }
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = (data?.rows ?? []).filter((r) => (!owner || r.closer_id === owner) && (!q || clientName(r.client).toLowerCase().includes(q.toLowerCase())));
  const gName = (id: string | null) => data?.groups.find((g) => g.id === id)?.name;
  const years = useMemo(() => { const y = meta?.defaultFy ?? new Date().getFullYear(); return [y + 1, y, y - 1, y - 2]; }, [meta]);
  const nameCol = { title: 'บริษัท', key: 'c', fixed: 'left' as const, width: 220, render: (_: unknown, r: any) => <Space direction="vertical" size={0}><Typography.Link onClick={(e) => { e.stopPropagation(); nav(`/clients/${r.client.id}`); }}>{clientName(r.client)}</Typography.Link><Typography.Text type="secondary" style={{ fontSize: 11 }}>สิ้นงวด {fdate(r.end)}</Typography.Text></Space> };
  return (
    <>
      <PageHead
        title="ปิดงบประจำปี" sub="แผนควบคุมปิดงบ · ตารางคุมวันยื่นงบ"
        extra={<>
          <Select value={year ?? undefined} onChange={setFy} style={{ width: 130 }} options={years.map((y) => ({ value: y, label: `งบปี ${y + 543}` }))} />
          <Select placeholder="ผู้ปิดงบ" allowClear style={{ width: 150 }} value={owner} onChange={setOwner} options={meta?.users.map((u) => ({ value: u.id, label: u.name }))} />
          <Input.Search placeholder="ค้นหาบริษัท" allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 180 }} />
        </>}
      />
      <Card>
        <Tabs items={[
          { key: 'progress', label: 'ความคืบหน้า', children: (
            <Table rowKey={(r) => r.client.id} loading={loading} dataSource={rows} size="small" scroll={{ x: 900 }} pagination={false}
              onRow={(r) => ({ onClick: () => setEdit(r), style: { cursor: 'pointer' } })}
              columns={[
                nameCol,
                { title: 'ผู้ปิดงบ', key: 'cl', width: 110, render: (_: unknown, r: any) => userName(meta, r.closer_id) },
                { title: 'รอบ', key: 'g', width: 120, render: (_: unknown, r: any) => (r.group_id ? <Tag color="blue">{gName(r.group_id)}</Tag> : <Typography.Text type="secondary">–</Typography.Text>) },
                { title: 'ความคืบหน้า', key: 'p', width: 200, sorter: (a: any, b: any) => a.progress.pct - b.progress.pct, render: (_: unknown, r: any) => (r.started ? <Progress percent={r.progress.pct} size="small" format={() => `${r.progress.done}/${r.progress.total}`} /> : <Typography.Text type="secondary">ยังไม่เริ่ม</Typography.Text>) },
                { title: 'ขั้นที่ค้าง', key: 'st', render: (_: unknown, r: any) => {
                  if (!r.steps) return null;
                  const pend = Y_GROUPS.flatMap((g, gi) => g[2].map((s, si) => ({ s, v: r.steps[`${gi}-${si}`] ?? '' }))).filter((x) => x.v && x.v !== 'Finish' && x.v !== 'x');
                  return <Space size={[4, 4]} wrap>{pend.slice(0, 4).map((x, i) => <StepTag key={i} label={x.s} v={x.v} />)}{pend.length > 4 && <Tag>+{pend.length - 4}</Tag>}</Space>;
                } },
              ]} />
          ) },
          { key: 'forms', label: 'วันยื่นงบ', children: (
            <Table rowKey={(r) => r.client.id} loading={loading} dataSource={rows} size="small" scroll={{ x: 1100 }} pagination={false}
              columns={[nameCol, ...FORMS.map((f, i) => ({ title: f.name, key: f.key, width: 120, render: (_: unknown, r: any) => <FormCell f={r.forms[i]} today={today} /> }))]} />
          ) },
          { key: 'groups', label: `รอบปิดงบ (${data?.groups.length ?? 0})`, children: year ? <GroupsPanel fy={year} groups={data?.groups ?? []} onChange={reload} /> : null },
        ]} />
      </Card>
      <StepsDrawer
        row={edit} fy={year ?? 0} groups={data?.groups ?? []} onClose={() => setEdit(null)}
        onSaved={(r) => { setEdit(r); if (r.group_id !== edit?.group_id) reload(); else setData((d) => d && { ...d, rows: d.rows.map((x) => (x.client.id === r.client.id ? r : x)) }); }}
      />
    </>
  );
}
