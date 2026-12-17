
import { randomUUID } from 'node:crypto';

const BASE_URL =
  process.env.API_BASE_URL ??
  'http://localhost:4000/api/v1';

const ACCESS_TOKEN =
  process.env.ADMIN_ACCESS_TOKEN;

const CATEGORY_ID =
  process.env.TEST_CATEGORY_ID;

const REQUEST_COUNT = 5;

if (!ACCESS_TOKEN || !CATEGORY_ID) {
  console.error(
    'Missing ADMIN_ACCESS_TOKEN or TEST_CATEGORY_ID',
  );

  process.exit(1);
}

const apiUrl = new URL(BASE_URL);

if (
  !['localhost', '127.0.0.1', '[::1]'].includes(
    apiUrl.hostname,
  )
) {
  console.error(
    'Concurrency test is restricted to localhost',
  );

  process.exit(1);
}

const suffix = randomUUID();

const payload = {
  categoryId: CATEGORY_ID,
  name: `Concurrency Test ${suffix}`,
  slug: `concurrency-test-${suffix}`,
  price: 49000,
};

async function createTheme(index) {
  try {
    const response = await fetch(
      `${BASE_URL.replace(/\/+$/, '')}/themes`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ACCESS_TOKEN}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
      },
    );

    const text = await response.text();

    let body;

    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }

    return {
      request: index,
      status: response.status,
      body,
    };
  } catch (error) {
    return {
      request: index,
      status: 0,
      body: {
        message: error.message,
      },
    };
  }
}

async function main() {
  console.log('Starting concurrency test...');
  console.log(`Slug: ${payload.slug}`);
  console.log(`Requests: ${REQUEST_COUNT}`);

  const results = await Promise.all(
    Array.from(
      { length: REQUEST_COUNT },
      (_, index) => createTheme(index + 1),
    ),
  );

  console.table(
    results.map((result) => ({
      request: result.request,
      status: result.status,
      message: result.body?.message ?? '',
    })),
  );

  const created = results.filter(
    (result) => result.status === 201,
  );

  const conflicts = results.filter(
    (result) => result.status === 409,
  );

  const unexpected = results.filter(
    (result) =>
      ![201, 409].includes(result.status),
  );

  console.log(`Created: ${created.length}`);
  console.log(`Conflicts: ${conflicts.length}`);
  console.log(`Unexpected: ${unexpected.length}`);

  if (
    created.length === 1 &&
    conflicts.length === REQUEST_COUNT - 1 &&
    unexpected.length === 0
  ) {
    console.log('PASS: Unique slug protected');

    console.log(
      'Created theme ID:',
      created[0].body?.id ??
        created[0].body?.data?.id ??
        'Check response structure',
    );

    return;
  }

  console.error('FAIL: Unexpected test result');

  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
