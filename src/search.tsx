// ค้นหาลูกค้าและเมนูจากทุกหน้า (Ctrl/⌘ + K)
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AutoComplete, Button, Grid, Input, Modal, Typography, type InputRef } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { api } from './api';
import { clientName } from '../shared/accounting';
import type { NavItem } from './shell';

interface C { id: string; prefix: string; name: string; tax_id: string | null; contact_name: string | null; active: number }
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

export function GlobalSearch({ pages, clientsOn }: { pages: NavItem[]; clientsOn: boolean }) {
  const nav = useNavigate();
  const screens = Grid.useBreakpoint();
  const [q, setQ] = useState('');
  const [list, setList] = useState<C[] | null>(null);
  const [modal, setModal] = useState(false);
  const ref = useRef<InputRef>(null);
  const loadedAt = useRef(0);
  /** โหลดรายชื่อลูกค้าเมื่อเริ่มค้นหา และโหลดใหม่ถ้าเก่ากว่า 1 นาที (เพิ่งเพิ่มลูกค้า) */
  const load = () => {
    if (!clientsOn || Date.now() - loadedAt.current < 60_000) return;
    loadedAt.current = Date.now();
    if (list === null) setList([]);
    api.get<{ clients: C[] }>('/work/clients?all=1').then((r) => setList(r.clients)).catch(() => { loadedAt.current = 0; });
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (screens.md) ref.current?.focus(); else setModal(true); load(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const flat = useMemo(() => pages.flatMap((p) => (p.children ? p.children.filter((c) => !c.hidden) : p.hidden ? [] : [p])), [pages]);
  const nq = norm(q);
  const options = !nq ? [] : [
    ...(() => {
      const cs = (list ?? []).filter((c) => norm(`${clientName(c)}${c.tax_id ?? ''}${c.contact_name ?? ''}`).includes(nq)).slice(0, 8);
      return cs.length ? [{ label: <Typography.Text type="secondary" style={{ fontSize: 12 }}>รายชื่อลูกค้า</Typography.Text>, options: cs.map((c) => ({ value: `c:${c.id}`, label: <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{clientName(c)}{!c.active && <Typography.Text type="secondary"> (เลิกจ้าง)</Typography.Text>}</span><Typography.Text type="secondary" style={{ fontSize: 12 }}>{c.tax_id ?? ''}</Typography.Text></div> })) }] : [];
    })(),
    ...(() => {
      const ps = flat.filter((p) => norm(p.label).includes(nq)).slice(0, 5);
      return ps.length ? [{ label: <Typography.Text type="secondary" style={{ fontSize: 12 }}>เมนู</Typography.Text>, options: ps.map((p) => ({ value: `p:${p.key}`, label: <span>{p.icon} <span style={{ marginInlineStart: 6 }}>{p.label}</span></span> })) }] : [];
    })(),
  ];
  const pick = (v: string) => { setQ(''); setModal(false); ref.current?.blur(); nav(v.startsWith('c:') ? `/clients/${v.slice(2)}` : v.slice(2)); };
  const box = (autoFocus = false) => (
    <AutoComplete value={q} options={options} onSelect={pick} onSearch={setQ} onFocus={load} style={{ width: '100%' }} popupMatchSelectWidth={screens.md ? 420 : true}
      notFoundContent={nq ? (list === null && clientsOn ? 'กำลังโหลด…' : 'ไม่พบ ลองพิมพ์ชื่อหรือเลขผู้เสียภาษี') : undefined}>
      <Input ref={ref} autoFocus={autoFocus} prefix={<SearchOutlined style={{ color: '#8A9790' }} />} allowClear aria-label="ค้นหา"
        placeholder={clientsOn ? 'ค้นหาลูกค้า เลขผู้เสียภาษี หรือเมนู' : 'ค้นหาเมนู'}
        suffix={screens.lg ? <Typography.Text keyboard style={{ fontSize: 11, color: '#8A9790' }}>Ctrl K</Typography.Text> : null}
        style={{ background: '#F5F7F6', borderColor: 'transparent' }} />
    </AutoComplete>
  );
  if (screens.md) return <div style={{ width: '100%', maxWidth: 420 }}>{box()}</div>;
  return (
    <>
      <Button type="text" icon={<SearchOutlined />} onClick={() => { setModal(true); load(); }} aria-label="ค้นหา" />
      <Modal open={modal} onCancel={() => setModal(false)} footer={null} title="ค้นหา" destroyOnClose style={{ top: 24 }}>{box(true)}</Modal>
    </>
  );
}
