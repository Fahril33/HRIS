import { beforeEach, describe, expect, it } from 'vitest';
import { loadFormDraft, saveFormDraft } from '@/core/storage/formDraftCache';

describe('Credential exclusion from form drafts', () => {
  beforeEach(() => localStorage.clear());
  it('removes credentials recursively, including password resets and access tokens', () => {
    saveFormDraft('employee', {
      full_name: 'Budi',
      new_password: 'private',
      access_token: 'private',
      nested: [{ label: 'safe', confirmPassword: 'private', apiSecret: 'private' }],
    });
    const raw = localStorage.getItem('hris:form-draft:v1:employee')!;
    expect(raw).not.toContain('private');
    expect(loadFormDraft('employee', {})).toEqual({
      full_name: 'Budi',
      nested: [{ label: 'safe' }],
    });
  });
  it('scrubs previously cached secrets when loading an existing draft', () => {
    localStorage.setItem(
      'hris:form-draft:v1:old',
      JSON.stringify({
        expiresAt: Date.now() + 60_000,
        data: { name: 'Budi', accessToken: 'old-secret' },
      }),
    );
    expect(loadFormDraft('old', {})).toEqual({ name: 'Budi' });
    expect(localStorage.getItem('hris:form-draft:v1:old')).not.toContain('old-secret');
  });
});
