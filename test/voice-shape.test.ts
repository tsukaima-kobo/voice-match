// 声のかたち（src/ui/voice-shape.ts）の、数字から図の値への写し方と、図の読み方の言葉。描く所は画面で確かめる。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createShapeView, levelWord, renderGuide, SHAPE_LAYERS, shapeParams, type ShapeView } from '../src/ui/voice-shape.ts';
import { mountShapes } from '../src/ui/voiceprint.ts';
import { setLang } from '../src/i18n.ts';
import { FEATURE_BY_KEY, FEATURE_KEYS, type Features } from '../src/voice/features.ts';

const none = Object.fromEntries(FEATURE_KEYS.map((k) => [k, null])) as Features;

describe('声のかたち', () => {
  it('名前を挙げた項目は、どれも本当にある項目から読む', () => {
    for (const l of SHAPE_LAYERS) for (const i of l.items) expect(FEATURE_BY_KEY[i.key], i.key).toBeDefined();
  });
  it('数字を棒と同じ 0–1 の目盛りに置き、測っていない物は空にする', () => {
    const d = FEATURE_BY_KEY.pitch;
    const p = shapeParams({ ...none, pitch: d.hi, rate: null, hnr: FEATURE_BY_KEY.hnr.lo });
    expect(p.pitch).toBe(1);
    expect(p.hnr).toBe(0);
    expect(p.rate).toBeNull();
    expect(shapeParams({ ...none, pitch: 150 })).toEqual(shapeParams({ ...none, pitch: 150 }));
  });
  it('数字がどのあたりかを、言葉で言う', () => {
    const d = FEATURE_BY_KEY.pitch;
    expect(levelWord('pitch', d.lo)).toBe(`かなり${d.low}`);
    expect(levelWord('pitch', d.hi)).toBe(`かなり${d.high}`);
    expect(levelWord('pitch', null)).toBe('まだ測っていません');
    expect(levelWord('mfcc2', 0)).toBe('');
  });
});

describe('図の読み方の言葉', () => {
  afterEach(() => {
    setLang('ja');
    vi.unstubAllGlobals();
  });
  it('層と項目の名前・説明は、読み込んだ後に切り替えた言葉で出る（音色の名前も）', () => {
    // 言葉を切り替えるのに要る物だけの、ページの代わり
    vi.stubGlobal('document', { documentElement: { lang: 'ja', dataset: {} }, querySelectorAll: () => [] });
    vi.stubGlobal('location', { href: 'https://example.com/' });
    const timbre = () => SHAPE_LAYERS.flatMap((l) => l.items).find((i) => i.key === 'mfcc2')!;
    expect(timbre().name).toBe('音色');
    setLang('en');
    expect(timbre().name).toBe('Timbre');
    expect(SHAPE_LAYERS[0]!.name).toBe('Shape');
    expect(timbre().fig).toMatch(/^The fingerprint/);
    setLang('ja');
    expect(timbre().name).toBe('音色');
    // 名前の無い項目は、項目の名前を使う（name を持たない）
    expect(SHAPE_LAYERS[0]!.items.every((i) => !('name' in i))).toBe(true);
  });
});

/* ---- 図の読み方の案内（項目を順に光らせる）。要る所だけの、ページの代わりで ---- */
class FakeEl {
  className = '';
  textContent = '';
  type = '';
  readonly isConnected = true;
  readonly attrs = new Map<string, string>();
  readonly kids: FakeEl[] = [];
  private readonly on = new Map<string, Set<(e: unknown) => void>>();
  append(...k: unknown[]) {
    for (const x of k) if (x instanceof FakeEl) this.kids.push(x);
  }
  replaceChildren(...k: unknown[]) {
    this.kids.length = 0;
    this.append(...k);
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  addEventListener(type: string, f: (e: unknown) => void, opts?: { signal?: AbortSignal }) {
    const set = this.on.get(type) ?? new Set();
    set.add(f);
    this.on.set(type, set);
    opts?.signal?.addEventListener('abort', () => set.delete(f));
  }
  fire(type: string, e: unknown = {}) {
    for (const f of [...(this.on.get(type) ?? [])]) f(e);
  }
  all(): FakeEl[] {
    return this.kids.flatMap((k) => [k, ...k.all()]);
  }
}

describe('図の読み方の案内', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it('案内を止めたら、光らせていた項目を消す（押した名前が無いのに、光ったままにしない）', () => {
    vi.useFakeTimers();
    let seen: (es: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { createElement: () => new FakeEl() });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(f: typeof seen) {
          seen = f;
        }
        observe() {}
        disconnect() {}
      },
    );
    const focus: [string | null, string | null][] = [];
    const view: ShapeView = { set() {}, focus: (l, i) => void focus.push([l, i ?? null]), dispose() {} };
    const box = new FakeEl();
    renderGuide(box as unknown as HTMLElement, [view], [{ who: 'あなた', f: none }]);
    seen([{ isIntersecting: true }]);
    vi.advanceTimersByTime(2600 * 3);
    // 2 つ目の項目まで光らせた
    expect(focus.at(-1)).toEqual(['shape', 'pitchRange']);
    box.fire('pointerdown');
    expect(focus.at(-1)).toEqual([null, null]);
    const chips = box.all().filter((e) => e.className === 'shape-chip');
    expect(chips.every((c) => c.attrs.get('aria-pressed') === 'false')).toBe(true);
    // もう進まない
    const n = focus.length;
    vi.advanceTimersByTime(2600 * 5);
    expect(focus.length).toBe(n);
    // 名前を押したら、その項目を光らせたまま
    chips[3]!.fire('click');
    expect(focus.at(-1)).toEqual(['shape', 'pitchMotion']);
    expect(chips[3]!.attrs.get('aria-pressed')).toBe('true');
  });

  /** 案内を出して、見張り（画面に入ったか）を返す */
  function guide(reduce: boolean) {
    vi.useFakeTimers();
    let seen: (es: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { createElement: () => new FakeEl() });
    vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(f: typeof seen) {
          seen = f;
        }
        observe() {}
        disconnect() {}
      },
    );
    const view: ShapeView = { set() {}, focus() {}, dispose() {} };
    const box = new FakeEl();
    renderGuide(box as unknown as HTMLElement, [view], [{ who: 'あなた', f: none }]);
    const note = box.all().find((e) => e.className === 'shape-note')!;
    const chips = box.all().filter((e) => e.className === 'shape-chip');
    return { box, note, chips, seen: (v: boolean) => seen([{ isIntersecting: v }]) };
  }
  it('自動の案内が替える説明は読み上げない（aria-live="off"）。名前を押すと、読む', () => {
    const { note, chips, seen } = guide(false);
    expect(note.attrs.get('aria-live')).toBe('off');
    seen(true);
    vi.advanceTimersByTime(2600 * 4);
    // 案内は進んでいる（説明が替わった）が、読まないまま
    expect(note.kids.length).toBeGreaterThan(0);
    expect(note.attrs.get('aria-live')).toBe('off');
    chips[5]!.fire('click');
    expect(note.attrs.get('aria-live')).toBe('polite');
  });
  it('マウスを重ねた時も、読む（指で触れただけでは替えない）', () => {
    const { note, chips } = guide(false);
    chips[0]!.fire('pointerenter', { pointerType: 'touch' });
    expect(note.attrs.get('aria-live')).toBe('off');
    chips[0]!.fire('pointerenter', { pointerType: 'mouse' });
    expect(note.attrs.get('aria-live')).toBe('polite');
  });
  it('動きを減らす設定（自動の案内なし）では、初めから読む', () => {
    const { note } = guide(true);
    expect(note.attrs.get('aria-live')).toBe('polite');
  });
});

/* ---- 2D の図（WebGL2 が無い時）の、読み上げの名前 ---- */
class FakeCanvasEl extends FakeEl {
  getContext(kind: string) {
    return kind === 'webgl2' ? null : {};
  }
}
describe('2D の図の読み上げの名前', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  function stubPage() {
    const off = { addEventListener() {}, removeEventListener() {} };
    class Obs {
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { createElement: (tag: string) => (tag === 'canvas' ? new FakeCanvasEl() : new FakeEl()), ...off });
    vi.stubGlobal('matchMedia', () => ({ matches: true, ...off }));
    vi.stubGlobal('IntersectionObserver', Obs);
    vi.stubGlobal('ResizeObserver', Obs);
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  }
  it('名前を付ける要素を渡すと、そこに名前を付け、canvas は読み上げから隠す', () => {
    stubPage();
    const stage = new FakeEl();
    const c = new FakeCanvasEl();
    createShapeView(c as unknown as HTMLCanvasElement, stage as unknown as Element).set(none);
    expect(stage.attrs.get('aria-label')).toMatch(/^声紋の図。/);
    expect(c.attrs.get('aria-hidden')).toBe('true');
    expect(c.attrs.has('aria-label')).toBe(false);
    // 渡さなければ、今までどおり canvas に
    const c2 = new FakeCanvasEl();
    createShapeView(c2 as unknown as HTMLCanvasElement).set(none);
    expect(c2.attrs.get('aria-label')).toMatch(/^声紋の図。/);
    expect(c2.attrs.has('aria-hidden')).toBe(false);
  });
  it('WebGL2 が無い時も、図の箱（role="img"）に名前が付く', () => {
    stubPage();
    const box = new FakeEl(),
      guide = new FakeEl();
    mountShapes(box as unknown as HTMLElement, guide as unknown as HTMLElement, [{ who: 'あなた', f: none }]);
    const stage = box.all().find((e) => e.className === 'vp-stage')!;
    expect(stage.attrs.get('role')).toBe('img');
    expect(stage.attrs.get('aria-label')).toMatch(/^声紋の図。/);
    const c = stage.kids.find((e) => e.className === 'shape-canvas')!;
    expect(c.attrs.get('aria-hidden')).toBe('true');
  });
});
