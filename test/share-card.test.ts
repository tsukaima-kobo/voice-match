// src/ui/share-card.ts の角の丸い四角の試験。にせの 2D の絵の道具で、描く手順だけを見る。
// roundRect の無いブラウザー（Safari 15 まで など）でも、誤りにならず arcTo で描けること。
// 長い名前を 2 行に分ける所（splitTwo）も見る。描いた絵は画面で確かめる。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mimicNote, roundRect, splitTwo } from '../src/ui/share-card.ts';

function fakeCtx(withRoundRect: boolean) {
  const calls: [string, ...number[]][] = [];
  const ctx = {
    beginPath: () => void calls.push(['beginPath']),
    moveTo: (x: number, y: number) => void calls.push(['moveTo', x, y]),
    arcTo: (x1: number, y1: number, x2: number, y2: number, r: number) => void calls.push(['arcTo', x1, y1, x2, y2, r]),
    closePath: () => void calls.push(['closePath']),
    ...(withRoundRect ? { roundRect: (x: number, y: number, w: number, h: number, r: number) => void calls.push(['roundRect', x, y, w, h, r]) } : {}),
  };
  return { ctx, calls };
}

describe('roundRect', () => {
  it('roundRect があれば、それを使う', () => {
    const { ctx, calls } = fakeCtx(true);
    roundRect(ctx as never, 10, 20, 100, 50, 8);
    expect(calls).toEqual([['beginPath'], ['roundRect', 10, 20, 100, 50, 8]]);
  });
  it('roundRect が無ければ、arcTo で 4 つの角を描いて閉じる', () => {
    const { ctx, calls } = fakeCtx(false);
    expect(() => roundRect(ctx as never, 10, 20, 100, 50, 8)).not.toThrow();
    expect(calls).toEqual([
      ['beginPath'],
      ['moveTo', 18, 20],
      ['arcTo', 110, 20, 110, 70, 8],
      ['arcTo', 110, 70, 10, 70, 8],
      ['arcTo', 10, 70, 10, 20, 8],
      ['arcTo', 10, 20, 110, 20, 8],
      ['closePath'],
    ]);
  });
  it('角の丸みは、短い辺の半分まで', () => {
    const { ctx, calls } = fakeCtx(false);
    roundRect(ctx as never, 0, 0, 40, 10, 44);
    expect(calls.filter((c) => c[0] === 'arcTo').every((c) => c[5] === 5)).toBe(true);
  });
});

/** 文の幅の代わり: 英数字と空白は 0.55、ほかの字は 1 */
const width = (s: string) => Array.from(s).reduce((w, c) => w + (/[\x20-\x7e]/.test(c) ? 0.55 : 1), 0);

describe('長い名前を 2 行に分ける', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it('英語の名前は空白で分け、語の中では分けない。2 行の幅は近い', () => {
    const name = 'Hotaru Yozora the Midnight Serenade Channel';
    const [a, b] = splitTwo(name, width)!;
    expect(`${a} ${b}`).toBe(name);
    expect(Math.max(width(a), width(b))).toBeLessThan(width(name) * 0.6);
  });
  it('日本語の名前は、字を落とさずに分ける。行の頭に ー・小さいかな・閉じかっこを置かない', () => {
    for (const name of ['夜空ほたるミッドナイトセレナーデちゃんねる', 'ミッドナイトセレナーデ・ショッピングチャンネル', '「ああああ」「いいいい」']) {
      const [a, b] = splitTwo(name, width)!;
      expect(a + b).toBe(name);
      expect(b).not.toMatch(/^[ーぁぃぅぇぉっゃゅょァィゥェォッャュョ」』）・]/);
      expect(a).not.toMatch(/[「『（]$/);
    }
    expect(splitTwo('「ああああ」「いいいい」', width)).toEqual(['「ああああ」', '「いいいい」']);
  });
  it('1 つの長い語は、どこででも分ける。1 字は分けない', () => {
    const word = 'Supercalifragilisticexpialidocious';
    const [a, b] = splitTwo(word, width)!;
    expect(a + b).toBe(word);
    expect(Math.abs(a.length - b.length)).toBeLessThanOrEqual(1);
    expect(splitTwo('あ', width)).toBeNull();
  });
  it('Intl.Segmenter の無いブラウザーでも、英数字の語の中では分けない', () => {
    vi.stubGlobal('Intl', Object.assign(Object.create(Intl), { Segmenter: undefined }));
    const name = 'Hotaru Yozora the Midnight Serenade Channel';
    const [a, b] = splitTwo(name, width)!;
    expect(`${a} ${b}`).toBe(name);
    const [c, d] = splitTwo('夜空ほたるミッドナイト', width)!;
    expect(c + d).toBe('夜空ほたるミッドナイト');
  });
});

describe('声真似のカードの下の文', () => {
  it('「抑揚とタイミングだけ」は、逆再生でセリフで比べた時だけ（長いお手本などで声の質の点になった時は出さない）', () => {
    expect(mimicNote({ reverse: true, line: true })).toContain('抑揚とタイミングだけ');
    expect(mimicNote({ reverse: true, line: false })).not.toContain('抑揚とタイミング');
    expect(mimicNote({ reverse: false, line: true })).not.toContain('抑揚とタイミング');
  });
});
