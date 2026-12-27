import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOverlayBackGuard } from '@/core/navigation/useOverlayBackGuard';

function GuardHarness({
  open,
  onClose,
  canClose = true,
}: {
  open: boolean;
  onClose: () => void;
  canClose?: boolean;
}) {
  useOverlayBackGuard({ open, onClose, canClose });
  return null;
}

describe('useOverlayBackGuard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('pushes a history marker on open and closes on browser back (popstate)', () => {
    const onClose = vi.fn();
    const pushSpy = vi.spyOn(window.history, 'pushState');

    const { rerender } = render(<GuardHarness open={true} onClose={onClose} />);
    expect(pushSpy).toHaveBeenCalledTimes(1);
    expect((window.history.state as { __hrisOverlayId?: string })?.__hrisOverlayId).toBeTruthy();

    // Simulate Android/iOS Back gesture popping the synthetic state
    act(() => {
      window.history.replaceState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(onClose).toHaveBeenCalledTimes(1);

    // Rerender closed after onClose — should not call history.back() again
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    rerender(<GuardHarness open={false} onClose={onClose} />);
    expect(backSpy).not.toHaveBeenCalled();
  });

  it('cleans up synthetic history entry when closed normally via UI', () => {
    const onClose = vi.fn();
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {});

    const { rerender } = render(<GuardHarness open={true} onClose={onClose} />);
    rerender(<GuardHarness open={false} onClose={onClose} />);

    expect(onClose).not.toHaveBeenCalled();
    expect(backSpy).toHaveBeenCalledTimes(1);
  });

  it('closes only the topmost overlay when multiple overlays are stacked (LIFO)', () => {
    const onCloseParent = vi.fn();
    const onCloseChild = vi.fn();

    render(
      <>
        <GuardHarness open={true} onClose={onCloseParent} />
        <GuardHarness open={true} onClose={onCloseChild} />
      </>,
    );

    const childState = window.history.state as { __hrisOverlayId?: string };
    expect(childState?.__hrisOverlayId).toBeTruthy();

    // Pop the child state
    act(() => {
      window.history.replaceState({ __hrisOverlayId: 'parent-marker' }, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(onCloseChild).toHaveBeenCalledTimes(1);
    expect(onCloseParent).not.toHaveBeenCalled();
  });

  it('prevents dismissal and restores marker when canClose is false', () => {
    const onClose = vi.fn();
    const pushSpy = vi.spyOn(window.history, 'pushState');

    render(<GuardHarness open={true} onClose={onClose} canClose={false} />);
    expect(pushSpy).toHaveBeenCalledTimes(1);

    act(() => {
      window.history.replaceState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(pushSpy).toHaveBeenCalledTimes(2);
    expect((window.history.state as { __hrisOverlayId?: string })?.__hrisOverlayId).toBeTruthy();
  });
});
