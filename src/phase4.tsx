// เฟส 4: ปฏิทินกำหนดยื่น, Dashboard เจ้าของ, คู่มือการใช้งาน
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Badge, Button, Calendar, Card, Col, Collapse, Empty, Grid, List, Progress, Row, Segmented, Select, Space, Statistic, Steps, Table, Tag, Tooltip, Typography } from 'antd';
import { CheckCircleOutlined, CopyOutlined, LeftOutlined, RightOutlined, WarningOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { useAuth } from './auth';
import { PageHead } from './shell';
import { useFirmPath, useLoad, useManager, useMeta, userName } from './hooks';
import { copyText } from './ui';
import { baht, clientName, periodLabel, thDate } from '../shared/accounting';
import { monLabel } from '../shared/km';

/* ====================== ปฏิทินกำหนดยื่น ====================== */
interface CalEvent { date: string; kind: 'monthly' | 'form' | 'plan' | 'follow' | 'missing' | 'billing' | 'docreq'; title: string; detail: string; client_id: string | null; owner_id: string | null; done: boolean; late: boolean; href: string }
const KIND: Record<CalEvent['kind'], { label: string; color: string }> = {
  monthly: { label: 'ภาษีรายเดือน', color: '#1677ff' },
  form: { label: 'กำหนดยื่นงบ/แบบ', color: '#722ed1' },
  plan: { label: 'นัดยื่น', color: '#13a8a8' },
  follow: { label: 'ติดตามลูกค้า', color: '#d48806' },
  missing: { label: 'ตามเอกสาร', color: '#cf1322' },
  billing: { label: 'ครบกำหนดชำระ', color: '#389e0d' },
  docreq: { label: 'กำหนดส่งเอกสาร', color: '#08979c' },
};
interface DayGroup { date: string; key: string; kind: CalEvent['kind']; title: string; items: CalEvent[] }
/** รวมเหตุการณ์ชื่อเดียวกันในวันเดียวกัน (เช่น ภาษีรายเดือนของลูกค้าทุกราย) */
function groupDay(evs: CalEvent[]): DayGroup[] {
  const m = new Map<string, DayGroup>();
  for (const e of evs) {
    const k = `${e.date}|${e.kind}|${e.title}`;
    const g = m.get(k) ?? { date: e.date, key: k, kind: e.kind, title: e.title, items: [] };
    g.items.push(e); m.set(k, g);
  }
  return [...m.values()];
}

export function CalendarPage() {
  const meta = useMeta();
  const { me } = useAuth();
  const nav = useNavigate();
  const screens = Grid.useBreakpoint();
  const [month, setMonth] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [who, setWho] = useState<'all' | 'mine'>('all');
  const [kinds, setKinds] = useState<CalEvent['kind'][]>([]);
  const [sp, setSp] = useSearchParams();
  const client = sp.get('client') || undefined;
  const clients = useLoad<{ clients: { id: string; prefix: string; name: string }[] }>('/work/clients');
  const m = month ?? meta?.today.slice(0, 7) ?? null;
  const { data, loading } = useLoad<{ month: string; today: string; events: CalEvent[] }>(useFirmPath(m ? `/work/calendar?month=${m}` : null));
  const uid = me?.user.id;
  const evs = (data?.events ?? []).filter((e) => (who === 'all' || e.owner_id === uid) && (!kinds.length || kinds.includes(e.kind)) && (!client || e.client_id === client));
  const byDate = useMemo(() => { const x = new Map<string, CalEvent[]>(); evs.forEach((e) => x.set(e.date, [...(x.get(e.date) ?? []), e])); return x; }, [evs]);
  const today = data?.today ?? meta?.today ?? '';
  const sel = day && day.startsWith(m ?? '') ? day : null;
  const listDays = sel ? [sel] : [...byDate.keys()].sort();
  const late = evs.filter((e) => e.late && !e.done).length;
  const shift = (n: number) => { const d = dayjs(`${m}-01`).add(n, 'month'); setMonth(d.format('YYYY-MM')); setDay(null); };
  const value = dayjs(sel ?? (today.startsWith(m ?? '-') ? today : `${m}-01`));
  return (
    <>
      <PageHead title="ปฏิทินกำหนดยื่น" sub="กำหนดยื่นภาษีรายเดือน งบการเงินและแบบประจำปี นัดยื่น งานติดตามลูกค้า และเอกสารที่ต้องตาม"
        extra={<Segmented value={who} onChange={(v) => setWho(v as 'all' | 'mine')} options={[{ value: 'all', label: 'ทั้งสำนักงาน' }, { value: 'mine', label: 'งานของฉัน' }]} />} />
      <Card size="small" style={{ marginBottom: 12 }}>
        <Space wrap>
          <Button icon={<LeftOutlined />} onClick={() => shift(-1)} aria-label="เดือนก่อน" />
          <Typography.Text strong style={{ minWidth: 150, display: 'inline-block', textAlign: 'center' }}>{m ? monLabel(m) : ''}</Typography.Text>
          <Button icon={<RightOutlined />} onClick={() => shift(1)} aria-label="เดือนถัดไป" />
          <Button onClick={() => { setMonth(today.slice(0, 7)); setDay(today); }}>วันนี้</Button>
          <Select mode="multiple" allowClear placeholder="ทุกประเภท" value={kinds} onChange={setKinds} style={{ minWidth: 220 }} aria-label="ประเภท"
            options={(Object.keys(KIND) as CalEvent['kind'][]).map((k) => ({ value: k, label: <Space size={4}><Badge color={KIND[k].color} />{KIND[k].label}</Space> }))} />
          <Select showSearch allowClear placeholder="ทุกลูกค้า" value={client} onChange={(v) => setSp(v ? { client: v } : {})} style={{ minWidth: 220 }} optionFilterProp="label" aria-label="ลูกค้า"
            options={(clients.data?.clients ?? []).map((c) => ({ value: c.id, label: clientName(c) }))} />
          {late > 0 && <Tag icon={<WarningOutlined />} color="error">เลยกำหนด {late} รายการ</Tag>}
        </Space>
      </Card>
      <Row gutter={[12, 12]}>
        <Col xs={24} lg={14}>
          <Card size="small" loading={loading && !data}>
            <Calendar fullscreen={false} value={value} headerRender={() => null}
              onSelect={(d, info) => { if (info.source === 'date') setDay(d.format('YYYY-MM-DD') === sel ? null : d.format('YYYY-MM-DD')); }}
              cellRender={(d: Dayjs, info) => {
                if (info.type !== 'date' || d.format('YYYY-MM') !== m) return null;
                const list = byDate.get(d.format('YYYY-MM-DD')) ?? [];
                if (!list.length) return null;
                const open = list.filter((e) => !e.done), bad = open.some((e) => e.late);
                const ks = [...new Set(list.map((e) => e.kind))];
                return (
                  <Tooltip title={groupDay(list).map((g) => `${g.title}${g.items.length > 1 ? ` (${g.items.filter((e) => !e.done).length}/${g.items.length} ยังไม่เสร็จ)` : ''}`).join('\n')}>
                    <div style={{ display: 'flex', gap: 2, justifyContent: 'center', marginTop: 2 }}>
                      {ks.slice(0, 4).map((k) => <span key={k} style={{ width: 6, height: 6, borderRadius: 3, background: KIND[k].color }} />)}
                    </div>
                    {open.length > 0 && <div style={{ fontSize: 10, lineHeight: '12px', color: bad ? '#cf1322' : '#8c8c8c' }}>{open.length}</div>}
                  </Tooltip>
                );
              }} />
            <Space wrap size={12} style={{ marginTop: 8 }}>
              {(Object.keys(KIND) as CalEvent['kind'][]).map((k) => <Space key={k} size={4}><Badge color={KIND[k].color} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{KIND[k].label}</Typography.Text></Space>)}
            </Space>
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card size="small" title={sel ? thDate(sel) : `ทั้งเดือน${m ? monLabel(m) : ''}`} extra={sel && <Button size="small" type="link" onClick={() => setDay(null)}>ดูทั้งเดือน</Button>}
            styles={{ body: { maxHeight: screens.lg ? 560 : undefined, overflowY: 'auto' } }}>
            {listDays.every((d) => !(byDate.get(d) ?? []).length) ? <Empty description={sel ? 'ไม่มีกำหนดการวันนี้' : 'ไม่มีกำหนดการเดือนนี้'} /> : listDays.map((d) => (
              <div key={d} style={{ marginBottom: 12 }}>
                {!sel && <Typography.Text strong style={{ color: d === today ? '#0f6b4f' : undefined }}>{thDate(d)}{d === today ? ' · วันนี้' : ''}</Typography.Text>}
                <List size="small" dataSource={groupDay(byDate.get(d) ?? [])} renderItem={(g) => {
                  const open = g.items.filter((e) => !e.done), bad = open.some((e) => e.late);
                  return (
                    <List.Item style={{ display: 'block', paddingInline: 0 }}>
                      <Space align="start">
                        <Badge color={KIND[g.kind].color} style={{ marginTop: 4 }} />
                        <div>
                          <Typography.Text strong>{g.title}</Typography.Text>{' '}
                          {g.items.length > 1
                            ? <Tag color={!open.length ? 'success' : bad ? 'error' : 'processing'}>{!open.length ? 'เสร็จครบ' : `ยังไม่เสร็จ ${open.length}/${g.items.length}`}</Tag>
                            : g.items[0].done ? <Tag icon={<CheckCircleOutlined />} color="success">เสร็จแล้ว</Tag> : g.items[0].late ? <Tag color="error">เลยกำหนด</Tag> : null}
                          <div>
                            {(g.items.length > 1 ? open.slice(0, 8) : g.items).map((e) => (
                              <div key={e.detail + e.client_id}>
                                <Typography.Link style={{ fontSize: 13 }} onClick={() => nav(e.href)}>{e.detail}</Typography.Link>
                                {e.owner_id && <Typography.Text type="secondary" style={{ fontSize: 12 }}> · {userName(meta, e.owner_id)}</Typography.Text>}
                              </div>
                            ))}
                            {g.items.length > 1 && open.length > 8 && <Typography.Link style={{ fontSize: 12 }} onClick={() => nav(g.items[0].href)}>และอีก {open.length - 8} ราย →</Typography.Link>}
                          </div>
                        </div>
                      </Space>
                    </List.Item>
                  );
                }} />
              </div>
            ))}
          </Card>
        </Col>
      </Row>
    </>
  );
}

/* ====================== Dashboard เจ้าของ ====================== */
interface OwnerData {
  year: number; cur: string; fy: number; today: string;
  totals: { clients: number; monthlyFee: number; billed: number; collected: number; outstanding: number; unassigned: number; yearlyDone: number; overdue: number };
  byMonth: { period: string; fee: number; got: number; outstanding: number; done: number; total: number; tax: number }[];
  unpaid: { client_id: string; name: string; owner_id: string | null; periods: string[]; amount: number; line_group: string | null }[];
  people: { id: string; name: string; role: string; clients: number; fee: number; monthlyOpen: number; returned: number; reviewQ: number; yearlyOpen: number; overdue: number }[];
}
const kBaht = (s: number) => { const b = s / 100; return b >= 1e6 ? `${(b / 1e6).toFixed(2)} ล.` : b >= 1e4 ? `${(b / 1e3).toFixed(0)}k` : b.toLocaleString('th-TH'); };

export function OwnerDashboard() {
  const meta = useMeta();
  const nav = useNavigate();
  const manager = useManager();
  const [year, setYear] = useState<number | null>(null);
  const y = year ?? (meta ? Number(meta.today.slice(0, 4)) : null);
  const { data, loading } = useLoad<OwnerData>(useFirmPath(y && manager ? `/work/owner?year=${y}` : null));
  if (!manager) return <Alert type="info" showIcon message="หน้านี้สำหรับเจ้าของและผู้ดูแลสำนักงาน" />;
  const t = data?.totals;
  const rate = t && t.billed ? Math.round((t.collected / t.billed) * 100) : 0;
  const max = Math.max(1, ...(data?.byMonth ?? []).map((x) => x.fee));
  const reminder = (u: OwnerData['unpaid'][number]) => `เรียน ${u.name}\nสำนักงานขอแจ้งค่าบริการทำบัญชีค้างชำระ ${u.periods.map(periodLabel).join(', ')} รวม ${baht(u.amount)} บาท\nรบกวนโอนชำระและส่งสลิปในกลุ่มนี้ ขอบคุณค่ะ`;
  const years = meta ? [0, 1, 2].map((i) => Number(meta.today.slice(0, 4)) - i) : [];
  return (
    <>
      <PageHead title="Dashboard" sub={`รายได้ค่าบริการ การเก็บเงิน และภาระงานของทีม · ปี ${(y ?? 0) + 543} ถึงงวด${data ? periodLabel(data.cur) : ''}`}
        extra={<Select value={y} onChange={setYear} style={{ width: 120 }} options={years.map((x) => ({ value: x, label: `ปี ${x + 543}` }))} aria-label="ปี" />} />
      <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
        <Col xs={12} md={6}><Card size="small" loading={loading && !data}><Statistic title="ค่าบริการต่อเดือน (สุทธิ)" value={t ? baht(t.monthlyFee) : '–'} suffix="บาท" /><Typography.Text type="secondary">ลูกค้า {t?.clients ?? 0} ราย</Typography.Text></Card></Col>
        <Col xs={12} md={6}><Card size="small" loading={loading && !data}><Statistic title="เก็บแล้วปีนี้" value={t ? baht(t.collected) : '–'} suffix="บาท" valueStyle={{ color: '#0f6b4f' }} /><Progress percent={rate} size="small" showInfo={false} strokeColor="#0f6b4f" /><Typography.Text type="secondary">{rate}% ของที่ต้องเก็บ {t ? baht(t.billed) : ''}</Typography.Text></Card></Col>
        <Col xs={12} md={6}><Card size="small" loading={loading && !data} hoverable onClick={() => document.getElementById('unpaid')?.scrollIntoView({ behavior: 'smooth' })}><Statistic title="ค้างเก็บ" value={t ? baht(t.outstanding) : '–'} suffix="บาท" valueStyle={{ color: t?.outstanding ? '#cf1322' : undefined }} /><Typography.Text type="secondary">{data?.unpaid.length ?? 0} ราย</Typography.Text></Card></Col>
        <Col xs={12} md={6}><Card size="small" loading={loading && !data}><Statistic title={`ปิดงบปี ${(data?.fy ?? 0) + 543} เสร็จ`} value={t?.yearlyDone ?? 0} suffix={`/ ${t?.clients ?? 0}`} /><Typography.Text type={t?.overdue ? 'danger' : 'secondary'}>งานเลยกำหนดทั้งสำนักงาน {t?.overdue ?? 0}</Typography.Text></Card></Col>
      </Row>
      {!!t?.unassigned && <Alert style={{ marginBottom: 12 }} type="warning" showIcon message={`มีลูกค้า ${t.unassigned} รายที่ยังไม่มีผู้รับผิดชอบ`} action={<Button size="small" onClick={() => nav('/clients')}>ไปที่รายชื่อลูกค้า</Button>} />}
      <Card size="small" title="ค่าบริการรายเดือน: ต้องเก็บ / เก็บแล้ว" style={{ marginBottom: 12 }} loading={loading && !data}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 180, overflowX: 'auto', paddingBottom: 4 }}>
          {(data?.byMonth ?? []).map((x) => (
            <Tooltip key={x.period} title={<>{periodLabel(x.period)}<br />ต้องเก็บ {baht(x.fee)} · เก็บแล้ว {baht(x.got)}<br />ค้าง {baht(x.outstanding)} · ปิดงานภาษี {x.done}/{x.total}</>}>
              <div style={{ flex: '1 0 34px', display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                <Typography.Text style={{ fontSize: 10 }} type="secondary">{kBaht(x.got)}</Typography.Text>
                <div style={{ width: '70%', height: `${(x.fee / max) * 130}px`, minHeight: 2, background: '#f0d9d6', borderRadius: '3px 3px 0 0', position: 'relative', overflow: 'hidden' }}>
                  <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: `${x.fee ? (x.got / x.fee) * 100 : 0}%`, background: '#0f6b4f' }} />
                </div>
                <Typography.Text style={{ fontSize: 11 }}>{periodLabel(x.period).split(' ')[0]}</Typography.Text>
              </div>
            </Tooltip>
          ))}
          {data && !data.byMonth.length && <Empty description="ยังไม่มีงวดในปีนี้" style={{ margin: 'auto' }} />}
        </div>
        <Space size={16}><Space size={4}><span style={{ width: 10, height: 10, background: '#0f6b4f', display: 'inline-block' }} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>เก็บแล้ว</Typography.Text></Space><Space size={4}><span style={{ width: 10, height: 10, background: '#f0d9d6', display: 'inline-block' }} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>ค้างเก็บ</Typography.Text></Space></Space>
      </Card>
      <Row gutter={[12, 12]}>
        <Col xs={24} xl={12}>
          <Card size="small" title="ภาระงานของทีม (งวดปัจจุบัน)" styles={{ body: { padding: 0 } }}>
            <Table size="small" rowKey="id" pagination={false} dataSource={data?.people ?? []} scroll={{ x: 560 }} columns={[
              { title: 'ชื่อ', dataIndex: 'name', render: (v: string, p) => <span>{v}{p.role !== 'staff' && <Typography.Text type="secondary" style={{ fontSize: 11 }}> · ผู้ดูแล</Typography.Text>}</span> },
              { title: 'ลูกค้า', dataIndex: 'clients', width: 64, align: 'right' },
              { title: 'ค่าบริการ/ด.', dataIndex: 'fee', width: 96, align: 'right', render: (v: number) => baht(v) },
              { title: 'ภาษีค้าง', dataIndex: 'monthlyOpen', width: 72, align: 'right', render: (v: number, p) => <span>{v}{p.returned ? <Tag color="error" style={{ marginInlineStart: 4 }}>ตีกลับ {p.returned}</Tag> : null}</span> },
              { title: 'รอตรวจ', dataIndex: 'reviewQ', width: 66, align: 'right', render: (v: number) => (v ? <Tag color="processing">{v}</Tag> : 0) },
              { title: 'งบค้าง', dataIndex: 'yearlyOpen', width: 64, align: 'right' },
              { title: 'เลยกำหนด', dataIndex: 'overdue', width: 76, align: 'right', render: (v: number) => <Typography.Text type={v ? 'danger' : undefined}>{v}</Typography.Text> },
            ]} />
          </Card>
        </Col>
        <Col xs={24} xl={12}>
          <Card size="small" id="unpaid" title={`ลูกค้าค้างชำระค่าบริการ (${data?.unpaid.length ?? 0})`} styles={{ body: { padding: 0 } }}>
            <Table size="small" rowKey="client_id" pagination={{ pageSize: 10, hideOnSinglePage: true }} dataSource={data?.unpaid ?? []} scroll={{ x: 520 }}
              locale={{ emptyText: <Empty description="ไม่มีลูกค้าค้างชำระ" /> }} columns={[
                { title: 'ลูกค้า', dataIndex: 'name', render: (v: string, u) => <><Typography.Link onClick={() => nav(`/clients/${u.client_id}`)}>{v}</Typography.Link><br /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{userName(meta, u.owner_id)}</Typography.Text></> },
                { title: 'งวดที่ค้าง', key: 'p', render: (_: unknown, u) => <Space size={2} wrap>{u.periods.map((p) => <Tag key={p} style={{ marginInlineEnd: 0 }}>{periodLabel(p).split(' ')[0]}</Tag>)}</Space> },
                { title: 'ยอดค้าง', dataIndex: 'amount', width: 100, align: 'right', render: (v: number) => <Typography.Text strong>{baht(v)}</Typography.Text> },
                { title: '', key: 'c', width: 44, render: (_: unknown, u) => <Tooltip title="คัดลอกข้อความทวงถาม"><Button size="small" type="text" icon={<CopyOutlined />} onClick={() => copyText(reminder(u))} aria-label="คัดลอกข้อความทวงถาม" /></Tooltip> },
              ]} />
          </Card>
        </Col>
      </Row>
      <Typography.Paragraph type="secondary" style={{ marginTop: 12, fontSize: 12 }}>ค่าบริการคิดจากค่าบริการปัจจุบันของลูกค้าหลังหัก ณ ที่จ่าย 3% และนับเฉพาะงวดตั้งแต่เพิ่มลูกค้าเข้าระบบ · ติ๊ก "ชำระแล้ว" ที่หน้างานประจำเดือนเพื่ออัปเดตยอดเก็บ</Typography.Paragraph>
    </>
  );
}

/* ====================== คู่มือการใช้งาน ====================== */
interface Sec { key: string; title: string; who?: string; steps?: string[]; tips?: string[]; show?: boolean }
export function Manual() {
  const { me } = useAuth();
  const manager = useManager();
  const mods = (me?.tenant?.modules ?? {}) as Record<string, boolean>;
  const nav = useNavigate();
  const secs: Sec[] = [
    { key: 'new', title: 'มีอะไรใหม่ (อัปเดต 10 ธ.ค. 2569)', tips: [
      'ปีทั้งเว็บแสดงเป็น พ.ศ. รวมปฏิทินเลือกวันที่ (พิมพ์วันที่เองได้ทั้ง พ.ศ. และ ค.ศ.)',
      'เมนู "บริษัทลูกค้า" เปลี่ยนชื่อเป็น "รายชื่อลูกค้า" มีการ์ดสรุป บริษัทรวม / รอบบัญชีปกติ / นอกรอบบัญชี, เลือกรอบเดือนภาษีที่แสดง และแถบเลือกดูตามประเภท ผู้สอบ ผู้ปฏิบัติงาน ผู้ทำบัญชี รอบปิดงบ',
      'เมนู "บุคคล" (ใต้ประกาศ): สรุปการมาทำงาน วันลา และคะแนนรายคนต่อรอบ ตั้งรอบรีเซตได้',
      'เมนูทีมและความรู้: เพิ่ม "คลังความรู้" (แยกหมวดหมู่ บอกผู้สร้างและวันที่) อยู่ในกลุ่ม "ความรู้" คู่กับคลังความรู้ภาษาอังกฤษ',
      'ลูกค้ามีช่อง "ผู้ทำบัญชี" เพิ่ม และ Profile แยกผู้รับผิดชอบ / ผู้ตรวจงาน / ผู้ปิดงบ คนละบรรทัด',
      'ฟอร์มลูกค้าไม่แสดงประวัติที่เบราว์เซอร์จำไว้แล้ว แต่ละช่องแนะนำเฉพาะข้อมูลของช่องนั้นจากลูกค้าที่มีอยู่ และเตือนเมื่อชื่อซ้ำ',
      'ย้ายลูกค้าไป บ.บัญชีอื่นได้โดยไม่ต้องสร้างใหม่ ระบบเก็บประวัติว่าเคยอยู่ บ.บัญชีไหน ตั้งแต่งวดไหน',
      'ขอเอกสาร: ตั้งรายลูกค้าได้ว่าขอทุกเดือนหรือปีละครั้ง พร้อมชุดเอกสารรายปีแยก (เดือนที่ไม่ได้ขอ ช่องเอกสารในงานประจำเดือนเป็น "ไม่มีรายการ")',
      'รอบปิดงบ: บริษัท = ประกาศหนังสือพิมพ์ → ประชุมผู้ถือหุ้น → สบช.3 → ภ.ง.ด.51 → ภ.ง.ด.50 → ภ.ธ.40 · บุคคลธรรมดา = ภ.ง.ด.94 → ภ.ง.ด.90 → ภ.ง.ด.91',
      'ตั้งอัตรา Incentive ปิดงบเร็วได้เอง (เฉพาะเจ้าของ) · ผู้สอบบัญชีมีเลขบัตรประชาชน บริษัท เลขนิติ ที่อยู่ เบอร์โทร',
      'เจ้าของสำนักงานแก้ไขอีเมลผู้ใช้และลบผู้ใช้ได้ พร้อมโอนลูกค้าที่ดูแลให้คนอื่น',
    ] },
    { key: 'start', title: 'เริ่มต้นใช้งาน (ตั้งค่าครั้งแรก)', who: 'เจ้าของ / ผู้ดูแล', show: manager, steps: [
      'เมนู บ.บัญชี: ตรวจชื่อ บ.บัญชีที่ใช้ออกเอกสาร (มีหลายบริษัทได้ เลือกดูทีละบริษัทจากแถบด้านบน)',
      'เมนู ผู้ใช้: เพิ่มพนักงาน ระบบให้รหัสผ่านชั่วคราว พนักงานต้องเปลี่ยนรหัสเมื่อเข้าครั้งแรก',
      'เมนู ตั้งค่างานบัญชี → แท็บรอบปิดงบ: สร้างรอบของงบแต่ละปีและใส่วันที่ของแต่ละแบบ (บริษัท 1–6 และบุคคลธรรมดา) ภ.ธ.40 ภ.ง.ด.94 ภ.ง.ด.91 เว้นว่างได้ถ้าไม่ต้องยื่น',
      'แท็บ Incentive ปิดงบเร็ว: ตั้งเงินรางวัลต่อรายตามเดือนที่ยื่นครบ (แก้ไขได้เฉพาะเจ้าของสำนักงาน ผู้อื่นดูได้)',
      'แท็บขอเอกสารรายเดือน: ตั้งวันที่ลูกค้าต้องส่ง ชุดเอกสารรายเดือน และชุดเอกสารรายปี',
      'แท็บเลขที่เอกสาร และแท็บผู้สอบบัญชี (ชื่อ เลขทะเบียน เลขบัตรประชาชน บริษัท เลขนิติบุคคล ที่อยู่ เบอร์โทร · เลขบัตรประชาชนเห็นเฉพาะเจ้าของ/ผู้ดูแล)',
      'เมนู รายชื่อลูกค้า: เพิ่มทีละรายหรือนำเข้าจาก Excel แล้วกำหนดผู้ปฏิบัติงาน (ผู้ทำ) ผู้ตรวจงาน ผู้สอบบัญชี และผู้ทำบัญชี',
    ] },
    { key: 'clients', title: 'รายชื่อลูกค้าและ Profile', show: mods.M2, steps: [
      'ด้านบนมีการ์ดสรุป บริษัทรวม / รอบบัญชีปกติ (สิ้นงวด 31 ธ.ค.) / นอกรอบบัญชี กดการ์ดเพื่อกรองตาราง ตัวเลขเปลี่ยนตามตัวกรองที่เลือก',
      'การ์ด "รอบเดือนภาษีที่แสดง": เลือกเดือนภาษีที่ต้องการดูสถานะในคอลัมน์ภาษี',
      'แถบ "เลือกดู": กรองตามประเภท (บจก. / หจก. / บุคคล / อื่นๆ) ผู้สอบ ผู้ปฏิบัติงาน ผู้ทำบัญชี รอบปิดงบ หรือ "เคยอยู่ บ.บัญชี" ทุกตัวมีตัวเลือก "ยังไม่ระบุ" ไว้หารายที่ยังไม่ได้กรอก กด "ล้างตัวกรอง" เพื่อกลับมาดูทั้งหมด',
      'ฟอร์มเพิ่ม/แก้ไขลูกค้า: พิมพ์ชื่อแล้วระบบแนะนำจากรายชื่อลูกค้า (เตือนถ้าชื่อซ้ำ) ช่องผู้ติดต่อ โทรศัพท์ อีเมล ที่อยู่ ก็แนะนำจากข้อมูลช่องเดียวกัน ช่องผู้สอบ/ผู้ปฏิบัติงาน/ผู้ทำบัญชี พิมพ์ค้นได้',
      'กดชื่อลูกค้าเพื่อเปิด Profile: ข้อมูลติดต่อ ผู้รับผิดชอบ ผู้ตรวจงาน ผู้ปิดงบ ผู้สอบ ผู้ทำบัญชี ประวัติการคุย ไฟล์ งานรายเดือน และปิดงบ อยู่ในหน้าเดียว',
      'บันทึกการคุยกับลูกค้าและใส่ "วันที่ต้องติดตาม" ระบบจะเตือนที่กระดิ่งและในปฏิทิน',
      'แนบไฟล์แยกหมวดและงวดได้ ดาวน์โหลดย้อนหลังได้ตลอด',
      'ย้ายลูกค้าไป บ.บัญชีอื่น: แก้ไขข้อมูล → เปลี่ยน "อยู่ภายใต้ บ.บัญชี" → เลือก "มีผลตั้งแต่งวด" ไม่ต้องสร้างลูกค้าใหม่ ประวัติงานเดิมอยู่ครบ เอกสารที่ออกแล้วยังเป็นของ บ.บัญชีเดิม',
      'ถ้าเลือกงวดที่มีผลเป็นเดือนข้างหน้า ลูกค้ายังอยู่ บ.บัญชีเดิมจนถึงงวดนั้น (ระบบย้ายให้เอง) ยกเลิกได้ที่ Profile → "ยกเลิกการย้าย" · ใบแจ้งหนี้รายเดือนของงวดก่อนย้ายออกในนาม บ.บัญชีเดิม',
      'Profile แสดง "ประวัติ บ.บัญชี" เป็นไทม์ไลน์ และหน้ารายชื่อลูกค้าบอกว่าเคยอยู่ บ.บัญชีไหน',
    ], tips: [
      'รอบบัญชี = วันสิ้นงวดบัญชีของลูกค้า (ตั้งครั้งเดียว) · รอบปิดงบ = ชุดงานของสำนักงานที่กำหนดวันยื่นของงบแต่ละปี (จัดใหม่ทุกปี)',
      'เปลี่ยน บ.บัญชีภายในเดือนเดียวกับที่สร้างลูกค้า ระบบถือว่าแก้ไขที่เลือกผิด ไม่นับเป็นการย้าย',
    ] },
    { key: 'intake', title: 'รับ-ส่งเอกสาร และขอเอกสาร', show: mods.M3, steps: [
      'กด "บันทึกใบรับ" เลือกลูกค้า ติ๊กรายการเอกสาร ต้นฉบับ/สำเนา จำนวน ระบบออกเลขที่ให้อัตโนมัติ',
      'พิมพ์ใบรับให้ลูกค้าเซ็นได้จากปุ่มพิมพ์',
      'เอกสารที่ลูกค้ายังไม่ส่ง ใส่ไว้ในแท็บ "เอกสารที่ยังไม่ได้รับ" แล้วกดคัดลอกข้อความทวงไปวางใน LINE',
      'ต้นเดือน เปิดแท็บ "ขอเอกสารรายเดือน" กด "คัดลอกข้อความขอ" แล้ววางในกลุ่ม LINE ของลูกค้า ระบบจำว่าขอแล้ว',
      'ใบรับ-ส่งเอกสารที่ระบุงวด ติ๊กเอกสารที่ได้รับให้อัตโนมัติ ที่เหลือกดติ๊กเองหรือกด "ไม่มีรายการ" ช่องเอกสารในงานประจำเดือนอัปเดตตาม',
      'ตั้งการขอเอกสารรายลูกค้า: Profile ลูกค้า → แท็บรับ-ส่งเอกสาร → "ตั้งค่าการขอเอกสาร" เลือก "ขอทุกเดือน" หรือ "ขอปีละครั้ง" และแก้รายการเอกสารเฉพาะรายได้',
      'ลูกค้าที่ขอปีละครั้ง: เลือกเดือนที่ขอ (ไม่เลือก = เดือนสิ้นรอบบัญชี) ลูกค้ารายนี้ขึ้นในรายการ แจ้งเตือน และปฏิทินเฉพาะงวดนั้น เดือนอื่นไม่นับว่าค้าง ใช้ชุดเอกสารรายปี ป้าย "รายปี" สีม่วงกำกับ',
    ] },
    { key: 'monthly', title: 'งานประจำเดือน (ภาษี) และผู้ทำ → ผู้ตรวจ', show: mods.M4, steps: [
      'เลือกงวด กด "รายละเอียด" ของลูกค้า กรอกยอดภาษีแต่ละแบบ ระบบคำนวณยอดรวมและยอดโอนให้',
      'กรอกเสร็จ กด "ส่งตรวจ" ผู้ตรวจจะได้รับแจ้งเตือนบนมือถือและที่กระดิ่ง (ช่องต้องตรวจ)',
      'ผู้ตรวจเปิดรายการเดียวกัน กด "อนุมัติ" หรือ "ตีกลับให้แก้" พร้อมเขียนสิ่งที่ต้องแก้ ผู้ทำจะได้รับแจ้งเตือน',
      'ผ่านการตรวจแล้ว จึงเปลี่ยนสถานะเป็นยื่นแล้ว/รอลูกค้าโอน ฯลฯ ได้ (ผู้ดูแลข้ามขั้นได้) ถ้าแก้ยอดหลังอนุมัติต้องส่งตรวจใหม่',
      'คัดลอกข้อความแจ้งยอดไปส่งลูกค้าใน LINE และติ๊ก "ชำระแล้ว" เมื่อได้รับค่าบริการ',
    ], tips: ['ผู้ตรวจของลูกค้าแต่ละราย กำหนดได้ที่ฟอร์มลูกค้า ถ้าไม่เลือก ผู้ดูแลสำนักงานทุกคนเป็นผู้ตรวจ'] },
    { key: 'yearly', title: 'ปิดงบประจำปี', show: mods.M5, steps: [
      'ตั้งวันที่ของแต่ละรอบที่ ตั้งค่างานบัญชี → รอบปิดงบ (หรือปุ่ม "ตั้งวันที่รอบปิดงบ") แล้วเลือกรอบให้ลูกค้าในหน้านี้หรือใน Profile',
      'แท็บกำหนดยื่นและผลค่าปรับ: ระบบคำนวณวันครบกำหนดของแต่ละแบบ บริษัท: ประกาศหนังสือพิมพ์ (7 วันก่อนประชุม) → ประชุมผู้ถือหุ้น (4 เดือน) → สบช.3 → ภ.ง.ด.51 (ครึ่งปี) → ภ.ง.ด.50 (150 วัน) → ภ.ธ.40 · บุคคล: ภ.ง.ด.94 (30 ก.ย.) → ภ.ง.ด.90 / ภ.ง.ด.91 (31 มี.ค.)',
      'หจก. ไม่ต้องประกาศหนังสือพิมพ์และประชุม · ภ.ธ.40 ภ.ง.ด.94 ภ.ง.ด.91 นับเฉพาะรอบที่กรอกวันที่',
      'แท็บความคืบหน้า: อัปเดตแต่ละขั้นของการปิดงบ',
      'แท็บ Incentive: สรุปเงินรางวัลตามเดือนที่ยื่นครบ ตามอัตราที่เจ้าของตั้งไว้ (กด "ตั้งค่า" เพื่อไปหน้าตั้งอัตรา)',
    ] },
    { key: 'billing', title: 'เอกสารขาย/ค่าใช้จ่าย', show: mods.M7, steps: [
      'ใบเสนอราคา: สร้างแล้วกด "ลูกค้าอนุมัติ" จากนั้นกด "สร้างใบแจ้งหนี้" ระบบคัดลอกรายการไปให้',
      'ใบแจ้งหนี้ค่าทำบัญชีรายเดือน: กดออกทีละรายในหน้ารายละเอียดงานประจำเดือน หรือกด "ออกใบแจ้งหนี้รายเดือน" ที่แท็บใบแจ้งหนี้เพื่อออกเป็นชุด (ค่าภาษีที่ สนง.ชำระแทน + ค่าบริการ หัก ณ ที่จ่าย 3%)',
      'ลูกค้าโอนแล้ว เปิดใบแจ้งหนี้ กด "รับชำระและออกใบเสร็จ" (รวมหลายใบเป็นใบเสร็จใบเดียวได้) ระบบติ๊กค่าบริการชำระแล้วในงานประจำเดือนให้',
      'ใบวางบิล: เปิดใบแจ้งหนี้แล้วกด "สร้างใบวางบิล"',
      'ค่าใช้จ่ายของสำนักงาน: สร้างใบสำคัญจ่าย แนบบิล แล้วรอผู้ดูแลอนุมัติ จากนั้นกด "บันทึกจ่ายแล้ว"',
      'ทุกเอกสารดาวน์โหลด PDF ได้ ยอดเงินมีตัวอักษรภาษาไทยกำกับ ออกผิดให้ผู้ดูแลกด "ยกเลิกเอกสาร" (เลขที่ยังเก็บไว้)',
    ], tips: ['ลูกค้าที่ย้าย บ.บัญชี: ใบแจ้งหนี้เดิมที่ค้างชำระ ออกใบเสร็จในนาม บ.บัญชีเดิม เอกสารใหม่ออกในนาม บ.บัญชีใหม่'] },
    { key: 'calendar', title: 'ปฏิทินกำหนดยื่น', show: mods.M4 || mods.M5, steps: [
      'รวมกำหนดยื่นภาษีรายเดือน งบและแบบประจำปี วันนัดยื่น การติดตามลูกค้า เอกสารที่ต้องตาม กำหนดส่งเอกสาร (รายเดือน/รายปี) และครบกำหนดชำระ ไว้ในปฏิทินเดียว',
      'กดวันที่เพื่อดูรายการของวันนั้น เลือก "งานของฉัน" เพื่อดูเฉพาะลูกค้าที่รับผิดชอบ',
      'เลือกลูกค้าในช่องด้านบนเพื่อดูกำหนดยื่นของรายนั้น หรือกดปุ่ม "กำหนดยื่น" ในหน้า Profile ลูกค้า',
      'ตัวเลขสีแดงใต้วันที่ = มีงานที่เลยกำหนดแล้วยังไม่เสร็จ',
    ] },
    { key: 'owner', title: 'Dashboard', who: 'เจ้าของ / ผู้ดูแล', show: manager, steps: [
      'ดูค่าบริการที่ต้องเก็บ เก็บแล้ว และค้างเก็บรายเดือน',
      'รายชื่อลูกค้าค้างชำระ พร้อมปุ่มคัดลอกข้อความทวงถาม',
      'ภาระงานของแต่ละคน: ลูกค้าที่ดูแล ภาษีค้าง งานรอตรวจ งบค้าง และงานเลยกำหนด',
    ] },
    { key: 'km', title: 'Knowledge management', show: mods.M9 || mods.M10, steps: [
      'ประกาศ: ผู้ดูแลออกประกาศ (เลขที่ AN อัตโนมัติ) ทุกคนได้รับแจ้งเตือน ตัวเลขสีแดงที่เมนู = ประกาศที่ยังไม่อ่าน',
      'รายงานการประชุม: ทุกคนบันทึกได้ (เลขที่ MT) แนบไฟล์และรายชื่อผู้เข้าประชุม',
      'ความรู้ → คลังความรู้: ทุกคนเพิ่มความรู้ เทคนิค หรือขั้นตอนงานได้ เลือกหมวดหมู่ (หรือพิมพ์หมวดใหม่) แนบไฟล์/รูปได้ ระบบบันทึกผู้สร้างและวันที่สร้าง/แก้ไขให้ กดหมวดด้านบนเพื่อกรอง',
      'ความรู้ → คลังความรู้ภาษาอังกฤษ: เก็บคำศัพท์ที่ใช้ในงาน · สำนักงานบัญชีคุณภาพ: ลิงก์คู่มือ ระเบียบปฏิบัติ และแบบฟอร์มมาตรฐาน',
      'เอกสารคุณภาพที่เลือก "ใช้ในระบบที่หน้า" ไว้ จะขึ้นปุ่ม SOP บนหน้านั้น ให้ทีมเปิดคู่มือ/แบบฟอร์มระหว่างทำงานได้ทันที',
      'บุคคล: สรุปมา สาย ขาด ลา ขออนุมัติ อนุมัติ ลาเกิน เหลือ และคะแนนของแต่ละคนต่อรอบ ผู้ดูแลกดปุ่มแก้ไขท้ายแถวเพื่อกรอก (วันลาแยกลาป่วย/ลากิจ/พักร้อน ใส่จำนวนเต็มกับที่ใช้ไป) พนักงานเห็นเฉพาะของตัวเอง',
      'ตั้งค่ารอบและสิทธิ์ลา (ผู้ดูแล): เลือกรีเซตทุกปี (เลือกเดือนเริ่มรอบ) ทุกเดือน หรือไม่รีเซต และสิทธิ์วันลาเริ่มต้น ยอดรอบเก่าเก็บไว้ เลือกดูย้อนหลังได้',
      'แผนพัฒนาบุคลากร: ผู้ดูแลวางแผนอบรมรายคน พนักงานดูบันทึกการอบรมของตัวเองได้ ส่งออก PDF FM-HR-01 / FM-HR-05',
      'บันทึกเหตุการณ์และปฏิบัติงานประจำวัน (Logbook): บันทึกงานประจำวัน ส่งออก PDF รายเดือน',
    ] },
    { key: 'users', title: 'จัดการผู้ใช้', who: 'เจ้าของ / ผู้ดูแล', show: manager, steps: [
      'เพิ่มผู้ใช้ เปลี่ยนบทบาท ปิดใช้งานชั่วคราว และรีเซ็ตรหัสผ่าน ทำได้ทั้งเจ้าของและผู้ดูแล',
      'แก้ไขอีเมล (เฉพาะเจ้าของ): กด "แก้ไขอีเมล" รหัสผ่านเดิมยังใช้ได้ ผู้ใช้เข้าสู่ระบบด้วยอีเมลใหม่ครั้งถัดไป',
      'ลบผู้ใช้ (เฉพาะเจ้าของ): กด "ลบ" แล้วเลือกโอนลูกค้าที่คนนั้นรับผิดชอบ/ตรวจงานให้คนอื่น ผู้ถูกลบหลุดจากระบบทันที ชื่อในงานเดิมยังแสดง "(ลบแล้ว)"',
    ], tips: ['ลบแล้วกู้คืนไม่ได้ ถ้าแค่พักการใช้งานให้ปิดสวิตช์ "ใช้งาน" แทน · ลบบัญชีตัวเองหรือบัญชีเจ้าของไม่ได้'] },
    { key: 'phone', title: 'ติดตั้งบนมือถือและเปิดแจ้งเตือน', steps: [
      'iPhone: เปิดเว็บด้วย Safari → ปุ่มแชร์ → "เพิ่มไปยังหน้าจอโฮม" แล้วเปิดแอปจากไอคอนบนหน้าจอ (ต้อง iOS 16.4 ขึ้นไป)',
      'Android: เปิดด้วย Chrome → เมนู ⋮ → "ติดตั้งแอป" หรือ "เพิ่มลงในหน้าจอหลัก"',
      'เข้าเมนู บัญชีของฉัน → เปิดการแจ้งเตือน แล้วกดอนุญาต จากนั้นกด "ส่งทดสอบ"',
      'ทุกเช้า 8 โมงจะได้สรุปงานค้าง และได้แจ้งเตือนทันทีเมื่อมีประกาศใหม่ งานส่งตรวจ หรืองานถูกตีกลับ',
    ] },
    { key: 'roles', title: 'สิทธิ์ผู้ใช้', steps: [
      'เจ้าของ: ทำได้ทุกอย่าง รวมถึงแก้ไขอีเมล/ลบผู้ใช้ และตั้งอัตรา Incentive ปิดงบเร็ว',
      'ผู้ดูแล: ตั้งค่าอื่นๆ เพิ่มผู้ใช้ ดูบันทึกการแก้ไข ตรวจงานทุกลูกค้า เห็น Dashboard และเลขบัตรประชาชนผู้สอบ',
      'พนักงาน: ทำงานลูกค้า ส่งตรวจ ตรวจงานเฉพาะลูกค้าที่ได้รับมอบหมายเป็นผู้ตรวจ',
      'เมื่อ Subscription หมดอายุเกินระยะผ่อนผัน ระบบจะเป็นโหมดอ่านอย่างเดียว ยังส่งออกข้อมูลได้',
    ] },
    { key: 'faq', title: 'คำถามที่พบบ่อย', tips: [
      'ลืมรหัสผ่าน: ให้เจ้าของหรือผู้ดูแลรีเซ็ตรหัสให้ที่เมนู ผู้ใช้',
      'ไม่เห็นเมนูบางอย่าง: แพ็กเกจหรือสิทธิ์ของคุณอาจไม่รวมเมนูนั้น ดูที่เมนู แพ็กเกจของฉัน',
      'แก้ข้อมูลผิด: ทุกการแก้ไขถูกบันทึกไว้ ผู้ดูแลตรวจย้อนหลังได้ที่ บันทึกการแก้ไข',
      'สำรองข้อมูล: ผู้ดูแลกดส่งออก ZIP ได้ที่เมนู แพ็กเกจของฉัน',
      'ปีในเว็บเป็น พ.ศ. ทั้งหมด เวลาพิมพ์วันที่เองพิมพ์ได้ทั้ง พ.ศ. และ ค.ศ. เช่น 20/4/2570',
      'ลูกค้าส่งเอกสารปีละครั้ง จะขึ้นว่าค้างทุกเดือนไหม: ไม่ ถ้าตั้ง "ขอปีละครั้ง" ไว้ใน ตั้งค่าการขอเอกสาร',
      'ลูกค้าย้ายไป บ.บัญชีอื่น ต้องสร้างใหม่ไหม: ไม่ต้อง แก้ช่อง บ.บัญชีและเลือกงวดที่มีผล ประวัติเดิมยังอยู่ครบ',
      'หน้าจอไม่เปลี่ยนตามที่อัปเดต: รีเฟรชหน้าเว็บหนึ่งครั้ง',
    ] },
  ].filter((x) => x.show !== false) as Sec[];
  return (
    <>
      <PageHead title="คู่มือการใช้งาน" sub="วิธีใช้แต่ละเมนูแบบย่อ กดหัวข้อเพื่อเปิดอ่าน" />
      <Collapse accordion defaultActiveKey={['new']} items={secs.map((s) => ({
        key: s.key,
        label: <Space wrap><Typography.Text strong>{s.title}</Typography.Text>{s.who && <Tag>{s.who}</Tag>}</Space>,
        children: (
          <>
            {s.steps && <Steps direction="vertical" size="small" current={-1} items={s.steps.map((x) => ({ title: <span style={{ whiteSpace: 'normal', fontWeight: 400 }}>{x}</span>, status: 'wait' as const }))} />}
            {s.tips && <ul style={{ margin: s.steps ? '8px 0 0' : 0, paddingInlineStart: 20 }}>{s.tips.map((x) => <li key={x}><Typography.Text type="secondary">{x}</Typography.Text></li>)}</ul>}
          </>
        ),
      }))} />
      <Space style={{ marginTop: 12 }} wrap>
        <Button onClick={() => nav('/account')}>เปิดการแจ้งเตือนบนมือถือ</Button>
        {(mods.M4 || mods.M5) && <Button onClick={() => nav('/calendar')}>ไปที่ปฏิทินกำหนดยื่น</Button>}
      </Space>
    </>
  );
}
