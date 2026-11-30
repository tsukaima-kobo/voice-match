// サイトのビルド（本番は Cloudflare Pages、検証用は GitHub Pages。どの住所の下に置いても動くよう base は './'）。
// ビルドした HTML には CSP を入れ、外への通信（fetch など）と外の物の読み込みを止める。
import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { MEASURE_VERSION } from './src/voice/measure.ts';
import { packVoices } from './src/data/pack.ts';
import { checkOperatorVoices, fromOperatorVoices, mergeVoices } from './src/data/sources.ts';
import { modelProblem } from './src/data/model-file.ts';
import type { Catalog, OperatorVoices, ProfileList } from './src/data/types.ts';
import { siteFor } from './src/site-config.ts';

const CSP = ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "connect-src 'none'", "font-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"].join('; ');
// 声真似練習場（mimic.html）だけ: 音をきれいにする AI の部品を、このサイトの models/ から読む（connect-src 'self'）・WASM を動かす
// （'wasm-unsafe-eval'。WASM を組み立てるだけで、文字の eval は許さない）。外のサイトへは、ここでも読みに行かない・送らない。
const CSP_MIMIC = CSP.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'").replace("connect-src 'none'", "connect-src 'self'");

// CSP は meta charset のすぐ後に入れる（「<meta charset="UTF-8">」のような書き方でもよい）。
// meta charset が無くて入れられないページがあれば、ビルドを止める（CSP の無いページを黙って出さない。site.yml も全部のページを確かめる）。
const META_CHARSET = /<meta\s+charset=["']?utf-8["']?\s*\/?>/i;
const csp = (): Plugin => ({
  name: 'voice-match-csp',
  apply: 'build',
  transformIndexHtml: (html, ctx) => {
    const page = ctx.filename.split('/').pop();
    if (!META_CHARSET.test(html)) throw new Error(`${page} に <meta charset="utf-8" /> が無いので、CSP を入れられません。HTML の head に足してください。`);
    return html.replace(META_CHARSET, (tag) => `${tag}\n    <meta http-equiv="Content-Security-Policy" content="${page === 'mimic.html' ? CSP_MIMIC : CSP}" />`);
  },
});

// onnxruntime-web（声真似練習場の「音楽を消す」）の WebGPU 用の WASM（約 28.7 MB）を、ビルドがそのまま dist に写さないようにする
// （Cloudflare Pages は 1 つのファイルが 25 MiB まで）。WASM は tools/models.ts が 2 つに分けて public/models/ に置き、
// src/voice/music.worker.ts が読んでつないで wasmBinary に渡すので、この住所は使わない。
const ORT_WASM_URL = 'new URL("ort-wasm-simd-threaded.asyncify.wasm",import.meta.url)';
const ortWasmUrl = (): Plugin => ({
  name: 'voice-match-ort-wasm-url',
  enforce: 'pre',
  transform(code, id) {
    if (!/onnxruntime-web[\\/]dist[\\/]/.test(id) || !code.includes(ORT_WASM_URL)) return null;
    return { code: code.replaceAll(ORT_WASM_URL, 'new URL("ort-wasm-simd-threaded.asyncify.wasm",self.location.href)'), map: null };
  },
});

// 作ったサイトに、Cloudflare Pages に置けない大きさ（25 MiB より大きい）のファイルがあれば止める
const sizeCheck = (): Plugin => ({
  name: 'voice-match-size-check',
  apply: 'build',
  generateBundle(_, bundle) {
    for (const [name, f] of Object.entries(bundle)) {
      const size = f.type === 'asset' ? (typeof f.source === 'string' ? Buffer.byteLength(f.source) : f.source.length) : Buffer.byteLength(f.code);
      if (size > 24 * 1024 * 1024) this.error(`${name} が ${(size / 1048576).toFixed(1)} MiB あり、Cloudflare Pages に置けません（1 つ 25 MiB まで）`);
    }
  },
});

// SNS で共有された時の見た目（OGP・X のカード）。住所は絶対の物が要るので、公開の住所（src/site-config.ts の siteFor）から作る。
// 画像は public/og.jpg（1200×630）。ページごとに題と説明を入れる。検証用のサイトは、同じ声が 2 か所で見つからないよう検索に出さない（noindex）。
const TARGET = siteFor(process.env);
const SITE_URL = TARGET.url.replace(/\/?$/, '/');
// どちらのサイトを作るかを、ビルドの記録に出す（.github/workflows/site.yml が、本番のリポジトリで検証用を作っていないかも確かめる）
console.log(`サイト: ${TARGET.production ? '本番' : '検証用（検索に出さない）'}・${SITE_URL}（VITE_REPO=${process.env.VITE_REPO || 'なし'}）`);
const OG: Record<string, { title: string; description: string }> = {
  'index.html': { title: 'voice-match｜あなたの声は誰に近い？', description: '一言から声を測り、話すほど最大 45 項目で比べて、近い声と、あなただけの声紋を出します。登録不要・音は送らない。Say a phrase and see whose voice is closest to yours, plus your own voiceprint.' },
  'mimic.html': { title: '声真似練習場｜voice-match', description: 'マイクでお手本を録って、何回でも聞き直して、真似して点数を競う。逆再生チャレンジも。配信・コラボ向け。Record a model, imitate it and compete for points, reversed-speech challenge included.' },
  'register.html': { title: '声を登録する｜voice-match', description: 'アニメ・ゲームのキャラや配信者など、公開されている声を、ログインなしで登録できます。音は送りません。Add a public voice with no login; no sound is sent.' },
  'voices.html': { title: '声の一覧｜voice-match', description: 'このサイトで比べる相手になる声の一覧。名前・所属で探して、大枠（VTuber・歌手など）で絞れます。The voices on voice-match, searchable by name or agency.' },
  'about.html': { title: 'しくみと約束｜voice-match', description: '声をどう測り、どう比べるか。音を送らない・残さない約束。How voice-match measures voices, and our promises.' },
  'measure.html': { title: '声をじっくり測る｜voice-match', description: '決まった文を 20 分ほど読むと、サイトの声と同じ作り方であなたの声の代表値を作ります。音は残しません。Read set texts for about 20 minutes and get your voice’s representative values.' },
};
/** 本番でも検索に出さないページ（運営 2026-11-29「じっくり測るは今は出さない」）。印は noindex だけにする（検証用の印 noindex, nofollow と分けるため。site.yml が見分ける） */
const HIDDEN = new Set(['measure.html']);
/** ページの公開の住所（.html を付けない。Cloudflare Pages は .html の住所を、付けない住所へ転送する。GitHub Pages も付けずに開ける） */
const pageUrl = (page: string) => (page === 'index.html' ? SITE_URL : SITE_URL + page.replace(/\.html$/, ''));
/** 言葉ちがいの住所（日本語・英語・どちらでもない人には日本語） */
const hreflangs = (url: string): [string, string][] => [
  ['ja', url],
  ['en', `${url}?lang=en`],
  ['x-default', url],
];
const ogp = (): Plugin => ({
  name: 'voice-match-ogp',
  transformIndexHtml(html, ctx) {
    const page = ctx.filename.split('/').pop() ?? 'index.html';
    const o = OG[page] ?? OG['index.html']!;
    const url = pageUrl(page);
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const tags = [
      ['og:type', 'website'],
      ['og:site_name', 'voice-match'],
      ['og:title', o.title],
      ['og:description', o.description],
      ['og:url', url],
      ['og:image', `${SITE_URL}og.jpg`],
      ['og:image:width', '1200'],
      ['og:image:height', '630'],
      ['og:locale', 'ja_JP'],
      ['og:locale:alternate', 'en_US'],
    ]
      .map(([k, v]) => `<meta property="${k}" content="${esc(v!)}" />`)
      .concat([`<meta name="twitter:card" content="summary_large_image" />`, `<meta name="twitter:image" content="${esc(`${SITE_URL}og.jpg`)}" />`])
      .concat(TARGET.production ? [] : ['<meta name="robots" content="noindex, nofollow" />'])
      // 本番だけ: 正しい住所の印と、言葉ちがいの住所（日本語は ?lang= なし、英語は ?lang=en。public/lang.js が英語の時に canonical を合わせる）。
      // 検索に出さないページは、noindex だけ（canonical・hreflang は付けない）
      .concat(
        !TARGET.production
          ? []
          : HIDDEN.has(page)
            ? ['<meta name="robots" content="noindex" />']
            : [`<link rel="canonical" href="${esc(url)}" />`, ...hreflangs(url).map(([l, h]) => `<link rel="alternate" hreflang="${l}" href="${esc(h)}" />`)],
      );
    return html.replace('</title>', `</title>\n    ${tags.join('\n    ')}`);
  },
});

// 検索のための物: robots.txt・sitemap.xml（本番だけ）・404.html。
// 404.html が無いと、Cloudflare Pages は無い住所にもトップページを 200 で返す（検索には、中身の同じページが無数にあるように見える）。
// 404.html は 404 で返るので、本番では検索に出さない印を付けない。検証用は、ほかのページと同じく検証用の印（noindex, nofollow）を付ける。
// models/ は声真似練習場の AI の部品（大きい）なので、ロボットには読ませない。
const searchFiles = (): Plugin => ({
  name: 'voice-match-search-files',
  apply: 'build',
  generateBundle() {
    const robots = ['User-agent: *', 'Disallow: /models/', ...(TARGET.production ? ['', `Sitemap: ${SITE_URL}sitemap.xml`] : [])].join('\n') + '\n';
    this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots });
    if (TARGET.production) {
      const urls = Object.keys(OG).filter((page) => !HIDDEN.has(page)).flatMap((page) => {
        const alt = hreflangs(pageUrl(page));
        const links = alt.map(([l, h]) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${xml(h)}"/>`).join('\n');
        return [pageUrl(page), `${pageUrl(page)}?lang=en`].map((loc) => `  <url>\n    <loc>${xml(loc)}</loc>\n${links}\n  </url>`);
      });
      const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`;
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap });
    }
    this.emitFile({ type: 'asset', fileName: '404.html', source: notFoundPage() });
  },
});
const xml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const notFoundPage = () => `<!doctype html>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    ${TARGET.production ? '' : '<meta name="robots" content="noindex, nofollow" />\n    '}<title>ページが見つかりません｜voice-match</title>
    <style>
      :root { color-scheme: light dark; --bg: #f6f5fb; --ink: #1d1a2b; --muted: #625d78; --a: #c2187a; }
      @media (prefers-color-scheme: dark) { :root { --bg: #13111c; --ink: #ece9f6; --muted: #a8a2c0; --a: #ff6cb5; } }
      body { margin: 0; min-height: 100svh; display: grid; place-items: center; background: var(--bg); color: var(--ink); font-family: system-ui, sans-serif; line-height: 1.7; }
      main { padding: 32px 16px; text-align: center; display: grid; gap: 10px; }
      h1 { margin: 0; font-size: 1.5rem; }
      p { margin: 0; color: var(--muted); }
      a { color: var(--a); font-weight: 700; }
    </style>
  </head>
  <body>
    <main>
      <h1>ページが見つかりません</h1>
      <p>Page not found.</p>
      <p><a href="${xml(SITE_URL)}">voice-match のトップへ / Go to the top page</a></p>
    </main>
  </body>
</html>
`;

// 照合のモデル（data/model.json）が使えない時（測り方の版が今のサイトと比べられない・形が違う）は、ビルドを止める。
// 黙って仮のモデルで公開しないため（src/data/load.ts の仮のモデルは、念のためだけ）。手元の開発用のサーバーでは注意だけ出す。
const modelCheck = (): Plugin => {
  let building = false;
  return {
    name: 'voice-match-model-check',
    configResolved: (c) => void (building = c.command === 'build'),
    buildStart() {
      const file = fileURLToPath(new URL('./data/model.json', import.meta.url));
      const problem = existsSync(file) ? modelProblem(JSON.parse(readFileSync(file, 'utf8'))) : 'data/model.json がありません';
      if (!problem) return;
      const text = `${problem}。照合のモデルを作り直してください（README の「声のデータの作り方」）。`;
      if (building) this.error(text);
      else this.warn(text);
    },
  };
};

// 声のデータ（名前・リンク・数字）を詰めて、ページとは別のファイルにする（src/data/pack.ts）。ページはすぐ出て、データは裏で読む。
// 元: 運営が測った声（data/generated/operator-voices.json。GitHub の Release から、サイトを作る時だけ取ってくる）、
// 拡張機能で測った声（data/catalog.json・profiles.json）、登録から出した声（data/generated/user-*.json）。まとめ方は src/data/sources.ts。
// 削除の一覧（data/generated/removed-names.json。tools/intake.ts が登録のシートの「削除」のタブから作る）の名前の声は、どの元からも入れない。
// ビルドの記録（公開される）には、人数だけを出し、名前は出さない。
const VOICE_PACK = 'virtual:voice-pack';
const voicePack = (): Plugin => ({
  name: 'voice-match-voice-pack',
  resolveId: (id) => (id === VOICE_PACK ? `\0${VOICE_PACK}` : undefined),
  load(id) {
    if (id !== `\0${VOICE_PACK}`) return undefined;
    const read = <T>(path: string, empty: T): T => {
      const file = fileURLToPath(new URL(path, import.meta.url));
      if (!existsSync(file)) return empty;
      this.addWatchFile(file);
      return JSON.parse(readFileSync(file, 'utf8')) as T;
    };
    const noCatalog: Catalog = { version: 1, voices: [] };
    const noProfiles: ProfileList = { version: MEASURE_VERSION, profiles: [] };
    const noOperator: OperatorVoices = { version: 1, measureVersion: MEASURE_VERSION, voices: [] };
    // 運営が測った声のファイルがあって、測り方の版が違う時は止める（黙って 0 人で公開しない）
    const operator = read('./data/generated/operator-voices.json', noOperator);
    checkOperatorVoices(operator, MEASURE_VERSION);
    // 本番のサイトで、運営が測った声が 0 人（ファイルが無い・空）の時も止める（Release が消えた時などに、近い声の出ないページを公開しない）。
    // 手元の開発用のサーバーでは注意だけ出す
    if (TARGET.production && !operator.voices.length) {
      const text = '本番のサイトなのに、運営が測った声（data/generated/operator-voices.json）が 0 人です。Release「voices-data」から取ってくるか、tools/voices-release.ts make で作ってください。';
      if (this.environment.mode === 'build') this.error(text);
      else this.warn(text);
    }
    const removed = read<{ names?: string[] }>('./data/generated/removed-names.json', {}).names ?? [];
    const { voices, features, dropped } = mergeVoices(
      [
        fromOperatorVoices(operator),
        { voices: read('./data/catalog.json', noCatalog).voices, profiles: read('./data/profiles.json', noProfiles).profiles },
        { voices: read('./data/generated/user-catalog.json', noCatalog).voices, profiles: read('./data/generated/user-profiles.json', noProfiles).profiles },
      ],
      MEASURE_VERSION,
      { removed },
    );
    const n = (reason: string) => dropped.filter((d) => d.reason === reason).length;
    console.log(`サイトの声: ${voices.length} 人（入れなかった声: 前の声と同じ名前 ${n('same')}・削除の一覧 ${n('removed')}・名前が無い ${n('noName')}）`);
    return `export default ${JSON.stringify(packVoices(MEASURE_VERSION, voices, features))};`;
  },
});

export default defineConfig({
  base: './',
  plugins: [csp(), ogp(), searchFiles(), modelCheck(), voicePack(), sizeCheck()],
  worker: { plugins: () => [ortWasmUrl(), sizeCheck()] },
  build: {
    outDir: 'dist',
    rolldownOptions: {
      input: {
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        about: fileURLToPath(new URL('./about.html', import.meta.url)),
        mimic: fileURLToPath(new URL('./mimic.html', import.meta.url)),
        register: fileURLToPath(new URL('./register.html', import.meta.url)),
        measure: fileURLToPath(new URL('./measure.html', import.meta.url)),
        voices: fileURLToPath(new URL('./voices.html', import.meta.url)),
      },
    },
  },
});
