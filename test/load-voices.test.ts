// 声のデータを読む所（src/data/load.ts）の試験。声のデータ（virtual:voice-pack）は作り物にする。
// 確かめること: 読めなかった時・版が違う時は、声は空のままで、その理由が残る（ページが「準備中」ではなく、読み直しの案内を出せるように）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MEASURE_VERSION } from '../src/voice/measure.ts';
import { packVoices } from '../src/data/pack.ts';
import { FEATURE_KEYS, type Features } from '../src/voice/features.ts';

afterEach(() => {
  vi.doUnmock('virtual:voice-pack');
  vi.resetModules();
});

const features = Object.fromEntries(FEATURE_KEYS.map((k) => [k, 1])) as Features;
const voice = { id: 'v-0001', name: 'あ', links: { profile: 'https://example.com/a' }, kinds: ['vtuber'] };

async function loadWith(pack: (() => unknown) | null) {
  vi.resetModules();
  if (pack) vi.doMock('virtual:voice-pack', () => ({ default: pack() }));
  else
    vi.doMock('virtual:voice-pack', () => {
      throw new Error('読めなかった');
    });
  const m = await import('../src/data/load.ts');
  await m.voicesReady;
  return m;
}

describe('声のデータを読む', () => {
  it('読めた時は、声が入り、理由は無い', async () => {
    const m = await loadWith(() => packVoices(MEASURE_VERSION, [voice], [features]));
    expect(m.voicesProblem).toBeNull();
    expect(m.PROFILES.length).toBe(1);
  });
  it('読めなかった時は、空のまま、理由は load', async () => {
    const m = await loadWith(null);
    expect(m.voicesProblem).toBe('load');
    expect(m.PROFILES.length).toBe(0);
    expect(m.CATALOG.length).toBe(0);
  });
  it('測り方の版が違う時は、空のまま、理由は version', async () => {
    const m = await loadWith(() => packVoices('0.0.1', [voice], [features]));
    expect(m.voicesProblem).toBe('version');
    expect(m.PROFILES.length).toBe(0);
  });
});
