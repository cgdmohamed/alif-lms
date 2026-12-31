import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { signAccessToken, signCustomerAccessToken } from '../src/utils/jwt.js';

// The limiter runs before routing, so an unknown path counts without touching the database.
const path = '/api/v1/rate-limit-probe';

const bearer = (userId: string) =>
  `Bearer ${signAccessToken({ userId } as Parameters<typeof signAccessToken>[0])}`;

async function statuses(app: ReturnType<typeof createApp>, count: number, authorization?: string) {
  const seen: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const call = request(app).get(path);
    seen.push((await (authorization ? call.set('Authorization', authorization) : call)).status);
  }
  return seen;
}

describe('request limit', () => {
  it('gives each signed-in account its own allowance behind one address', async () => {
    const app = createApp();
    const first = bearer('student-a');
    expect(await statuses(app, 120, first)).not.toContain(429);
    expect(await statuses(app, 1, first)).toEqual([429]);
    // A classmate on the same network, a buyer and a signed-out visitor are unaffected.
    expect(await statuses(app, 1, bearer('student-b'))).not.toContain(429);
    expect(await statuses(app, 1, `Bearer ${signCustomerAccessToken('buyer', 'session')}`)).not.toContain(429);
    expect(await statuses(app, 1)).not.toContain(429);
  });

  it('limits signed-out traffic per address, including made-up tokens', async () => {
    const app = createApp();
    expect(await statuses(app, 300)).not.toContain(429);
    expect(await statuses(app, 1)).toEqual([429]);
    expect(await statuses(app, 1, 'Bearer not-a-real-token')).toEqual([429]);
  });
});
