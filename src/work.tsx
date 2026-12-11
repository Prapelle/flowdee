// เฟส 1: ภาพรวม แจ้งเตือน บริษัทลูกค้า Profile และตั้งค่า
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Alert, App, AutoComplete, Badge, Grid, Button, Popconfirm, Card, Checkbox, Col, DatePicker, Descriptions, Empty, Form, Input, InputNumber, List, Modal, Popover, Progress, Row, Segmented, Select, Space,
  Statistic, Switch, Table, Tabs, Tag, Timeline, Typography, Upload,
} from 'antd';
import { BellOutlined, CalendarOutlined, CheckOutlined, CopyOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, ImportOutlined, PaperClipOutlined, PlusOutlined, SendOutlined, UploadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, downloadFile } from './api';
import { useAuth } from './auth';
import { PageHead } from './shell';
import { activeUsers, firmShort, reloadMeta, useCanWrite, useFirm, useFirmPath, useLoad, useManager, useMeta, useModule, userName } from './hooks';
import { copyText, errMsg, fbytes, fdate, fdatetime, FormModal, ThDate } from './ui';
import { downloadCsv, readTable } from './xlsx';
import { PushNudge } from './push';
const ClientDocreqCard = lazy(() => import('./docreq').then((m) => ({ default: m.ClientDocreqCard })));
const DocreqSettings = lazy(() => import('./docreq').then((m) => ({ default: m.DocreqSettings })));
const ClientFinance = lazy(() => import('./sales').then((m) => ({ default: m.ClientFinance })));
import {
  baht, CLIENT_PREFIXES, clientName, FILE_CATS, FORMS, formApplies, missingMessage, mTone, periodLabel, RESETS, thDate,
  MONTH_SHORT,
} from '../shared/accounting';
import { FormCell, GroupsPanel, MonthlyDrawer, MonthlyStatusTag, ReceiptModal, ReceiptTable, StepsEditor } from './work2';

// สีตาม mockup: รอลูกค้า = เหลือง, รอสำนักงาน = ฟ้า
export const TONE_COLOR = { good: 'green', office: 'blue', customer: 'gold', idle: 'default' } as const;
const toSatang = (v: number | null | undefined) => Math.round((v ?? 0) * 100);
const fromSatang = (v: number) => v / 100;

/* ====================== ตัวเลือก บ.บัญชี (แถบด้านบน) ====================== */
export function FirmPicker() {
  const meta = useMeta();
  const [firm, setFirm] = useFirm();
  const screens = Grid.useBreakpoint();
  if (!meta || meta.firms.length < 2) return null;
  return (
    <Select size="small" value={firm} onChange={setFirm} style={{ width: screens.sm ? 160 : 96 }} popupMatchSelectWidth={false} aria-label="บ.บัญชี"
      options={[{ value: '', label: 'ทุก บ.บัญชี' }, ...meta.firms.map((f) => ({ value: f.id, label: f.short_name || f.name }))]} />
  );
}

/* ====================== แจ้งเตือน ====================== */
export interface Notice { key: string; kind: 'todo' | 'review' | 'overdue'; type: string; title: string; detail: string; date: string | null; client_id: string | null; owner_id: string | null; href: string; mine: boolean; read: boolean }
export const KIND: Record<Notice['kind'], { label: string; color: string; badge: 'processing' | 'warning' | 'error' }> = {
  todo: { label: 'ต้องทำ', color: 'blue', badge: 'processing' },
  review: { label: 'ต้องตรวจ', color: 'gold', badge: 'warning' },
  overdue: { label: 'งานค้าง', color: 'red', badge: 'error' },
};

function NoticeItem({ n, onOpen }: { n: Notice; onOpen: (n: Notice) => void }) {
  const meta = useMeta();
  return (
    <List.Item onClick={() => onOpen(n)} style={{ cursor: 'pointer', background: n.read ? undefined : '#f0f7f4', paddingInline: 8 }}>
      <List.Item.Meta
        title={<Space size={6} wrap><Tag color={KIND[n.kind].color} style={{ marginInlineEnd: 0 }}>{KIND[n.kind].label}</Tag><span style={{ fontWeight: n.read ? 400 : 600 }}>{n.title}</span></Space>}
        description={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{n.detail}{n.date ? ` · ${thDate(n.date)}` : ''}{n.owner_id ? ` · ${userName(meta, n.owner_id)}` : ''}</Typography.Text>}
      />
    </List.Item>
  );
}
function useOpenNotice(after?: () => void) {
  const nav = useNavigate();
  return (n: Notice) => {
    if (!n.read) api.post('/work/notifications/read', { keys: [n.key] }).then(after).catch(() => {});
    nav(n.href);
  };
}

export function Bell() {
  const path = useFirmPath('/work/notifications')!;
  const [data, setData] = useState<{ items: Notice[]; unread: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<string>('all');
  const [onlyMine, setOnlyMine] = useState(false);
  const load = () => api.get(path).then(setData).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = (data?.items ?? []).filter((n) => !onlyMine || n.mine);
  const items = all.filter((n) => kind === 'all' || n.kind === kind);
  const markAll = async () => { await api.post('/work/notifications/read', { keys: items.map((n) => n.key) }); load(); };
  const openNotice = useOpenNotice(load);
  const content = (
    <div style={{ width: 380, maxWidth: '86vw' }}>
      <Segmented size="small" block value={kind} onChange={(v) => setKind(String(v))} style={{ marginBottom: 8 }}
        options={[{ value: 'all', label: `ทั้งหมด ${all.length}` }, ...(['overdue', 'review', 'todo'] as const).map((k) => ({ value: k, label: `${KIND[k].label} ${all.filter((n) => n.kind === k).length}` }))]} />
      <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 4 }}>
        <Checkbox checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)}>เฉพาะงานของฉัน</Checkbox>
        <Button size="small" type="link" onClick={markAll} disabled={!items.some((n) => !n.read)}>อ่านทั้งหมด</Button>
      </Space>
      <List size="small" dataSource={items} locale={{ emptyText: 'ไม่มีแจ้งเตือน' }} style={{ maxHeight: 440, overflow: 'auto' }}
        renderItem={(n) => <NoticeItem n={n} onOpen={(x) => { setOpen(false); openNotice(x); }} />} />
    </div>
  );
  return (
    <Popover content={content} trigger="click" open={open} onOpenChange={(o) => { setOpen(o); if (o) load(); }} placement="bottomRight" title="แจ้งเตือน">
      <Badge count={data?.unread ?? 0} size="small" offset={[-4, 4]}>
        <Button type="text" icon={<BellOutlined />} aria-label="แจ้งเตือน" />
      </Badge>
    </Popover>
  );
}

/* ====================== ภาพรวม ====================== */
/** วันนี้/อีก n วัน/เลย n วัน */
const relDay = (d: string | null, today: string) => {
  if (!d) return null;
  const n = Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
  return n === 0 ? { text: 'วันนี้', tone: 'warn' as const } : n < 0 ? { text: `เลย ${-n} วัน`, tone: 'bad' as const } : { text: n === 1 ? 'พรุ่งนี้' : `อีก ${n} วัน`, tone: n <= 3 ? ('warn' as const) : ('ok' as const) };
};
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'สวัสดีตอนเช้า' : h < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น'; };
const SECTION: { kind: Notice['kind']; title: string; color: string; empty: string }[] = [
  { kind: 'overdue', title: 'เลยกำหนด / ค้างอยู่', color: '#C8372D', empty: 'ไม่มีงานค้าง' },
  { kind: 'review', title: 'รอคุณตรวจ', color: '#C98A0B', empty: 'ไม่มีงานรอตรวจ' },
  { kind: 'todo', title: 'ต้องทำเร็วๆ นี้', color: '#1D63B8', empty: 'ไม่มีงานที่ใกล้ถึงกำหนด' },
];

export function Dashboard() {
  const { me } = useAuth();
  const [firm] = useFirm();
  const meta = useMeta();
  const { data, loading, reload } = useLoad<any>(useFirmPath('/work/dashboard'));
  const nav = useNavigate();
  const manager = useManager();
  const screens = Grid.useBreakpoint();
  const openNotice = useOpenNotice(reload);
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  if (!data) return <Card loading={loading} />;
  const m = data.monthly;
  const notices: Notice[] = data.notices;
  const shown = notices.filter((n) => scope === 'all' || n.mine);
  const mineCount = notices.filter((n) => n.mine).length;
  const due = relDay(data.due, data.today);
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const toneColor = { bad: '#C8372D', warn: '#B07400', ok: '#5B6B64' };
  return (
    <>
      {!me?.impersonator && <PushNudge onOpen={() => nav('/account')} />}
      <PageHead title={`${greet()} ${me!.user.name}`} sub={`${thDate(data.today)}${firm ? ` · ${firmShort(meta, firm)}` : ''} · ${shown.length ? `มี ${shown.length} งานที่ต้องดู${scope === 'mine' ? 'ของคุณ' : 'ทั้งสำนักงาน'}` : 'ไม่มีงานค้าง'}`}
        extra={<Segmented value={scope} onChange={(v) => setScope(v as 'mine' | 'all')} options={[{ value: 'mine', label: `งานของฉัน ${mineCount}` }, { value: 'all', label: `ทั้งสำนักงาน ${data.noticeTotal}` }]} />} />
      {!meta?.auditors.length && manager && (
        <Alert type="info" showIcon style={{ marginBottom: 16 }} message="เริ่มต้นใช้งาน: ตั้งเลขที่เอกสาร ผู้สอบบัญชี และรอบปิดงบ แล้วเพิ่มหรือนำเข้าบริษัทลูกค้า"
          action={<Space wrap><Button size="small" onClick={() => nav('/settings')}>ตั้งค่างานบัญชี</Button><Button size="small" onClick={() => nav('/clients?import=1')}>นำเข้าลูกค้า</Button></Space>} />
      )}
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={15}>
          <Card styles={{ body: { padding: 0 } }}>
            {SECTION.map((sec, si) => {
              const list = shown.filter((n) => n.kind === sec.kind);
              if (!list.length && sec.kind === 'review' && !manager && scope === 'mine') return null;
              return (
                <div key={sec.kind} style={{ borderTop: si ? '1px solid #E8EDEA' : undefined }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 20px 6px' }}>
                    <span style={{ width: 8, height: 8, borderRadius: 4, background: sec.color }} />
                    <Typography.Text strong>{sec.title}</Typography.Text>
                    <Typography.Text type="secondary">{list.length}</Typography.Text>
                  </div>
                  {list.length ? (
                    <List size="small" dataSource={list.slice(0, 8)} split={false} renderItem={(n) => {
                      const r = relDay(n.date, data.today);
                      return (
                        <List.Item onClick={() => openNotice(n)} style={{ cursor: 'pointer', padding: '8px 20px', alignItems: 'flex-start' }} className="fd-row">
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: n.read ? 400 : 600, lineHeight: 1.45 }}>{n.title}</div>
                            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{n.detail}{scope === 'all' && n.owner_id ? ` · ${userName(meta, n.owner_id)}` : ''}</Typography.Text>
                          </div>
                          {r && <span style={{ flex: 'none', fontSize: 12.5, color: toneColor[r.tone], fontWeight: r.tone === 'ok' ? 400 : 600, marginInlineStart: 12, whiteSpace: 'nowrap' }}>{r.text}</span>}
                        </List.Item>
                      );
                    }} />
                  ) : <Typography.Paragraph type="secondary" style={{ padding: '0 20px 12px 36px', margin: 0 }}>{sec.empty}</Typography.Paragraph>}
                  {list.length > 8 && <Button type="link" size="small" style={{ margin: '0 0 8px 28px' }} onClick={() => nav(list[8].href)}>ดูอีก {list.length - 8} งาน</Button>}
                </div>
              );
            })}
            {!shown.length && <Empty style={{ padding: 32 }} image={Empty.PRESENTED_IMAGE_SIMPLE} description={scope === 'mine' ? 'งานของคุณเรียบร้อยหมดแล้ว' : 'ไม่มีงานค้างทั้งสำนักงาน'} />}
          </Card>
        </Col>
        <Col xs={24} lg={9}>
          <Card title={`งวดภาษี ${periodLabel(data.period)}`} style={{ marginBottom: 16 }}>
            {due && <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 16, paddingBottom: 14, borderBottom: '1px solid #E8EDEA' }}>
              <Typography.Text type="secondary">กำหนดยื่นออนไลน์ {thDate(data.due)}</Typography.Text>
              <span style={{ color: toneColor[due.tone], fontWeight: 600 }}>{due.text}</span>
            </div>}
            <Space direction="vertical" size={14} style={{ width: '100%' }}>
              <div onClick={() => nav('/monthly')} style={{ cursor: 'pointer' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><Typography.Text>ปิดงานภาษีแล้ว</Typography.Text><Typography.Text strong>{m.done} / {m.total}</Typography.Text></div>
                <Progress percent={pct(m.done, m.total)} showInfo={false} strokeColor="#127A5E" />
              </div>
              <div onClick={() => nav('/monthly')} style={{ cursor: 'pointer' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><Typography.Text>เก็บค่าบริการแล้ว</Typography.Text><Typography.Text strong>{baht(m.feeGot)} / {baht(m.feeTotal)}</Typography.Text></div>
                <Progress percent={pct(m.feeGot, m.feeTotal)} showInfo={false} strokeColor="#2E8B57" />
              </div>
              <div onClick={() => nav('/yearly')} style={{ cursor: 'pointer' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><Typography.Text>งบปี {data.fy + 543} ยื่นครบ</Typography.Text><Typography.Text strong>{data.yearly.done} / {data.yearly.total}</Typography.Text></div>
                <Progress percent={pct(data.yearly.done, data.yearly.total)} showInfo={false} strokeColor="#1D63B8" />
              </div>
              {data.invoices && (
                <div onClick={() => nav('/billing?tab=IV')} style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '10px 12px', background: data.invoices.overdue ? '#FFF4F2' : '#F5F7F6', borderRadius: 8 }}>
                  <span><Typography.Text>ใบแจ้งหนี้ค้างชำระ {data.invoices.count} ใบ</Typography.Text>{data.invoices.overdue > 0 && <Typography.Text type="danger" style={{ fontSize: 12.5 }}> · เกินกำหนด {data.invoices.overdue}</Typography.Text>}</span>
                  <Typography.Text strong>{baht(data.invoices.net)}</Typography.Text>
                </div>
              )}
              <Row gutter={12}>
                <Col span={12}><Statistic title="ยอดภาษีรวมงวดนี้" value={baht(m.taxTotal)} valueStyle={{ fontSize: 18 }} /></Col>
                <Col span={12}><Statistic title="เอกสารค้างรับ" value={data.missingOpen} suffix="รายการ" valueStyle={{ fontSize: 18 }} /></Col>
              </Row>
            </Space>
          </Card>
          {data.people.length > 0 && (
            <Card title="งานค้างของทีม" size={screens.md ? undefined : 'small'} styles={{ body: { padding: 0 } }} extra={manager && <Button type="link" size="small" onClick={() => nav('/owner')}>ดู Dashboard</Button>}>
              <Table size="small" rowKey="id" pagination={false} dataSource={data.people} columns={[
                { title: 'ชื่อ', dataIndex: 'name', render: (v: string, p: any) => <span>{v}{p.id === me?.user.id && <Typography.Text type="secondary"> (คุณ)</Typography.Text>}</span> },
                { title: 'ลูกค้า', dataIndex: 'clients', align: 'right', width: 60 },
                { title: 'ภาษีค้าง', dataIndex: 'monthlyOpen', align: 'right', width: 72, render: (v: number) => (v ? v : <Typography.Text type="success">ครบ</Typography.Text>) },
                { title: 'งบค้าง', dataIndex: 'yearlyOpen', align: 'right', width: 64 },
                { title: 'แจ้งเตือน', dataIndex: 'notices', align: 'right', width: 72, render: (v: number) => (v ? <Typography.Text type="danger" strong>{v}</Typography.Text> : 0) },
              ]} />
            </Card>
          )}
        </Col>
      </Row>
    </>
  );
}

/* ====================== รายชื่อลูกค้า ====================== */
const fyEndLabel = (v: string | null | undefined) => { const x = v || '12-31'; return `${Number(x.slice(3, 5))} ${MONTH_SHORT[Number(x.slice(0, 2)) - 1]}`; };
export interface ClientRow {
  id: string; firm_id: string; prefix: string; name: string; tax_id: string | null; branch: string | null; owner_id: string | null; reviewer_id: string | null; auditor_id: string | null; bookkeeper_id: string | null;
  fee: number; wht3: number; pay_by: string; fy_end: string; contact_name: string | null; contact_phone: string | null; contact_email: string | null;
  line_group: string | null; address: string | null; note: string | null; active: number; missing?: number; past_firms?: string[];
  group?: { id: string; name: string } | null; monthly_status?: string; year?: { started: boolean; pct: number; done: boolean };
}

/** ปิดประวัติที่เบราว์เซอร์จำไว้ (ซึ่งปนข้อมูลจากช่องอื่น) แล้วแนะนำเฉพาะค่าจากช่องเดียวกันของลูกค้าที่มีอยู่ */
const NO_AUTOFILL = 'flowdee-off';
function Suggest({ values, value, onChange, textarea, id, ...rest }: { values: string[]; value?: string; onChange?: (v: string) => void; textarea?: boolean; id?: string; [k: string]: unknown }) {
  const q = (value ?? '').trim().toLowerCase();
  const options = values.filter((v) => v && v !== value && (!q || v.toLowerCase().includes(q))).slice(0, 8).map((v) => ({ value: v, label: v }));
  return (
    <AutoComplete id={id} {...({ autoComplete: NO_AUTOFILL } as object)} value={value} onChange={onChange} options={options} style={{ width: '100%' }} popupMatchSelectWidth={textarea ? true : 320}>
      {textarea ? <Input.TextArea autoSize={{ minRows: 2 }} autoComplete={NO_AUTOFILL} {...rest} /> : <Input autoComplete={NO_AUTOFILL} {...rest} />}
    </AutoComplete>
  );
}
const distinct = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => (x ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));

/** วันสิ้นรอบบัญชีเก็บแค่ วัน-เดือน ใช้ปีปัจจุบันในปฏิทินเลือกวันที่ (29 ก.พ. ใช้ปีอธิกสุรทินถัดไป) */
const fyEndDay = (mmdd: string | null | undefined) => {
  const md = mmdd || '12-31';
  let y = dayjs().year();
  if (md === '02-29') while (!(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) y++;
  return dayjs(`${y}-${md}`);
};

export function ClientForm({ initial, groupId, onDone, onCancel }: { initial?: ClientRow; groupId?: string | null; onDone: (id: string) => void; onCancel: () => void }) {
  const meta = useMeta();
  const { me } = useAuth();
  const [firm] = useFirm();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const { message } = App.useApp();
  const m5 = useModule('M5');
  const fy = m5 ? meta?.defaultFy : undefined;
  const groups = useLoad<{ groups: { id: string; name: string }[] }>(fy ? `/work/groups?fy=${fy}` : null);
  const all = useLoad<{ clients: ClientRow[] }>('/work/clients?all=1');
  const others = (all.data?.clients ?? []).filter((c) => c.id !== initial?.id);
  const sug = (k: keyof ClientRow) => distinct(others.map((c) => c[k] as string | null));
  const watchName = Form.useWatch('name', form);
  const dup = watchName && others.find((c) => c.name.trim() === String(watchName).trim());
  const sel = { autoComplete: NO_AUTOFILL, showSearch: true, optionFilterProp: 'label' } as const;
  const save = async (v: any) => {
    setSaving(true);
    try {
      const { group_id, ...rest } = v;
      const { firm_from, ...rest2 } = rest;
      const moved = !!initial?.id && v.firm_id !== initial.firm_id;
      const body = { ...rest2, ...(moved ? { firm_from: (firm_from ?? dayjs()).format('YYYY-MM') } : {}), owner_id: v.owner_id ?? null, reviewer_id: v.reviewer_id ?? null, auditor_id: v.auditor_id ?? null, bookkeeper_id: v.bookkeeper_id ?? null, fee: toSatang(v.fee), fy_end: v.fy_end ? v.fy_end.format('MM-DD') : '12-31' };
      let id = initial?.id;
      if (id) await api.patch(`/work/clients/${id}`, body);
      else id = (await api.post('/work/clients', body)).id as string;
      if (fy && (group_id ?? null) !== (groupId ?? null)) await api.put(`/work/yearly/${id}/${fy}`, { group_id: group_id || null });
      message.success('บันทึกแล้ว');
      onDone(id!);
    } catch (e) { message.error(errMsg(e)); } finally { setSaving(false); }
  };
  const watchFirm = Form.useWatch('firm_id', form);
  return (
    <Form
      form={form} layout="vertical" onFinish={save} autoComplete="off"
      initialValues={initial
        ? { ...initial, fee: fromSatang(initial.fee), wht3: !!initial.wht3, fy_end: fyEndDay(initial.fy_end), group_id: groupId ?? '' }
        : { prefix: 'บจก.', firm_id: firm || meta?.firms[0]?.id, owner_id: me?.user.id, pay_by: 'self', wht3: true, fee: 0, fy_end: fyEndDay('12-31'), group_id: '' }}
    >
      <Row gutter={12}>
        <Col xs={24} md={8}><Form.Item name="firm_id" label="อยู่ภายใต้ บ.บัญชี" rules={[{ required: true }]} extra={watchFirm ? (initial?.id && watchFirm !== initial.firm_id ? `ย้ายจาก ${firmShort(meta, initial.firm_id)} → ${firmShort(meta, watchFirm)} (เอกสารที่ออกแล้วยังเป็นของ บ.บัญชีเดิม)` : `ใบรับเอกสารของลูกค้ารายนี้จะใช้เลขที่ของ ${firmShort(meta, watchFirm)}`) : undefined}><Select {...sel} options={meta?.firms.map((f) => ({ value: f.id, label: f.name }))} /></Form.Item></Col>
        {initial?.id && watchFirm && watchFirm !== initial.firm_id && (
          <Col xs={24} md={6}><Form.Item name="firm_from" label="ย้าย บ.บัญชี มีผลตั้งแต่งวด" initialValue={dayjs().startOf('month')} rules={[{ required: true, message: 'เลือกงวด' }]} extra="งวดก่อนหน้านี้นับเป็นของ บ.บัญชีเดิม · ถ้าเลือกเดือนข้างหน้า ระบบย้ายให้เองเมื่อถึงงวดนั้น">
            <DatePicker picker="month" format="MMMM BBBB" style={{ width: '100%' }} allowClear={false} />
          </Form.Item></Col>
        )}
        <Col xs={8} md={4}><Form.Item name="prefix" label="ประเภท" rules={[{ required: true }]}><Select {...sel} options={CLIENT_PREFIXES.map((p) => ({ value: p, label: p }))} /></Form.Item></Col>
        <Col xs={16} md={12}><Form.Item name="name" label="ชื่อบริษัท / ชื่อลูกค้า" rules={[{ required: true, message: 'กรอกชื่อ' }]} extra={dup ? <Typography.Text type="warning">มีลูกค้าชื่อนี้ในรายชื่อแล้ว ({clientName(dup)})</Typography.Text> : undefined}><Suggest values={sug('name')} maxLength={200} placeholder="พิมพ์เพื่อค้นจากรายชื่อลูกค้า" /></Form.Item></Col>
        <Col xs={14} md={6}><Form.Item name="tax_id" label="เลขนิติบุคคล / เลขผู้เสียภาษี" rules={[{ pattern: /^\d{13}$/, message: 'ตัวเลข 13 หลัก' }]}><Input maxLength={13} inputMode="numeric" autoComplete={NO_AUTOFILL} /></Form.Item></Col>
        <Col xs={10} md={3}><Form.Item name="branch" label="สาขา"><Suggest values={distinct(['สนญ.', ...sug('branch')])} placeholder="สนญ." /></Form.Item></Col>
        <Col xs={12} md={5}><Form.Item name="owner_id" label="ผู้รับผิดชอบ (ผู้ทำ)"><Select {...sel} allowClear options={activeUsers(meta).map((u) => ({ value: u.id, label: u.name }))} /></Form.Item></Col>
        <Col xs={12} md={5}><Form.Item name="reviewer_id" label="ผู้ตรวจงาน" tooltip="ตรวจงานภาษีก่อนยื่น ถ้าไม่เลือก ผู้ดูแลสำนักงานเป็นผู้ตรวจ"><Select {...sel} allowClear placeholder="ผู้ดูแลสำนักงาน" options={activeUsers(meta).map((u) => ({ value: u.id, label: u.name }))} /></Form.Item></Col>
        <Col xs={12} md={5}><Form.Item name="auditor_id" label="ผู้สอบบัญชี"><Select {...sel} allowClear placeholder="พิมพ์เพื่อค้นผู้สอบบัญชี" notFoundContent="ไม่พบผู้สอบ (เพิ่มได้ที่ ตั้งค่างานบัญชี → ผู้สอบบัญชี)" options={meta?.auditors.filter((a) => a.active || a.id === initial?.auditor_id).map((a) => ({ value: a.id, label: a.name }))} /></Form.Item></Col>
        <Col xs={12} md={4}><Form.Item name="bookkeeper_id" label="ผู้ทำบัญชี"><Select {...sel} allowClear placeholder="เลือกผู้ทำบัญชี" options={activeUsers(meta).map((u) => ({ value: u.id, label: u.name }))} /></Form.Item></Col>
        <Col xs={12} md={5}><Form.Item name="group_id" label={fy ? `รอบปิดงบ (งบปี ${fy + 543})` : 'รอบปิดงบ'}><Select {...sel} options={[{ value: '', label: 'ยังไม่เลือก' }, ...(groups.data?.groups ?? []).map((g) => ({ value: g.id, label: g.name }))]} /></Form.Item></Col>
        <Col xs={12} md={5}><Form.Item name="fee" label="ค่าบริการทำบัญชี/เดือน (บาท)"><InputNumber min={0} step={100} style={{ width: '100%' }} /></Form.Item></Col>
        <Col xs={12} md={5}><Form.Item name="wht3" label="ลูกค้าหัก ณ ที่จ่าย 3%" valuePropName="checked"><Switch checkedChildren="หัก" unCheckedChildren="ไม่หัก" /></Form.Item></Col>
        <Col xs={12} md={5}><Form.Item name="pay_by" label="ผู้ชำระภาษี"><Select {...sel} options={[{ value: 'self', label: 'ลูกค้าชำระเอง' }, { value: 'office', label: 'สนง.ชำระให้' }]} /></Form.Item></Col>
        <Col xs={12} md={4}><Form.Item name="fy_end" label="วันสิ้นรอบบัญชี"><DatePicker format="D MMMM" style={{ width: '100%' }} allowClear={false} /></Form.Item></Col>
        <Col xs={12} md={6}><Form.Item name="contact_name" label="ผู้ติดต่อ"><Suggest values={sug('contact_name')} /></Form.Item></Col>
        <Col xs={12} md={6}><Form.Item name="contact_phone" label="โทรศัพท์"><Suggest values={sug('contact_phone')} inputMode="tel" /></Form.Item></Col>
        <Col xs={12} md={6}><Form.Item name="contact_email" label="อีเมล" rules={[{ type: 'email', message: 'อีเมลไม่ถูกต้อง' }]}><Suggest values={sug('contact_email')} inputMode="email" /></Form.Item></Col>
        <Col xs={12} md={6}><Form.Item name="line_group" label="กลุ่ม LINE"><Suggest values={sug('line_group')} placeholder="ชื่อกลุ่ม LINE ของลูกค้า" /></Form.Item></Col>
        <Col xs={24}><Form.Item name="address" label="ที่อยู่"><Suggest textarea values={sug('address')} /></Form.Item></Col>
      </Row>
      <Space><Button type="primary" htmlType="submit" loading={saving}>{initial ? 'บันทึก' : 'สร้าง Profile'}</Button><Button onClick={onCancel}>ยกเลิก</Button></Space>
    </Form>
  );
}

/* ---------- นำเข้าลูกค้าจาก Excel ---------- */
const IMPORT_COLS: [string, string, string][] = [
  ['prefix', 'ประเภท', 'บจก. / หจก. / บุคคล / อื่นๆ'], ['name', 'ชื่อบริษัท', 'จำเป็น'], ['tax_id', 'เลขผู้เสียภาษี', '13 หลัก'], ['branch', 'สาขา', ''],
  ['firm', 'บ.บัญชี', 'ชื่อย่อ บ.บัญชี (ว่าง = บ.บัญชีแรก)'], ['owner', 'ผู้รับผิดชอบ', 'ชื่อผู้ใช้ในระบบ'], ['auditor', 'ผู้สอบบัญชี', 'ชื่อตามหน้าตั้งค่า'],
  ['fee', 'ค่าทำบัญชีต่อเดือน', 'บาท'], ['wht3', 'หัก 3%', 'หัก / ไม่หัก'], ['pay_by', 'ผู้ชำระภาษี', 'ลูกค้า / สนง.'], ['fy_end', 'วันสิ้นรอบบัญชี', 'เช่น 12-31 หรือ 31/12'],
  ['contact_name', 'ผู้ติดต่อ', ''], ['contact_phone', 'โทรศัพท์', ''], ['contact_email', 'อีเมล', ''], ['line_group', 'กลุ่ม LINE', ''], ['address', 'ที่อยู่', ''], ['note', 'หมายเหตุ', ''],
];
function normalizeFyEnd(v: string) {
  const s = v.trim();
  let m = s.match(/^(\d{1,2})[-/.](\d{1,2})$/);
  if (m) { const a = Number(m[1]), b = Number(m[2]); const [mm, dd] = a > 12 ? [b, a] : s.includes('/') ? [b, a] : [a, b]; return `${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`; }
  m = s.match(/^\d{4}-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}`;
  return s;
}
function ImportModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const meta = useMeta();
  const [rows, setRows] = useState<Record<string, string>[] | null>(null);
  const [check, setCheck] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const { message } = App.useApp();
  useEffect(() => { if (!open) { setRows(null); setCheck(null); } }, [open]);
  const template = () => downloadCsv('flowdee-แบบฟอร์มนำเข้าลูกค้า.csv', [
    IMPORT_COLS.map((c) => c[1]),
    ['บจก.', 'ตัวอย่าง เทรดดิ้ง', '0105560000001', 'สนญ.', meta?.firms[0]?.short_name ?? '', activeUsers(meta)[0]?.name ?? '', meta?.auditors[0]?.name ?? '', 3500, 'หัก', 'สนง.', '12-31', 'คุณสมชาย', '081-234-5678', '', 'กลุ่ม LINE ตัวอย่าง', '', ''],
  ]);
  const pick = async (file: File) => {
    setBusy(true); setCheck(null);
    try {
      const table = await readTable(file);
      const head = table[0] ?? [];
      const idx = IMPORT_COLS.map(([k, label]) => [k, head.findIndex((h) => h.replace(/\s/g, '') === label.replace(/\s/g, '') || h.toLowerCase() === k)] as const);
      if (idx.find(([k]) => k === 'name')![1] < 0) throw new Error('ไม่พบคอลัมน์ "ชื่อบริษัท" ในแถวแรก ใช้แบบฟอร์มที่ดาวน์โหลดจากปุ่มด้านบน');
      const data = table.slice(1).filter((r) => r.some((x) => x)).map((r) => {
        const o: Record<string, string> = {};
        for (const [k, i] of idx) if (i >= 0 && r[i]) o[k] = k === 'fy_end' ? normalizeFyEnd(r[i]) : r[i];
        return o;
      });
      if (!data.length) throw new Error('ไม่พบข้อมูลในไฟล์');
      setRows(data);
      setCheck(await api.post('/work/clients/import', { rows: data, dryRun: true }));
    } catch (e) { message.error(errMsg(e)); } finally { setBusy(false); }
    return false;
  };
  const run = async () => {
    setBusy(true);
    try { const r = await api.post('/work/clients/import', { rows }); message.success(`นำเข้าแล้ว ${r.created} ราย`); onDone(); }
    catch (e) { message.error(errMsg(e)); } finally { setBusy(false); }
  };
  const bad = check?.result.filter((r: any) => !r.ok) ?? [];
  return (
    <Modal open={open} onCancel={onClose} title="นำเข้าบริษัทลูกค้าจาก Excel" width={760} destroyOnClose
      footer={<Space><Button onClick={onClose}>ยกเลิก</Button><Button type="primary" disabled={!check?.valid} loading={busy} onClick={run}>นำเข้า {check?.valid ?? 0} ราย</Button></Space>}>
      <Space direction="vertical" style={{ width: '100%' }}>
        <Typography.Paragraph style={{ marginBottom: 0 }}>1. ดาวน์โหลดแบบฟอร์ม กรอกข้อมูลลูกค้า 1 รายต่อ 1 แถว (เปิดใน Excel ได้ บันทึกเป็น .xlsx หรือ .csv)</Typography.Paragraph>
        <Button icon={<DownloadOutlined />} onClick={template}>ดาวน์โหลดแบบฟอร์ม</Button>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>คอลัมน์: {IMPORT_COLS.map((c) => c[1] + (c[2] ? ` (${c[2]})` : '')).join(' · ')}</Typography.Text>
        <Typography.Paragraph style={{ margin: '8px 0 0' }}>2. เลือกไฟล์ ระบบจะตรวจข้อมูลก่อน ยังไม่บันทึกจนกว่าจะกดนำเข้า</Typography.Paragraph>
        <Upload accept=".xlsx,.csv" showUploadList={false} beforeUpload={pick}><Button icon={<UploadOutlined />} loading={busy}>เลือกไฟล์ .xlsx / .csv</Button></Upload>
        {check && (
          <>
            <Alert type={bad.length ? 'warning' : 'success'} showIcon message={`พร้อมนำเข้า ${check.valid} ราย${bad.length ? ` · มีปัญหา ${bad.length} แถว (จะข้ามไป)` : ''}`} />
            {bad.length > 0 && <Table size="small" rowKey="row" pagination={{ pageSize: 8, hideOnSinglePage: true }} dataSource={bad} columns={[
              { title: 'แถว', dataIndex: 'row', width: 60 }, { title: 'ชื่อ', dataIndex: 'name' }, { title: 'ปัญหา', dataIndex: 'error', render: (v: string) => <Typography.Text type="danger">{v}</Typography.Text> },
            ]} />}
          </>
        )}
      </Space>
    </Modal>
  );
}

export function Clients() {
  const meta = useMeta();
  const [sp, setSp] = useSearchParams();
  const [showAll, setShowAll] = useState(false);
  const [period, setPeriod] = useState<string | null>(null);
  const [wasQ, setWasQ] = useState<string | undefined>();
  const qs = [showAll ? 'all=1' : '', period ? `period=${period}` : '', wasQ ? `was=${wasQ}` : ''].filter(Boolean).join('&');
  const { data, loading, reload } = useLoad<{ clients: ClientRow[]; limit: number; period: string; defaultPeriod: string; fy: number }>(useFirmPath(`/work/clients${qs ? '?' + qs : ''}`));
  const [q, setQ] = useState('');
  const [owner, setOwner] = useState<string | undefined>();
  const [ptype, setPtype] = useState<string | undefined>();
  const [aud, setAud] = useState<string | undefined>();
  const [bk, setBk] = useState<string | undefined>();
  const [grp, setGrp] = useState<string | undefined>();
  const was = wasQ, setWas = setWasQ;
  const [cycle, setCycle] = useState<'all' | 'normal' | 'off'>('all');
  const [adding, setAdding] = useState(false);
  const canWrite = useCanWrite();
  const nav = useNavigate();
  const importing = sp.get('import') === '1';
  const screens = Grid.useBreakpoint();
  const isNormal = (c: ClientRow) => (c.fy_end || '12-31') === '12-31';
  const NONE = '__none';
  const match = (v: string | null | undefined, f?: string) => !f || (f === NONE ? !v : v === f);
  const base = (data?.clients ?? []).filter((c) => (!q || `${clientName(c)} ${c.tax_id ?? ''} ${c.contact_name ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    && match(c.owner_id, owner) && (!ptype || c.prefix === ptype) && match(c.auditor_id, aud) && match(c.bookkeeper_id, bk) && match(c.group?.id, grp));
  const filtered = !!(owner || ptype || aud || bk || grp || was);
  const groupOpts = [...new Map((data?.clients ?? []).filter((c) => c.group).map((c) => [c.group!.id, c.group!.name])).entries()].map(([value, label]) => ({ value, label }));
  const userOpts = activeUsers(meta).map((u) => ({ value: u.id, label: u.name }));
  const list = base.filter((c) => cycle === 'all' || (cycle === 'normal' ? isNormal(c) : !isNormal(c)));
  const active = data?.clients.filter((c) => c.active).length ?? 0;
  const nNormal = base.filter(isNormal).length;
  const periods = useMemo(() => {
    const d = data?.defaultPeriod ?? meta?.defaultPeriod;
    if (!d) return [];
    let y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
    const out: string[] = [];
    m += 1; if (m > 12) { m = 1; y++; }
    for (let i = 0; i < 14; i++) { out.push(`${y}-${String(m).padStart(2, '0')}`); m--; if (m < 1) { m = 12; y--; } }
    return out;
  }, [data?.defaultPeriod, meta?.defaultPeriod]);
  const stat = (key: typeof cycle, label: string, n: number, hint: string) => (
    <Col xs={8} md={6} key={key}>
      <Card size="small" hoverable onClick={() => setCycle(key)} aria-pressed={cycle === key} role="button" aria-label={`${label} ${n} ราย`}
        style={{ borderColor: cycle === key ? 'var(--ant-color-primary, #127A5E)' : undefined, boxShadow: cycle === key ? '0 0 0 1px #127A5E inset' : undefined }}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>{label}</Typography.Text>
        <div><Typography.Text strong style={{ fontSize: 22 }}>{n.toLocaleString('th-TH')}</Typography.Text> <Typography.Text type="secondary">ราย</Typography.Text></div>
        {screens.md && <Typography.Text type="secondary" style={{ fontSize: 11 }}>{hint}</Typography.Text>}
      </Card>
    </Col>
  );
  return (
    <>
      <PageHead
        title="รายชื่อลูกค้า" sub={data ? `คลิกแถวเพื่อเปิด Profile · ใช้งาน ${active} / ${data.limit} ราย` : undefined}
        extra={<>
          <Input.Search placeholder="ค้นหาชื่อหรือเลขนิติบุคคล" allowClear onChange={(e) => setQ(e.target.value)} style={{ width: screens.md ? 230 : '100%' }} />
          <Checkbox checked={showAll} onChange={(e) => setShowAll(e.target.checked)}>รวมที่เลิกจ้าง</Checkbox>
          <Button icon={<ImportOutlined />} onClick={() => setSp({ import: '1' })} disabled={!canWrite}>นำเข้าจาก Excel</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setAdding(true)} disabled={!canWrite}>เพิ่มบริษัท</Button>
        </>}
      />
      <Row gutter={[12, 12]} style={{ marginBottom: 12 }} align="stretch">
        {stat('all', 'บริษัทรวม', base.length, 'ทุกรอบบัญชี')}
        {stat('normal', 'รอบบัญชีปกติ', nNormal, 'สิ้นงวด 31 ธ.ค.')}
        {stat('off', 'นอกรอบบัญชี', base.length - nNormal, 'สิ้นงวดเดือนอื่น')}
        <Col xs={24} md={6}>
          <Card size="small" style={{ height: '100%' }}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>รอบเดือนภาษีที่แสดง</Typography.Text>
            <Select
              aria-label="รอบเดือนภาษี" style={{ width: '100%', marginTop: 4 }} value={data?.period ?? period ?? undefined} onChange={(v) => setPeriod(v)}
              options={periods.map((p) => ({ value: p, label: `เดือนภาษี ${periodLabel(p)}${p === data?.defaultPeriod ? ' (ปัจจุบัน)' : ''}` }))}
            />
          </Card>
        </Col>
      </Row>
      <Card size="small" style={{ marginBottom: 12 }}>
        <Space wrap size={[8, 8]}>
          <Typography.Text type="secondary">เลือกดู:</Typography.Text>
          <Select aria-label="ประเภท" placeholder="ประเภททั้งหมด" allowClear style={{ width: 140 }} value={ptype} onChange={setPtype} options={CLIENT_PREFIXES.map((p) => ({ value: p, label: p }))} />
          <Select aria-label="ผู้สอบ" placeholder="ผู้สอบทั้งหมด" allowClear showSearch optionFilterProp="label" style={{ width: 170 }} value={aud} onChange={setAud}
            options={[...(meta?.auditors ?? []).map((a) => ({ value: a.id, label: a.name })), { value: NONE, label: 'ยังไม่ระบุผู้สอบ' }]} />
          <Select aria-label="ผู้ปฏิบัติงาน" placeholder="ผู้ปฏิบัติงานทั้งหมด" allowClear showSearch optionFilterProp="label" style={{ width: 170 }} value={owner} onChange={setOwner}
            options={[...userOpts, { value: NONE, label: 'ยังไม่ระบุ' }]} />
          <Select aria-label="ผู้ทำบัญชี" placeholder="ผู้ทำบัญชีทั้งหมด" allowClear showSearch optionFilterProp="label" style={{ width: 170 }} value={bk} onChange={setBk}
            options={[...userOpts, { value: NONE, label: 'ยังไม่ระบุ' }]} />
          <Select aria-label="รอบปิดงบ" placeholder={data ? `รอบปิดงบ ${data.fy + 543} ทั้งหมด` : 'รอบปิดงบทั้งหมด'} allowClear style={{ width: 180 }} value={grp} onChange={setGrp}
            options={[...groupOpts, { value: NONE, label: 'ยังไม่เลือกรอบ' }]} />
          {(meta?.firms.length ?? 0) > 1 && <Select aria-label="เคยอยู่ บ.บัญชี" placeholder="เคยอยู่ บ.บัญชี (ย้ายออกแล้ว)" allowClear style={{ width: 220 }} value={was} onChange={setWas} options={meta?.firms.map((f) => ({ value: f.id, label: `เคยอยู่ ${f.short_name || f.name}` }))} />}
          {filtered && <Button type="link" onClick={() => { setPtype(undefined); setAud(undefined); setOwner(undefined); setBk(undefined); setGrp(undefined); setWas(undefined); }}>ล้างตัวกรอง</Button>}
        </Space>
      </Card>
      {!screens.md ? (
        <Card styles={{ body: { padding: 0 } }} loading={loading && !data}>
          <List dataSource={list} locale={{ emptyText: <Empty description="ไม่มีลูกค้าตามเงื่อนไข" /> }} pagination={list.length > 30 ? { pageSize: 30, size: 'small', align: 'center' } : false} renderItem={(c) => (
            <List.Item onClick={() => nav(`/clients/${c.id}`)} className="fd-row" style={{ cursor: 'pointer', padding: '12px 16px', display: 'block', opacity: c.active ? 1 : 0.55 }}>
              <Typography.Text strong>{clientName(c)}</Typography.Text>
              <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>{userName(meta, c.owner_id)}{c.tax_id ? ` · ${c.tax_id}` : ''}{c.active ? '' : ' · เลิกจ้างแล้ว'}</Typography.Text></div>
              <Space size={4} wrap style={{ marginTop: 6 }}>
                <MonthlyStatusTag s={c.monthly_status ?? 'รอเอกสาร'} />
                {!isNormal(c) && <Tag color="purple" style={{ marginInlineEnd: 0 }}>สิ้นงวด {fyEndLabel(c.fy_end)}</Tag>}
                {!!c.missing && <Tag color="orange" style={{ marginInlineEnd: 0 }}>เอกสารค้าง {c.missing}</Tag>}
                {!c.group && c.prefix !== 'บุคคล' && <Tag color="gold" style={{ marginInlineEnd: 0 }}>ยังไม่เลือกรอบปิดงบ</Tag>}
              </Space>
            </List.Item>
          )} />
        </Card>
      ) : (
      <Card styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id" loading={loading} dataSource={list} size="middle" scroll={{ x: 1000 }} pagination={{ pageSize: 50, hideOnSinglePage: true }}
          onRow={(c) => ({ onClick: () => nav(`/clients/${c.id}`), style: { cursor: 'pointer' } })}
          locale={{ emptyText: <Empty description="ยังไม่มีบริษัทลูกค้า"><Space><Button onClick={() => setAdding(true)} disabled={!canWrite}>เพิ่มบริษัท</Button><Button onClick={() => setSp({ import: '1' })} disabled={!canWrite}>นำเข้าจาก Excel</Button></Space></Empty> }}
          columns={[
            { title: 'บริษัท', key: 'name', sorter: (a, b) => a.name.localeCompare(b.name, 'th'), render: (_: unknown, c: ClientRow) => (
              <Space direction="vertical" size={0}>
                <Typography.Text strong style={{ opacity: c.active ? 1 : 0.5 }}>{clientName(c)}</Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>{c.tax_id ?? 'ไม่มีเลขผู้เสียภาษี'}{c.active ? '' : ' · เลิกจ้างแล้ว'}</Typography.Text>
              </Space>
            ) },
            ...((meta?.firms.length ?? 0) > 1 ? [{ title: 'บ.บัญชี', key: 'firm', render: (_: unknown, c: ClientRow) => (
              <Space direction="vertical" size={2}><Tag style={{ marginInlineEnd: 0 }}>{firmShort(meta, c.firm_id)}</Tag>
                {!!c.past_firms?.length && <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>เคยอยู่ {c.past_firms.map((f) => firmShort(meta, f) || 'บ.บัญชีที่ลบแล้ว').join(', ')}</Typography.Text>}</Space>
            ) }] : []),
            { title: 'ผู้ปฏิบัติงาน', key: 'owner', render: (_: unknown, c: ClientRow) => userName(meta, c.owner_id) },
            { title: 'ผู้สอบ', key: 'aud', render: (_: unknown, c: ClientRow) => meta?.auditors.find((a) => a.id === c.auditor_id)?.name ?? '–' },
            { title: 'ผู้ทำบัญชี', key: 'bk', render: (_: unknown, c: ClientRow) => (c.bookkeeper_id ? userName(meta, c.bookkeeper_id) : '–') },
            { title: 'สิ้นรอบบัญชี', key: 'fy', render: (_: unknown, c: ClientRow) => (isNormal(c) ? <Typography.Text type="secondary">31 ธ.ค.</Typography.Text> : <Tag color="purple">{fyEndLabel(c.fy_end)}</Tag>) },
            { title: 'รอบปิดงบ', key: 'grp', render: (_: unknown, c: ClientRow) => (c.group ? c.group.name : c.prefix === 'บุคคล' ? '–' : <Tag color="gold">ยังไม่เลือก</Tag>) },
            { title: 'เอกสารค้าง', key: 'miss', render: (_: unknown, c: ClientRow) => (c.missing ? <Tag color="orange">ค้าง {c.missing} รายการ</Tag> : <Tag color="green">ครบ</Tag>) },
            { title: data ? `ภาษี ${periodLabel(data.period)}` : 'ภาษี', key: 'mon', render: (_: unknown, c: ClientRow) => <MonthlyStatusTag s={c.monthly_status ?? 'รอเอกสาร'} /> },
            { title: data ? `งบปี ${data.fy + 543}` : 'งบ', key: 'yr', render: (_: unknown, c: ClientRow) => (c.year?.done ? <Tag color="green">ยื่นครบแล้ว</Tag> : <Tag color="blue">คืบหน้า {c.year?.pct ?? 0}%</Tag>) },
          ]}
        />
      </Card>
      )}
      <Modal open={adding} title="เพิ่มบริษัทลูกค้า" footer={null} onCancel={() => setAdding(false)} width={900} destroyOnClose>
        <ClientForm onCancel={() => setAdding(false)} onDone={(id) => { setAdding(false); reload(); nav(`/clients/${id}`); }} />
      </Modal>
      <ImportModal open={importing} onClose={() => setSp({})} onDone={() => { setSp({}); reload(); }} />
    </>
  );
}

/* ====================== Profile ลูกค้า ====================== */
function FileLinks({ files }: { files: any[] }) {
  const { message } = App.useApp();
  if (!files.length) return null;
  return (
    <Space wrap size={[8, 4]}>
      {files.map((f) => (
        <Tag key={f.id} icon={<PaperClipOutlined />} style={{ cursor: 'pointer' }}
          onClick={() => (/^(image\/(png|jpeg|gif|webp)|application\/pdf)$/.test(f.content_type) ? window.open(`/api/app/files/${f.id}?inline=1`, '_blank') : downloadFile(`/app/files/${f.id}`, f.name).catch((e) => message.error(errMsg(e))))}>
          {f.name}
        </Tag>
      ))}
    </Space>
  );
}

function CommentBox({ clientId, onDone }: { clientId: string; onDone: () => void }) {
  const [body, setBody] = useState('');
  const [follow, setFollow] = useState(false);
  const [fdate, setFdate] = useState<dayjs.Dayjs>(dayjs().add(3, 'day'));
  const [pending, setPending] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const { message } = App.useApp();
  const canWrite = useCanWrite();
  const send = async () => {
    if (!body.trim()) { message.warning('พิมพ์ข้อความก่อน'); return; }
    setSaving(true);
    try {
      const r = await api.post(`/work/clients/${clientId}/comments`, { body, follow_date: follow ? fdate.format('YYYY-MM-DD') : undefined });
      for (const f of pending) {
        const fd = new FormData();
        fd.append('file', f); fd.append('ref_type', 'comment'); fd.append('ref_id', r.id);
        await api.upload('/app/files', fd);
      }
      setBody(''); setFollow(false); setPending([]); onDone();
    } catch (e) { message.error(errMsg(e)); } finally { setSaving(false); }
  };
  return (
    <Card size="small" style={{ marginBottom: 16 }}>
      <Input.TextArea value={body} onChange={(e) => setBody(e.target.value)} placeholder="บันทึกการคุยกับลูกค้า เช่น โทรตามเอกสาร นัดหมาย ข้อตกลงเรื่องค่าบริการ" autoSize={{ minRows: 2, maxRows: 8 }} disabled={!canWrite} aria-label="ข้อความ" />
      {pending.length > 0 && <Space wrap style={{ marginTop: 6 }}>{pending.map((f, i) => <Tag key={i} closable onClose={() => setPending((p) => p.filter((_, j) => j !== i))}>{f.name}</Tag>)}</Space>}
      <Space wrap style={{ marginTop: 8, justifyContent: 'space-between', width: '100%' }}>
        <Space wrap>
          <Upload multiple showUploadList={false} beforeUpload={(f) => { setPending((p) => [...p, f]); return false; }}>
            <Button size="small" icon={<PaperClipOutlined />} disabled={!canWrite}>แนบไฟล์/รูป</Button>
          </Upload>
          <Button size="small" type={follow ? 'primary' : 'default'} ghost={follow} onClick={() => setFollow(!follow)} disabled={!canWrite} aria-pressed={follow}>ติดตาม</Button>
          {follow && <ThDate size="small" value={fdate} onChange={(d) => d && setFdate(d as dayjs.Dayjs)} allowClear={false} aria-label="วันที่แจ้งเตือนติดตาม" />}
        </Space>
        <Button type="primary" size="small" icon={<SendOutlined />} onClick={send} loading={saving} disabled={!canWrite}>บันทึก</Button>
      </Space>
    </Card>
  );
}

/** Note / Remark บันทึกให้อัตโนมัติเมื่อหยุดพิมพ์ */
function NoteBox({ client, onSaved }: { client: ClientRow; onSaved: () => void }) {
  const [v, setV] = useState(client.note ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const canWrite = useCanWrite();
  const { message } = App.useApp();
  useEffect(() => { setV(client.note ?? ''); }, [client.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (s: string) => {
    setV(s);
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setState('saving');
      try { await api.patch(`/work/clients/${client.id}`, { note: s }); setState('saved'); onSaved(); } catch (e) { setState('idle'); message.error(errMsg(e)); }
    }, 800);
  };
  return (
    <>
      <Input.TextArea value={v} onChange={(e) => change(e.target.value)} disabled={!canWrite} autoSize={{ minRows: 3, maxRows: 10 }} placeholder="ข้อมูลที่ทุกคนควรรู้เกี่ยวกับลูกค้ารายนี้" aria-label="Note / Remark" />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{state === 'saving' ? 'กำลังบันทึก…' : state === 'saved' ? 'บันทึกแล้ว' : 'บันทึกให้อัตโนมัติเมื่อพิมพ์'}</Typography.Text>
    </>
  );
}

function FilesPanel({ client, files, onChange }: { client: ClientRow; files: any[]; onChange: () => void }) {
  const meta = useMeta();
  const { me } = useAuth();
  const manager = useManager();
  const canWrite = useCanWrite();
  const { message, modal } = App.useApp();
  const [cat, setCat] = useState('ภาษีมูลค่าเพิ่ม');
  const [period, setPeriod] = useState<string>(meta?.defaultPeriod ?? '');
  const [filter, setFilter] = useState<string | undefined>();
  const periods = (() => { const base = dayjs((meta?.defaultPeriod ?? dayjs().format('YYYY-MM')) + '-01'); return Array.from({ length: 13 }, (_, i) => base.subtract(i, 'month').format('YYYY-MM')); })();
  const list = files.filter((f) => !filter || f.category === filter);
  const del = (fid: string) => modal.confirm({ title: 'ลบไฟล์นี้?', okType: 'danger', okText: 'ลบ', cancelText: 'ยกเลิก', onOk: async () => { try { await api.del(`/app/files/${fid}`); onChange(); } catch (e) { message.error(errMsg(e)); } } });
  return (
    <>
      <Space wrap style={{ marginBottom: 12 }}>
        <Select value={cat} onChange={setCat} style={{ width: 170 }} options={FILE_CATS.map((c) => ({ value: c, label: c }))} aria-label="หมวดเอกสาร" />
        <Select value={period} onChange={setPeriod} style={{ width: 150 }} aria-label="งวด" options={[...periods.map((p) => ({ value: p, label: periodLabel(p) })), { value: '', label: 'ไม่ระบุงวด' }]} />
        <Upload multiple showUploadList={false} disabled={!canWrite}
          customRequest={async ({ file, onSuccess, onError }) => {
            const fd = new FormData();
            fd.append('file', file as File); fd.append('ref_type', 'client'); fd.append('ref_id', client.id); fd.append('category', cat);
            if (period) fd.append('period', period);
            try { await api.upload('/app/files', fd); onSuccess?.({}); message.success(`อัปโหลด ${(file as File).name} แล้ว`); onChange(); }
            catch (e) { onError?.(e as Error); message.error(errMsg(e)); }
          }}>
          <Button type="primary" icon={<UploadOutlined />} disabled={!canWrite}>อัปโหลดเข้า Profile</Button>
        </Upload>
        <Select placeholder="ทุกหมวด" allowClear value={filter} onChange={setFilter} style={{ width: 160 }} options={FILE_CATS.map((c) => ({ value: c, label: c }))} aria-label="กรองหมวด" />
      </Space>
      <Table size="small" rowKey="id" dataSource={list} pagination={{ pageSize: 30, hideOnSinglePage: true }} locale={{ emptyText: 'ยังไม่มีไฟล์ในหมวดนี้' }} scroll={{ x: 640 }} columns={[
        { title: 'ไฟล์', dataIndex: 'name', render: (_: unknown, f: any) => <FileLinks files={[f]} /> },
        { title: 'หมวด', dataIndex: 'category', render: (v: string) => v && <Tag>{v}</Tag> },
        { title: 'งวด', dataIndex: 'period', render: (v: string) => (v ? periodLabel(v) : '–') },
        { title: 'ขนาด', dataIndex: 'size', render: fbytes, responsive: ['md'] },
        { title: 'โดย', dataIndex: 'uploaded_by', responsive: ['lg'] },
        { title: 'วันที่', dataIndex: 'created_at', render: fdatetime },
        { title: '', key: 'x', width: 44, render: (_: unknown, f: any) => (manager || f.uploaded_by === me?.user.email) && canWrite && <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => del(f.id)} aria-label="ลบ" /> },
      ]} />
    </>
  );
}

export function ClientProfile() {
  const { id } = useParams();
  const meta = useMeta();
  const { data, loading, reload } = useLoad<any>(`/work/clients/${id}`);
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState('hist');
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [mEdit, setMEdit] = useState<any | null>(null);
  const { message } = App.useApp();
  const canWrite = useCanWrite();
  const manager = useManager();
  const nav = useNavigate();
  const m3 = useModule('M3'), m4 = useModule('M4'), m5 = useModule('M5'), m7 = useModule('M7');
  if (!data) return <Card loading={loading} />;
  const c: ClientRow = data.client;
  const y = data.yearly;
  const today = meta?.today ?? '';
  const toggleFollow = async (cm: any) => { try { await api.patch(`/work/comments/${cm.id}`, { follow_done: !cm.follow_done }); reload(); } catch (e) { message.error(errMsg(e)); } };
  const toggleActive = async () => { try { await api.patch(`/work/clients/${c.id}`, { active: !c.active }); reload(); } catch (e) { message.error(errMsg(e)); } };
  const setGroup = async (g: string) => { try { await api.put(`/work/yearly/${c.id}/${data.fy}`, { group_id: g || null }); reload(); } catch (e) { message.error(errMsg(e)); } };
  const openMissing = data.missing.filter((m: any) => !m.done);
  const follows = data.comments.filter((cm: any) => cm.follow_date && !cm.follow_done);

  const facts = (
    <Card style={{ marginBottom: 16 }}>
      <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 4 }}>
        <Descriptions.Item label="อยู่ภายใต้ บ.บัญชี">{meta?.firms.find((f) => f.id === c.firm_id)?.name ?? '–'}</Descriptions.Item>
        {(data.firmHistory?.length ?? 0) > 1 && (
          <Descriptions.Item label="ประวัติ บ.บัญชี" span={2}>
            <Space size={[4, 4]} wrap>
              {data.firmHistory.map((h: any, i: number) => (
                <span key={i}>{i > 0 && <Typography.Text type="secondary"> → </Typography.Text>}
                  <Tag color={h.from > data.today.slice(0, 7) ? 'orange' : h.to ? 'default' : 'green'} style={{ marginInlineEnd: 0 }}>{firmShort(meta, h.firm_id) || 'บ.บัญชีที่ลบแล้ว'}</Tag>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}> {h.from > data.today.slice(0, 7) ? `จะย้ายตั้งแต่ ${periodLabel(h.from)}` : `${periodLabel(h.from)} – ${h.to ? periodLabel(h.to) : 'ปัจจุบัน'}`}</Typography.Text>
                </span>
              ))}
              {canWrite && data.firmHistory.some((h: any) => h.from > data.today.slice(0, 7)) && (
                <Popconfirm title="ยกเลิกการย้าย บ.บัญชีที่ตั้งไว้?" okText="ยกเลิกการย้าย" cancelText="ไม่" onConfirm={async () => { try { await api.post(`/work/clients/${c.id}/cancel-move`); message.success('ยกเลิกการย้ายแล้ว'); reload(); } catch (e) { message.error(errMsg(e)); } }}>
                  <Button size="small" type="link">ยกเลิกการย้าย</Button>
                </Popconfirm>
              )}
            </Space>
          </Descriptions.Item>
        )}
        <Descriptions.Item label="ผู้รับผิดชอบ (ผู้ทำ)">{c.owner_id ? userName(meta, c.owner_id) : '–'}</Descriptions.Item>
        <Descriptions.Item label="ผู้ตรวจงาน">{c.reviewer_id ? userName(meta, c.reviewer_id) : <Typography.Text type="secondary">ผู้ดูแลสำนักงาน</Typography.Text>}</Descriptions.Item>
        <Descriptions.Item label={`ผู้ปิดงบ ${data.fy + 543}`}>{y.closer_id ? userName(meta, y.closer_id) : <Typography.Text type="secondary">ยังไม่กำหนด</Typography.Text>}</Descriptions.Item>
        <Descriptions.Item label="ผู้สอบบัญชี">{meta?.auditors.find((a) => a.id === c.auditor_id)?.name ?? '–'}</Descriptions.Item>
        <Descriptions.Item label="ผู้ทำบัญชี">{c.bookkeeper_id ? userName(meta, c.bookkeeper_id) : '–'}</Descriptions.Item>
        <Descriptions.Item label={`รอบปิดงบ ${data.fy + 543}`}>
          {m5 ? <Select size="small" style={{ width: 150 }} value={y.group_id ?? ''} disabled={!canWrite} onChange={setGroup} aria-label="รอบปิดงบ" status={!y.group_id && c.prefix !== 'บุคคล' ? 'warning' : undefined}
            options={[{ value: '', label: 'ยังไม่เลือก' }, ...data.groups.map((g: any) => ({ value: g.id, label: g.name }))]} /> : (y.group?.name ?? '–')}
        </Descriptions.Item>
        <Descriptions.Item label="ค่าบริการทำบัญชี">{baht(c.fee)} บาท/เดือน{c.wht3 ? ' (หัก 3%)' : ''}</Descriptions.Item>
        <Descriptions.Item label="ผู้ชำระภาษี">{c.pay_by === 'office' ? 'สนง.ชำระให้' : 'ลูกค้าชำระเอง'}</Descriptions.Item>
        <Descriptions.Item label="ผู้ติดต่อ">{[c.contact_name, c.contact_phone, c.contact_email].filter(Boolean).join(' · ') || '–'}</Descriptions.Item>
        <Descriptions.Item label="กลุ่ม LINE">{c.line_group || 'ยังไม่ผูก'}</Descriptions.Item>
        <Descriptions.Item label="รอบบัญชี">สิ้นสุด {fyEndDay(c.fy_end).format('D MMMM')}</Descriptions.Item>
        <Descriptions.Item label={`ความคืบหน้างบปี ${data.fy + 543}`}>{y.done ? <Tag color="green">ยื่นครบแล้ว</Tag> : `${y.progress.pct}%`}</Descriptions.Item>
        {c.address && <Descriptions.Item label="ที่อยู่" span={2}>{c.address}</Descriptions.Item>}
      </Descriptions>
    </Card>
  );

  const hist = (
    <Row gutter={[24, 16]}>
      <Col xs={24} lg={15}>
        <Typography.Title level={5}>ประวัติการคุย</Typography.Title>
        <CommentBox clientId={c.id} onDone={reload} />
        {data.comments.length ? (
          <Timeline items={data.comments.map((cm: any) => ({
            color: cm.follow_date && !cm.follow_done ? (cm.follow_date < today ? 'red' : 'gold') : 'green',
            children: (
              <div>
                <Space wrap size={6}>
                  <Typography.Text strong>{cm.author}</Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>{fdatetime(cm.created_at)} น.</Typography.Text>
                  {cm.follow_date && (cm.follow_done
                    ? <Tag color="green" icon={<CheckOutlined />}>ติดตามแล้ว</Tag>
                    : <><Tag color={cm.follow_date < today ? 'red' : 'gold'}>ติดตาม {thDate(cm.follow_date)}</Tag>{canWrite && <Button size="small" onClick={() => toggleFollow(cm)}>เสร็จแล้ว</Button>}</>)}
                </Space>
                <div style={{ whiteSpace: 'pre-wrap', margin: '4px 0' }}>{cm.body}</div>
                <FileLinks files={cm.files} />
              </div>
            ),
          }))} />
        ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="ยังไม่มีประวัติการคุย" />}
      </Col>
      <Col xs={24} lg={9}>
        <Typography.Title level={5}>Note / Remark</Typography.Title>
        <NoteBox client={c} onSaved={() => {}} />
        <Typography.Title level={5} style={{ marginTop: 20 }}>รายการติดตาม</Typography.Title>
        <List size="small" bordered dataSource={follows} locale={{ emptyText: 'ไม่มีรายการติดตาม' }} renderItem={(cm: any) => (
          <List.Item extra={<Tag color={cm.follow_date < today ? 'red' : 'gold'}>{thDate(cm.follow_date)}</Tag>}>
            <List.Item.Meta title={cm.body.slice(0, 60)} description={cm.author} />
          </List.Item>
        )} />
      </Col>
    </Row>
  );

  const missingTab = (
    <>
      <Space style={{ marginBottom: 12 }} wrap>
        <Button icon={<CopyOutlined />} onClick={() => (openMissing.length ? copyText(missingMessage(c, openMissing)) : message.info('ไม่มีเอกสารค้าง'))}>คัดลอกข้อความทวงเอกสาร</Button>
      </Space>
      <MissingTable rows={data.missing} onChange={reload} hideClient clientId={c.id} />
    </>
  );

  const monthlyTab = (
    <Table size="small" rowKey="period" dataSource={data.monthly} pagination={false} locale={{ emptyText: 'ยังไม่มีข้อมูลภาษีรายเดือน (เริ่มกรอกได้ที่หน้างานประจำเดือน)' }} scroll={{ x: 980 }} columns={[
      { title: 'เดือนภาษี', dataIndex: 'period', render: periodLabel },
      { title: 'เอกสาร', dataIndex: 'docs' },
      { title: 'หัก ณ ที่จ่าย', key: 'w', align: 'right', render: (_: unknown, r: any) => baht(r.calc.wht) },
      { title: 'ภ.พ.30', key: 'v', align: 'right', render: (_: unknown, r: any) => baht(r.calc.vat) },
      { title: 'ภ.พ.36/ภ.ธ.40', key: 'o', align: 'right', render: (_: unknown, r: any) => baht(r.calc.other) },
      { title: 'ปกส./กยศ./กองทุนฯ', key: 'e', align: 'right', render: (_: unknown, r: any) => baht(r.calc.emp) },
      { title: 'ยอดโอนให้สำนักงาน', key: 'tr', align: 'right', render: (_: unknown, r: any) => baht(r.calc.transfer) },
      { title: 'สถานะงาน', dataIndex: 'status', render: (v: string) => <MonthlyStatusTag s={v} /> },
      { title: 'ค่าบริการ', dataIndex: 'fee_paid', render: (v: number) => (v ? <Tag color="green">ชำระแล้ว</Tag> : <Tag color="orange">ค้างชำระ</Tag>) },
      { title: '', key: 'd', render: (_: unknown, r: any) => <Button size="small" onClick={() => setMEdit({ client: c, m: r, calc: r.calc })}>รายละเอียด</Button> },
    ]} />
  );

  const yearlyTab = (
    <Space direction="vertical" style={{ width: '100%' }} size="middle">
      <Row gutter={[8, 8]}>
        {FORMS.map((f, i) => formApplies(c.prefix, f.key) && (
          <Col xs={12} md={8} xl={4} key={f.key}><Card size="small" title={f.name}><FormCell f={y.forms[i]} today={today} /></Card></Col>
        ))}
      </Row>
      <StepsEditor clientId={c.id} fy={data.fy} steps={y.steps} onSaved={() => reload()} />
    </Space>
  );

  return (
    <>
      <div><Button type="link" style={{ paddingInline: 0 }} onClick={() => nav('/clients')}>← รายชื่อลูกค้าทั้งหมด</Button></div>
      <PageHead
        title={clientName(c)}
        sub={<Space size={6} wrap>{!c.active && <Tag color="red">เลิกจ้างแล้ว</Tag>}<span>เลขนิติบุคคล {c.tax_id ?? '–'}{c.branch ? ` (${c.branch})` : ''}</span></Space>}
        extra={<>
          {(m4 || m5) && <Button icon={<CalendarOutlined />} onClick={() => nav(`/calendar?client=${c.id}`)}>กำหนดยื่น</Button>}
          <Button icon={<EditOutlined />} onClick={() => setEditing(true)} disabled={!canWrite}>แก้ไขข้อมูล</Button>
          {manager && <Button danger={!!c.active} onClick={toggleActive} disabled={!canWrite}>{c.active ? 'เลิกจ้าง' : 'กลับมาใช้งาน'}</Button>}
        </>}
      />
      {facts}
      <Card>
        <Tabs activeKey={tab} onChange={setTab} items={[
          { key: 'hist', label: 'ประวัติลูกค้า', children: hist },
          { key: 'files', label: `ไฟล์เอกสาร (${data.files.length})`, children: <FilesPanel client={c} files={data.files} onChange={reload} /> },
          ...(m3 ? [
            { key: 'intake', label: `รับ-ส่งเอกสาร (${data.receipts.length})`, children: <><Suspense fallback={null}><ClientDocreqCard clientId={c.id} /></Suspense><Button type="primary" icon={<PlusOutlined />} style={{ marginBottom: 12 }} disabled={!canWrite} onClick={() => setReceiptOpen(true)}>บันทึกใบรับ-ส่งเอกสาร</Button><ReceiptTable rows={data.receipts} client={c} /></> },
            { key: 'missing', label: `เอกสารค้าง${openMissing.length ? ` (${openMissing.length})` : ''}`, children: missingTab },
          ] : []),
          ...(m4 ? [{ key: 'monthly', label: 'งานรายเดือน', children: monthlyTab }] : []),
          ...(m7 ? [{ key: 'finance', label: 'การเงิน', children: <Suspense fallback={<Card loading bordered={false} />}><ClientFinance clientId={c.id} /></Suspense> }] : []),
          ...(m5 ? [{ key: 'yearly', label: `ปิดงบปี ${data.fy + 543}`, children: yearlyTab }] : []),
        ]} />
      </Card>
      <Modal open={editing} title="แก้ไขข้อมูลบริษัท" footer={null} onCancel={() => setEditing(false)} width={900} destroyOnClose>
        <ClientForm initial={c} groupId={y.group_id} onCancel={() => setEditing(false)} onDone={() => { setEditing(false); reload(); }} />
      </Modal>
      {m3 && <ReceiptModal open={receiptOpen} onClose={() => setReceiptOpen(false)} clients={[c]} clientId={c.id} onDone={(no) => { setReceiptOpen(false); message.success(`บันทึกแล้ว เลขที่ ${no}`); reload(); }} />}
      <MonthlyDrawer row={mEdit} period={mEdit?.m.period ?? ''} onClose={() => setMEdit(null)} onSaved={() => { setMEdit(null); reload(); }} />
    </>
  );
}

/* ====================== เอกสารค้าง (ใช้ทั้งใน Profile และหน้ารับ-ส่ง) ====================== */
export function MissingTable({ rows, onChange, hideClient, clientId, clients }: { rows: any[]; onChange: () => void; hideClient?: boolean; clientId?: string; clients?: ClientRow[] }) {
  const meta = useMeta();
  const [adding, setAdding] = useState(false);
  const { message } = App.useApp();
  const canWrite = useCanWrite();
  const nav = useNavigate();
  const name = (id: string) => { const c = clients?.find((x) => x.id === id); return c ? clientName(c) : ''; };
  const add = async (v: any) => {
    try {
      await api.post('/work/missing', { ...v, client_id: clientId ?? v.client_id, period: v.period?.format('YYYY-MM'), due_date: v.due_date?.format('YYYY-MM-DD') });
      setAdding(false); onChange();
    } catch (e) { message.error(errMsg(e)); }
  };
  const toggle = async (m: any) => { try { await api.patch(`/work/missing/${m.id}`, { done: !m.done }); onChange(); } catch (e) { message.error(errMsg(e)); } };
  const del = async (m: any) => { try { await api.del(`/work/missing/${m.id}`); onChange(); } catch (e) { message.error(errMsg(e)); } };
  return (
    <>
      <Space style={{ marginBottom: 12 }}><Button icon={<PlusOutlined />} onClick={() => setAdding(true)} disabled={!canWrite}>เพิ่มรายการที่ขาด</Button></Space>
      <Table size="small" rowKey="id" dataSource={rows} pagination={{ pageSize: 50, hideOnSinglePage: true }} locale={{ emptyText: 'ไม่มีเอกสารค้าง' }} scroll={{ x: 680 }}
        columns={[
          { title: 'ได้รับแล้ว', key: 'ok', width: 80, align: 'center', render: (_: unknown, m: any) => <Checkbox checked={!!m.done} onChange={() => toggle(m)} disabled={!canWrite} aria-label="ได้รับแล้ว" /> },
          ...(hideClient ? [] : [{ title: 'บริษัท', key: 'c', render: (_: unknown, m: any) => <Typography.Link onClick={() => nav(`/clients/${m.client_id}`)}>{name(m.client_id)}</Typography.Link> }]),
          { title: 'รายการ', dataIndex: 'item', render: (v: string, m: any) => <span style={{ textDecoration: m.done ? 'line-through' : undefined, opacity: m.done ? 0.6 : 1 }}>{v}</span> },
          { title: 'งวด', dataIndex: 'period', render: (v: string) => (v ? periodLabel(v) : '–') },
          { title: 'กำหนดส่ง', dataIndex: 'due_date', render: (v: string, m: any) => (v ? <Tag color={m.done ? 'default' : v < (meta?.today ?? '') ? 'red' : 'gold'}>{thDate(v)}</Tag> : '–') },
          { title: 'อ้างอิง', dataIndex: 'ref', responsive: ['md'] },
          { title: 'บันทึกโดย', dataIndex: 'created_by', responsive: ['lg'] },
          { title: '', key: 'x', width: 44, render: (_: unknown, m: any) => canWrite && <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => del(m)} aria-label="ลบ" /> },
        ]} />
      <FormModal open={adding} title="เพิ่มรายการเอกสารที่ขาด" onCancel={() => setAdding(false)} onFinish={add} okText="เพิ่มรายการ"
        initialValues={{ period: dayjs((meta?.defaultPeriod ?? dayjs().format('YYYY-MM')) + '-01'), due_date: dayjs(meta?.today).add(7, 'day') }}>
        {!clientId && <Form.Item name="client_id" label="บริษัท" rules={[{ required: true, message: 'เลือกบริษัท' }]}><Select showSearch optionFilterProp="label" options={clients?.filter((c) => c.active).map((c) => ({ value: c.id, label: clientName(c) }))} /></Form.Item>}
        <Form.Item name="item" label="รายการเอกสาร" rules={[{ required: true, message: 'กรอกรายการ' }]}><Input placeholder="เช่น ใบกำกับภาษีซื้อ ร้าน ก." /></Form.Item>
        <Space wrap>
          <Form.Item name="period" label="งวด"><DatePicker picker="month" format="MMM BBBB" /></Form.Item>
          <Form.Item name="due_date" label="กำหนดส่ง"><ThDate /></Form.Item>
          <Form.Item name="ref" label="อ้างอิง (ถ้ามี)"><Input placeholder="เลขที่ใบรับ" /></Form.Item>
        </Space>
      </FormModal>
    </>
  );
}

/* ====================== ตั้งค่างานบัญชี ====================== */
function SeriesPreview({ preview }: { preview: (p: string, fmt: string, n: number) => string }) {
  const f = Form.useFormInstance();
  const v = Form.useWatch([], f);
  return <><Typography.Text type="secondary">ตัวอย่าง: </Typography.Text><Typography.Text code>{preview(v?.prefix, v?.fmt, v?.next)}</Typography.Text></>;
}
export function Settings() {
  const manager = useManager();
  const canWrite = useCanWrite() && manager;
  const [sp, setSp] = useSearchParams();
  const series = useLoad<{ series: any[] }>('/work/series');
  const meta = useMeta();
  const m5 = useModule('M5');
  const m3s = useModule('M3');
  const ownerEdit = useAuth().me?.tenant?.role === 'owner' && useCanWrite();
  const { message } = App.useApp();
  const [editS, setEditS] = useState<any | null>(null);
  const [editA, setEditA] = useState<any | null>(null);
  const tab = sp.get('tab') ?? (m5 ? 'groups' : 'numbering');
  const [fy, setFy] = useState<number | null>(Number(sp.get('fy')) || null);
  const year = fy ?? meta?.defaultFy ?? null;
  const saveS = async (v: any) => {
    try { await api.put('/work/series', { firm_id: editS.firm_id, doc_type: editS.doc_type, ...v }); setEditS(null); series.reload(); message.success('บันทึกแล้ว'); } catch (e) { message.error(errMsg(e)); }
  };
  const saveA = async (v: any) => {
    try {
      if (editA.id) await api.put(`/work/auditors/${editA.id}`, v); else await api.post('/work/auditors', v);
      setEditA(null); reloadMeta(); message.success('บันทึกแล้ว');
    } catch (e) { message.error(errMsg(e)); }
  };
  const preview = (p: string, fmt: string, n: number) => {
    const d = meta?.today ?? '2026-01-01', be = String(Number(d.slice(0, 4)) + 543);
    return (fmt || '').replace(/\{P\}/g, p || '').replace(/\{YYYY\}/g, be).replace(/\{YY\}/g, be.slice(2)).replace(/\{MM\}/g, d.slice(5, 7)).replace(/\{(#+)\}/, (_, h: string) => String(n || 1).padStart(h.length, '0'));
  };
  const years = meta ? [meta.defaultFy + 1, meta.defaultFy, meta.defaultFy - 1] : [];
  return (
    <>
      <PageHead title="ตั้งค่างานบัญชี" sub={manager ? 'รอบปิดงบ Incentive เลขที่เอกสาร และผู้สอบบัญชี' : 'ดูได้อย่างเดียว เฉพาะเจ้าของและผู้ดูแลแก้ไขได้ (เลือกรอบให้ลูกค้าได้)'} />
      <Card>
        <Tabs activeKey={tab} onChange={(k) => setSp({ tab: k })} items={[
          ...(m5 ? [{ key: 'groups', label: 'รอบปิดงบ', children: (
            <>
              <Space style={{ marginBottom: 12 }}><Typography.Text>งบปี</Typography.Text><Select value={year ?? undefined} onChange={setFy} style={{ width: 120 }} options={years.map((y) => ({ value: y, label: String(y + 543) }))} aria-label="ปีบัญชี" /></Space>
              {year && <GroupsPanel key={year} fy={year} />}
            </>
          ) }] : []),
          ...(m5 ? [{ key: 'incentive', label: 'Incentive ปิดงบเร็ว', children: <IncentiveSettings canEdit={ownerEdit} /> }] : []),
          ...(m3s ? [{ key: 'docreq', label: 'ขอเอกสารรายเดือน', children: <Suspense fallback={<Card loading bordered={false} />}><DocreqSettings /></Suspense> }] : []),
          { key: 'numbering', label: 'เลขที่เอกสาร', children: (
            <>
              <Table size="small" rowKey={(r) => r.firm_id + r.doc_type} loading={series.loading} dataSource={series.data?.series} pagination={false} scroll={{ x: 700 }} columns={[
                { title: 'บ.บัญชี', dataIndex: 'firm_name' },
                { title: 'ประเภทเอกสาร', dataIndex: 'doc_name' },
                { title: 'อักษรนำหน้า', dataIndex: 'prefix' },
                { title: 'รูปแบบเลขที่', dataIndex: 'fmt', render: (v: string) => <Typography.Text code>{v}</Typography.Text> },
                { title: 'เริ่มนับใหม่', dataIndex: 'reset', render: (v: string) => RESETS.find((x) => x.id === v)?.name },
                { title: 'ตัวอย่างเลขที่ถัดไป', key: 'n', render: (_: unknown, r: any) => <Typography.Text strong code>{preview(r.prefix, r.fmt, r.next)}</Typography.Text> },
                { title: '', key: 'e', render: (_: unknown, r: any) => <Button size="small" icon={<EditOutlined />} disabled={!canWrite} onClick={() => setEditS(r)}>แก้ไข</Button> },
              ]} />
              <Typography.Paragraph type="secondary" style={{ marginTop: 12 }}>รหัสในรูปแบบ: {'{P}'} อักษรนำหน้า · {'{YYYY}'} ปี พ.ศ. 4 หลัก · {'{YY}'} ปี พ.ศ. 2 หลัก · {'{MM}'} เดือน · {'{###}'} เลขรัน (จำนวน # คือจำนวนหลัก) · เอกสารขาย (QT/IV/RC ฯลฯ) จะเพิ่มในเฟส 2</Typography.Paragraph>
            </>
          ) },
          { key: 'auditors', label: 'ผู้สอบบัญชี', children: (
            <>
              <Button size="small" icon={<PlusOutlined />} disabled={!canWrite} onClick={() => setEditA({})} style={{ marginBottom: 12 }}>เพิ่มผู้สอบบัญชี</Button>
              <Table size="small" rowKey="id" dataSource={meta?.auditors} pagination={false} locale={{ emptyText: 'ยังไม่มีผู้สอบบัญชี' }} columns={[
                { title: 'ชื่อ', dataIndex: 'name', render: (v: string, a: any) => <span style={{ opacity: a.active ? 1 : 0.5 }}>{v}{a.active ? '' : ' (ไม่ใช้งาน)'}</span> },
                { title: 'เลขทะเบียน', dataIndex: 'license_no' },
                { title: 'บริษัท', key: 'co', render: (_: unknown, a: any) => a.company ? <Space direction="vertical" size={0}><span>{a.company}</span>{a.company_tax_id && <Typography.Text type="secondary" style={{ fontSize: 12 }}>เลขนิติ {a.company_tax_id}</Typography.Text>}</Space> : '–' },
                { title: 'เบอร์โทร', dataIndex: 'phone', render: (v: string | null) => v || '–' },
                ...(manager ? [{ title: 'เลขบัตรประชาชน', dataIndex: 'id_card', render: (v: string | null) => v ? `${v.slice(0, 1)}-${v.slice(1, 5)}-xxxxx-${v.slice(10, 12)}-${v.slice(12)}` : '–' }] : []),
                { title: '', key: 'e', render: (_: unknown, a: any) => <Button size="small" icon={<EditOutlined />} disabled={!canWrite} onClick={() => setEditA(a)} aria-label="แก้ไข" /> },
              ]} scroll={{ x: 800 }}
                expandable={{ rowExpandable: (a: any) => !!a.address, expandedRowRender: (a: any) => <Typography.Text type="secondary">ที่อยู่: {a.address}</Typography.Text> }} />
            </>
          ) },
        ]} />
      </Card>
      <FormModal open={!!editS} title={`เลขที่${editS?.doc_name ?? ''} · ${editS?.firm_name ?? ''}`} onCancel={() => setEditS(null)} onFinish={saveS}
        initialValues={editS ? { prefix: editS.prefix, fmt: editS.fmt, reset: editS.reset, next: editS.next } : undefined}>
        <Row gutter={12}>
          <Col span={8}><Form.Item name="prefix" label="อักษรนำหน้า {P}" rules={[{ required: true }]}><Input maxLength={10} /></Form.Item></Col>
          <Col span={16}><Form.Item name="fmt" label="รูปแบบ" rules={[{ required: true }, { pattern: /\{#+\}/, message: 'ต้องมี {###}' }]}><Input /></Form.Item></Col>
          <Col span={12}><Form.Item name="reset" label="เริ่มนับใหม่"><Select options={RESETS.map((r) => ({ value: r.id, label: r.name }))} /></Form.Item></Col>
          <Col span={12}><Form.Item name="next" label="เลขรันถัดไป (รอบนี้)"><InputNumber min={1} style={{ width: '100%' }} /></Form.Item></Col>
        </Row>
        <SeriesPreview preview={preview} />
      </FormModal>
      <FormModal width={680} open={!!editA} title={editA?.id ? 'แก้ไขผู้สอบบัญชี' : 'เพิ่มผู้สอบบัญชี'} onCancel={() => setEditA(null)} onFinish={saveA}
        initialValues={editA?.id ? { ...editA, active: !!editA.active } : { active: true }}>
        <Row gutter={12}>
          <Col xs={24} md={12}><Form.Item name="name" label="ชื่อ-นามสกุล" rules={[{ required: true, message: 'กรอกชื่อ' }]}><Input autoComplete={NO_AUTOFILL} /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="license_no" label="เลขทะเบียนผู้สอบบัญชี"><Input autoComplete={NO_AUTOFILL} /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="id_card" label="เลขบัตรประชาชน" rules={[{ pattern: /^\d{13}$/, message: 'ตัวเลข 13 หลัก' }]} normalize={(v: string) => v?.replace(/[^\d]/g, '')}><Input inputMode="numeric" maxLength={20} autoComplete={NO_AUTOFILL} /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="phone" label="เบอร์โทร"><Input inputMode="tel" autoComplete={NO_AUTOFILL} /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="company" label="บริษัท (สำนักงานสอบบัญชี)"><Input autoComplete={NO_AUTOFILL} /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="company_tax_id" label="เลขทะเบียนนิติบุคคล" rules={[{ pattern: /^\d{13}$/, message: 'ตัวเลข 13 หลัก' }]} normalize={(v: string) => v?.replace(/[^\d]/g, '')}><Input inputMode="numeric" maxLength={20} autoComplete={NO_AUTOFILL} /></Form.Item></Col>
          <Col span={24}><Form.Item name="address" label="ที่อยู่"><Input.TextArea rows={2} autoComplete={NO_AUTOFILL} /></Form.Item></Col>
        </Row>
        {editA?.id && <Form.Item name="active" label="ใช้งาน" valuePropName="checked"><Switch /></Form.Item>}
      </FormModal>
    </>
  );
}


/* ---------- ตั้งค่า Incentive ปิดงบเร็ว (แก้ได้เฉพาะเจ้าของ) ---------- */
function IncentiveSettings({ canEdit }: { canEdit: boolean }) {
  const { data, loading, reload } = useLoad<{ rates: Record<string, number>; defaults: Record<string, number> }>('/work/incentive');
  const { message } = App.useApp();
  const [vals, setVals] = useState<Record<number, number | null>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data) setVals(Object.fromEntries(MONTH_SHORT.map((_, i) => [i + 1, data.rates[i + 1] ?? null])));
  }, [data]);
  const save = async () => {
    setSaving(true);
    try {
      const rates = Object.fromEntries(Object.entries(vals).filter(([, v]) => v && v > 0));
      await api.put('/work/incentive', { rates });
      message.success('บันทึก Incentive แล้ว');
      reload();
    } catch (e) { message.error(errMsg(e)); } finally { setSaving(false); }
  };
  if (loading && !data) return <Card loading bordered={false} />;
  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
        เงินรางวัลต่อราย ให้ผู้ปิดงบ ตามเดือนที่ลูกค้ายื่นครบทุกแบบ (ปล่อยว่าง = ไม่มี Incentive เดือนนั้น) · ใช้คำนวณในหน้า ปิดงบประจำปี → Incentive ปิดงบเร็ว
        {!canEdit && ' · แก้ไขได้เฉพาะเจ้าของสำนักงาน'}
      </Typography.Paragraph>
      <Row gutter={[12, 12]} style={{ maxWidth: 720 }}>
        {MONTH_SHORT.map((m, i) => (
          <Col xs={12} sm={8} md={6} key={m}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>ยื่นครบเดือน {m}</Typography.Text>
            <InputNumber
              aria-label={`Incentive เดือน ${m}`} min={0} max={1000000} step={50} style={{ width: '100%' }} addonAfter="บาท" disabled={!canEdit}
              value={vals[i + 1] ?? null} onChange={(v) => setVals((x) => ({ ...x, [i + 1]: v as number | null }))}
              formatter={(v) => (v === undefined || v === null || String(v) === '' ? '' : Number(v).toLocaleString('th-TH'))} parser={(v) => Number((v ?? '').replace(/[^\d]/g, '')) as any}
            />
          </Col>
        ))}
      </Row>
      {canEdit && (
        <Space>
          <Button type="primary" loading={saving} onClick={save}>บันทึก</Button>
          <Button onClick={() => data && setVals(Object.fromEntries(MONTH_SHORT.map((_, i) => [i + 1, data.defaults[i + 1] ?? null])))}>ใช้ค่าเริ่มต้น</Button>
        </Space>
      )}
    </Space>
  );
}
