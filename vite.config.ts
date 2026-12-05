import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// ตอนพัฒนา: หน้าเว็บที่ :5173 ส่ง /api ไปที่ wrangler dev :8787
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
  build: {
    outDir: 'dist', chunkSizeWarningLimit: 1500,
    // แยกไลบรารีที่ไม่ค่อยเปลี่ยนออกเป็นไฟล์ของตัวเอง → deploy ใหม่แล้วเบราว์เซอร์ยังใช้ไฟล์เดิมในเครื่องได้
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return 'vendor-react';
          if (/[\\/](jspdf|html2canvas|dompurify|canvg|fflate)[\\/]/.test(id)) return undefined;
          if (/[\\/](@ant-design|antd|rc-[\w-]+|@rc-component)[\\/]/.test(id)) return 'vendor-antd';
          if (/[\\/]dayjs[\\/]/.test(id)) return 'vendor-antd';
          return undefined;
        },
      },
    },
  },
});
