import { describe, expect, it, vi } from 'vitest';
import {
  CameraStreamController,
  detachVideoElement,
  isDocumentActive,
  type MediaStreamLike,
  type VideoElementLike,
} from '@/features/mobile/cameraLifecycle';

function createMockStream() {
  const stop = vi.fn();
  const stream: MediaStreamLike = {
    getTracks: () => [{ stop }],
  };
  return { stream, stop };
}

function createMockVideo(): VideoElementLike & {
  pause: ReturnType<typeof vi.fn>;
  play: ReturnType<typeof vi.fn>;
} {
  return {
    srcObject: null,
    pause: vi.fn(),
    play: vi.fn().mockResolvedValue(undefined),
  };
}

describe('cameraLifecycle', () => {
  it('detects inactive documents conservatively', () => {
    expect(isDocumentActive({ hidden: false, visibilityState: 'visible', hasFocus: () => true })).toBe(true);
    expect(isDocumentActive({ hidden: true, visibilityState: 'visible', hasFocus: () => true })).toBe(false);
    expect(isDocumentActive({ hidden: false, visibilityState: 'hidden', hasFocus: () => true })).toBe(false);
    expect(isDocumentActive({ hidden: false, visibilityState: 'prerender', hasFocus: () => true })).toBe(false);
    expect(isDocumentActive({ hidden: false, visibilityState: 'visible', hasFocus: () => false })).toBe(false);
  });

  it('aborts without calling getUserMedia when page is already inactive', async () => {
    const controller = new CameraStreamController<MediaStreamLike>();
    const getUserMedia = vi.fn();
    const video = createMockVideo();
    const onStatus = vi.fn();

    const result = await controller.start({
      getUserMedia,
      getVideo: () => video,
      isAllowed: () => false,
      onStatus,
    });

    expect(result).toBe('aborted');
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(onStatus).toHaveBeenCalledWith('paused');
    expect(controller.isActiveOrPending).toBe(false);
  });

  it('immediately stops stream if user switches tab while getUserMedia is pending', async () => {
    const controller = new CameraStreamController<MediaStreamLike>();
    const video = createMockVideo();
    const { stream, stop } = createMockStream();
    const onStatus = vi.fn();

    let resolveStream!: (s: MediaStreamLike) => void;
    const pendingPromise = new Promise<MediaStreamLike>((resolve) => {
      resolveStream = resolve;
    });

    let allowed = true;
    const startPromise = controller.start({
      getUserMedia: () => pendingPromise,
      getVideo: () => video,
      isAllowed: () => allowed,
      onStatus,
    });

    expect(controller.isActiveOrPending).toBe(true);

    // User immediately switches tab / blurs window before getUserMedia resolves
    allowed = false;
    controller.stopAll(video);
    resolveStream(stream);

    const result = await startPromise;

    expect(result).toBe('aborted');
    expect(stop).toHaveBeenCalledTimes(1);
    expect(video.srcObject).toBeNull();
    expect(controller.stream).toBeNull();
    expect(controller.isActiveOrPending).toBe(false);
  });

  it('stops stream even if focus is lost without stopAll before getUserMedia resolves', async () => {
    const controller = new CameraStreamController<MediaStreamLike>();
    const video = createMockVideo();
    const { stream, stop } = createMockStream();
    const onStatus = vi.fn();

    let resolveStream!: (s: MediaStreamLike) => void;
    const pendingPromise = new Promise<MediaStreamLike>((resolve) => {
      resolveStream = resolve;
    });

    let allowed = true;
    const startPromise = controller.start({
      getUserMedia: () => pendingPromise,
      getVideo: () => video,
      isAllowed: () => allowed,
      onStatus,
    });

    allowed = false;
    resolveStream(stream);

    const result = await startPromise;

    expect(result).toBe('aborted');
    expect(stop).toHaveBeenCalledTimes(1);
    expect(video.srcObject).toBeNull();
    expect(onStatus).toHaveBeenLastCalledWith('paused');
    expect(controller.isActiveOrPending).toBe(false);
  });

  it('stops stream and detaches video if user leaves while video.play() is pending', async () => {
    const controller = new CameraStreamController<MediaStreamLike>();
    const { stream, stop } = createMockStream();
    const video = createMockVideo();
    let resolvePlay!: () => void;
    video.play.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolvePlay = resolve;
        }),
    );

    let allowed = true;
    const onStatus = vi.fn();
    const startPromise = controller.start({
      getUserMedia: async () => stream,
      getVideo: () => video,
      isAllowed: () => allowed,
      onStatus,
    });

    // Wait a microtask so video.play() has been called
    await Promise.resolve();
    await Promise.resolve();
    expect(video.srcObject).toBe(stream);

    // User switches tab during video.play()
    allowed = false;
    resolvePlay();

    const result = await startPromise;

    expect(result).toBe('aborted');
    expect(stop).toHaveBeenCalled();
    expect(video.pause).toHaveBeenCalled();
    expect(video.srcObject).toBeNull();
    expect(controller.stream).toBeNull();
    expect(controller.isActiveOrPending).toBe(false);
    expect(onStatus).toHaveBeenLastCalledWith('paused');
  });

  it('stops older racing stream when a second start() call supersedes it', async () => {
    const controller = new CameraStreamController<MediaStreamLike>();
    const video = createMockVideo();
    const first = createMockStream();
    const second = createMockStream();

    let resolveFirst!: (s: MediaStreamLike) => void;
    const firstPromise = controller.start({
      getUserMedia: () =>
        new Promise<MediaStreamLike>((resolve) => {
          resolveFirst = resolve;
        }),
      getVideo: () => video,
      isAllowed: () => true,
    });

    const secondPromise = controller.start({
      getUserMedia: async () => second.stream,
      getVideo: () => video,
      isAllowed: () => true,
    });

    expect(await secondPromise).toBe('started');
    expect(video.srcObject).toBe(second.stream);

    // Older promise finally resolves after newer stream is already active
    resolveFirst(first.stream);
    expect(await firstPromise).toBe('aborted');
    expect(first.stop).toHaveBeenCalledTimes(1);
    expect(second.stop).not.toHaveBeenCalled();
    expect(controller.stream).toBe(second.stream);
  });

  it('detachVideoElement stops tracks attached directly to srcObject and pauses video', () => {
    const { stream, stop } = createMockStream();
    const video = createMockVideo();
    video.srcObject = stream;

    detachVideoElement(video);

    expect(stop).toHaveBeenCalledTimes(1);
    expect(video.pause).toHaveBeenCalledTimes(1);
    expect(video.srcObject).toBeNull();
  });
});
