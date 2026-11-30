// しくみと約束のページ（about.html）の試験。
// 確かめること: 削除のお願いの窓口は、JS が動かなくても押せる（HTML の住所が site-config.ts と同じ。Issue は本番の物）。
// 「次の 45 項目」の数は、測る項目の数と同じ。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { githubUrl, PRODUCTION, SITE, siteFor } from '../src/site-config.ts';
import { FEATURE_KEYS } from '../src/voice/features.ts';

const html = readFileSync(new URL('../about.html', import.meta.url), 'utf8');
/** id の付いた a の href（HTML に書いてある物。&amp; は & に戻す） */
const hrefOf = (id: string) => html.match(new RegExp(`<a id="${id}"[^>]*\\shref="([^"]*)"`))?.[1]?.replace(/&amp;/g, '&');

describe('しくみと約束のページ', () => {
  it('削除のお願いの窓口は、HTML だけで押せる（住所は site-config.ts と同じ。Issue は本番のリポジトリ）', () => {
    expect(hrefOf('removal-form')).toBe(SITE.removal.form);
    expect(hrefOf('removal-mail')).toBe(`mailto:${SITE.removal.email}`);
    expect(hrefOf('removal-issue')).toBe(`${githubUrl(siteFor({ VITE_REPO: PRODUCTION.repo }).issues)}/issues/new?template=removal.yml`);
  });
  it('「次の 45 項目」の数は、測る項目の数と同じ（日本語・英語）', () => {
    const items = html.slice(html.indexOf('id="items"'));
    expect(items.match(/次の (\d+) 項目/)?.[1]).toBe(String(FEATURE_KEYS.length));
    expect(items.match(/These (\d+) items/)?.[1]).toBe(String(FEATURE_KEYS.length));
  });
});
