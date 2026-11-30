// 声真似練習場のノイズカット（src/voice/clean.ts）の、画面に近い所の試験。AI そのもの・本物の Worker は使わない。
// - musicSupport: 部品の一覧（models.json）を読めなかった時は覚えない（次に呼んだ時に読み直す）。404 と通信の失敗で理由を分ける。
//   ブラウザーで動かない時（gpu）は覚える。
// - stopCleaning: 「やめる」を押した時。Worker を止め、待っている cleanAudio を誤りで終わらせる（読み込みが止まっても抜けられる）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** 答えない偽物の Worker（AI を読んでいる途中で止まったまま、を真似る） */
class SilentWorker {
  static made: SilentWorker[] = [];
  terminated = false;
  posted = 0;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor() {
    SilentWorker.made.push(this);
  }
  postMessage(): void {
    this.posted++;
  }
  terminate(): void {
    this.terminated = true;
  }
  addEventListener(): void {}
  removeEventListener(): void {}
}

const gpuWith = (f16: boolean) => ({ gpu: { requestAdapter: async () => ({ features: new Set(f16 ? ['shader-f16'] : []) }) } });
const index = { demucs: { pieces: [{ bytes: 100 }, { bytes: 50 }] }, ort: { parts: [{ bytes: 7 }] } };

beforeEach(() => {
  vi.resetModules();
  SilentWorker.made = [];
  vi.stubGlobal('document', { baseURI: 'https://example.test/' });
  vi.stubGlobal('Worker', SilentWorker);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('musicSupport', () => {
  it('部品の一覧を 1 回読めなくても（503）、次に呼んだ時に読み直して使えるようになる', async () => {
    vi.stubGlobal('navigator', gpuWith(true));
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls++;
      return calls === 1 ? new Response('busy', { status: 503 }) : new Response(JSON.stringify(index), { status: 200 });
    });
    const { musicSupport } = await import('../src/voice/clean.ts');
    expect(await musicSupport()).toEqual({ ok: false, why: 'net' });
    await Promise.resolve();
    expect(await musicSupport()).toEqual({ ok: true, bytes: 157 });
    // 使える時は覚える（もう読まない）
    expect(await musicSupport()).toEqual({ ok: true, bytes: 157 });
    expect(calls).toBe(2);
  });
  it('部品が置かれていない（404）は files、通信の失敗は net', async () => {
    vi.stubGlobal('navigator', gpuWith(true));
    let mode: 'missing' | 'offline' = 'missing';
    vi.stubGlobal('fetch', async () => {
      if (mode === 'offline') throw new TypeError('Failed to fetch');
      return new Response('', { status: 404 });
    });
    const { musicSupport } = await import('../src/voice/clean.ts');
    expect(await musicSupport()).toEqual({ ok: false, why: 'files' });
    await Promise.resolve();
    mode = 'offline';
    expect(await musicSupport()).toEqual({ ok: false, why: 'net' });
  });
  it('WebGPU の fp16 が無いブラウザー（gpu）は覚えて、調べ直さない', async () => {
    let asked = 0;
    vi.stubGlobal('navigator', {
      gpu: {
        requestAdapter: async () => {
          asked++;
          return { features: new Set<string>() };
        },
      },
    });
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(index)));
    const { musicSupport } = await import('../src/voice/clean.ts');
    expect(await musicSupport()).toEqual({ ok: false, why: 'gpu' });
    await Promise.resolve();
    expect(await musicSupport()).toEqual({ ok: false, why: 'gpu' });
    expect(asked).toBe(1);
  });
});

describe('stopCleaning', () => {
  it('答えない Worker を待っている cleanAudio を、誤りで終わらせ、Worker を止める。次は新しい Worker で頼む', async () => {
    const { cleanAudio, stopCleaning } = await import('../src/voice/clean.ts');
    const pcm = new Float32Array(44100).fill(0.1);
    // 44.1 kHz のままなので、速さの直しは要らない（ブラウザーの OfflineAudioContext を使わない）
    const job = cleanAudio(pcm, 44100, { denoise: false, music: true });
    const done = job.then(
      () => 'resolved',
      (e: Error) => e.message,
    );
    await vi.waitFor(() => expect(SilentWorker.made[0]?.posted).toBe(1));
    stopCleaning();
    expect(await done).toBe('stopped');
    expect(SilentWorker.made[0]!.terminated).toBe(true);
    // 渡した音は変えない（0 で埋めるのは、呼ぶ側の mimic-page.ts）
    expect(pcm[0]).toBeCloseTo(0.1);
    // やめた後に頼むと、作り直した Worker に渡る
    void cleanAudio(new Float32Array(10), 44100, { denoise: false, music: true }).catch(() => {});
    await vi.waitFor(() => expect(SilentWorker.made.length).toBe(2));
    expect(SilentWorker.made[1]!.posted).toBe(1);
    stopCleaning();
  });
  it('ノイズカット 小 を待っている時も抜けられる', async () => {
    const { cleanAudio, stopCleaning } = await import('../src/voice/clean.ts');
    const job = cleanAudio(new Float32Array(480), 48000, { denoise: true, music: false }).then(
      () => 'resolved',
      (e: Error) => e.message,
    );
    await vi.waitFor(() => expect(SilentWorker.made.length).toBe(1));
    stopCleaning();
    expect(await job).toBe('stopped');
  });
});
