import { randomBytes, randomUUID } from 'node:crypto';
import { env } from '../src/env.js';

/**
 * Opt-in diagnostic for Agora Cloud Recording `acquire` only.
 *
 * It never calls start/query/stop and never sends storage, token, callback, or
 * signing secrets. It sends fresh channels and minimal valid payloads so a
 * provider-side allocation timeout can be distinguished from a payload issue.
 */

const PLACEHOLDER_ID = '00000000000000000000000000000000';

function stop(message: string): never {
  console.error(`BLOCK ${message}`);
  process.exit(1);
}

if (process.env.ALIF_AGORA_E2E !== '1') {
  stop('set ALIF_AGORA_E2E=1 to confirm the real Agora probe');
}
if (!env.AGORA_APP_ID || env.AGORA_APP_ID === PLACEHOLDER_ID) {
  stop('AGORA_APP_ID is not configured');
}
if (
  !env.AGORA_RECORDING_CUSTOMER_ID ||
  env.AGORA_RECORDING_CUSTOMER_ID.startsWith('change-me')
) {
  stop('AGORA_RECORDING_CUSTOMER_ID is not configured');
}
if (
  !env.AGORA_RECORDING_CUSTOMER_SECRET ||
  env.AGORA_RECORDING_CUSTOMER_SECRET.startsWith('change-me')
) {
  stop('AGORA_RECORDING_CUSTOMER_SECRET is not configured');
}

function apiBaseUrl(): string {
  const region = env.AGORA_RECORDING_REGION?.trim();
  if (!region) return 'https://api.agora.io';
  return `https://${region.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
}

const host = apiBaseUrl();
const basic = Buffer.from(
  `${env.AGORA_RECORDING_CUSTOMER_ID}:${env.AGORA_RECORDING_CUSTOMER_SECRET}`,
).toString('base64');
const uid = '1';

const cases = [
  {
    name: 'minimal-explicit-EU',
    region: 'EU',
    clientRequest: { scene: 0, resourceExpiredHour: 24, region: 'EU' },
  },
  {
    name: 'minimal-auto-region',
    region: undefined,
    clientRequest: { scene: 0, resourceExpiredHour: 24 },
  },
];

let failed = false;

for (const testCase of cases) {
  const channel = `alif-probe-${randomBytes(10).toString('hex')}`;
  const correlationId = randomUUID();
  const startedAt = new Date().toISOString();
  const body = { cname: channel, uid, clientRequest: testCase.clientRequest };

  try {
    const response = await fetch(
      `${host}/v1/apps/${env.AGORA_APP_ID}/cloud_recording/acquire`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'x-request-id': correlationId,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      },
    );
    const text = await response.text();
    let parsed: unknown = undefined;
    try {
      parsed = text ? JSON.parse(text) : undefined;
    } catch {
      parsed = text.slice(0, 300);
    }
    const agoraRequestId =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>).requestId
        : undefined;

    console.log(
      JSON.stringify(
        {
          case: testCase.name,
          startedAt,
          finishedAt: new Date().toISOString(),
          host,
          region: testCase.region ?? null,
          channel,
          uid,
          correlationId,
          agoraRequestId: typeof agoraRequestId === 'string' ? agoraRequestId : null,
          httpStatus: response.status,
          response: parsed,
        },
        null,
        2,
      ),
    );
    if (!response.ok) failed = true;
  } catch (error) {
    failed = true;
    console.log(
      JSON.stringify(
        {
          case: testCase.name,
          startedAt,
          finishedAt: new Date().toISOString(),
          host,
          region: testCase.region ?? null,
          channel,
          uid,
          correlationId,
          error: error instanceof Error ? `${error.name}: ${error.message}` : 'UNKNOWN_ERROR',
        },
        null,
        2,
      ),
    );
  }
}

if (failed) process.exitCode = 1;
