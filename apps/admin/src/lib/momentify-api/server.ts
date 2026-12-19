import 'server-only';

import { readApiJson, type ApiQuery } from './transport';

// No access to process.env on the client. Read the base URL at runtime, not at
// module initialization. Do not expose a browser-controlled generic proxy.
export function apiGet(path: string, query?: ApiQuery) {
  return readApiJson(process.env.API_BASE_URL, path, { query });
}
