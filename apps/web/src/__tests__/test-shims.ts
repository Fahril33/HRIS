/**
 * Lightweight browser-global shims for running frontend unit & SSR tests under Node (`node --import tsx --test`).
 */
export interface RecordedDownload {
  fileName: string;
  blob: Blob;
}

export interface RecordedCanvasWatermark {
  texts: string[];
  width: number;
  height: number;
  attempts: Array<{ mimeType: string; quality: number; width: number; height: number }>;
}

const storageMap = new Map<string, string>();
export const recordedDownloads: RecordedDownload[] = [];
export const recordedWatermarks: RecordedCanvasWatermark[] = [];

const blobRegistry = new Map<string, Blob>();
let blobSeq = 0;

export function resetTestShims(): void {
  storageMap.clear();
  recordedDownloads.length = 0;
  recordedWatermarks.length = 0;
  blobRegistry.clear();
  blobSeq = 0;
  Object.defineProperty(globalThis.navigator, 'onLine', {
    value: true,
    configurable: true,
    writable: true,
  });
}

export function installBrowserShims(): void {
  const g = globalThis as Record<string, unknown>;

  if (!g.localStorage) {
    g.localStorage = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => void storageMap.set(k, String(v)),
      removeItem: (k: string) => void storageMap.delete(k),
      clear: () => void storageMap.clear(),
    };
  }

  if (!g.navigator) {
    g.navigator = { onLine: true, language: 'id-ID', userAgent: 'Mozilla/5.0', platform: 'MacIntel' };
  } else {
    const nav = g.navigator as Record<string, unknown>;
    if (!('onLine' in nav)) {
      Object.defineProperty(nav, 'onLine', { value: true, configurable: true, writable: true });
    }
    if (!('userAgent' in nav)) {
      Object.defineProperty(nav, 'userAgent', { value: 'Mozilla/5.0', configurable: true });
    }
    if (!('platform' in nav)) {
      Object.defineProperty(nav, 'platform', { value: 'MacIntel', configurable: true });
    }
  }

  if (!g.FileReader) {
    g.FileReader = class MockFileReader {
      result: string | ArrayBuffer | null = null;
      onload: (() => void) | null = null;
      onerror: ((err: unknown) => void) | null = null;
      readAsDataURL(blob: Blob) {
        blob
          .arrayBuffer()
          .then((buf) => {
            const b64 = Buffer.from(buf).toString('base64');
            this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
            this.onload?.();
          })
          .catch((err) => this.onerror?.(err));
      }
    };
  }

  const origCreateObjUrl = URL.createObjectURL;
  URL.createObjectURL = (obj: Blob | MediaSource) => {
    if (obj instanceof Blob) {
      const id = `blob:test/${++blobSeq}`;
      blobRegistry.set(id, obj);
      return id;
    }
    return origCreateObjUrl ? origCreateObjUrl(obj) : 'blob:test/0';
  };
  URL.revokeObjectURL = (url: string) => {
    blobRegistry.delete(url);
  };

  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  const makeElement = (tag: string): Record<string, unknown> => {
    if (tag.toLowerCase() === 'a') {
      const el: Record<string, unknown> = {
        tagName: 'A',
        href: '',
        download: '',
        style: {},
        click: () => {
          const blob = blobRegistry.get(String(el.href));
          if (blob) {
            recordedDownloads.push({ fileName: String(el.download || 'download'), blob });
          }
        },
        setAttribute: () => {},
        remove: () => {},
      };
      return el;
    }

    if (tag.toLowerCase() === 'canvas') {
      const record: RecordedCanvasWatermark = {
        texts: [],
        width: 0,
        height: 0,
        attempts: [],
      };
      recordedWatermarks.push(record);

      const ctx = {
        fillStyle: '#000000',
        font: '',
        textBaseline: 'top',
        save: () => {},
        restore: () => {},
        translate: () => {},
        scale: () => {},
        drawImage: () => {},
        fillRect: () => {},
        fillText: (text: string) => {
          record.texts.push(text);
        },
      };

      const canvas: Record<string, unknown> = {
        tagName: 'CANVAS',
        _width: 640,
        _height: 480,
        get width() {
          return this._width;
        },
        set width(v: number) {
          this._width = v;
          record.width = v;
        },
        get height() {
          return this._height;
        },
        set height(v: number) {
          this._height = v;
          record.height = v;
        },
        getContext: () => ctx,
        toBlob: (cb: (b: Blob | null) => void, mimeType = 'image/webp', quality = 0.85) => {
          record.attempts.push({
            mimeType,
            quality,
            width: Number(canvas.width),
            height: Number(canvas.height),
          });
          // Simulate oversized blob at highest quality so iterative compression is exercised
          const size = quality >= 0.8 ? 160_000 : Math.max(8_000, Math.round(quality * 100_000));
          cb(new Blob([new Uint8Array(size)], { type: mimeType }));
        },
      };
      return canvas;
    }

    return { tagName: tag.toUpperCase(), style: {}, setAttribute: () => {}, appendChild: () => {}, removeChild: () => {} };
  };

  if (!g.document) {
    g.document = {
      documentElement: { style: {} },
      body: {
        appendChild: () => {},
        removeChild: () => {},
      },
      createElement: makeElement,
      createElementNS: (_ns: string, tag: string) => makeElement(tag),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  }

  if (!g.window) {
    g.window = {
      location: { origin: 'http://localhost:5173', pathname: '/', search: '' },
      devicePixelRatio: 1,
      localStorage: g.localStorage,
      navigator: g.navigator,
      document: g.document,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
      addEventListener: (evt: string, fn: (...args: unknown[]) => void) => {
        if (!listeners.has(evt)) listeners.set(evt, new Set());
        listeners.get(evt)!.add(fn);
      },
      removeEventListener: (evt: string, fn: (...args: unknown[]) => void) => {
        listeners.get(evt)?.delete(fn);
      },
      dispatchEvent: (evt: { type: string }) => {
        listeners.get(evt.type)?.forEach((fn) => fn(evt));
        return true;
      },
    };
  }
}

installBrowserShims();
