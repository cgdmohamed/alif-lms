import { describe, expect, it, vi } from 'vitest';
import { sendBackgroundEmail, sendConfirmedEmail } from '../src/modules/individuals/mailer.js';
import { logger } from '../src/middleware/logger.js';

describe('transactional email delivery', () => {
  it('waits for SMTP acceptance before a confirmed send succeeds', async () => {
    let accept!: () => void;
    const pending = new Promise<void>((resolve) => { accept = resolve; });
    let finished = false;
    const result = sendConfirmedEmail('resend-activation', () => pending).then(() => { finished = true; });
    await Promise.resolve();
    expect(finished).toBe(false);
    accept();
    await result;
    expect(finished).toBe(true);
  });

  it('reports a safe 503 and logs only the failure code', async () => {
    const log = vi.spyOn(logger, 'warn').mockImplementation(() => logger);
    try {
      const error = Object.assign(new Error('SMTP response contains a secret'), { code: 'EAUTH' });
      await expect(sendConfirmedEmail('resend-activation', () => Promise.reject(error))).rejects.toMatchObject({
        status: 503,
        code: 'EMAIL_DELIVERY_FAILED',
      });
      expect(log).toHaveBeenCalledWith(
        { kind: 'resend-activation', code: 'EAUTH' },
        'Transactional email delivery failed',
      );
      expect(JSON.stringify(log.mock.calls)).not.toContain('SMTP response contains a secret');
    } finally {
      log.mockRestore();
    }
  });

  it('logs background failures without an unhandled rejection', async () => {
    const log = vi.spyOn(logger, 'warn').mockImplementation(() => logger);
    try {
      sendBackgroundEmail('signup-verification', () => Promise.reject(Object.assign(new Error('private'), { code: 'ETIMEDOUT' })));
      await vi.waitFor(() => {
        expect(log).toHaveBeenCalledWith(
          { kind: 'signup-verification', code: 'ETIMEDOUT' },
          'Transactional email delivery failed',
        );
      });
    } finally {
      log.mockRestore();
    }
  });
});
