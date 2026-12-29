import { DeferredLruCache } from '../DeferredLruCache';

interface FakeTex {
  id: string;
  destroyed: boolean;
}

function makeTex(id: string): FakeTex {
  return { id, destroyed: false };
}

describe('DeferredLruCache', () => {
  it('never evicts or destroys entries during a single-frame burst exceeding maxEntries', () => {
    const destroyed: string[] = [];
    const cache = new DeferredLruCache<FakeTex>(
      { maxEntries: 3, evictGraceFrames: 4, destroyDelayEpochs: 2 },
      (t) => {
        t.destroyed = true;
        destroyed.push(t.id);
      },
    );

    cache.beginFrame();
    for (let i = 0; i < 10; i++) {
      cache.set(`k${i}`, makeTex(`t${i}`));
    }

    expect(cache.size).toBe(10);
    expect(cache.retiredCount).toBe(0);
    expect(destroyed).toEqual([]);

    expect(cache.retireOverflow()).toBe(0);
    expect(cache.markRenderedAndFlush()).toBe(0);
    expect(cache.size).toBe(10);
    expect(destroyed).toEqual([]);
  });

  it('promotes accessed entries so only the oldest idle overflow entries retire after grace frames', () => {
    const destroyed: string[] = [];
    const cache = new DeferredLruCache<FakeTex>(
      { maxEntries: 2, evictGraceFrames: 3, destroyDelayEpochs: 2 },
      (t) => {
        t.destroyed = true;
        destroyed.push(t.id);
      },
    );

    // Frame 1: insert a, b, c (all last used at frame 1)
    cache.beginFrame();
    cache.set('a', makeTex('a'));
    cache.set('b', makeTex('b'));
    cache.set('c', makeTex('c'));
    expect(cache.retireOverflow()).toBe(0);

    // Frame 2: promote 'a' so LRU order becomes b, c, a
    cache.beginFrame();
    expect(cache.get('a')?.id).toBe('a');
    expect(cache.retireOverflow()).toBe(0);

    // Frame 3: still within grace window for b & c (3 - 1 = 2 < 3)
    cache.beginFrame();
    expect(cache.retireOverflow()).toBe(0);

    // Frame 4: b is oldest idle (4 - 1 = 3 >= 3), retiring b drops size to 2 so c stays
    cache.beginFrame();
    expect(cache.retireOverflow()).toBe(1);
    expect(cache.size).toBe(2);
    expect(cache.retiredCount).toBe(1);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')?.id).toBe('a');
    expect(cache.get('c')?.id).toBe('c');
    expect(destroyed).toEqual([]);
  });

  it('waits destroyDelayEpochs completed render passes before destroying retired items', () => {
    const destroyed: string[] = [];
    const cache = new DeferredLruCache<FakeTex>(
      { maxEntries: 1, evictGraceFrames: 1, destroyDelayEpochs: 2 },
      (t) => {
        t.destroyed = true;
        destroyed.push(t.id);
      },
    );

    cache.beginFrame();
    const oldTex = makeTex('old');
    cache.set('old', oldTex);

    cache.beginFrame();
    cache.set('new', makeTex('new'));
    expect(cache.retireOverflow()).toBe(1);
    expect(cache.epoch).toBe(0);
    expect(oldTex.destroyed).toBe(false);

    // First post-render flush advances epoch 0 -> 1 (< 2)
    expect(cache.markRenderedAndFlush()).toBe(0);
    expect(cache.epoch).toBe(1);
    expect(oldTex.destroyed).toBe(false);
    expect(cache.retiredCount).toBe(1);

    // Second post-render flush advances epoch 1 -> 2 (>= 2) and destroys oldTex
    expect(cache.markRenderedAndFlush()).toBe(1);
    expect(cache.epoch).toBe(2);
    expect(oldTex.destroyed).toBe(true);
    expect(destroyed).toEqual(['old']);
    expect(cache.retiredCount).toBe(0);
  });

  it('defers destruction when replacing an existing key with a distinct value', () => {
    const destroyed: string[] = [];
    const cache = new DeferredLruCache<FakeTex>(
      { maxEntries: 4, evictGraceFrames: 2, destroyDelayEpochs: 2 },
      (t) => {
        t.destroyed = true;
        destroyed.push(t.id);
      },
    );

    const first = makeTex('first');
    const second = makeTex('second');

    cache.beginFrame();
    cache.set('k', first);
    // Replacing with same instance does not schedule retirement
    cache.set('k', first);
    expect(cache.retiredCount).toBe(0);

    // Replacing with distinct instance defers destruction of the first
    cache.set('k', second);
    expect(cache.size).toBe(1);
    expect(cache.retiredCount).toBe(1);
    expect(first.destroyed).toBe(false);
    expect(cache.get('k')).toBe(second);

    expect(cache.markRenderedAndFlush()).toBe(0);
    expect(first.destroyed).toBe(false);
    expect(cache.markRenderedAndFlush()).toBe(1);
    expect(first.destroyed).toBe(true);
    expect(second.destroyed).toBe(false);
    expect(destroyed).toEqual(['first']);
  });

  it('destroys both live and retired entries immediately on dispose()', () => {
    const destroyed: string[] = [];
    const cache = new DeferredLruCache<FakeTex>(
      { maxEntries: 1, evictGraceFrames: 1, destroyDelayEpochs: 3 },
      (t) => {
        t.destroyed = true;
        destroyed.push(t.id);
      },
    );

    cache.beginFrame();
    cache.set('a', makeTex('a'));
    cache.beginFrame();
    cache.set('b', makeTex('b'));
    expect(cache.retireOverflow()).toBe(1);
    expect(cache.size).toBe(1);
    expect(cache.retiredCount).toBe(1);

    cache.dispose();
    expect(cache.size).toBe(0);
    expect(cache.retiredCount).toBe(0);
    expect(destroyed.sort()).toEqual(['a', 'b']);
  });
});
