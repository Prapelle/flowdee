// เฟส 3 · M10 บุคลากร: แผนพัฒนาบุคลากร (FM-HR-01), บันทึกการอบรมรายคน (FM-HR-05), Logbook — ส่งออก PDF ตามแบบฟอร์ม
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { App, Button, Card, Col, Descriptions, Empty, Form, Input, InputNumber, Modal, Popconfirm, Row, Segmented, Select, Space, Statistic, Table, Tabs, Tag, Typography } from 'antd';
import { DeleteOutlined, EyeOutlined, FilePdfOutlined, PlusOutlined, UserOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from './api';
import { useAuth } from './auth';
import { PageHead } from './shell';
import { useCanWrite, useFirm, useLoad, useManager, useMeta } from './hooks';
import { errMsg, FormModal, ThDate } from './ui';
import { esc, paginate, PF_CSS, savePdf } from './pdf';
import { clientName } from '../shared/accounting';
import { budgetText, fdFull, fdShort, HR_RESULT, HR_STATUS, HR_TONES, HR_TYPES, hoursText, hrHours, hrs, LOG_STATUS, monLabel, pDate, rDate } from '../shared/km';

interface Emp { id: string; nick: string; active: boolean; full_name: string | null; position: string | null; short_pos: string | null; start_date: string | null; jd_no: string | null; boss: string | null; tone: string }
interface Plan { id: string; user_id: string; year: number; type: string; act: string; course: string; date: string; end_date: string | null; date_mode: string; budget: number; status: string; by_whom: string | null; acc: number; eth: number; oth: number; result: string | null }
interface Basic { id: string; user_id: string; date: string; topic: string; by_whom: string | null; result: string | null }
const HR_DOC = { p: 'FM-HR-01 rev01 03/10/2569', r: 'FM-HR-05 rev01 03/10/2569' };
const statusColor = (s: string) => (s === 'ดำเนินการแล้ว' ? 'green' : s === 'อยู่ระหว่างดำเนินการ' ? 'blue' : 'gold');
const logColor = (s: string) => (s === 'เสร็จสิ้น' ? 'green' : s === 'กำลังดำเนินการ' ? 'blue' : 'gold');

function useFormName() {
  const meta = useMeta();
  const [firm] = useFirm();
  const f = meta?.firms.find((x) => x.id === firm) ?? meta?.firms[0];
  return f?.name ?? '';
}

/* ---------- หน้าแบบฟอร์ม (HTML สำหรับ PDF) — แบ่งหน้าตามความสูงจริงของแถว ---------- */
/** จำนวนแถวต่อเนื่องที่ key เท่ากัน (ใช้ทำ rowspan ภายในหน้าเดียว) */
const runLen = <T,>(list: T[], i: number, key: (x: T) => string) => { let k = i; while (k < list.length && key(list[k]) === key(list[i])) k++; return k - i; };
function hr01Pages(emps: Emp[], plans: Plan[], formName: string, yearBE: number) {
  const rows: { e: Emp; p: Plan; n: number }[] = [];
  emps.forEach((e) => plans.filter((p) => p.user_id === e.id).forEach((p, i) => rows.push({ e, p, n: i + 1 })));
  return paginate((idx, pi, total) => {
    const ch = idx.map((i) => rows[i]);
    return `<div class="pf land"><div class="pf-top">${HR_DOC.p}</div><h4>แผนพัฒนาบุคลากร ${esc(formName)} ประจำปี ${yearBE}</h4>
   <table class="pft"><colgroup><col style="width:11%"><col style="width:9%"><col style="width:5%"><col style="width:17%"><col style="width:25%"><col style="width:9%"><col style="width:7%"><col style="width:7%"><col style="width:10%"></colgroup>
   <tr><th>พนักงาน</th><th>ประเภท</th><th>ลำดับที่</th><th>กิจกรรมการจัดอบรม</th><th>หลักสูตร</th><th>วันที่จัดอบรม</th><th>งบประมาณ</th><th>ผู้รับผิดชอบ</th><th>ผลการดำเนินการ</th></tr>
   ${ch.map((r, i) => {
     const sameE = i > 0 && ch[i - 1].e === r.e, sameT = sameE && ch[i - 1].p.type === r.p.type;
     const ip = r.p.status !== 'ดำเนินการแล้ว' ? ' ip' : '';
     return `<tr data-r class="${esc(r.e.tone)}">${sameE ? '' : `<td rowspan="${runLen(ch, i, (x) => x.e.id)}" class="c">${esc(r.e.nick)}<br>(${esc(r.e.short_pos || r.e.position || '')})</td>`}${sameT ? '' : `<td rowspan="${runLen(ch, i, (x) => x.e.id + '|' + x.p.type)}" class="c">${esc(r.p.type)}</td>`}<td class="c">${r.n}</td><td>${esc(r.p.act)}</td><td>${esc(r.p.course)}</td><td class="c${ip}">${esc(pDate(r.p))}</td><td class="c${ip}">${esc(budgetText(r.p.budget))}</td><td class="c">${esc(r.e.nick)}</td><td class="c${ip}">${esc(r.p.status)}</td></tr>`;
   }).join('')}
   </table>${pi === total - 1 ? '<div class="pf-sign"><span>ผู้จัดทำ/วันที่ ......................................</span><span>ผู้อนุมัติ/วันที่ ......................................</span></div>' : ''}<div class="pf-page">Page ${pi + 1} of ${total}</div></div>`;
  }, rows.length, 90);
}
function hr05Pages(e: Emp, plans: Plan[], basics: Basic[], formName: string, yearBE: number) {
  const ps = HR_TYPES.flatMap((t) => plans.filter((p) => p.user_id === e.id && p.type === t)), bs = basics.filter((b) => b.user_id === e.id);
  const head = `<div class="pf-top">${HR_DOC.r}</div><h4>บันทึกการอบรมพนักงาน ${esc(formName)}<br><small>( Training Record )</small></h4>
  <table class="pft info"><tr><td class="lab">ชื่อ</td><td>${esc(e.full_name || e.nick)}</td><td class="lab">วันที่เริ่มงาน</td><td>${esc(fdFull(e.start_date))}</td><td class="lab c">ผู้บังคับบัญชา</td></tr>
   <tr><td class="lab">ตำแหน่ง</td><td>${esc(e.position || '')}</td><td class="lab">JD No. :</td><td>${esc(e.jd_no || '')}</td><td class="c">${esc(e.boss || '')}</td></tr></table>
  <div class="pf-sec">การอบรมขั้นพื้นฐาน</div>
  <table class="pft"><tr><th style="width:16%">วันที่อบรม</th><th>หัวข้อที่อบรม</th><th style="width:26%">อบรมโดย</th><th style="width:14%">ผลการอบรม</th></tr>
   ${bs.length ? bs.map((b, i) => `<tr>${i && bs[i - 1].date === b.date ? '' : `<td rowspan="${runLen(bs, i, (x) => x.date)}" class="c">${esc(fdShort(b.date))}</td>`}<td>${esc(b.topic)}</td><td>${esc(b.by_whom || '')}</td><td class="c">${esc(b.result || '')}</td></tr>`).join('') : '<tr><td colspan="4" class="c">–</td></tr>'}</table>`;
  return paginate((idx, pi, total) => {
    const list = idx.map((i) => ps[i]);
    return `<div class="pf port">${pi === 0 ? head : `<div class="pf-top">${HR_DOC.r}</div><h4>บันทึกการอบรมพนักงาน · ${esc(e.full_name || e.nick)} (ต่อ)</h4>`}
  <div class="pf-sec">การอบรมปี ${yearBE}</div>
  <table class="pft"><tr><th style="width:14%">ประเภท</th><th style="width:11%">วันที่อบรม</th><th>หัวข้อที่อบรม</th><th style="width:20%">อบรมโดย</th><th style="width:15%">เก็บ ชม.อบรม</th><th style="width:11%">ผลการอบรม</th></tr>
   ${list.map((p, i) => `<tr data-r>${i && list[i - 1].type === p.type ? '' : `<td rowspan="${runLen(list, i, (x) => x.type)}" class="c">${esc(p.type)}</td>`}<td class="c">${esc(rDate(p))}</td><td>${esc(p.course)}</td><td>${esc(p.by_whom || '–')}</td><td class="c pre">${esc(hoursText(p))}</td><td class="c">${esc(p.result || '')}</td></tr>`).join('') || '<tr><td colspan="6" class="c">–</td></tr>'}</table>${total > 1 ? `<div class="pf-page">Page ${pi + 1} of ${total}</div>` : ''}</div>`;
  }, ps.length);
}
interface LogRow { id: string; user_id: string; date: string; cat: string; detail: string; client_id: string | null; unit: string | null; people: string | null; status: string; follow: string | null; note: string | null }
function logPages(e: Emp, rows: LogRow[], month: string, unitOf: (l: LogRow) => string) {
  return paginate((idx, pi, total) => `<div class="pf land"><div class="lg-bar">แบบฟอร์มบันทึกเหตุการณ์และปฏิบัติงานบัญชีประจำวัน ( Logbook )</div>
   <div class="lg-band"><span>ชื่อผู้ปฏิบัติงาน: ${esc(e.full_name || e.nick)}</span><span>ตำแหน่ง/แผนก: ${esc(e.position || '')}</span><span>ประจำเดือน / ปี: ${esc(monLabel(month))}</span></div>
   <table class="pft lgt"><colgroup><col style="width:5%"><col style="width:8%"><col style="width:15%"><col style="width:24%"><col style="width:10%"><col style="width:12%"><col style="width:9%"><col style="width:9%"><col style="width:8%"></colgroup>
   <tr><th>ลำดับ</th><th>วันที่</th><th>หมวดหมู่งาน</th><th>รายละเอียดเหตุการณ์ / รายการที่ปฏิบัติ</th><th>หน่วยงาน/ลูกค้า</th><th>ผู้เกี่ยวข้อง / แผนก</th><th>สถานะงาน</th><th>แนวทางแก้ไข / การติดตามผล</th><th>หมายเหตุ</th></tr>
   ${idx.map((i) => { const l = rows[i]; return `<tr data-r><td class="c">${i + 1}</td><td class="c">${esc(fdShort(l.date))}</td><td>${esc(l.cat)}</td><td class="pre">${esc(l.detail)}</td><td>${esc(unitOf(l))}</td><td class="c">${esc(l.people || '')}</td><td class="c">${esc(l.status)}</td><td class="c">${esc(l.follow || '-')}</td><td>${esc(l.note || '')}</td></tr>`; }).join('') || '<tr><td colspan="9" class="c">ไม่มีบันทึก</td></tr>'}
   </table>${total > 1 ? `<div class="pf-page">หน้า ${pi + 1} / ${total}</div>` : ''}</div>`, rows.length);
}

/** หน้าต่างดูตัวอย่างแบบฟอร์มขนาดจริงก่อนส่งออก PDF */
function PdfPreview({ open, title, pages, landscape, filename, onClose }: { open: boolean; title: string; pages: string[]; landscape: boolean; filename: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const { message } = App.useApp();
  const go = async () => { setBusy(true); try { await savePdf(pages.join(''), landscape, filename); message.success(`บันทึก ${filename} แล้ว`); } catch { message.error('สร้าง PDF ไม่สำเร็จ ลองใหม่อีกครั้ง'); } finally { setBusy(false); } };
  return (
    <Modal open={open} onCancel={onClose} width={landscape ? 1220 : 900} title={title} footer={<Space><Button onClick={onClose}>ปิด</Button><Button type="primary" icon={<FilePdfOutlined />} loading={busy} onClick={go}>ส่งออก PDF</Button></Space>} destroyOnClose>
      <Typography.Text type="secondary">ขนาดจริง A4 {landscape ? 'แนวนอน' : 'แนวตั้ง'} {pages.length} หน้า · หัวกระดาษใช้ชื่อ บ.บัญชีที่เลือกอยู่บนแถบด้านบน</Typography.Text>
      <div className="pfroot" style={{ marginTop: 8 }}><style>{PF_CSS}</style><div className="pfview" dangerouslySetInnerHTML={{ __html: pages.join('') }} /></div>
    </Modal>
  );
}

/* ====================== แผนพัฒนาบุคลากร ====================== */
export function HR() {
  const meta = useMeta();
  const [year, setYear] = useState<number | null>(null);
  const y = year ?? (meta ? Number(meta.today.slice(0, 4)) : null);
  const { data, loading, reload } = useLoad<{ year: number; years: number[]; manager: boolean; employees: Emp[]; basics: Basic[]; plans: Plan[] }>(y ? `/km/hr?year=${y}` : null);
  const { me } = useAuth();
  const canWrite = useCanWrite() && !!data?.manager;
  const formName = useFormName();
  const { message } = App.useApp();
  const [tab, setTab] = useState('plan');
  const [empSel, setEmpSel] = useState<string | null>(null);
  const [edit, setEdit] = useState<any | null>(null);
  const [profile, setProfile] = useState<Emp | null>(null);
  const [basicAdd, setBasicAdd] = useState(false);
  const [prev, setPrev] = useState<null | 'p' | 'r'>(null);
  const emps = data?.employees ?? [], basics = data?.basics ?? [];
  const plans = useMemo(() => [...(data?.plans ?? [])].sort((a, b) => a.user_id.localeCompare(b.user_id) || HR_TYPES.indexOf(a.type) - HR_TYPES.indexOf(b.type) || a.date.localeCompare(b.date)), [data]);
  const yearBE = (data?.year ?? y ?? 2026) + 543;
  const e = emps.find((x) => x.id === (empSel ?? me?.user.id)) ?? emps[0];
  const H = hrHours(plans);
  const savePlan = async (v: any) => {
    const body = { ...v, date: v.date.format('YYYY-MM-DD'), end_date: v.end_date ? v.end_date.format('YYYY-MM-DD') : null, result: v.result ?? '' };
    try { if (edit?.id) await api.put(`/km/hr/plans/${edit.id}`, body); else await api.post('/km/hr/plans', body); message.success('บันทึกแล้ว'); setEdit(null); if (Number(body.date.slice(0, 4)) !== data?.year) setYear(Number(body.date.slice(0, 4))); else reload(); }
    catch (x) { message.error(errMsg(x)); }
  };
  const delPlan = async (p: any) => { try { await api.del(`/km/hr/plans/${p.id}`); setEdit(null); reload(); } catch (x) { message.error(errMsg(x)); } };
  const saveProfile = async (v: any) => {
    try { await api.put(`/km/hr/profile/${profile!.id}`, { ...v, start_date: v.start_date ? v.start_date.format('YYYY-MM-DD') : null }); message.success('บันทึกแล้ว'); setProfile(null); reload(); }
    catch (x) { message.error(errMsg(x)); }
  };
  const addBasic = async (v: any) => {
    try { await api.post('/km/hr/basic', { ...v, user_id: e!.id, date: v.date.format('YYYY-MM-DD') }); setBasicAdd(false); reload(); } catch (x) { message.error(errMsg(x)); }
  };
  const delBasic = async (id: string) => { await api.del(`/km/hr/basic/${id}`); reload(); };
  const planRows = useMemo(() => emps.flatMap((em) => {
    const list = plans.filter((p) => p.user_id === em.id);
    if (!list.length) return [];
    return [{ key: `h-${em.id}`, head: true, em, list }, ...list.map((p, i) => ({ key: p.id, head: false, em, p, n: i + 1 }))];
  }), [emps, plans]);
  return (
    <>
      <PageHead title="แผนพัฒนาบุคลากร" sub={`ประจำปี ${yearBE} · ข้อมูลชุดเดียวกันใช้ทั้งแผน (FM-HR-01) และบันทึกการอบรมรายคน (FM-HR-05)`}
        extra={<Select value={data?.year} onChange={setYear} style={{ width: 120 }} options={(data?.years ?? []).map((x) => ({ value: x, label: `ปี ${x + 543}` }))} aria-label="ปี" />} />
      <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
        <Col xs={12} md={6}><Card size="small"><Statistic title="หลักสูตรในแผน" value={plans.length} /><Typography.Text type="secondary">{new Set(plans.map((p) => p.user_id)).size} คน</Typography.Text></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="ดำเนินการแล้ว" value={plans.filter((p) => p.status === 'ดำเนินการแล้ว').length} suffix={`/ ${plans.length}`} /><Typography.Text type="secondary">อยู่ระหว่างดำเนินการ {plans.filter((p) => p.status === 'อยู่ระหว่างดำเนินการ').length}</Typography.Text></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="งบประมาณรวม" value={plans.reduce((a, p) => a + p.budget, 0).toLocaleString('th-TH')} suffix="บาท" /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="ชั่วโมงที่เก็บได้รวม" value={hrs(H.acc + H.eth + H.oth)} /><Typography.Text type="secondary">บัญชี {hrs(H.acc)} · จรรยาบรรณ {hrs(H.eth)} · อื่นๆ {hrs(H.oth)}</Typography.Text></Card></Col>
      </Row>
      <Card loading={loading && !data}>
        <Tabs activeKey={data && !data.manager ? 'rec' : tab} onChange={setTab} items={[
          ...(data?.manager ? [{ key: 'plan', label: 'แผนพัฒนาบุคลากร (FM-HR-01)', children: (
            <>
              <Space wrap style={{ marginBottom: 12 }}>
                <Button type="primary" icon={<PlusOutlined />} disabled={!canWrite} onClick={() => setEdit({ user_id: e?.id })}>เพิ่มหลักสูตร</Button>
                <Button icon={<EyeOutlined />} onClick={() => setPrev('p')}>ดูแบบฟอร์ม / ส่งออก PDF</Button>
                <Typography.Text type="secondary">คลิกแถวเพื่อแก้ไข</Typography.Text>
              </Space>
              <Table size="small" rowKey="key" dataSource={planRows} pagination={false} scroll={{ x: 1000 }} locale={{ emptyText: <Empty description={`ยังไม่มีหลักสูตรในแผนปี ${yearBE}`} /> }}
                onRow={(r: any) => (r.head ? {} : { onClick: () => canWrite && setEdit(r.p), style: { cursor: canWrite ? 'pointer' : undefined } })}
                columns={[
                  { title: 'ประเภท', key: 't', width: 130, onCell: (r: any) => (r.head ? { colSpan: 8, style: { background: '#f3f6f4' } } : {}), render: (_: unknown, r: any) => (r.head ? <Space><Typography.Text strong>{r.em.nick}</Typography.Text><Typography.Text type="secondary">· {r.em.position || 'ยังไม่ระบุตำแหน่ง'} · {r.list.length} หลักสูตร · งบ {r.list.reduce((a: number, p: Plan) => a + p.budget, 0).toLocaleString('th-TH')} บาท</Typography.Text></Space> : r.p.type) },
                  { title: '#', key: 'n', width: 40, onCell: (r: any) => (r.head ? { colSpan: 0 } : {}), render: (_: unknown, r: any) => r.n },
                  { title: 'กิจกรรมการจัดอบรม', key: 'a', onCell: (r: any) => (r.head ? { colSpan: 0 } : {}), render: (_: unknown, r: any) => r.p?.act },
                  { title: 'หลักสูตร', key: 'c', onCell: (r: any) => (r.head ? { colSpan: 0 } : {}), render: (_: unknown, r: any) => r.p?.course },
                  { title: 'วันที่จัดอบรม', key: 'd', width: 120, onCell: (r: any) => (r.head ? { colSpan: 0 } : {}), render: (_: unknown, r: any) => r.p && pDate(r.p) },
                  { title: 'งบประมาณ', key: 'b', width: 90, align: 'right' as const, onCell: (r: any) => (r.head ? { colSpan: 0 } : {}), render: (_: unknown, r: any) => r.p && budgetText(r.p.budget) },
                  { title: 'อบรมโดย', key: 'by', width: 140, onCell: (r: any) => (r.head ? { colSpan: 0 } : {}), render: (_: unknown, r: any) => r.p?.by_whom || '–' },
                  { title: 'ผลการดำเนินการ', key: 's', width: 140, onCell: (r: any) => (r.head ? { colSpan: 0 } : {}), render: (_: unknown, r: any) => r.p && <Tag color={statusColor(r.p.status)}>{r.p.status}</Tag> },
                ]} />
            </>
          ) }] : []),
          { key: 'rec', label: 'บันทึกการอบรมรายคน (FM-HR-05)', children: e ? (
            <>
              <Space wrap style={{ marginBottom: 12 }}>
                {emps.length > 1 && <Segmented value={e.id} onChange={(v) => setEmpSel(String(v))} options={emps.map((x) => ({ value: x.id, label: x.nick }))} />}
                <Button icon={<EyeOutlined />} onClick={() => setPrev('r')}>ดูแบบฟอร์ม / ส่งออก PDF</Button>
                {canWrite && <Button icon={<UserOutlined />} onClick={() => setProfile(e)}>แก้ข้อมูลพนักงาน</Button>}
              </Space>
              <Descriptions size="small" bordered column={{ xs: 1, sm: 2, lg: 3 }}>
                <Descriptions.Item label="ชื่อ">{e.full_name || <Typography.Text type="secondary">{e.nick} (ยังไม่ใส่ชื่อเต็ม)</Typography.Text>}</Descriptions.Item>
                <Descriptions.Item label="ตำแหน่ง">{e.position || '–'}</Descriptions.Item>
                <Descriptions.Item label="วันที่เริ่มงาน">{fdFull(e.start_date)}</Descriptions.Item>
                <Descriptions.Item label="JD No.">{e.jd_no || '–'}</Descriptions.Item>
                <Descriptions.Item label="ผู้บังคับบัญชา">{e.boss || '–'}</Descriptions.Item>
                <Descriptions.Item label={`ชั่วโมงอบรมปี ${yearBE}`}>{(() => { const h = hrHours(plans.filter((p) => p.user_id === e.id)); return `บัญชี ${hrs(h.acc)} · จรรยาบรรณ ${hrs(h.eth)} · อื่นๆ ${hrs(h.oth)} ชม.`; })()}</Descriptions.Item>
              </Descriptions>
              <Space style={{ margin: '16px 0 8px' }}><Typography.Title level={5} style={{ margin: 0 }}>การอบรมขั้นพื้นฐาน</Typography.Title>{canWrite && <Button size="small" icon={<PlusOutlined />} onClick={() => setBasicAdd(true)}>เพิ่ม</Button>}</Space>
              <Table size="small" rowKey="id" pagination={false} dataSource={basics.filter((b) => b.user_id === e.id)} locale={{ emptyText: 'ยังไม่มีข้อมูล' }} columns={[
                { title: 'วันที่อบรม', dataIndex: 'date', width: 120, render: fdShort }, { title: 'หัวข้อที่อบรม', dataIndex: 'topic' }, { title: 'อบรมโดย', dataIndex: 'by_whom' },
                { title: 'ผลการอบรม', dataIndex: 'result', width: 110, render: (v: string) => v && <Tag color="green">{v}</Tag> },
                ...(canWrite ? [{ title: '', key: 'x', width: 44, render: (_: unknown, b: Basic) => <Popconfirm title="ลบ?" onConfirm={() => delBasic(b.id)} okText="ลบ" cancelText="ยกเลิก"><Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="ลบ" /></Popconfirm> }] : []),
              ]} />
              <Typography.Title level={5} style={{ margin: '16px 0 8px' }}>การอบรมปี {yearBE}</Typography.Title>
              <Table size="small" rowKey="id" pagination={false} scroll={{ x: 760 }} dataSource={plans.filter((p) => p.user_id === e.id)} locale={{ emptyText: 'ยังไม่มีหลักสูตรในแผน' }}
                onRow={(p) => ({ onClick: () => canWrite && setEdit(p), style: { cursor: canWrite ? 'pointer' : undefined } })} columns={[
                  { title: 'ประเภท', dataIndex: 'type', width: 130 }, { title: 'วันที่อบรม', key: 'd', width: 110, render: (_: unknown, p: Plan) => pDate(p) },
                  { title: 'หัวข้อที่อบรม', dataIndex: 'course' }, { title: 'อบรมโดย', dataIndex: 'by_whom', render: (v: string) => v || '–' },
                  { title: 'เก็บ ชม.อบรม', key: 'h', width: 130, render: (_: unknown, p: Plan) => <span style={{ whiteSpace: 'pre-line' }}>{hoursText(p)}</span> },
                  { title: 'ผลการอบรม', key: 'r', width: 130, render: (_: unknown, p: Plan) => (p.result ? <Tag color={p.result === 'ไม่ผ่าน' ? 'red' : 'green'}>{p.result}</Tag> : <Tag color={statusColor(p.status)}>{p.status}</Tag>) },
                ]} />
            </>
          ) : <Empty /> },
        ]} />
      </Card>

      <FormModal open={!!edit} title={edit?.id ? 'แก้ไขหลักสูตร' : 'เพิ่มหลักสูตรในแผนพัฒนาบุคลากร'} onCancel={() => setEdit(null)} onFinish={savePlan} width={720}
        initialValues={edit?.id ? { ...edit, date: dayjs(edit.date), end_date: edit.end_date ? dayjs(edit.end_date) : null, result: edit.result ?? '' }
          : { user_id: edit?.user_id ?? emps[0]?.id, type: HR_TYPES[0], date: dayjs(meta?.today), date_mode: 'd', budget: 0, status: 'ยังไม่ดำเนินการ', result: '', acc: 0, eth: 0, oth: 0 }}>
        <Row gutter={12}>
          <Col xs={24} sm={12}><Form.Item name="user_id" label="พนักงาน" rules={[{ required: true }]}><Select options={emps.filter((x) => x.active).map((x) => ({ value: x.id, label: `${x.nick}${x.position ? ` · ${x.position}` : ''}` }))} /></Form.Item></Col>
          <Col xs={24} sm={12}><Form.Item name="type" label="ประเภท"><Select options={HR_TYPES.map((t) => ({ value: t, label: t }))} /></Form.Item></Col>
          <Col span={24}><Form.Item name="act" label="กิจกรรมการจัดอบรม" rules={[{ required: true, message: 'กรอกกิจกรรม' }]}><Input /></Form.Item></Col>
          <Col span={24}><Form.Item name="course" label="หลักสูตร" rules={[{ required: true, message: 'กรอกหลักสูตร' }]}><Input /></Form.Item></Col>
          <Col xs={12} sm={8}><Form.Item name="date" label="วันที่อบรม" rules={[{ required: true, message: 'เลือกวันที่' }]}><ThDate style={{ width: '100%' }} allowClear={false} /></Form.Item></Col>
          <Col xs={12} sm={8}><Form.Item name="end_date" label="ถึงวันที่ (ถ้าหลายวัน)"><ThDate style={{ width: '100%' }} /></Form.Item></Col>
          <Col xs={24} sm={8}><Form.Item name="date_mode" label="แสดงวันที่เป็น"><Select options={[{ value: 'd', label: 'วันที่ปกติ' }, { value: 's', label: 'เริ่ม + วันที่' }, { value: 'm', label: 'เริ่ม + เดือน' }]} /></Form.Item></Col>
          <Col xs={12} sm={8}><Form.Item name="budget" label="งบประมาณ (บาท, 0 = ฟรี)"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
          <Col xs={12} sm={16}><Form.Item name="by_whom" label="อบรมโดย"><Input /></Form.Item></Col>
          <Col xs={12}><Form.Item name="status" label="ผลการดำเนินการ"><Select options={HR_STATUS.map((s) => ({ value: s, label: s }))} /></Form.Item></Col>
          <Col xs={12}><Form.Item name="result" label="ผลการอบรม"><Select options={HR_RESULT.map((s) => ({ value: s, label: s || '–' }))} /></Form.Item></Col>
          <Col span={24}><Typography.Text strong>ชั่วโมงที่เก็บได้</Typography.Text></Col>
          <Col xs={8}><Form.Item name="acc" label="บัญชี (ชม.)"><InputNumber min={0} step={0.5} style={{ width: '100%' }} /></Form.Item></Col>
          <Col xs={8}><Form.Item name="eth" label="จรรยาบรรณ (ชม.)"><InputNumber min={0} step={0.5} style={{ width: '100%' }} /></Form.Item></Col>
          <Col xs={8}><Form.Item name="oth" label="อื่นๆ (ชม.)"><InputNumber min={0} step={0.5} style={{ width: '100%' }} /></Form.Item></Col>
        </Row>
        {edit?.id && <Popconfirm title="ลบหลักสูตรนี้ออกจากแผน?" onConfirm={() => delPlan(edit)} okText="ลบ" cancelText="ยกเลิก"><Button danger icon={<DeleteOutlined />}>ลบออกจากแผน</Button></Popconfirm>}
      </FormModal>

      <FormModal open={!!profile} title={`ข้อมูลพนักงาน · ${profile?.nick ?? ''}`} onCancel={() => setProfile(null)} onFinish={saveProfile}
        initialValues={profile ? { ...profile, start_date: profile.start_date ? dayjs(profile.start_date) : null } : undefined}>
        <Row gutter={12}>
          <Col span={24}><Form.Item name="full_name" label="ชื่อ-นามสกุล (แสดงในแบบฟอร์ม)"><Input placeholder="เช่น นางสาว..." /></Form.Item></Col>
          <Col xs={12}><Form.Item name="position" label="ตำแหน่ง"><Input /></Form.Item></Col>
          <Col xs={12}><Form.Item name="short_pos" label="ตำแหน่งแบบย่อ (FM-HR-01)"><Input placeholder="เช่น หน. สนง." /></Form.Item></Col>
          <Col xs={12}><Form.Item name="start_date" label="วันที่เริ่มงาน"><ThDate style={{ width: '100%' }} /></Form.Item></Col>
          <Col xs={12}><Form.Item name="jd_no" label="JD No."><Input /></Form.Item></Col>
          <Col xs={12}><Form.Item name="boss" label="ผู้บังคับบัญชา"><Input /></Form.Item></Col>
          <Col xs={12}><Form.Item name="tone" label="สีแถวในแผน FM-HR-01"><Select options={HR_TONES.map((t) => ({ value: t.id, label: <Space><span style={{ display: 'inline-block', width: 14, height: 14, background: t.color, border: '1px solid #ccc' }} />{t.name}</Space> }))} /></Form.Item></Col>
        </Row>
      </FormModal>

      <FormModal open={basicAdd} title={`เพิ่มการอบรมขั้นพื้นฐาน · ${e?.nick ?? ''}`} onCancel={() => setBasicAdd(false)} onFinish={addBasic} initialValues={{ date: e?.start_date ? dayjs(e.start_date) : dayjs(meta?.today), result: 'ผ่าน' }}>
        <Form.Item name="date" label="วันที่อบรม" rules={[{ required: true }]}><ThDate style={{ width: '100%' }} allowClear={false} /></Form.Item>
        <Form.Item name="topic" label="หัวข้อที่อบรม" rules={[{ required: true, message: 'กรอกหัวข้อ' }]}><Input placeholder="เช่น วัฒนธรรมองค์กร" /></Form.Item>
        <Form.Item name="by_whom" label="อบรมโดย"><Input /></Form.Item>
        <Form.Item name="result" label="ผลการอบรม"><Select options={HR_RESULT.filter(Boolean).map((s) => ({ value: s, label: s }))} /></Form.Item>
      </FormModal>

      {prev && (
        <PdfPreview open title={prev === 'p' ? 'ตัวอย่าง FM-HR-01 แผนพัฒนาบุคลากร' : `ตัวอย่าง FM-HR-05 บันทึกการอบรม · ${e?.nick ?? ''}`} landscape={prev === 'p'} onClose={() => setPrev(null)}
          pages={prev === 'p' ? hr01Pages(emps, plans, formName, yearBE) : e ? hr05Pages(e, plans, basics, formName, yearBE) : []}
          filename={prev === 'p' ? `FM-HR-01_${yearBE}.pdf` : `FM-HR-05_${yearBE}_${asciiName(e)}.pdf`} />
      )}
    </>
  );
}

/* ====================== Logbook ====================== */
export function Logbook() {
  const meta = useMeta();
  const { me } = useAuth();
  const manager = useManager();
  const canWrite = useCanWrite();
  const nav = useNavigate();
  const { message } = App.useApp();
  const [user, setUser] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const q = new URLSearchParams();
  if (user) q.set('user', user);
  if (month) q.set('month', month);
  const { data, loading, reload } = useLoad<{ user_id: string; month: string; months: string[]; rows: LogRow[]; manager: boolean; cats: string[]; peoples: string[] }>(`/km/log?${q}`);
  const hrData = useLoad<{ employees: Emp[] }>(useModuleSafe('M10') ? `/km/hr` : null);
  const clients = useLoad<{ clients: any[] }>('/work/clients?all=1');
  const [edit, setEdit] = useState<any | null>(null);
  const [prev, setPrev] = useState(false);
  const uidSel = data?.user_id ?? me?.user.id;
  const emp: Emp = hrData.data?.employees.find((x) => x.id === uidSel) ?? { id: uidSel ?? '', nick: meta?.users.find((u) => u.id === uidSel)?.name ?? '', active: true, full_name: null, position: null, short_pos: null, start_date: null, jd_no: null, boss: null, tone: 'peach' };
  const rows = data?.rows ?? [];
  const open = rows.filter((l) => l.status !== 'เสร็จสิ้น');
  const cl = clients.data?.clients ?? [];
  const unitOf = (l: LogRow) => { const c = l.client_id ? cl.find((x) => x.id === l.client_id) : null; return c ? clientName(c) : l.unit || ''; };
  const save = async (v: any) => {
    const body = { ...v, user_id: v.user_id ?? uidSel, date: v.date.format('YYYY-MM-DD') };
    try { if (edit?.id) await api.put(`/km/log/${edit.id}`, body); else await api.post('/km/log', body); message.success('บันทึกแล้ว'); setEdit(null); const m = body.date.slice(0, 7); if (m !== data?.month) setMonth(m); else reload(); }
    catch (x) { message.error(errMsg(x)); }
  };
  const del = async (l: any) => { try { await api.del(`/km/log/${l.id}`); setEdit(null); reload(); } catch (x) { message.error(errMsg(x)); } };
  const users = (meta?.users ?? []).filter((u) => u.active);
  return (
    <>
      <PageHead title="บันทึกเหตุการณ์และปฏิบัติงานประจำวัน" sub="Logbook แยกตามผู้ปฏิบัติงานและเดือน คลิกแถวเพื่อแก้ไข"
        extra={<><Button type="primary" icon={<PlusOutlined />} disabled={!canWrite} onClick={() => setEdit({})}>เพิ่มบันทึก</Button><Button icon={<EyeOutlined />} onClick={() => setPrev(true)}>ดูแบบฟอร์ม / ส่งออก PDF</Button></>} />
      <Card size="small" style={{ marginBottom: 12 }}>
        <Space wrap>
          {manager && <><Typography.Text type="secondary">ผู้ปฏิบัติงาน</Typography.Text><Segmented value={uidSel} onChange={(v) => { setUser(String(v)); setMonth(null); }} options={users.map((u) => ({ value: u.id, label: u.name }))} /></>}
          <Typography.Text type="secondary">ประจำเดือน / ปี</Typography.Text>
          <Select value={data?.month} onChange={setMonth} style={{ width: 200 }} options={(data?.months ?? []).map((m) => ({ value: m, label: monLabel(m) }))} aria-label="ประจำเดือน" />
        </Space>
      </Card>
      <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
        <Col xs={8}><Card size="small"><Statistic title="บันทึกเดือนนี้" value={rows.length} /><Typography.Text type="secondary">{emp.nick}{emp.position ? ` · ${emp.position}` : ''}</Typography.Text></Card></Col>
        <Col xs={8}><Card size="small"><Statistic title="เสร็จสิ้น" value={rows.length - open.length} /></Card></Col>
        <Col xs={8}><Card size="small"><Statistic title="ยังไม่เสร็จ" value={open.length} /><Typography.Text type="secondary">{[...new Set(open.map((l) => l.status))].join(' · ') || 'ไม่มี'}</Typography.Text></Card></Col>
      </Row>
      <Card styles={{ body: { padding: 0 } }}>
        <Table size="small" rowKey="id" loading={loading} dataSource={rows} pagination={false} scroll={{ x: 1300 }}
          locale={{ emptyText: <Empty description={`ยังไม่มีบันทึกเดือน${data ? monLabel(data.month) : ''}`}>{canWrite && <Button onClick={() => setEdit({})}>เพิ่มบันทึก</Button>}</Empty> }}
          onRow={(l) => ({ onClick: () => canWrite && (l.user_id === me?.user.id || manager) && setEdit(l), style: { cursor: 'pointer', verticalAlign: 'top' } })}
          columns={[
            { title: 'ลำดับ', key: 'n', width: 60, align: 'center', render: (_: unknown, __: unknown, i: number) => i + 1 },
            { title: 'วันที่', dataIndex: 'date', width: 90, render: fdShort },
            { title: 'หมวดหมู่งาน', dataIndex: 'cat', width: 180, render: (v: string) => <Typography.Text strong>{v}</Typography.Text> },
            { title: 'รายละเอียดเหตุการณ์ / รายการที่ปฏิบัติ', dataIndex: 'detail', width: 300, render: (v: string) => <span style={{ whiteSpace: 'pre-line' }}>{v}</span> },
            { title: 'หน่วยงาน/ลูกค้า', key: 'u', width: 150, render: (_: unknown, l: LogRow) => (l.client_id ? <Typography.Link onClick={(e) => { e.stopPropagation(); nav(`/clients/${l.client_id}`); }}>{unitOf(l)}</Typography.Link> : l.unit || '–') },
            { title: 'ผู้เกี่ยวข้อง / แผนก', dataIndex: 'people', width: 150 },
            { title: 'สถานะงาน', dataIndex: 'status', width: 120, render: (v: string) => <Tag color={logColor(v)}>{v}</Tag> },
            { title: 'แนวทางแก้ไข / การติดตามผล', dataIndex: 'follow', width: 170, render: (v: string) => v || '–' },
            { title: 'หมายเหตุ', dataIndex: 'note', width: 130, render: (v: string) => v || '–' },
          ]} />
      </Card>

      <FormModal open={!!edit} title={edit?.id ? 'แก้ไขบันทึกเหตุการณ์' : 'เพิ่มบันทึกเหตุการณ์'} onCancel={() => setEdit(null)} onFinish={save} width={760}
        initialValues={edit?.id ? { ...edit, date: dayjs(edit.date) } : { user_id: uidSel, date: dayjs(meta?.today), status: 'เสร็จสิ้น' }}>
        <Row gutter={12}>
          <Col xs={24} sm={12}><Form.Item name="user_id" label="ผู้ปฏิบัติงาน"><Select disabled={!manager} options={users.map((u) => ({ value: u.id, label: u.name }))} /></Form.Item></Col>
          <Col xs={24} sm={12}><Form.Item name="date" label="วันที่" rules={[{ required: true }]}><ThDate style={{ width: '100%' }} allowClear={false} /></Form.Item></Col>
          <Col span={24}><Form.Item name="cat" label="หมวดหมู่งาน" rules={[{ required: true, message: 'กรอกหมวดหมู่งาน' }]}><AutoInput options={data?.cats ?? []} placeholder="เช่น งานจดทะเบียน ประชุมลูกค้า" /></Form.Item></Col>
          <Col span={24}><Form.Item name="detail" label="รายละเอียดเหตุการณ์ / รายการที่ปฏิบัติ" rules={[{ required: true, message: 'กรอกรายละเอียด' }]}><Input.TextArea autoSize={{ minRows: 4, maxRows: 12 }} /></Form.Item></Col>
          <Col xs={24} sm={12}><Form.Item name="client_id" label="ลูกค้าในระบบ"><Select allowClear showSearch optionFilterProp="label" placeholder="ไม่ระบุ / หน่วยงานอื่น" options={cl.map((c) => ({ value: c.id, label: clientName(c) }))} /></Form.Item></Col>
          <Col xs={24} sm={12}><Form.Item name="unit" label="หน่วยงานอื่น (ถ้าไม่ใช่ลูกค้าในระบบ)"><Input /></Form.Item></Col>
          <Col span={24}><Form.Item name="people" label="ผู้เกี่ยวข้อง / แผนก"><AutoInput options={data?.peoples ?? []} placeholder="เช่น หัวหน้าสำนักงาน/บัญชี/ธุรการ" /></Form.Item></Col>
          <Col xs={24} sm={12}><Form.Item name="status" label="สถานะงาน"><Select options={LOG_STATUS.map((s) => ({ value: s, label: s }))} /></Form.Item></Col>
          <Col xs={24} sm={12}><Form.Item name="follow" label="แนวทางแก้ไข / การติดตามผล"><Input /></Form.Item></Col>
          <Col span={24}><Form.Item name="note" label="หมายเหตุ"><Input /></Form.Item></Col>
        </Row>
        {edit?.id && <Popconfirm title="ลบบันทึกนี้?" onConfirm={() => del(edit)} okText="ลบ" cancelText="ยกเลิก"><Button danger icon={<DeleteOutlined />}>ลบ</Button></Popconfirm>}
      </FormModal>

      {prev && data && (
        <PdfPreview open title={`ตัวอย่าง Logbook · ${emp.nick} · ${monLabel(data.month)}`} landscape onClose={() => setPrev(false)}
          pages={logPages(emp, rows, data.month, unitOf)} filename={`Logbook_${asciiName(emp)}_${Number(data.month.slice(0, 4)) + 543}-${data.month.slice(5)}.pdf`} />
      )}
    </>
  );
}

/** ชื่อไฟล์ภาษาไทยบางเบราว์เซอร์ตั้งชื่อเป็น "download" จึงใช้ตัวอักษรอังกฤษ */
const asciiName = (e?: Emp) => { const n = (e?.nick ?? '').replace(/[^A-Za-z0-9_-]+/g, ''); return n || (e?.id ?? '').slice(-6); };

function AutoInput({ options, ...rest }: { options: string[]; placeholder?: string; value?: string; onChange?: (v: string) => void }) {
  const id = useMemo(() => 'dl' + Math.random().toString(36).slice(2), []);
  return (
    <>
      <Input {...rest} value={rest.value} onChange={(e) => rest.onChange?.(e.target.value)} list={id} autoComplete="off" />
      <datalist id={id}>{options.map((o) => <option key={o} value={o} />)}</datalist>
    </>
  );
}
function useModuleSafe(m: string) {
  const { me } = useAuth();
  return !!(me?.tenant?.modules as Record<string, boolean> | undefined)?.[m];
}
