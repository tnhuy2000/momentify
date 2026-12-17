import type { Request, Response } from 'express';
import { PublicInvitationHeadersMiddleware } from './public-invitation-headers.middleware';

describe('PublicInvitationHeadersMiddleware', () => {
  it('sets headers before calling next exactly once', () => {
    const headers = new Map<string, string>();
    const res = {
      setHeader: (name: string, value: string) => headers.set(name, value),
    } as unknown as Response;
    let nextCalls = 0;

    new PublicInvitationHeadersMiddleware().use({} as Request, res, () => {
      expect(headers.get('Cache-Control')).toBe('private, no-store');
      expect(headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
      expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
      nextCalls++;
    });

    expect(nextCalls).toBe(1);
  });
});
