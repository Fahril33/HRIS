/**
 * Utilities to guarantee WebRTC camera tracks are always released when
 * the page loses focus, becomes hidden, or unmounts — including race
 * conditions where the user enters a page briefly and immediately switches
 * tabs while `getUserMedia()` or `video.play()` is still pending.
 */

export interface MediaTrackLike {
  stop: () => void;
  readyState?: string;
}

export interface MediaStreamLike {
  getTracks: () => MediaTrackLike[];
}

export interface VideoElementLike {
  srcObject: unknown;
  pause: () => void;
  play: () => Promise<void>;
}

export interface DocumentFocusLike {
  hidden?: boolean;
  visibilityState?: string;
  hasFocus?: () => boolean;
}

/**
 * Returns true only when the document is visible and focused.
 * Conservative: if `hidden` is true or `visibilityState` is `'hidden'` or
 * `hasFocus()` returns `false`, treats the page as inactive.
 */
export function isDocumentActive(
  doc: DocumentFocusLike | undefined = typeof document !== 'undefined' ? document : undefined,
): boolean {
  if (!doc) return true;
  if (doc.hidden) return false;
  if (doc.visibilityState && doc.visibilityState !== 'visible') return false;
  if (typeof doc.hasFocus === 'function' && !doc.hasFocus()) return false;
  return true;
}

export function stopMediaStream(stream: MediaStreamLike | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore tracks that are already stopped or invalidated by the browser.
    }
  }
}

function isMediaStreamLike(value: unknown): value is MediaStreamLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getTracks' in value &&
    typeof (value as MediaStreamLike).getTracks === 'function'
  );
}

export function detachVideoElement(video: VideoElementLike | null | undefined): void {
  if (!video) return;
  if (isMediaStreamLike(video.srcObject)) {
    stopMediaStream(video.srcObject);
  }
  try {
    video.pause();
  } catch {
    // Ignore pause failures on unattached/unloaded media elements.
  }
  video.srcObject = null;
}

export interface StartCameraOptions<TStream extends MediaStreamLike> {
  getUserMedia: () => Promise<TStream>;
  getVideo: () => VideoElementLike | null;
  isAllowed: () => boolean;
  onStatus?: (status: 'initializing' | 'ready' | 'paused') => void;
}

export type StartCameraResult = 'started' | 'aborted';

/**
 * Manages camera start/stop attempts and tracks every acquired MediaStream
 * so no orphaned stream can remain live after a fast tab switch or unmount.
 */
export class CameraStreamController<TStream extends MediaStreamLike = MediaStream> {
  private attemptId = 0;
  private currentStream: TStream | null = null;
  private activeStreams = new Set<MediaStreamLike>();
  private inFlightCount = 0;

  get stream(): TStream | null {
    return this.currentStream;
  }

  get isActiveOrPending(): boolean {
    return this.currentStream !== null || this.inFlightCount > 0;
  }

  get currentAttemptId(): number {
    return this.attemptId;
  }

  stopAll(video?: VideoElementLike | null): void {
    this.attemptId += 1;
    if (this.currentStream) {
      stopMediaStream(this.currentStream);
      this.activeStreams.delete(this.currentStream);
      this.currentStream = null;
    }
    for (const s of this.activeStreams) {
      stopMediaStream(s);
    }
    this.activeStreams.clear();
    if (video) {
      detachVideoElement(video);
    }
  }

  async start(options: StartCameraOptions<TStream>): Promise<StartCameraResult> {
    const { getUserMedia, getVideo, isAllowed, onStatus } = options;

    this.stopAll(getVideo());
    if (!isAllowed()) {
      onStatus?.('paused');
      return 'aborted';
    }

    const attemptId = this.attemptId;
    this.inFlightCount += 1;
    onStatus?.('initializing');

    let stream: TStream;
    try {
      stream = await getUserMedia();
    } catch (err) {
      this.inFlightCount = Math.max(0, this.inFlightCount - 1);
      if (attemptId !== this.attemptId) {
        return 'aborted';
      }
      throw err;
    }

    this.activeStreams.add(stream);

    if (attemptId !== this.attemptId || !isAllowed()) {
      stopMediaStream(stream);
      this.activeStreams.delete(stream);
      this.inFlightCount = Math.max(0, this.inFlightCount - 1);
      if (attemptId === this.attemptId) {
        detachVideoElement(getVideo());
        onStatus?.('paused');
      }
      return 'aborted';
    }

    this.currentStream = stream;
    const video = getVideo();
    if (video) {
      video.srcObject = stream;
      await video.play().catch(() => undefined);
    }

    this.inFlightCount = Math.max(0, this.inFlightCount - 1);

    // Re-check after video.play() in case focus/route changed during playback startup.
    if (attemptId !== this.attemptId || !isAllowed() || this.currentStream !== stream) {
      stopMediaStream(stream);
      this.activeStreams.delete(stream);
      if (this.currentStream === stream) {
        this.currentStream = null;
      }
      if (attemptId === this.attemptId) {
        detachVideoElement(getVideo());
        onStatus?.('paused');
      }
      return 'aborted';
    }

    onStatus?.('ready');
    return 'started';
  }
}
