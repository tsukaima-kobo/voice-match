// 運営が測った声の代表値（tools/operator-voices-lib.ts）と、サイトでのまとめ方（src/data/sources.ts）
import { describe, expect, it } from 'vitest';
import { buildOperatorVoices, parseIdList, releaseProblem, removedMatcher, sameNameGroups, type Snapshot } from '../tools/operator-voices-lib.ts';
import { checkOperatorVoices, fromOperatorVoices, mergeVoices } from '../src/data/sources.ts';
import { FEATURE_KEYS } from '../src/voice/features.ts';
import { MEASURE_COMPATIBLE, MEASURE_VERSION } from '../src/voice/measure.ts';

/** 1 人分の窓（高さだけ変える。ほかの項目は決まった値） */
function windows(id: string, video: string, pitches: (number | null)[]) {
  return pitches.map((p, i) => ({ personId: id, videoId: video, t0: i * 30, ...Object.fromEntries(FEATURE_KEYS.map((k) => [k, k === 'pitch' ? p : 1])) }));
}
const person = (id: string, extra: Partial<Snapshot['peoples'][number]> = {}) => ({ personId: id, name: `名前 ${id}`, groupName: '所属区分', currentAffiliation: null, officialProfile: `https://example.com/${id}`, ...extra });
const snap = (peoples: Snapshot['peoples'], measurements: Snapshot['measurements'], v = MEASURE_VERSION): Snapshot => ({ summary: { measureVersions: [v] }, peoples, measurements });

describe('運営が測った声の代表値', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => 200 + i);
  it('数字のある窓の中央値。窓と動画の数は手元の記録に出す', () => {
    const { file, notes } = buildOperatorVoices(snap([person('a')], [...windows('a', 'v1', twelve.slice(0, 6)), ...windows('a', 'v2', [...twelve.slice(6), null, null])]), { measureVersion: MEASURE_VERSION, only: null });
    expect(file.voices).toHaveLength(1);
    const v = file.voices[0]!;
    expect(v.features.pitch).toBeCloseTo(205.5, 1);
    expect(v.link).toBe('https://example.com/a');
    expect(notes.join('\n')).toMatch(/使う 12.*動画 2 本/);
  });

  it('公開のファイルには、名前・所属・公式ページ・数字だけ（人物ID・窓の数は入れない）', () => {
    const { file } = buildOperatorVoices(snap([person('a')], windows('a', 'v1', twelve)), { measureVersion: MEASURE_VERSION, only: null });
    expect(Object.keys(file.voices[0]!).sort()).toEqual(['features', 'group', 'link', 'name']);
  });

  it('大枠はシートの「大枠」から。書いていない人は --kind の大枠。読めない言葉は記録に出す', () => {
    const { file, notes } = buildOperatorVoices(
      snap([person('a', { kinds: 'VTuber、歌手' }), person('b'), person('c', { kinds: 'ぬいぐるみ' })], [...windows('a', 'v1', twelve), ...windows('b', 'v1', twelve), ...windows('c', 'v1', twelve)]),
      { measureVersion: MEASURE_VERSION, only: null, defaultKinds: 1 },
    );
    expect(file.voices.map((v) => v.kinds)).toEqual([['vtuber', 'singer'], ['vtuber'], ['vtuber']]);
    expect(notes.join('\n')).toMatch(/c:.*大枠の読めない言葉「ぬいぐるみ」/);
    const none = buildOperatorVoices(snap([person('b')], windows('b', 'v1', twelve)), { measureVersion: MEASURE_VERSION, only: null });
    expect(none.file.voices[0]!.kinds).toBeUndefined();
    expect(none.notes.join('')).toMatch(/大枠なし/);
  });

  it('高さが大きく外れた窓（別の人など）は除く', () => {
    const { notes } = buildOperatorVoices(snap([person('a')], windows('a', 'v1', [...twelve, 400, 410])), { measureVersion: MEASURE_VERSION, only: null });
    expect(notes.join('\n')).toMatch(/窓 14 → 使う 12/);
  });

  it('窓が足りない人・公式ページの無い人は入れない', () => {
    const r = buildOperatorVoices(snap([person('a'), person('b', { officialProfile: '' })], [...windows('a', 'v1', twelve.slice(0, 9)), ...windows('b', 'v1', twelve)]), { measureVersion: MEASURE_VERSION, only: null });
    expect(r.file.voices).toHaveLength(0);
    expect(r.notes.join('\n')).toMatch(/a: .*足りない/);
    expect(r.notes.join('\n')).toMatch(/b: .*公式ページ/);
  });

  it('一覧にある人だけ。一覧に無い人物ID は知らせる', () => {
    const r = buildOperatorVoices(snap([person('a'), person('b')], [...windows('a', 'v1', twelve), ...windows('b', 'v1', twelve)]), { measureVersion: MEASURE_VERSION, only: new Set(['b', 'zz']) });
    expect(r.file.voices.map((v) => v.name)).toEqual(['名前 b']);
    expect(r.notes.join('\n')).toMatch(/zz: データに無い/);
  });

  it('英語名は書いてある人だけに付ける（同じ人の後の行だけにあってもよい）。所属の英語名は所属ごとに 1 つ。サイトにもそのまま入る', () => {
    const { file } = buildOperatorVoices(
      snap([person('a', { nameEn: ' Name A ', groupEn: 'Group EN' }), person('b'), person('b', { nameEn: 'Name B' }), person('c', { groupName: '別の所属' })], [...windows('a', 'v1', twelve), ...windows('b', 'v1', twelve), ...windows('c', 'v1', twelve)]),
      { measureVersion: MEASURE_VERSION, only: null },
    );
    // b は a と同じ所属なので、所属の英語名も同じ。c は別の所属で、英語名が無い
    expect(file.voices.map((v) => [v.nameEn, v.groupEn])).toEqual([['Name A', 'Group EN'], ['Name B', 'Group EN'], [undefined, undefined]]);
    const site = fromOperatorVoices(file).voices;
    expect(site.map((v) => [v.nameEn, v.groupEn])).toEqual([['Name A', 'Group EN'], ['Name B', 'Group EN'], [undefined, undefined]]);
    // 英語名の無い人は、今までと同じ形（キーも増えない）
    const old = buildOperatorVoices(snap([person('c')], windows('c', 'v1', twelve)), { measureVersion: MEASURE_VERSION, only: null });
    expect(Object.keys(old.file.voices[0]!).sort()).toEqual(['features', 'group', 'link', 'name']);
  });

  it('所属の英語名は、所属をそろえていない人の中でいちばん多い物（同じ数なら人物ID の順で先の人）。ほかの書き方は記録に出す', () => {
    const holo = (id: string, cur: string, groupEn?: string) => person(id, { groupName: 'ホロライブ', currentAffiliation: cur, ...(groupEn ? { groupEn } : {}) });
    const ms = ['a', 'b', 'c', 'd'].flatMap((id) => windows(id, 'v1', twelve));
    // a は「ホロライブ4期生」→「ホロライブ」にそろえた人。b・c はそのままの人。d は英語名なし
    const r = buildOperatorVoices(snap([holo('a', 'ホロライブ4期生', 'hololive 4th Generation'), holo('b', 'ホロライブ', 'hololive production'), holo('c', 'ホロライブ', 'Hololive'), holo('d', 'ホロライブ')], ms), { measureVersion: MEASURE_VERSION, only: null });
    expect(r.file.voices.map((v) => [v.group, v.groupEn])).toEqual(Array(4).fill(['ホロライブ', 'hololive production']));
    expect(r.notes.join('\n')).toMatch(/所属「ホロライブ」の英語名は「hololive production」にそろえます（ほかに 「hololive 4th Generation」「Hololive」）/);
    // そろえた人だけなら、その中でいちばん多い物
    const only = buildOperatorVoices(snap([holo('a', 'ホロライブ4期生', 'X'), holo('b', 'ホロライブ3期生', 'Y'), holo('c', 'ホロライブ5期生', 'Y')], ['a', 'b', 'c'].flatMap((id) => windows(id, 'v1', twelve))), { measureVersion: MEASURE_VERSION, only: null });
    expect(only.file.voices.map((v) => v.groupEn)).toEqual(['Y', 'Y', 'Y']);
  });

  it('同じ人の行がいくつかある時は、項目ごとに空でない最初の値を使う（大枠・公式ページ・今の所属も）', () => {
    const { file } = buildOperatorVoices(
      snap([person('a', { officialProfile: null, kinds: null, currentAffiliation: null }), person('a', { officialProfile: 'https://example.com/a2', kinds: '歌手', currentAffiliation: '今の所属' }), person('a', { officialProfile: 'https://example.com/a3', kinds: 'VTuber', currentAffiliation: '別の所属' })], windows('a', 'v1', twelve)),
      { measureVersion: MEASURE_VERSION, only: null },
    );
    expect(file.voices).toHaveLength(1);
    expect(file.voices[0]).toMatchObject({ link: 'https://example.com/a2', kinds: ['singer'], group: '今の所属' });
  });

  it('今の所属があれば、それを出す', () => {
    const { file } = buildOperatorVoices(snap([person('a', { currentAffiliation: '今の所属' })], windows('a', 'v1', twelve)), { measureVersion: MEASURE_VERSION, only: null });
    expect(file.voices[0]!.group).toBe('今の所属');
  });

  it('測り方の版が違うデータは使わない', () => {
    expect(() => buildOperatorVoices(snap([person('a')], windows('a', 'v1', twelve), '0.0.1'), { measureVersion: MEASURE_VERSION, only: null })).toThrow(/版/);
    // 窓ごとの版が比べられない時も止める
    const bad = windows('a', 'v1', twelve).map((m) => ({ ...m, measureVersion: '0.0.1' }));
    expect(() => buildOperatorVoices(snap([person('a')], bad), { measureVersion: MEASURE_VERSION, only: null })).toThrow(/版/);
  });

  it('ファイルの測り方の版は、使った窓の中でいちばん古い版（今の版だけなら今の版）', () => {
    const old = MEASURE_COMPATIBLE[0]!;
    const ver = (ms: Snapshot['measurements'], v: string) => ms.map((m) => ({ ...m, measureVersion: v }));
    const s = snap([person('a'), person('b')], [...ver(windows('a', 'v1', twelve), old), ...ver(windows('b', 'v1', twelve), MEASURE_VERSION)], MEASURE_VERSION);
    s.summary = { measureVersions: [old, MEASURE_VERSION] };
    expect(buildOperatorVoices(s, { measureVersion: MEASURE_VERSION, only: null }).file.measureVersion).toBe(old);
    // 出す人が今の版の窓だけなら、今の版
    expect(buildOperatorVoices(s, { measureVersion: MEASURE_VERSION, only: new Set(['b']) }).file.measureVersion).toBe(MEASURE_VERSION);
    // 窓に版が無い時（収集の書き出し）は、データ全体の版のうちいちばん古い物
    expect(buildOperatorVoices(snap([person('a')], windows('a', 'v1', twelve), old), { measureVersion: MEASURE_VERSION, only: null }).file.measureVersion).toBe(old);
  });

  it('氏名が空（記号だけ）の人は入れず、記録に出す', () => {
    const r = buildOperatorVoices(snap([person('a', { name: '' }), person('b', { name: ' ・ ' }), person('c')], ['a', 'b', 'c'].flatMap((id) => windows(id, 'v1', twelve))), { measureVersion: MEASURE_VERSION, only: null });
    expect(r.file.voices.map((v) => v.name)).toEqual(['名前 c']);
    expect(r.notes.join('\n')).toMatch(/a: .*氏名が空/);
    expect(r.notes.join('\n')).toMatch(/b: .*氏名が空/);
  });

  it('サイトで同じ名前として 1 人しか出ない人たち（名前か英語名が同じ。カタカナ・ひらがなの違いも同じ）は、大きく知らせる', () => {
    const r = buildOperatorVoices(
      snap([person('a', { name: 'ルーナ', nameEn: 'Luna' }), person('b', { name: 'LUNA' }), person('c', { name: 'るーな' }), person('d', { name: 'りん' }), person('e', { name: '凛', nameEn: 'Rin' })], ['a', 'b', 'c', 'd', 'e'].flatMap((id) => windows(id, 'v1', twelve))),
      { measureVersion: MEASURE_VERSION, only: null },
    );
    // ファイルには全員が入る（どれを直すかは運営が決める）
    expect(r.file.voices).toHaveLength(5);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/出るのは「ルーナ」だけ.*a「ルーナ \/ Luna」・b「LUNA」・c「るーな」/);
    // サイトでのまとめ方と同じ見方: 出ない人は 2 人
    const m = mergeVoices([fromOperatorVoices(r.file)], MEASURE_VERSION);
    expect(m.voices.map((v) => v.name)).toEqual(['ルーナ', 'りん', '凛']);
    expect(m.dropped.map((d) => [d.name, d.reason])).toEqual([['LUNA', 'same'], ['るーな', 'same']]);
    expect(sameNameGroups([{ name: 'A' }, { name: 'B', nameEn: 'a' }, { name: 'C', nameEn: 'b' }, { name: 'D' }]).map((g) => g.map((x) => x.name))).toEqual([['A', 'B', 'C']]);
  });

  it('名前がつながった 3 人（A・B / a・C / b）では、知らせる「出る人」がサイトと同じ（A と C）', () => {
    const r = buildOperatorVoices(
      snap([person('a', { name: 'A' }), person('b', { name: 'B', nameEn: 'a' }), person('c', { name: 'C', nameEn: 'b' })], ['a', 'b', 'c'].flatMap((id) => windows(id, 'v1', twelve))),
      { measureVersion: MEASURE_VERSION, only: null },
    );
    expect(mergeVoices([fromOperatorVoices(r.file)], MEASURE_VERSION).voices.map((v) => v.name)).toEqual(['A', 'C']);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/出るのは「A」「C」だけ/);
  });

  it('Release に置かない物: 声が 0 人（一覧に人物ID ではなく名前を書いた時など）・形や測り方の版が違う物', () => {
    const r = buildOperatorVoices(snap([person('a')], windows('a', 'v1', twelve)), { measureVersion: MEASURE_VERSION, only: parseIdList('名前 a\n') });
    expect(r.file.voices).toHaveLength(0);
    expect(releaseProblem(r.file, MEASURE_VERSION)).toMatch(/0 人/);
    expect(releaseProblem({ ...r.file, measureVersion: '0.0.1' }, MEASURE_VERSION)).toMatch(/版/);
    expect(releaseProblem({ version: 1, measureVersion: MEASURE_VERSION } as never, MEASURE_VERSION)).toMatch(/形/);
    const ok = buildOperatorVoices(snap([person('a')], windows('a', 'v1', twelve)), { measureVersion: MEASURE_VERSION, only: null });
    expect(releaseProblem(ok.file, MEASURE_VERSION)).toBeNull();
  });

  it('一覧の読み方: # から後と空の行は無視', () => {
    expect([...parseIdList('a\n\n b # memo\n# all\r\nc')]).toEqual(['a', 'b', 'c']);
  });

  it('削除の一覧（人物ID か名前）に当たる人は、--all でも --only でも入れない。名前は書き方が少し違っても、英語名でも当たる。記録には人数だけ', () => {
    const ppl = [person('a'), person('b', { name: 'サクラ ミコ' }), person('c', { nameEn: 'Example Name' }), person('d')];
    const ms = ppl.flatMap((p) => windows(p.personId, 'v1', twelve));
    const removed = parseIdList('a # 人物ID\nさくらみこ\nexample-name\n');
    const all = buildOperatorVoices(snap(ppl, ms), { measureVersion: MEASURE_VERSION, only: null, removed });
    expect(all.file.voices.map((v) => v.name)).toEqual(['名前 d']);
    const log = all.notes.join('\n');
    expect(log).toMatch(/削除の一覧に当たる人: 3 人/);
    for (const name of ['名前 a', 'サクラ ミコ', 'Example Name']) expect(log).not.toContain(name);
    const only = buildOperatorVoices(snap(ppl, ms), { measureVersion: MEASURE_VERSION, only: new Set(['a', 'd']), removed });
    expect(only.file.voices.map((v) => v.name)).toEqual(['名前 d']);
    // 一覧が無い時は、今までと同じ
    expect(buildOperatorVoices(snap(ppl, ms), { measureVersion: MEASURE_VERSION, only: null }).file.voices).toHaveLength(4);
    // upload の確かめ: 一覧に足す前に作ったファイル（人物ID は入っていないので、名前で当てる）
    const isRemoved = removedMatcher(removed);
    expect(buildOperatorVoices(snap(ppl, ms), { measureVersion: MEASURE_VERSION, only: null }).file.voices.filter((v) => isRemoved(v)).map((v) => v.name)).toEqual(['サクラ ミコ', '名前 c']);
    expect(all.file.voices.filter((v) => isRemoved(v))).toHaveLength(0);
  });
});

describe('サイトでのまとめ方', () => {
  const f = Object.fromEntries(FEATURE_KEYS.map((k) => [k, 1])) as never;
  const op = fromOperatorVoices({ version: 1, measureVersion: MEASURE_VERSION, voices: [{ name: 'さくら', link: 'https://example.com/s', features: f }] });
  it('前の元にある声は、後の元では入れない（同じ名前）。版違いと一覧に無い声も入れない', () => {
    const users = {
      voices: [
        { id: 'u-1', name: 'さ くら', links: { profile: 'https://example.com/u1' } },
        { id: 'u-2', name: '別の人', links: { profile: 'https://example.com/u2' } },
        { id: 'u-3', name: '版違い', links: { profile: 'https://example.com/u3' } },
      ],
      profiles: [
        { id: 'u-1', version: MEASURE_VERSION, features: f },
        { id: 'u-2', version: MEASURE_VERSION, features: f },
        { id: 'u-3', version: '0.0.1', features: f },
        { id: 'u-9', version: MEASURE_VERSION, features: f },
      ],
    };
    const m = mergeVoices([op, users], MEASURE_VERSION);
    expect(m.voices.map((v) => v.name)).toEqual(['さくら', '別の人']);
    expect(m.features).toHaveLength(2);
  });
  it('英語名も同じ声の印。前の声の名前か英語名と、後の声の名前か英語名が同じなら入れない', () => {
    const en = fromOperatorVoices({ version: 1, measureVersion: MEASURE_VERSION, voices: [{ name: 'さくら', nameEn: 'Sakura Miko', link: 'https://example.com/s', features: f }] });
    const users = {
      voices: [
        { id: 'u-1', name: 'sakura miko', links: { profile: 'https://example.com/u1' } },
        { id: 'u-2', name: '別の人', nameEn: 'さくら', links: { profile: 'https://example.com/u2' } },
        { id: 'u-3', name: 'Sakura', links: { profile: 'https://example.com/u3' } },
      ],
      profiles: ['u-1', 'u-2', 'u-3'].map((id) => ({ id, version: MEASURE_VERSION, features: f })),
    };
    expect(mergeVoices([en, users], MEASURE_VERSION).voices.map((v) => v.name)).toEqual(['さくら', 'Sakura']);
  });
  it('削除の一覧の名前は、どの元の声にも当てる（名前か英語名が合えば入れない。運営の声を Release から消した後の、登録の同じ名前の声も）', () => {
    const en = fromOperatorVoices({ version: 1, measureVersion: MEASURE_VERSION, voices: [{ name: 'さくらみこ', nameEn: 'Sakura Miko', link: 'https://example.com/s', features: f }, { name: '残る人', link: 'https://example.com/k', features: f }] });
    const users = {
      voices: [
        { id: 'u-1', name: 'サクラミコ', links: { profile: 'https://example.com/u1' } },
        { id: 'u-2', name: 'Sakura Miko', links: { profile: 'https://example.com/u2' } },
        { id: 'u-3', name: '別の人', links: { profile: 'https://example.com/u3' } },
      ],
      profiles: ['u-1', 'u-2', 'u-3'].map((id) => ({ id, version: MEASURE_VERSION, features: f })),
    };
    // 日本語の名前（書き方が少し違ってもよい）だけを書いても、英語名で登録された声も出ない
    const byJa = mergeVoices([en, users], MEASURE_VERSION, { removed: ['ｻｸﾗﾐｺ'] });
    expect(byJa.voices.map((v) => v.name)).toEqual(['残る人', '別の人']);
    expect(byJa.dropped.map((d) => [d.source, d.name, d.reason])).toEqual([[0, 'さくらみこ', 'removed'], [1, 'サクラミコ', 'removed'], [1, 'Sakura Miko', 'removed']]);
    // 英語名だけを書いても同じ
    expect(mergeVoices([en, users], MEASURE_VERSION, { removed: ['sakura miko'] }).voices.map((v) => v.name)).toEqual(['残る人', '別の人']);
    // Release から消した後（運営の声が無い）: 登録の同じ名前の声は、一覧に日本語と英語の両方を書けば出ない
    const gone = fromOperatorVoices({ version: 1, measureVersion: MEASURE_VERSION, voices: [] });
    expect(mergeVoices([gone, users], MEASURE_VERSION).voices.map((v) => v.name)).toEqual(['サクラミコ', 'Sakura Miko', '別の人']);
    expect(mergeVoices([gone, users], MEASURE_VERSION, { removed: ['さくらみこ', 'Sakura Miko'] }).voices.map((v) => v.name)).toEqual(['別の人']);
  });
  it('名前の無い声は入れない。同じ元の中の同じ名前も、入れなかった声として返す', () => {
    const src = {
      voices: [
        { id: 'x-1', name: 'みこ', links: { profile: 'https://example.com/1' } },
        { id: 'x-2', name: ' ・ ', links: { profile: 'https://example.com/2' } },
        { id: 'x-3', name: 'ミコ', links: { profile: 'https://example.com/3' } },
      ],
      profiles: ['x-1', 'x-2', 'x-3'].map((id) => ({ id, version: MEASURE_VERSION, features: f })),
    };
    const m = mergeVoices([src], MEASURE_VERSION);
    expect(m.voices.map((v) => v.name)).toEqual(['みこ']);
    expect(m.dropped.map((d) => [d.name, d.reason])).toEqual([[' ・ ', 'noName'], ['ミコ', 'same']]);
  });
  it('運営が測った声のファイルの版が今と違う時は、黙って 0 人にせず止める', () => {
    expect(() => checkOperatorVoices({ version: 1, measureVersion: '0.0.1', voices: [] }, MEASURE_VERSION)).toThrow(/版/);
    expect(() => checkOperatorVoices({ version: 1, measureVersion: MEASURE_VERSION, voices: [] }, MEASURE_VERSION)).not.toThrow();
    // 3.1.0 は、声が 500 Hz ほどより高い所だけが違う前の版。そのまま比べてよい（MEASURE_COMPATIBLE）
    expect(() => checkOperatorVoices({ version: 1, measureVersion: '3.1.0', voices: [] }, MEASURE_VERSION)).not.toThrow();
  });
});

describe('画面に出す所属の名前', () => {
  it('調べた時のメモ（かっこの中）を除き、所属区分・個人にそろえる', async () => {
    const { affiliation } = await import('../tools/operator-voices-lib.ts');
    expect(affiliation('ホロライブ（現公式タレント一覧/個人profileの本人欄掲載）', 'ホロライブ')).toBe('ホロライブ');
    expect(affiliation('ホロライブ4期生（2026-11-03公式個人プロフィールおよび本人動画表記）', 'ホロライブ')).toBe('ホロライブ');
    expect(affiliation('.LIVE（アップランド公式所属一覧掲載）', '.LIVE（ドットライブ）')).toBe('.LIVE');
    expect(affiliation('すぺしゃりて（本人の公式個人profile掲載。元所属VEEと区別）', '元VEE')).toBe('すぺしゃりて');
    expect(affiliation('個人勢Vtuber（2026-10-04本人公式の自己申告、10月よりとの記載）', '元VEE')).toBe('個人勢');
    expect(affiliation('REJECT', '元VEE')).toBe('REJECT');
    expect(affiliation(null, 'にじさんじ')).toBe('にじさんじ');
    expect(affiliation('', '')).toBe('');
  });

  it('集めた時の分け方・調べた時のメモ・録った時の所属は、所属として出さない', async () => {
    const { affiliation } = await import('../tools/operator-voices-lib.ts');
    for (const k of ['国際VTuber', '台湾VTuber', 'Other VTubers', 'Affiliation unverified', '所属未確認', 'VOTUAS公式名簿', 'インドネシア語・本人公式配信', '南米南部・スペイン語圏'])
      expect(affiliation(null, k)).toBe('');
    for (const k of ['VReverie（旧所属）', 'Project:LIVIUM (recording-time affiliation)', 'DASORiYAL (official listing; recording-time affiliation unverified)'])
      expect(affiliation(null, k)).toBe('');
    expect(affiliation('unverified; storage group is not a current-affiliation claim', 'Other VTubers')).toBe('');
    expect(affiliation('unverified_current_status; recording-time official agency identity preserved', 'Project:LIVIUM (recording-time affiliation)')).toBe('');
    // 現在所属があれば、それを出す
    expect(affiliation('すぺしゃりて', '国際VTuber')).toBe('すぺしゃりて');
    // 所属の名前の中の言葉（&BLOOM VTuber Project）は、そのまま。前の所属（元〇〇・旧〇〇）は出さない（今の所属は current に書く）
    expect(affiliation(null, '&BLOOM VTuber Project')).toBe('&BLOOM VTuber Project');
    for (const k of ['元VEE', '旧PRISM Project', '元Pixela Project']) expect(affiliation(null, k)).toBe('');
    expect(affiliation(null, 'Independent')).toBe('個人勢');
    // 集めた時の調査の名前と組（2026-11-28 の 1772 人で 372 人に入っていた）・言葉の分け方の付いた個人勢・離れた所属
    for (const k of ['VTuber 10k調査', 'VTuber 1万人以上', 'VTuber 10K DJ', 'VTuber 10K CS']) expect(affiliation(null, k)).toBe('');
    expect(affiliation(null, '日本語個人勢')).toBe('個人勢');
    expect(affiliation(null, 'HOLOSTARS English 卒業生')).toBe('');
    expect(affiliation(null, 'VTuber Project 10K')).toBe('VTuber Project 10K');
  });

  it('所属区分ID ごとに、いちばん多い書き方にそろえる', () => {
    const twelve = Array(12).fill(200);
    const ppl = [
      person('a', { groupId: 'nijisanji', groupName: 'にじさんじ' }),
      person('b', { groupId: 'nijisanji', groupName: 'にじさんじ' }),
      person('c', { groupId: 'nijisanji', groupName: 'NIJISANJI' }),
      person('d', { groupId: 'independent', groupName: 'Independent / Ephemira' }),
      person('e', { groupId: 'independent', groupName: '個人勢' }),
      person('f', { groupId: 'intl', groupName: '国際VTuber' }),
      person('g', { groupId: 'independent', groupName: 'Independent (recording-time sources)' }),
    ];
    const r = buildOperatorVoices(
      { summary: { measureVersions: [MEASURE_VERSION] }, peoples: ppl, measurements: ppl.flatMap((p) => windows(p.personId, 'v1', twelve)) },
      { measureVersion: MEASURE_VERSION, only: null },
    );
    expect(r.file.voices.map((v) => v.group ?? '')).toEqual(['にじさんじ', 'にじさんじ', 'にじさんじ', '個人勢', '個人勢', '', '']);
    expect(r.notes.join('\n')).toMatch(/所属として出さない所属区分.*「国際VTuber」1 人/);
  });

  it('所属区分ID が調査の物（vtuber-10k…）は、所属区分の書き方が何でも所属にしない（現在所属があれば、それを出す）', () => {
    const twelve = Array(12).fill(200);
    const ppl = [
      person('a', { groupId: 'vtuber-10k', groupName: 'VTuber 1万人以上' }),
      person('b', { groupId: 'vtuber-10k', groupName: 'VTuber 1万人以上' }),
      person('c', { groupId: 'vtuber-10k', groupName: 'VTuber 10k調査' }),
      person('d', { groupId: 'vtuber-10k-dj', groupName: '書き方を変えた組の名前' }),
      person('e', { groupId: 'vtuber-10k', groupName: 'VTuber 1万人以上', currentAffiliation: 'ぶいすぽっ！' }),
      person('f', { groupId: 'vtuber-project-10k', groupName: 'VTuber Project 10K' }),
    ];
    const r = buildOperatorVoices(
      { summary: { measureVersions: [MEASURE_VERSION] }, peoples: ppl, measurements: ppl.flatMap((p) => windows(p.personId, 'v1', twelve)) },
      { measureVersion: MEASURE_VERSION, only: null },
    );
    expect(r.file.voices.map((v) => v.group ?? '')).toEqual(['', '', '', '', 'ぶいすぽっ！', 'VTuber Project 10K']);
    expect(r.notes.join('\n')).toMatch(/所属として出さない所属区分.*「VTuber 1万人以上」2 人/);
  });

  it('現在所属が、そろえる前の所属区分の書き方で始まる時も、そろえた名前にする（現在所属が空の人と同じ）', () => {
    const twelve = Array(12).fill(200);
    const ppl = [
      ...['a', 'b', 'c', 'd'].map((id) => person(id, { groupId: 'nijisanji', groupName: 'にじさんじ' })),
      person('e', { groupId: 'nijisanji', groupName: 'NIJISANJI' }),
      person('f', { groupId: 'nijisanji', groupName: 'NIJISANJI', currentAffiliation: 'NIJISANJI' }),
      person('g', { groupId: 'nijisanji', groupName: 'NIJISANJI', currentAffiliation: 'NIJISANJI（公式プロフィール掲載）' }),
    ];
    const r = buildOperatorVoices(
      { summary: { measureVersions: [MEASURE_VERSION] }, peoples: ppl, measurements: ppl.flatMap((p) => windows(p.personId, 'v1', twelve)) },
      { measureVersion: MEASURE_VERSION, only: null },
    );
    expect(r.file.voices.map((v) => v.group ?? '')).toEqual(Array(7).fill('にじさんじ'));
  });

  it('運営が調べた今の所属（current）は、シートの所属より先に使う。「なし」は所属なし。英語名はその一覧の物だけ', async () => {
    const { parseCurrentList } = await import('../tools/operator-voices-lib.ts');
    const current = parseCurrentList('# 今の所属\na\t個人勢\nb\tなし\nc\tすぺしゃりて\tSpecialite  # メモ\n\n');
    expect([...current]).toEqual([['a', { group: '個人勢' }], ['b', { group: '' }], ['c', { group: 'すぺしゃりて', groupEn: 'Specialite' }]]);
    expect(() => parseCurrentList('a\t個人勢\na\tなし')).toThrow(/2 回/);
    expect(() => parseCurrentList('a 個人勢')).toThrow(/形ではありません/);
    const ppl = [
      person('a', { groupName: '元VEE', groupEn: 'VEE' }),
      person('b', { groupName: 'ホロライブ', currentAffiliation: '元ホロライブ（公式表記：卒業生）', groupEn: 'hololive' }),
      person('c', { groupName: '元VEE' }),
      person('d', { groupName: '元VEE' }),
    ];
    const r = buildOperatorVoices(snap(ppl, ppl.flatMap((p) => windows(p.personId, 'v1', Array(12).fill(200)))), { measureVersion: MEASURE_VERSION, only: null, current: new Map([...current, ['x', { group: '個人勢' }]]) });
    expect(r.file.voices.map((v) => [v.group ?? '', v.groupEn ?? ''])).toEqual([['個人勢', ''], ['', ''], ['すぺしゃりて', 'Specialite'], ['', '']]);
    expect(r.notes.join('\n')).toMatch(/a: .*今の所属の一覧から: 所属「個人勢」/);
    expect(r.notes.join('\n')).toMatch(/x: 今の所属の一覧にあるが、データに無い人物ID です/);
  });

  it('現在所属が「…を卒業済み」のように所属を離れたと書いている時は、前の所属（所属区分）を出さない', async () => {
    const { affiliation } = await import('../tools/operator-voices-lib.ts');
    expect(affiliation('預見娛樂を卒業済み', '預見娛樂')).toBe('');
    expect(affiliation('Graduated from Example Live', 'Example Live')).toBe('');
    expect(affiliation('ホロライブ / 秘密結社holoX / 配信活動終了（Affiliate）', 'ホロライブ')).toBe('');
    // 「元…」と書いた現在所属も、前の所属なので出さない（メモの中の「卒業生」は見ない）
    expect(affiliation('元ホロライブ2期生（公式表記：卒業生）', 'ホロライブ')).toBe('');
    expect(affiliation('Independent (graduated from Example Live)', 'Example Live')).toBe('個人勢');
    // 手元の記録に、所属を出さないわけを出す
    const r = buildOperatorVoices(snap([person('a', { groupName: '預見娛樂', currentAffiliation: '預見娛樂を卒業済み' })], windows('a', 'v1', Array(12).fill(200))), { measureVersion: MEASURE_VERSION, only: null });
    expect(r.file.voices[0]!.group).toBeUndefined();
    expect(r.notes.join('\n')).toMatch(/a: .*所属を出しません（現在所属「預見娛樂を卒業済み」）/);
  });
});

