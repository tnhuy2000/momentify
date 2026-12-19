// Pure, testable transport. App code must use the server-only wrapper in server.ts.
// This milestone deliberately implements GET only; authenticated mutations come later.
export type ApiErrorCode =
  | 'CONFIG'
  | 'NETWORK'
  | 'HTTP'
  | 'INVALID_RESPONSE';

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number | undefined;

  constructor(code: ApiErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export type ApiQuery = Readonly<Record<string, string | number | boolean | undefined>>;
export type ApiReadResult = { status: number; data: unknown };

const configError = () =>
  new ApiError('CONFIG', 'Cấu hình kết nối API không hợp lệ.');

export function buildApiUrl(
  baseUrl: string | undefined,
  path: string,
  query: ApiQuery = {},
): URL {
  // Paths are developer-selected route segments, not arbitrary external URLs.
  // No dot segments, encoded separators, backslashes, query or fragment in path.
  if (
    !baseUrl ||
    !path ||
    path.split('/').some((segment) => !/^[a-zA-Z0-9_-]+$/.test(segment))
  ) {
    throw configError();
  }

  let base: URL;
  try {
    if (!/^https?:\/\//i.test(baseUrl) || baseUrl !== baseUrl.trim() || /[\u0000-\u0020\u007f\\]/.test(baseUrl)) {
      throw configError();
    }
    base = new URL(baseUrl);
  } catch {
    throw configError();
  }

  if (
    (base.protocol !== 'http:' && base.protocol !== 'https:') ||
    !base.hostname ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  ) {
    throw configError();
  }

  base.pathname = base.pathname.replace(/\/+$/, '') + '/';
  const result = new URL(path, base);
  if (result.origin !== base.origin || !result.pathname.startsWith(base.pathname)) {
    throw configError();
  }

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) result.searchParams.set(key, String(value));
  }
  return result;
}

type ReadOptions = {
  query?: ApiQuery;
  // Injectable only for deterministic unit tests.
  fetcher?: typeof fetch;
};

export async function readApiJson(
  baseUrl: string | undefined,
  path: string,
  options: ReadOptions = {},
): Promise<ApiReadResult> {
  const url = buildApiUrl(baseUrl, path, options.query);
  let response: Response;
  try {
    response = await (options.fetcher ?? fetch)(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // Do not return raw fetch errors: they may contain the private API origin.
    throw new ApiError('NETWORK', 'Không thể kết nối API hoặc yêu cầu đã hết hạn.');
  }

  if (!response.ok) {
    // Never expose a backend error body/stack in this public setup screen.
    void response.body?.cancel().catch(() => {});
    throw new ApiError('HTTP', 'API trả về trạng thái không thành công.', response.status);
  }
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (mime !== 'application/json' && !mime?.endsWith('+json')) {
    void response.body?.cancel().catch(() => {});
    throw new ApiError('INVALID_RESPONSE', 'API không trả về JSON hợp lệ.', response.status);
  }

  try {
    const data: unknown = await response.json();
    return { status: response.status, data };
  } catch {
    throw new ApiError('INVALID_RESPONSE', 'Không thể đọc phản hồi JSON.', response.status);
  }
}
