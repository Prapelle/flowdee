import { Tag, Typography, Modal, Input, Space, Button, message, DatePicker, Form, type DatePickerProps, type FormInstance } from 'antd';
import { useState, type ReactNode } from 'react';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { CopyOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import 'dayjs/locale/th';
import buddhistEra from 'dayjs/plugin/buddhistEra';
import { STATUS_LABEL, ROLES, type TenantStatus } from '../shared/catalog';

dayjs.extend(buddhistEra);
dayjs.extend(customParseFormat);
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

/* ---------- ช่องวันที่แบบไทย: แสดง พ.ศ. และพิมพ์ได้ทั้ง "20 เม.ย. 2570", "20/4/2570", "2027-04-20" ---------- */
export function ThDate(props: DatePickerProps) {
  const { onChange, ...rest } = props;
  return (
    <DatePicker
      placeholder="เลือกวันที่"
      {...rest}
      format={['D MMM BBBB', 'D MMM YYYY', 'D/M/YYYY', 'D-M-YYYY', 'YYYY-MM-DD']}
      onChange={(d, s) => (onChange as ((d: unknown, s: unknown) => void) | undefined)?.(d && d.year() > 2400 ? d.subtract(543, 'year') : d, s)}
    />
  );
}

/** หน้าต่างฟอร์ม: สร้างฟอร์มใหม่ทุกครั้งที่เปิด (ค่าเริ่มต้นถูกต้องเสมอ ไม่ค้างจากครั้งก่อน) */
export function FormModal<T = any>({ open, title, onCancel, onFinish, initialValues, okText = 'บันทึก', width, children }: {
  open: boolean; title: ReactNode; onCancel: () => void; onFinish: (v: T) => Promise<unknown> | unknown; initialValues?: Partial<T> | Record<string, unknown>; okText?: string; width?: number; children: ReactNode | ((f: FormInstance) => ReactNode);
}) {
  return (
    <Modal open={open} title={title} onCancel={onCancel} footer={null} width={width} destroyOnClose>
      {open && <FormBody onFinish={onFinish} initialValues={initialValues} okText={okText} onCancel={onCancel}>{children}</FormBody>}
    </Modal>
  );
}
function FormBody({ onFinish, initialValues, okText, onCancel, children }: { onFinish: (v: any) => unknown; initialValues?: object; okText: string; onCancel: () => void; children: ReactNode | ((f: FormInstance) => ReactNode) }) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  return (
    <Form form={form} layout="vertical" initialValues={initialValues} onFinish={async (v) => { setBusy(true); try { await onFinish(v); } finally { setBusy(false); } }}>
      {typeof children === 'function' ? children(form) : children}
      <Space style={{ width: '100%', justifyContent: 'flex-end', marginTop: 8 }}>
        <Button onClick={onCancel}>ยกเลิก</Button>
        <Button type="primary" htmlType="submit" loading={busy}>{okText}</Button>
      </Space>
    </Form>
  );
}
