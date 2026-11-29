// public/lang.js の試験。ページの代わりに、にせの location・localStorage・navigator・document の中で動かす。
// 確かめること: URL の ?lang= で選んだ言葉は、ボタンと同じく覚える。覚えられない端末でも、言葉は決まる。
// 検索のロボットには ?lang= の無い住所を日本語で見せ、?lang=en の時は正しい住所の印（canonical）も ?lang=en にする。
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const code = readFileSync(new URL('../public/lang.js', import.meta.url), 'utf8');
const KEY = 'voice-match-lang';

const GOOGLEBOT = 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

function run(o: { search?: string; saved?: string | null; browser?: string; blocked?: boolean; ua?: string; canonical?: string | null }) {
  const store = new Map<string, string>();
  if (o.saved) store.set(KEY, o.saved);
  const localStorage = {
    getItem: (k: string) => {
      if (o.blocked) throw new Error('blocked');
      return store.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (o.blocked) throw new Error('blocked');
      store.set(k, v);
    },
  };
  const documentElement = { lang: '', dataset: {} as Record<string, string> };
  let href = o.canonical === undefined ? 'https://voice-match.com/voices' : o.canonical;
  const link = { getAttribute: () => href, setAttribute: (_: string, v: string) => void (href = v) };
  const document = { documentElement, querySelector: (sel: string) => (sel === 'link[rel="canonical"]' && href !== null ? link : null) };
  runInNewContext(code, { URLSearchParams, location: { search: o.search ?? '' }, localStorage, navigator: { language: o.browser ?? 'ja-JP', userAgent: o.ua ?? 'Mozilla/5.0' }, document });
  return { lang: documentElement.dataset.lang, htmlLang: documentElement.lang, saved: store.get(KEY) ?? null, canonical: href };
}

describe('public/lang.js', () => {
  it('?lang= の言葉で始め、その言葉を覚える', () => {
    expect(run({ search: '?lang=en', browser: 'ja-JP' })).toMatchObject({ lang: 'en', htmlLang: 'en', saved: 'en' });
    expect(run({ search: '?lang=ja', saved: 'en', browser: 'en-US' })).toMatchObject({ lang: 'ja', htmlLang: 'ja', saved: 'ja' });
  });
  it('?lang= が無い・違う値なら、前に選んだ言葉、無ければブラウザーの言葉（覚えた物は変えない）', () => {
    expect(run({ saved: 'en', browser: 'ja-JP' })).toMatchObject({ lang: 'en', htmlLang: 'en', saved: 'en' });
    expect(run({ search: '?lang=fr', browser: 'ja' })).toMatchObject({ lang: 'ja', htmlLang: 'ja', saved: null });
    expect(run({ browser: 'en-GB' })).toMatchObject({ lang: 'en', htmlLang: 'en', saved: null });
  });
  it('覚えられない端末でも、?lang= とブラウザーの言葉で決まる', () => {
    expect(run({ search: '?lang=en', browser: 'ja-JP', blocked: true }).lang).toBe('en');
    expect(run({ browser: 'en-US', blocked: true }).lang).toBe('en');
    expect(run({ browser: 'ja-JP', blocked: true }).lang).toBe('ja');
  });
  it('検索のロボット（英語の設定で来る）には、?lang= の無い住所を日本語で見せる。?lang=en なら英語', () => {
    expect(run({ browser: 'en-US', ua: GOOGLEBOT }).lang).toBe('ja');
    expect(run({ browser: 'en-US', ua: 'Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)' }).lang).toBe('ja');
    expect(run({ browser: 'en-US', ua: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)' }).lang).toBe('ja');
    expect(run({ search: '?lang=en', browser: 'en-US', ua: GOOGLEBOT }).lang).toBe('en');
    // 人は今までどおり、ブラウザーの言葉
    expect(run({ browser: 'en-US', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36' }).lang).toBe('en');
  });
  it('?lang=en の時だけ、canonical を ?lang=en の住所にする（印の無い検証用のページでも止まらない）', () => {
    expect(run({ search: '?lang=en' }).canonical).toBe('https://voice-match.com/voices?lang=en');
    expect(run({ search: '?lang=ja' }).canonical).toBe('https://voice-match.com/voices');
    expect(run({ saved: 'en' }).canonical).toBe('https://voice-match.com/voices');
    expect(run({ search: '?lang=en', canonical: null }).lang).toBe('en');
  });
});
