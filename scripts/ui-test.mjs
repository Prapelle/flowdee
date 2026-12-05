// ทดสอบหน้าจอหลักด้วย Playwright: node scripts/ui-test.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const OUT = process.argv[3] || 'ui-shots';
import fs from 'node:fs';
fs.mkdirSync(OUT, { recursive: true });

const errors = [];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1360, height: 860 } });
p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('console: ' + m.text()); });
const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
const wait = (ms) => p.waitForTimeout(ms);

await p.goto(BASE + '/login');
await p.getByLabel('อีเมล').fill('admin@flowdee.test');
await p.getByLabel('รหัสผ่าน').fill('Admin12345');
await p.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
await p.getByText('ภาพรวม Subscription').waitFor();
await wait(500); await shot('01-admin-dashboard');

await p.getByRole('menuitem', { name: 'สำนักงานลูกค้า' }).click();
await p.getByRole('button', { name: 'สร้างสำนักงาน' }).click();
const stamp = Date.now();
const email = `ui${stamp}@test.co`;
await p.getByLabel('ชื่อสำนักงาน').fill('สำนักงานบัญชีทดสอบหน้าจอ');
await p.getByLabel('ชื่อเจ้าของ').fill('คุณเจ้าของ');
await p.getByLabel('อีเมลเจ้าของ (ใช้เข้าสู่ระบบ)').fill(email);
await wait(300); await shot('02-create-tenant');
await p.getByRole('button', { name: 'สร้าง', exact: true }).click();
const ta = p.locator('.ant-modal-confirm textarea');
await ta.waitFor();
const tempPw = (await ta.inputValue()).match(/รหัสผ่านชั่วคราว: (\S+)/)[1];
await p.getByRole('button', { name: 'OK' }).or(p.getByRole('button', { name: 'ตกลง' })).click();
await wait(400); await shot('03-tenant-list');

await p.getByText('สำนักงานบัญชีทดสอบหน้าจอ').first().click();
await p.getByRole('button', { name: 'ต่ออายุ' }).waitFor();
await wait(400); await shot('04-tenant-detail');
await p.getByRole('tab', { name: 'โมดูล' }).click();
await wait(300); await shot('05-tenant-modules');
await p.getByRole('tab', { name: 'Subscription' }).click();
await p.getByRole('button', { name: 'ต่ออายุ' }).click();
await wait(300); await shot('06-extend-modal');
await p.keyboard.press('Escape');

// logout -> owner
await p.locator('header button').last().click();
await p.getByText('ออกจากระบบ').click();
await p.getByLabel('อีเมล').fill(email);
await p.getByLabel('รหัสผ่าน').fill(tempPw);
await p.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
await p.getByText('ตั้งรหัสผ่านใหม่ก่อนเริ่มใช้งาน').waitFor();
await shot('07-force-change-pw');
await p.getByLabel('รหัสผ่านปัจจุบัน').fill(tempPw);
await p.getByLabel('รหัสผ่านใหม่', { exact: true }).fill('Owner12345');
await p.getByLabel('ยืนยันรหัสผ่านใหม่').fill('Owner12345');
await p.getByRole('button', { name: 'บันทึกรหัสผ่าน' }).click();
await p.getByText(/^สวัสดี/).waitFor();
await wait(400); await shot('08-office-home');

await p.getByRole('menuitem', { name: 'ตั้งค่าสำนักงาน' }).click();
await p.getByRole('menuitem', { name: 'ผู้ใช้' }).click();
await p.getByRole('button', { name: 'เพิ่มผู้ใช้' }).click();
await p.getByLabel('ชื่อ', { exact: true }).fill('พนักงานทดสอบ');
await p.getByLabel('อีเมล (ใช้เข้าสู่ระบบ)').fill(`staff-ui${stamp}@test.co`);
await p.getByRole('button', { name: 'สร้างบัญชี' }).click();
await p.locator('.ant-modal-confirm textarea').waitFor();
await p.getByRole('button', { name: 'OK' }).or(p.getByRole('button', { name: 'ตกลง' })).click();
await wait(400); await shot('09-office-users');

await p.getByRole('menuitem', { name: 'ไฟล์เอกสาร' }).click();
await p.locator('input[type=file]').setInputFiles({ name: 'งบการเงิน_2569.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
await p.getByText('งบการเงิน_2569.pdf').first().waitFor();
await wait(400); await shot('10-office-files');

await p.getByRole('menuitem', { name: 'แพ็กเกจของฉัน' }).click();
await p.getByText('การใช้งานเทียบโควต้า').waitFor();
await wait(400); await shot('11-office-plan');
await p.getByRole('menuitem', { name: 'บันทึกการแก้ไข' }).click();
await wait(600); await shot('12-office-audit');

const m = await b.newPage({ viewport: { width: 390, height: 844 } });
await m.context().addCookies(await p.context().cookies());
await m.goto(BASE + '/plan');
await m.getByText('การใช้งานเทียบโควต้า').waitFor();
await m.waitForTimeout(400);
const overflow = await m.evaluate(() => document.documentElement.scrollWidth - innerWidth);
await m.screenshot({ path: `${OUT}/13-mobile-plan.png`, fullPage: true });

console.log(JSON.stringify({ errors, mobileOverflow: overflow }, null, 2));
await b.close();
