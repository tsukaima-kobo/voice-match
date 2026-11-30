// 共有カード: X などに載せる 1 枚の絵（1080×1350 の縦長。いつも夜の色）。結果だけを載せ、音・名前などの個人の情報は載せない。
//   声のページ: 「あなたの声に近いのは」と 1 位の声の名前・近さの言葉、あなたの声紋、目立つ数字 4 つ、サイトの住所。
//   声真似の点数: お手本の名前・点数・点数の言葉、お手本とあなたの声紋、サイトの住所。
// 声紋は voiceprint.ts の renderSnapshot（決まった時刻の 1 枚。同じ数字なら同じ絵）。
import { formatFeature, FEATURE_BY_KEY, type FeatureKey, type Features } from '../voice/features.ts';
import { renderSnapshot } from './voiceprint.ts';
import { SITE } from '../site-config.ts';
import { t } from '../i18n.ts';

export const CARD_W = 1080,
  CARD_H = 1350;

export type CardData =
  | { kind: 'voice'; features: Features; top?: { name: string; word: string }; certainty?: string }
  // reverse: 逆再生チャレンジの点（声の質を入れない点なので、見出しと下の文を分ける）
  | { kind: 'mimic'; features: Features; model: { name: string; features: Features }; score: number; word: string; line: boolean; reverse?: boolean };

const FONT = () => (typeof document !== 'undefined' ? getComputedStyle(document.body).fontFamily : 'sans-serif');
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** 幅に収まるまで字を小さくする（その大きさを ctx.font に置く） */
function fitSize(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight = 800, family = FONT()): number {
  let s = size;
  for (;;) {
    ctx.font = `${weight} ${s}px ${family}`;
    if (ctx.measureText(text).width <= maxW || s <= 18) return s;
    s -= 2;
  }
}

/** 幅に収まるまで字を小さくして書く（中央・左・右） */
function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number, weight = 800, align: CanvasTextAlign = 'left', family = FONT()): number {
  const s = fitSize(ctx, text, maxW, size, weight, family);
  ctx.textAlign = align;
  ctx.fillText(text, x, y);
  return s;
}

/** 字の上と下の端（ベースラインから。今の ctx.font で）。測れないブラウザーでは、字の大きさから見積もる */
function inkOf(ctx: CanvasRenderingContext2D, text: string, size: number): { asc: number; desc: number } {
  const m = ctx.measureText(text);
  return { asc: Number.isFinite(m.actualBoundingBoxAscent) ? m.actualBoundingBoxAscent : size * 0.9, desc: Number.isFinite(m.actualBoundingBoxDescent) ? m.actualBoundingBoxDescent : size * 0.25 };
}

// 2 行に分ける時、行の頭に置かない字（、。・ー・閉じかっこ・小さいかな など）と、行の終わりに置かない字（開きかっこ）
const NO_HEAD = /^[、。，．,.・:：;；!！?？ー〜～)）」』】〕〉》\]］}｝"”’ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ]/;
const NO_TAIL = /[(（「『【〔〈《[［{｛“‘]$/;

/**
 * 長い名前などを 2 行に分ける（2 行の幅の広い方が、いちばん狭くなる所で）。分けられなければ null。
 * 分ける所は言葉の切れ目（Intl.Segmenter）。無いブラウザーでは 1 字ごと（英数字の語の中は除く）。width は、文の幅を測る関数
 */
export function splitTwo(text: string, width: (s: string) => number): [string, string] | null {
  const chars = Array.from(text);
  const every: number[] = [];
  const inWord: boolean[] = [];
  for (let k = 0, i = 0; k < chars.length - 1; k++) {
    i += chars[k]!.length;
    every.push(i);
    inWord.push(/[A-Za-z0-9]/.test(chars[k]!) && /[A-Za-z0-9]/.test(chars[k + 1]!));
  }
  const Seg = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  const words = Seg ? Array.from(new Seg('ja', { granularity: 'word' }).segment(text), (s) => s.index).filter((i) => i > 0) : every.filter((_, k) => !inWord[k]);
  const best = (at: number[]): [string, string] | null => {
    let out: [string, string] | null = null,
      w = Infinity;
    for (const i of at) {
      const a = text.slice(0, i).trimEnd(),
        b = text.slice(i).trimStart();
      if (!a || !b || NO_TAIL.test(a) || NO_HEAD.test(b)) continue;
      const m = Math.max(width(a), width(b));
      if (m < w) {
        w = m;
        out = [a, b];
      }
    }
    return out;
  };
  // 言葉の切れ目で分けられない時（1 つの長い語など）は、どこででも
  return best(words) ?? best(every);
}

/**
 * 長くなる名前などの字の大きさと行。1 行で min1 まで小さくして幅に入れば 1 行。
 * 入らなければ 2 行に分けて size2 から小さくする（それでも 1 行の方が大きく書ける時は 1 行）。
 */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number, size1: number, min1: number, size2: number, weight: number, family = FONT()): { size: number; lines: string[] } {
  const s1 = fitSize(ctx, text, maxW, size1, weight, family);
  if (s1 >= min1) return { size: s1, lines: [text] };
  const two = splitTwo(text, (s) => {
    ctx.font = `${weight} ${size2}px ${family}`;
    return ctx.measureText(s).width;
  });
  if (!two) return { size: s1, lines: [text] };
  let s2 = size2;
  for (;;) {
    ctx.font = `${weight} ${s2}px ${family}`;
    if (two.every((l) => ctx.measureText(l).width <= maxW) || s2 <= 18) break;
    s2 -= 2;
  }
  return s2 > s1 ? { size: s2, lines: two } : { size: s1, lines: [text] };
}

/** 角の丸い四角の道筋。roundRect の無いブラウザー（Safari 15 まで など）では arcTo で描く */
export function roundRect(ctx: Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'arcTo' | 'closePath'> & { roundRect?: CanvasRenderingContext2D['roundRect'] }, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

/**
 * 声真似のカードの下の文。逆再生でも、セリフで比べられなかった時（お手本が 12 秒より長い・高さの線が取れないなど）は
 * 声の質の点なので、抑揚とタイミングの文は出さない
 */
export function mimicNote(d: { reverse?: boolean; line?: boolean }): string {
  return d.reverse && d.line
    ? t('同じ数字なら、いつも同じ模様。この点数は、抑揚とタイミングだけで決まります。', 'Same numbers, same pattern. This score comes from intonation and timing only.')
    : t('同じ数字なら、いつも同じ模様。模様が似るほど、声も似ています。', 'Same numbers, same pattern. The more alike the patterns, the more alike the voices.');
}

export function drawCard(d: CardData): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = CARD_W;
  c.height = CARD_H;
  const ctx = c.getContext('2d')!;
  const W = CARD_W,
    H = CARD_H;

  // 夜の地と、オーロラ
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0d0b1d');
  bg.addColorStop(1, '#07060f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const blob = (x: number, y: number, r: number, col: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  blob(120, 80, 620, 'rgba(240, 71, 143, 0.30)');
  blob(1000, 260, 680, 'rgba(122, 77, 255, 0.34)');
  blob(560, 1360, 700, 'rgba(98, 216, 236, 0.22)');
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  roundRect(ctx, 28, 28, W - 56, H - 56, 44);
  ctx.stroke();

  // 上: ロゴと名前
  const grad = ctx.createLinearGradient(80, 0, 520, 0);
  grad.addColorStop(0, '#ff6fa8');
  grad.addColorStop(0.55, '#a98bff');
  grad.addColorStop(1, '#6fe0f0');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(98, 104, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f3f0fb';
  ctx.textBaseline = 'middle';
  ctx.font = `800 44px ${MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText('voice-match', 136, 106);
  ctx.fillStyle = 'rgba(243,240,251,0.6)';
  ctx.font = `700 28px ${FONT()}`;
  ctx.textAlign = 'right';
  ctx.fillText(t('声真似練習場', 'Voice-mimic studio'), W - 80, 106);

  ctx.textBaseline = 'alphabetic';
  if (d.kind === 'voice') {
    // 見出し
    ctx.fillStyle = 'rgba(243,240,251,0.72)';
    fitText(ctx, d.top ? t('あなたの声に近いのは', 'Your voice is closest to') : t('あなたの声紋', 'Your voiceprint'), 80, 218, W - 160, 38, 700);
    if (d.top) {
      // 名前: 長い時は、小さくしすぎずに 2 行へ（2 行の時は 1 行目を見出しの下から）
      ctx.fillStyle = grad;
      const nm = wrapText(ctx, d.top.name, W - 160, 92, 44, 50, 900);
      ctx.font = `900 ${nm.size}px ${FONT()}`;
      ctx.textAlign = 'left';
      const ys = nm.lines.length > 1 ? [236 + nm.size, 236 + nm.size * 2.15] : [318];
      nm.lines.forEach((l, i) => ctx.fillText(l, 80, ys[i]!));
      const last = nm.lines.at(-1)!;
      const nameBottom = ys.at(-1)! + inkOf(ctx, last, nm.size).desc;
      // 下の行（近さ・確かさ）: 名前の字の下の端から間をあける（字が小さい時に、名前に重ならないように）
      const low = `${d.top.word}${d.certainty ? t(` ・確かさ ${d.certainty}`, ` · certainty: ${d.certainty}`) : ''}`;
      ctx.fillStyle = 'rgba(243,240,251,0.85)';
      const ls = fitSize(ctx, low, W - 160, 34, 700);
      ctx.textAlign = 'left';
      ctx.fillText(low, 80, Math.max(nm.lines.length > 1 ? 0 : 318 + Math.min(70, nm.size * 0.8), nameBottom + 12 + inkOf(ctx, low, ls).asc));
    } else if (d.certainty) {
      ctx.fillStyle = 'rgba(243,240,251,0.85)';
      fitText(ctx, t(`確かさ: ${d.certainty}`, `Certainty: ${d.certainty}`), 80, 290, W - 160, 34, 700);
    }
    // 声紋
    const size = 690;
    ctx.drawImage(renderSnapshot(d.features, size), (W - size) / 2, 405, size, size);
    // 目立つ数字 4 つ
    const keys: FeatureKey[] = ['pitch', 'centroid', 'hnr', 'pitchRange'];
    const items = keys.filter((k) => d.features[k] !== null).slice(0, 4);
    const cw = (W - 160 - 3 * 16) / 4;
    items.forEach((k, i) => {
      const x = 80 + i * (cw + 16),
        y = 1108;
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      roundRect(ctx, x, y, cw, 104, 22);
      ctx.fill();
      ctx.fillStyle = 'rgba(243,240,251,0.6)';
      fitText(ctx, FEATURE_BY_KEY[k].name, x + 20, y + 38, cw - 40, 24, 700);
      ctx.fillStyle = '#f3f0fb';
      fitText(ctx, formatFeature(k, d.features[k]), x + 20, y + 82, cw - 40, 34, 800, 'left', MONO);
    });
  } else {
    // 見出し: お手本の名前が長い時は、小さくしすぎずに 2 行へ（2 行目を今までの所に置き、1 行目をその上に）
    ctx.fillStyle = 'rgba(243,240,251,0.72)';
    const heading = d.reverse
      ? d.model.name
        ? t(`「${d.model.name}」の逆再生チャレンジ`, `Reverse challenge with “${d.model.name}”`)
        : t('逆再生チャレンジの点数', 'Reverse challenge score')
      : d.model.name
        ? t(`「${d.model.name}」の声真似${d.line ? '（セリフ）' : ''}`, `Imitating “${d.model.name}”${d.line ? ' (line)' : ''}`)
        : t(`声真似の点数${d.line ? '（セリフ）' : ''}`, `Mimic score${d.line ? ' (line)' : ''}`);
    const hd = wrapText(ctx, heading, W - 160, 38, 30, 34, 700);
    ctx.font = `700 ${hd.size}px ${FONT()}`;
    ctx.textAlign = 'left';
    hd.lines.forEach((l, i) => ctx.fillText(l, 80, 218 - (hd.lines.length - 1 - i) * hd.size * 1.25));
    ctx.fillStyle = grad;
    ctx.font = `900 170px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(String(d.score), 76, 380);
    const sw = ctx.measureText(String(d.score)).width;
    ctx.fillStyle = 'rgba(243,240,251,0.7)';
    ctx.font = `800 44px ${FONT()}`;
    ctx.fillText(t('点', 'pts'), 76 + sw + 14, 380);
    ctx.fillStyle = '#f3f0fb';
    fitText(ctx, d.word, 80, 450, W - 160, 52, 900);
    // お手本とあなたの声紋
    const size = 470;
    const y = 520;
    ([
      [t('お手本', 'Model'), d.model.features, 70],
      [t('あなた', 'You'), d.features, W - 70 - size],
    ] as const).forEach(([label, f, x]) => {
      ctx.drawImage(renderSnapshot(f, size), x, y, size, size);
      ctx.fillStyle = 'rgba(243,240,251,0.8)';
      fitText(ctx, label, x + size / 2, y + size + 46, size, 34, 800, 'center');
    });
    ctx.fillStyle = 'rgba(243,240,251,0.55)';
    fitText(
      ctx,
      mimicNote(d),
      W / 2,
      1140,
      W - 160,
      28,
      600,
      'center',
    );
  }

  // 下: サイトの住所とハッシュタグ
  ctx.fillStyle = 'rgba(243,240,251,0.55)';
  fitText(ctx, SITE.url.replace(/^https:\/\//, '').replace(/\/$/, ''), 80, H - 98, W - 160, 28, 700, 'left', MONO);
  ctx.fillStyle = 'rgba(243,240,251,0.4)';
  fitText(ctx, SITE.hashtags.map((h) => `#${h}`).join('  '), 80, H - 58, W - 160, 26, 700, 'left');
  return c;
}
