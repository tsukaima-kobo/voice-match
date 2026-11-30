// 共有の文（src/ui/share.ts の shareText）の試験。逆再生チャレンジの点を、声真似の点として書かないこと（声の質を入れない点のため）。
import { describe, expect, it } from 'vitest';
import { shareText } from '../src/ui/share.ts';
import type { Features } from '../src/voice/features.ts';

const f = {} as Features;
const mimic = (name: string, reverse?: boolean) => ({ kind: 'mimic' as const, features: f, model: { name, features: f }, score: 72, word: 'かなり近い', line: true, ...(reverse === undefined ? {} : { reverse }) });

describe('shareText（声真似練習場）', () => {
  it('声真似は「声真似」と書く', () => {
    expect(shareText(mimic('テスト'))).toBe('「テスト」の声真似、72 点でした（かなり近い）。あなたは何点？');
    expect(shareText(mimic('', false))).toBe('声真似の点数、72 点でした（かなり近い）。あなたは何点？');
  });
  it('逆再生チャレンジは「逆再生チャレンジ」と書き、「声真似」とは書かない', () => {
    const named = shareText(mimic('テスト', true));
    const plain = shareText(mimic('', true));
    expect(named).toBe('「テスト」の逆再生チャレンジ、72 点でした（かなり近い）。あなたは何点？');
    expect(plain).toBe('逆再生チャレンジの点数、72 点でした（かなり近い）。あなたは何点？');
    expect(named + plain).not.toContain('声真似');
  });
});
