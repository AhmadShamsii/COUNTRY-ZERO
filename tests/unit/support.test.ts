import { describe, expect, it } from 'vitest';
import { checkoutUrl } from '@/features/support/checkout';

describe('UNIT-SUPPORT checkout links', () => {
  it('fills the amount in cents on a Polar checkout link', () => {
    const u = new URL(checkoutUrl('https://buy.polar.sh/polar_cl_abc', 15, 'dark', 'u-1'));
    expect(u.searchParams.get('reference_id')).toBe('u-1');
    expect(u.searchParams.get('amount')).toBe('1500');
    expect(u.searchParams.get('theme')).toBe('dark');
  });
  it('leaves other tip pages untouched', () => {
    expect(checkoutUrl('https://www.patreon.com/kliminate', 15, 'light')).toBe('https://www.patreon.com/kliminate');
  });
});
