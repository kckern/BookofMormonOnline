import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { verifySocialToken } from '../../src/data/loaders/socialsignin.js';

const claims = {
  sub: '123', aud: 'ours', iss: 'https://accounts.google.com',
  email: 'a@example.com', email_verified: 'true', name: 'A', picture: 'https://example.com/a.png',
};

describe('verifySocialToken google', () => {
  beforeEach(() => { vi.stubEnv('GOOGLE_CLIENT_ID', 'ours, second'); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
  const verify = (over: Record<string, unknown> = {}) => {
    vi.spyOn(axios, 'get').mockResolvedValue({ data: { ...claims, ...over } });
    return verifySocialToken('google', 'tok');
  };

  it('accepts a token minted for us', async () => {
    expect(await verify()).toMatchObject({ social_id: '123', email: 'a@example.com' });
    expect(await verify({ aud: 'second' })).not.toBeNull();
  });
  it("rejects another app's token", async () => { expect(await verify({ aud: 'theirs' })).toBeNull(); });
  it('rejects a missing audience', async () => { expect(await verify({ aud: undefined })).toBeNull(); });
  it('rejects a foreign issuer', async () => { expect(await verify({ iss: 'https://evil.example' })).toBeNull(); });
  it('drops an unverified email so it cannot link accounts', async () => {
    expect(await verify({ email_verified: 'false' })).toMatchObject({ social_id: '123', email: '' });
    expect(await verify({ email_verified: undefined })).toMatchObject({ email: '' });
  });
  it('falls back to the built-in client id', async () => {
    vi.stubEnv('GOOGLE_CLIENT_ID', '');
    expect(await verify()).toBeNull();
    expect(await verify({ aud: atob('NDA1MDg5ODg1Nzg3LWk5ODJoaW85M2xhYmJjY29jMWRvamhsYzF1aW5ubXN2LmFwcHMuZ29vZ2xldXNlcmNvbnRlbnQuY29t') })).not.toBeNull();
  });
});
