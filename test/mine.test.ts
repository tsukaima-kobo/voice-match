// じっくり測ったあなたの声（src/data/mine.ts）の試験。localStorage は作り物。
// 確かめること: 今のサイトで比べられない数字（前の測り方の版・形が違う）は読まないが、残っていることは分かる（「外す」で消せるように）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMine, hasMine, loadMine, saveMine, type Mine } from '../src/data/mine.ts';
import { MEASURE_VERSION } from '../src/voice/measure.ts';
import { FEATURE_KEYS, type Features } from '../src/voice/features.ts';

const KEY = 'voice-match-mine';
let store: Map<string, string>;
let blocked = false;

beforeEach(() => {
  store = new Map();
  blocked = false;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => {
      if (blocked) throw new Error('blocked');
      return store.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (blocked) throw new Error('blocked');
      store.set(k, v);
    },
    removeItem: (k: string) => {
      if (blocked) throw new Error('blocked');
      store.delete(k);
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const features = Object.fromEntries(FEATURE_KEYS.map((k) => [k, 1])) as Features;
const mine = (m: string): Mine => ({ v: 1, m, windows: 20, date: '2026-11-30', features });

describe('じっくり測ったあなたの声', () => {
  it('今の版の数字は読めて、残っていることも分かる', () => {
    expect(saveMine(mine(MEASURE_VERSION))).toBe(true);
    expect(loadMine(MEASURE_VERSION)).toMatchObject({ m: MEASURE_VERSION });
    expect(hasMine()).toBe(true);
  });
  it('比べられない版・形の違う数字は読まないが、残っていることは分かり、「外す」で消せる', () => {
    saveMine(mine('0.0.1'));
    expect(loadMine(MEASURE_VERSION)).toBeNull();
    expect(hasMine()).toBe(true);
    // 読めないだけでは消さない（サイトを前の版に戻した時に、使える数字を消さないため）
    expect(store.has(KEY)).toBe(true);
    clearMine();
    expect(hasMine()).toBe(false);

    store.set(KEY, '{"v":1,"m":"' + MEASURE_VERSION + '"}');
    expect(loadMine(MEASURE_VERSION)).toBeNull();
    expect(hasMine()).toBe(true);
    store.set(KEY, 'こわれた');
    expect(loadMine(MEASURE_VERSION)).toBeNull();
    expect(hasMine()).toBe(true);
  });
  it('何も無い時・ブラウザーが許さない時は、無い', () => {
    expect(hasMine()).toBe(false);
    saveMine(mine(MEASURE_VERSION));
    blocked = true;
    expect(hasMine()).toBe(false);
    expect(loadMine(MEASURE_VERSION)).toBeNull();
  });
});
