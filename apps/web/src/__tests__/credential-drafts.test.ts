import { beforeEach, describe, expect, it } from 'vitest';
import { clearAllFormDrafts, loadFormDraft, saveFormDraft } from '@/core/storage/formDraftCache';

describe('Credential exclusion & PII isolation in form drafts', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('stores drafts in sessionStorage (not localStorage) and removes credentials recursively', () => {
    saveFormDraft('employee', {
      full_name: 'Budi',
      new_password: 'private',
      access_token: 'private',
      nested: [{ label: 'safe', confirmPassword: 'private', apiSecret: 'private' }],
    });
    expect(localStorage.getItem('hris:form-draft:v1:employee')).toBeNull();
    const raw = sessionStorage.getItem('hris:form-draft:v1:employee')!;
    expect(raw).not.toContain('private');
    expect(loadFormDraft('employee', {})).toEqual({
      full_name: 'Budi',
      nested: [{ label: 'safe' }],
    });
  });

  it('scrubs previously cached secrets in sessionStorage and removes legacy localStorage PII drafts', () => {
    localStorage.setItem(
      'hris:form-draft:v1:old',
      JSON.stringify({
        expiresAt: Date.now() + 60_000,
        data: { nik: '7271010101950001', accessToken: 'old-secret' },
      }),
    );
    sessionStorage.setItem(
      'hris:form-draft:v1:old',
      JSON.stringify({
        expiresAt: Date.now() + 60_000,
        data: { name: 'Budi', accessToken: 'old-secret' },
      }),
    );
    expect(loadFormDraft('old', {})).toEqual({ name: 'Budi' });
    expect(localStorage.getItem('hris:form-draft:v1:old')).toBeNull();
    expect(sessionStorage.getItem('hris:form-draft:v1:old')).not.toContain('old-secret');
  });

  it('clearAllFormDrafts purges all draft keys across sessionStorage and localStorage on logout', () => {
    saveFormDraft('auth:register', { nik: '7271010101950001', email: 'a@b.co' });
    localStorage.setItem('hris:form-draft:v1:legacy', JSON.stringify({ data: { nik: '123' } }));
    localStorage.setItem('unrelated-key', 'keep');

    clearAllFormDrafts();

    expect(sessionStorage.getItem('hris:form-draft:v1:auth:register')).toBeNull();
    expect(localStorage.getItem('hris:form-draft:v1:legacy')).toBeNull();
    expect(localStorage.getItem('unrelated-key')).toBe('keep');
  });
});
