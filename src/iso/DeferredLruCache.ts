/**
 * Pure, framework-free two-phase deferred LRU cache.
 *
 * Designed for GPU textures that may still be referenced by an active display
 * list or queued render pass during the frame in which they are evicted:
 * 1. `set()` never evicts or destroys entries synchronously.
 * 2. `retireOverflow()` moves only idle overflow entries (older than
 *    `evictGraceFrames`) out of the live map into a retirement queue.
 * 3. `markRenderedAndFlush()` runs strictly after a render pass finishes and
 *    destroys retired items only after `destroyDelayEpochs` subsequent passes.
 */

export interface DeferredLruCacheOptions {
  /** Target maximum live entries after idle overflow retirement. */
  maxEntries: number;
  /** Minimum frames an entry must stay unused before becoming eligible for retirement. */
  evictGraceFrames: number;
  /** Minimum completed render epochs after retirement before calling `onDestroy`. */
  destroyDelayEpochs: number;
}

interface LiveEntry<T> {
  value: T;
  lastUsedFrame: number;
}

interface RetiredEntry<T> {
  value: T;
  retiredAtEpoch: number;
}

export class DeferredLruCache<T> {
  private readonly maxEntries: number;
  private readonly evictGraceFrames: number;
  private readonly destroyDelayEpochs: number;
  private readonly entries = new Map<string, LiveEntry<T>>();
  private readonly retired: RetiredEntry<T>[] = [];
  private currentFrame = 0;
  private renderEpoch = 0;

  constructor(
    options: DeferredLruCacheOptions,
    private readonly onDestroy: (value: T) => void,
  ) {
    this.maxEntries = Math.max(0, Math.floor(options.maxEntries));
    this.evictGraceFrames = Math.max(0, Math.floor(options.evictGraceFrames));
    this.destroyDelayEpochs = Math.max(1, Math.floor(options.destroyDelayEpochs));
  }

  get size(): number {
    return this.entries.size;
  }

  get retiredCount(): number {
    return this.retired.length;
  }

  get frame(): number {
    return this.currentFrame;
  }

  get epoch(): number {
    return this.renderEpoch;
  }

  /** Advance the logical frame counter before collecting lookups for the frame. */
  beginFrame(): void {
    this.currentFrame++;
  }

  /** Look up a live entry, marking it used this frame and promoting it to MRU. */
  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    entry.lastUsedFrame = this.currentFrame;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  /** Insert or replace a live entry without evicting or destroying anything synchronously. */
  set(key: string, value: T): T {
    const existing = this.entries.get(key);
    if (existing) {
      if (existing.value !== value) {
        this.retired.push({
          value: existing.value,
          retiredAtEpoch: this.renderEpoch,
        });
      }
      this.entries.delete(key);
    }
    this.entries.set(key, {
      value,
      lastUsedFrame: this.currentFrame,
    });
    return value;
  }

  /**
   * Retire LRU overflow entries that have been unused for at least
   * `evictGraceFrames`. Call only after display objects finish detaching
   * references for the frame.
   */
  retireOverflow(): number {
    let retiredNow = 0;
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.entries().next();
      if (oldest.done) break;
      const [key, entry] = oldest.value;
      if (this.currentFrame - entry.lastUsedFrame < this.evictGraceFrames) {
        break;
      }
      this.entries.delete(key);
      this.retired.push({
        value: entry.value,
        retiredAtEpoch: this.renderEpoch,
      });
      retiredNow++;
    }
    return retiredNow;
  }

  /**
   * Advance the completed-render epoch and destroy retired values whose GPU
   * grace window has elapsed. Call strictly after a render pass finishes.
   */
  markRenderedAndFlush(): number {
    this.renderEpoch++;
    if (this.retired.length === 0) return 0;

    let destroyedNow = 0;
    let writeIdx = 0;
    for (let i = 0; i < this.retired.length; i++) {
      const item = this.retired[i];
      if (this.renderEpoch - item.retiredAtEpoch >= this.destroyDelayEpochs) {
        this.onDestroy(item.value);
        destroyedNow++;
      } else {
        this.retired[writeIdx++] = item;
      }
    }
    this.retired.length = writeIdx;
    return destroyedNow;
  }

  /** Immediately destroy all live and retired entries and clear internal state. */
  dispose(): void {
    const toDestroy: T[] = [];
    for (const entry of this.entries.values()) {
      toDestroy.push(entry.value);
    }
    for (const item of this.retired) {
      toDestroy.push(item.value);
    }
    this.entries.clear();
    this.retired.length = 0;
    for (const value of toDestroy) {
      this.onDestroy(value);
    }
  }
}
