import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MARKETING_CONFIG } from '../src/modules/settings/settings.service.js';

/**
 * The public web bundle prerenders static marketing HTML from a JSON copy of
 * the built-in defaults. This test prevents the two copies from drifting.
 */
describe('marketing default config sync', () => {
  it('matches the JSON shipped to admin-web', () => {
    const file = fileURLToPath(new URL('../../admin-web/src/public/defaultMarketingConfig.json', import.meta.url));
    const shipped = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    expect(shipped).toEqual(DEFAULT_MARKETING_CONFIG);
  });
});
