import { ApiError, readApiJson } from '../src/lib/momentify-api/transport.ts';

// Manual local diagnostic. Never read admin/customer endpoints or send credentials.
// Invoke from apps/admin: node --env-file=.env.local scripts/check-momentify-api.mjs
async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Chỉ chạy kiểm tra kết nối trong môi trường phát triển.');
    process.exitCode = 1;
    return;
  }

  const path = process.env.ADMIN_API_PROBE_PATH || '=themes';
  try {
    const result = await readApiJson(process.env.API_BASE_URL, path);
    console.log('Momentify API: CONNECTED (HTTP ' + result.status + ', valid JSON)');
    console.log('Kiểm tra kết nối thành công. Chưa kiểm tra authentication hoặc RBAC.');
  } catch (error) {
    if (error instanceof ApiError) {
      const status = error.status ? ' | HTTP ' + error.status : '';
      console.error('Momentify API: ' + error.code + status);
      if (error.status === 404) {
        console.error('Kiểm tra API_BASE_URL, prefix và ADMIN_API_PROBE_PATH.');
      } else if (error.status === 401 || error.status === 403) {
        console.error('Chọn endpoint GET public không cần token.');
      } else {
        console.error(error.message);
      }
    } else {
      // Do not print raw errors or backend URLs, response body, secrets.
      console.error('Không thể xác minh kết nối API.');
    }
    process.exitCode = 1;
  }
}

await main();
