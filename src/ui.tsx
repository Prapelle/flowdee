import { Tag, Typography, Modal, Input, Space, Button, message } from 'antd';
import { CopyOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import 'dayjs/locale/th';
import buddhistEra from 'dayjs/plugin/buddhistEra';
import { STATUS_LABEL, ROLES, type TenantStatus } from '../shared/catalog';

dayjs.extend(buddhistEra);
dayjs.locale('th');

export const STATUS_COLOR: Record<TenantStatus, string> = {
  trial: 'blue',
  active: 'green',
  grace: 'orange',
  suspended: 'red',
  cancelled: 'default',
};

export function StatusTag({ status, expiring }: { status: TenantStatus; expiring?: boolean }) {
  return (
    <Space size={4}>
      <Tag color={STATUS_COLOR[status]} style={{ marginInlineEnd: 0 }}>{STATUS_LABEL[status]}</Tag>
      {expiring && <Tag color="gold">ใกล้หมดอายุ</Tag>}
    </Space>
  );
}

export const roleLabel = (r: string) => (ROLES as Record<string, string>)[r] ?? r;

/** วันที่แบบไทย เช่น 5 ธ.ค. 2569 */
export const fdate = (v?: string | null) => (v ? dayjs(v).format('D MMM BBBB') : '–');
export const fdatetime = (v?: string | null) => (v ? dayjs(v).format('D MMM BB HH:mm') : '–');

export function fbytes(n: number) {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
}

export const fmoney = (n: number) => n.toLocaleString('th-TH') + ' บาท';

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    message.success('คัดลอกแล้ว');
  } catch {
    message.info('กรุณาเลือกข้อความแล้วคัดลอกเอง');
  }
}

/** แสดงรหัสผ่านชั่วคราวครั้งเดียว ให้ส่งต่อผู้ใช้ */
export function showTempPassword(email: string, password: string, title = 'สร้างบัญชีแล้ว') {
  const text = `เข้าสู่ระบบ flowdee\nอีเมล: ${email}\nรหัสผ่านชั่วคราว: ${password}\n${location.origin}\n(ระบบจะให้ตั้งรหัสผ่านใหม่เมื่อเข้าครั้งแรก)`;
  Modal.success({
    title,
    width: 480,
    content: (
      <Space direction="vertical" style={{ width: '100%' }}>
        <Typography.Text>ส่งข้อมูลนี้ให้ผู้ใช้ รหัสผ่านจะแสดงครั้งเดียวเท่านั้น</Typography.Text>
        <Input.TextArea value={text} autoSize readOnly style={{ fontFamily: 'monospace' }} />
        <Button icon={<CopyOutlined />} onClick={() => copyText(text)}>คัดลอก</Button>
      </Space>
    ),
  });
}

export function errMsg(e: unknown) {
  return e instanceof Error ? e.message : 'ระบบขัดข้อง';
}
