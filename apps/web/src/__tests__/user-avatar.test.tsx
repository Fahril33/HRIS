import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  UserAvatar,
  getAvatarInitials,
  isSafeAvatarUrl,
} from '@/components/ui/UserAvatar';

describe('UserAvatar', () => {
  it('computes 2-letter uppercase initials safely', () => {
    expect(getAvatarInitials('Nurul Aisyah Tentena')).toBe('NA');
    expect(getAvatarInitials('Budi')).toBe('B');
    expect(getAvatarInitials('   ')).toBe('U');
  });

  it('rejects unsafe avatar URLs and allows https/blob/data/relative paths', () => {
    expect(isSafeAvatarUrl('https://storage.yudhanusantara.com/avatars/1.jpg')).toBe(true);
    expect(isSafeAvatarUrl('blob:http://localhost:3000/abc')).toBe(true);
    expect(isSafeAvatarUrl('/avatars/local.png')).toBe(true);
    expect(isSafeAvatarUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAvatarUrl('')).toBe(false);
    expect(isSafeAvatarUrl(null)).toBe(false);
  });

  it('renders initials fallback when src is missing or unsafe', () => {
    const { rerender } = render(<UserAvatar name="Andi Pratama" src={null} />);
    expect(screen.getByText('AP')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();

    rerender(<UserAvatar name="Andi Pratama" src="javascript:alert(1)" />);
    expect(screen.getByText('AP')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('renders image for valid URL, falls back to initials on error, and recovers when src updates', () => {
    const { rerender } = render(
      <UserAvatar
        name="Siti Rahma"
        src="https://storage.yudhanusantara.com/avatars/old.jpg"
      />,
    );

    const img = screen.getByRole('img', { name: 'Foto profil Siti Rahma' });
    expect(img.getAttribute('src')).toBe('https://storage.yudhanusantara.com/avatars/old.jpg');

    fireEvent.error(img);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('SR')).toBeTruthy();

    rerender(
      <UserAvatar
        name="Siti Rahma"
        src="https://storage.yudhanusantara.com/avatars/new.jpg"
      />,
    );
    const recoveredImg = screen.getByRole('img', { name: 'Foto profil Siti Rahma' });
    expect(recoveredImg.getAttribute('src')).toBe(
      'https://storage.yudhanusantara.com/avatars/new.jpg',
    );
  });
});
