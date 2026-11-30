// src/voice/listen.ts の試験。マイク・AudioContext はにせ物（音は流れない）。
// 確かめること: マイクを開いた後に始める途中で失敗しても（AudioContext・ScriptProcessor・resume）、マイクを止め、AudioContext を閉じてから誤りを返す。
// 電話などで音の処理（AudioContext）を止められたら、少し待って戻らない時だけ onEnded で知らせる。始めから止められていれば、始めない。
// ほかのタブの音は、Chrome 系（suppressLocalAudioPlayback の印がある）のパソコンだけ。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Fail = 'context' | 'script' | 'resume' | 'held' | null;
let fail: Fail = null;
let contexts: FakeContext[] = [];

class FakeTrack {
  stopped = false;
  listeners = new Set<() => void>();
  label = 'にせのマイク';
  stop() {
    this.stopped = true;
  }
  addEventListener(_: string, f: () => void) {
    this.listeners.add(f);
  }
  removeEventListener(_: string, f: () => void) {
    this.listeners.delete(f);
  }
}
class FakeStream {
  constructor(public tracks: FakeTrack[] = [new FakeTrack()]) {}
  getTracks() {
    return this.tracks;
  }
  getAudioTracks() {
    return this.tracks;
  }
}
const node = () => ({ connect() {}, disconnect() {} });
class FakeContext {
  closed = 0;
  sampleRate = 48000;
  state = 'suspended';
  stateListeners = new Set<() => void>();
  destination = {};
  audioWorklet = { addModule: () => Promise.reject(new Error('no worklet')) };
  constructor() {
    if (fail === 'context') throw new Error('too many AudioContexts');
    contexts.push(this);
  }
  createMediaStreamSource() {
    return node();
  }
  createScriptProcessor() {
    if (fail === 'script') throw new Error('no ScriptProcessor');
    return { ...node(), onaudioprocess: null };
  }
  resume() {
    if (fail === 'resume') return Promise.reject(new Error('cannot resume'));
    // held: 電話の途中などで、resume しても止められたまま
    if (fail !== 'held') this.state = 'running';
    return Promise.resolve();
  }
  close() {
    this.closed++;
    this.state = 'closed';
    return Promise.resolve();
  }
  addEventListener(_: string, f: () => void) {
    this.stateListeners.add(f);
  }
  removeEventListener(_: string, f: () => void) {
    this.stateListeners.delete(f);
  }
  /** 状態を変えて、statechange を起こす */
  set(state: string) {
    this.state = state;
    for (const f of this.stateListeners) f();
  }
}

let stream: FakeStream;
beforeEach(() => {
  fail = null;
  contexts = [];
  stream = new FakeStream();
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('window', { AudioContext: FakeContext });
  vi.stubGlobal('MediaStream', FakeStream);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => Promise.resolve(stream) } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const load = async () => {
  vi.resetModules();
  return import('../src/voice/listen.ts');
};

describe('openMic が始める途中で失敗した時', () => {
  for (const f of ['context', 'script', 'resume', 'held'] as const) {
    it(`${f}: マイクを止め、AudioContext を閉じてから誤りを返す`, async () => {
      fail = f;
      const { openMic } = await load();
      await expect(openMic(() => {})).rejects.toThrow();
      expect(stream.tracks.every((t) => t.stopped)).toBe(true);
      expect(stream.tracks.every((t) => t.listeners.size === 0)).toBe(true);
      expect(contexts.every((c) => c.closed === 1)).toBe(true);
    });
  }
  it('うまく始まった時は開いたまま。stop で止めて閉じる', async () => {
    const { openMic } = await load();
    const mic = await openMic(() => {});
    expect(mic.rate).toBe(48000);
    expect(stream.tracks.some((t) => t.stopped)).toBe(false);
    expect(contexts[0]!.closed).toBe(0);
    mic.stop();
    expect(stream.tracks.every((t) => t.stopped)).toBe(true);
    expect(contexts[0]!.closed).toBe(1);
  });
});

describe('録っている途中で、音の処理を止められた時（電話・Siri など）', () => {
  it('始めから止められていたら、AudioInterruptedError で始めない。その文も出せる', async () => {
    fail = 'held';
    const { openMic, micErrorText } = await load();
    const e = await openMic(() => {}).catch((x: unknown) => x);
    expect((e as Error).name).toBe('AudioInterruptedError');
    expect(micErrorText(e)).toContain('電話');
  });
  for (const state of ['interrupted', 'suspended']) {
    it(`${state} のまま戻らなければ、少し待ってから onEnded に AudioInterruptedError を渡す`, async () => {
      vi.useFakeTimers();
      const { openMic, HELD_WAIT_MS } = await load();
      const onEnded = vi.fn();
      await openMic(() => {}, onEnded);
      contexts[0]!.set(state);
      vi.advanceTimersByTime(HELD_WAIT_MS - 1);
      expect(onEnded).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onEnded).toHaveBeenCalledTimes(1);
      expect((onEnded.mock.calls[0]![0] as Error).name).toBe('AudioInterruptedError');
    });
  }
  it('すぐ running に戻れば、録るのをやめない', async () => {
    vi.useFakeTimers();
    const { openMic, HELD_WAIT_MS } = await load();
    const onEnded = vi.fn();
    await openMic(() => {}, onEnded);
    contexts[0]!.set('interrupted');
    vi.advanceTimersByTime(HELD_WAIT_MS / 2);
    contexts[0]!.set('running');
    vi.advanceTimersByTime(HELD_WAIT_MS * 5);
    expect(onEnded).not.toHaveBeenCalled();
  });
  it('止めた後は知らせない。statechange の見張りも外す', async () => {
    vi.useFakeTimers();
    const { openMic, HELD_WAIT_MS } = await load();
    const onEnded = vi.fn();
    const mic = await openMic(() => {}, onEnded);
    contexts[0]!.set('interrupted');
    mic.stop();
    vi.advanceTimersByTime(HELD_WAIT_MS * 5);
    expect(onEnded).not.toHaveBeenCalled();
    expect(contexts[0]!.stateListeners.size).toBe(0);
  });
  it('マイクが外れた時は、今までどおり何も渡さずに onEnded', async () => {
    const { openMic } = await load();
    const onEnded = vi.fn();
    await openMic(() => {}, onEnded);
    for (const t of stream.tracks) for (const f of t.listeners) f();
    expect(onEnded).toHaveBeenCalledWith();
  });
});

describe('tabAudioSupported', () => {
  const setup = (md: Record<string, unknown>, coarse = false) => {
    vi.stubGlobal('navigator', { mediaDevices: md });
    vi.stubGlobal('matchMedia', () => ({ matches: coarse }));
  };
  const getDisplayMedia = () => Promise.resolve();
  it('パソコンの Chrome・Edge（suppressLocalAudioPlayback の印がある）だけ true', async () => {
    setup({ getDisplayMedia, getSupportedConstraints: () => ({ deviceId: true, suppressLocalAudioPlayback: true }) });
    const { tabAudioSupported } = await load();
    expect(tabAudioSupported()).toBe(true);
  });
  it('Firefox・Safari（画面の共有はできても、タブの音を取れない）は false', async () => {
    setup({ getDisplayMedia, getSupportedConstraints: () => ({ deviceId: true }) });
    const { tabAudioSupported } = await load();
    expect(tabAudioSupported()).toBe(false);
  });
  it('スマホ・getDisplayMedia の無いブラウザーは false', async () => {
    setup({ getDisplayMedia, getSupportedConstraints: () => ({ suppressLocalAudioPlayback: true }) }, true);
    expect((await load()).tabAudioSupported()).toBe(false);
    setup({ getSupportedConstraints: () => ({ suppressLocalAudioPlayback: true }) });
    expect((await load()).tabAudioSupported()).toBe(false);
  });
});
