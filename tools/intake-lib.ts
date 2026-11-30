// 声の登録の取り込みの計算（ファイルの読み書き・通信なし。test/submit.test.ts で試す）。
// フォームの回答の 1 行 = [タイムスタンプ, 送る内容, 判定, 理由]。判定は dots が書く（壁 ②。OK の行だけ使う）。
// 壁 ① をもう一度（ページの確認は回り込めるため）、禁止の言葉・削除済みの名前・1 日の上限・同じ数字の重なりを除き、
// 名前ごとに壁 ③（3 件以上そろったら中央値）で声にする。ID は名前（nameKey）から決まる（記録を持たずに、毎日同じ ID）。
// 出す名前の書き方・所属・大枠・リンクは、壁 ③ でそろった登録だけから決める（外れた登録のいたずらで変わらないように）。
// 決める時は、同じ音の写し（数字を少し変えた物）を 1 件と数える（1 つの音から何件も送って、多数決を取れないように）。
// 所属は、書かなかった登録も 1 票と数える（groupVote。1 件だけが書いた所属は出さない）。
// 声の測り方の版は、そろった登録の中でいちばん古い版（今の版と、比べてよい前の版 MEASURE_COMPATIBLE が混ざることがある）。
import { CODE_PREFIX, checkSubmission, decodeSubmission, featuresOf, looseKey, nameKey, removalKeys, type Submission } from '../src/submit/code.ts';
import { consensus, consensusMembers, withoutCopies } from '../src/submit/consensus.ts';

/** 壁 ③ で使われる登録（src/submit/consensus.ts と同じ物を使う。写しを持たない） */
export { consensusMembers };
import { type Features } from '../src/voice/features.ts';
import { type MatchModel } from '../src/match/match.ts';
import { MEASURE_VERSION } from '../src/voice/measure.ts';
import { oldestVersion } from './versions.ts';

export const INTAKE = {
  /** 1 日に受け付ける件数（壁 ② の後で数える。あふれた分は使わない） */
  perDay: 200,
  /** 1 つの名前について 1 日に受け付ける件数 */
  perNamePerDay: 3,
} as const;

export interface Row {
  at: string;
  code: string;
  verdict: string;
  reason: string;
}

export interface Accepted {
  at: string;
  key: string;
  name: string;
  group?: string;
  /** 大枠の印（src/data/kinds.ts） */
  kinds: number;
  link: string;
  quality: Submission['q'];
  /** 測り方の版 */
  version: string;
  features: Features;
}

export interface UserVoice {
  id: string;
  key: string;
  name: string;
  group?: string;
  /** 大枠の印: そろった登録の半分以上が選んだ物（無ければ、いちばん多く選ばれた物。majorityKinds） */
  kinds: number;
  link: string;
  used: number;
  /** 測り方の版（そろった登録の中でいちばん古い版） */
  version: string;
  features: Features;
}

/** unknownDay: タイムスタンプの日付を読めなかった行（1 日の上限は、まとめて 1 日分として数える） */
export type CountKey = 'rows' | 'pending' | 'judgedNg' | 'unreadable' | 'wall1' | 'ngWord' | 'blocked' | 'unknownDay' | 'overDay' | 'overName' | 'duplicate' | 'accepted';

/**
 * 回答の表の 1 行目（見出し）を確かめる（A がタイムスタンプ、B が送る内容）。違えば、その説明の文。よければ null。
 * 別のタブや、列のずれた範囲を読むと、送る内容の無い表として黙って 0 件になるため（docs/registration.md の 1・2）
 */
export function responseHeaderProblem(table: readonly (readonly string[])[]): string | null {
  const [a, b] = (table[0] ?? []).map((v) => v.normalize('NFKC').trim().toLowerCase());
  if (/^(タイムスタンプ|timestamp)/.test(a ?? '') && /(送る内容|code)/.test(b ?? '')) return null;
  return '回答の表の 1 行目が、A 列「タイムスタンプ」・B 列「送る内容」になっていません（読んだタブか列が違います。SHEET_RANGE を確かめてください）';
}

/** 表（シートや CSV）から行を取り出す。送る内容が無い行（見出しなど）は飛ばす */
export function rowsFromTable(table: readonly (readonly string[])[]): Row[] {
  return table.filter((r) => (r[1] ?? '').includes(CODE_PREFIX)).map((r) => ({ at: (r[0] ?? '').trim(), code: r[1] ?? '', verdict: r[2] ?? '', reason: r[3] ?? '' }));
}

/**
 * タイムスタンプの日付（"2026/11/01 12:34:56" → "2026-11-01"）。読めなければ "unknown"。
 * 読める形（Google スプレッドシートの地域の設定で変わる）: 年が先（2026/11/1・2026-11-01・2026.11.1・2026年11月1日）、
 * 年が後（11/1/2026。月/日/年。前の数が 13 以上の時だけ日/月/年）。
 */
export function dayOf(at: string): string {
  const s = at.trim();
  let ymd: [number, number, number];
  let m = /^(\d{4})\s*[/.年-]\s*(\d{1,2})\s*[/.月-]\s*(\d{1,2})(?!\d)/.exec(s);
  if (m) ymd = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)/.exec(s))) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    ymd = a > 12 ? [Number(m[3]), b, a] : [Number(m[3]), a, b];
  } else return 'unknown';
  const [y, mo, d] = ymd;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return 'unknown';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** いちばん多い物（同じ数なら先に出た物） */
function mostCommon(values: readonly string[]): string | undefined {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  let best: string | undefined,
    bestN = 0;
  for (const v of values) if (n.get(v)! > bestN) [best, bestN] = [v, n.get(v)!];
  return best;
}

/**
 * 所属: 空（書かなかった登録）も 1 票と数えた多数決。空がいちばん多いか、空と同じ数で並んだら、所属なし
 * （そろった登録の 1 件だけが書いた所属が、そのまま出ないように）
 */
export function groupVote(groups: readonly string[]): string | undefined {
  const best = mostCommon(groups);
  if (!best) return undefined;
  const count = (g: string) => groups.filter((x) => x === g).length;
  return count(best) > count('') ? best : undefined;
}

/** 名前（nameKey）から決まる声の ID（u- と 11 文字。53 ビットのハッシュ cyrb53）。運営の声の ID（v-）とは重ならない */
export function userIdOf(key: string): string {
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57;
  for (let i = 0; i < key.length; i++) {
    const ch = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return `u-${n.toString(36).padStart(11, '0')}`;
}

/**
 * 削除の一覧に当たるか（登録の取り込みだけで使う）。名前の形（removalKeys）のどれかが一覧の名前の形と同じ時のほか、
 * 一覧の名前全体のゆるい形（looseKey）が 4 文字以上なら、登録の名前のゆるい形に含まれていても当てる（「けしたひと Ch.」「けしたひとー」「けしたひと♪」）。
 * 含むで見るのは名前全体だけ（「/」「@」で分けた部分や、飾りを外した形は、同じ時だけ）。英字・数字だけの名前は、語の切れ目でだけ当てる
 * （「Keshita Hito」は「Keshita Hito Ch.」に当て、「Leina」は「Aleinad」に当てない）。同じ名前の見分けと ID は nameKey のまま。
 */
export function removalMatcher(names: readonly string[]): (name: string) => boolean {
  const keys = new Set(names.flatMap(removalKeys));
  const long = [...new Set(names.map(looseKey))].filter((k) => [...k].length >= 4);
  const isAscii = (k: string) => /^[a-z0-9]+$/.test(k);
  const words = new Set(long.filter(isAscii));
  const inside = long.filter((k) => !isAscii(k));
  return (name) => {
    if (removalKeys(name).some((k) => keys.has(k))) return true;
    const loose = looseKey(name);
    if (inside.some((k) => loose.includes(k))) return true;
    if (!words.size) return false;
    // 英字・数字の語の続き（「Keshita Hito Ch.」→ keshita・keshitahito・keshitahitoch・hito・hitoch・ch）が、一覧の英字の名前と同じか
    const w = name.normalize('NFKC').toLowerCase().match(/[a-z0-9]+/g) ?? [];
    for (let i = 0; i < w.length; i++) {
      let s = '';
      for (let j = i; j < w.length; j++) if (words.has((s += w[j]!))) return true;
    }
    return false;
  };
}

export function intake(rows: readonly Row[], o: { model: MatchModel; ngWords: readonly string[]; blocked: readonly string[] }): { accepted: Accepted[]; voices: UserVoice[]; counts: Record<CountKey, number> } {
  const counts = Object.fromEntries((['rows', 'pending', 'judgedNg', 'unreadable', 'wall1', 'ngWord', 'blocked', 'unknownDay', 'overDay', 'overName', 'duplicate', 'accepted'] as CountKey[]).map((k) => [k, 0])) as Record<CountKey, number>;
  const isRemoved = removalMatcher(o.blocked);
  const ng = o.ngWords.map(nameKey).filter(Boolean);
  // 禁止の言葉は、記号をはさんだ書き方（「ば☆か」）でも当てる
  const ngLoose = o.ngWords.map(looseKey).filter(Boolean);
  const perDay = new Map<string, number>();
  const perName = new Map<string, number>();
  const seen = new Set<string>();
  const accepted: Accepted[] = [];
  for (const row of rows) {
    counts.rows++;
    const verdict = row.verdict.trim().toUpperCase();
    if (!verdict) {
      counts.pending++;
      continue;
    }
    if (verdict !== 'OK') {
      counts.judgedNg++;
      continue;
    }
    const s = decodeSubmission(row.code);
    if (!s) {
      counts.unreadable++;
      continue;
    }
    if (checkSubmission(s).length) {
      counts.wall1++;
      continue;
    }
    const key = nameKey(s.n);
    if (isRemoved(s.n)) {
      counts.blocked++;
      continue;
    }
    const text = nameKey(`${s.n} ${s.g ?? ''}`);
    const loose = looseKey(`${s.n} ${s.g ?? ''}`);
    if (ng.some((w) => text.includes(w)) || ngLoose.some((w) => loose.includes(w))) {
      counts.ngWord++;
      continue;
    }
    const day = dayOf(row.at);
    if (day === 'unknown') counts.unknownDay++;
    if ((perDay.get(day) ?? 0) >= INTAKE.perDay) {
      counts.overDay++;
      continue;
    }
    const nk = `${day} ${key}`;
    if ((perName.get(nk) ?? 0) >= INTAKE.perNamePerDay) {
      counts.overName++;
      continue;
    }
    const same = `${key} ${JSON.stringify(s.f)}`;
    if (seen.has(same)) {
      counts.duplicate++;
      continue;
    }
    seen.add(same);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    perName.set(nk, (perName.get(nk) ?? 0) + 1);
    counts.accepted++;
    // リンクは、そろえた形（new URL の href。壁 ① で https:// で始まる住所だけにした）で入れる
    accepted.push({ at: row.at, key, name: s.n.trim(), ...(s.g?.trim() ? { group: s.g.trim() } : {}), kinds: s.k ?? 0, link: new URL(s.l.trim()).href, quality: s.q, version: s.m, features: featuresOf(s) });
  }

  // 壁 ③: 名前ごとに、その名前が初めて来た順で
  const keys = [...new Set(accepted.map((a) => a.key))];
  const used = new Set<string>();
  const voices: UserVoice[] = [];
  for (const key of keys) {
    const items = accepted.filter((a) => a.key === key);
    const c = consensus(o.model, items);
    if (!c) continue;
    // 名前の書き方・所属・大枠・リンクは、そろった登録だけで決める
    const members = consensusMembers(o.model, items);
    if (members.length !== c.used) throw new Error('壁 ③ で使った登録の数が合いません（tools/intake-lib.ts の consensusMembers を src/submit/consensus.ts に合わせてください）');
    // 2 つの名前が同じ ID になることは、まず無い。もし起きたら、後の方に印を付ける
    let id = userIdOf(key);
    for (let n = 2; used.has(id); n++) id = `${userIdOf(key)}-${n}`;
    used.add(id);
    // 名前の書き方などの多数決は、写しを 1 件として（consensus が中央値に使う登録と同じ。仮のモデルでは、まったく同じ数字だけを 1 件に）
    const voters = o.model.likeness ? withoutCopies(o.model, members) : members;
    const group = groupVote(voters.map((a) => a.group ?? ''));
    voices.push({ id, key, name: mostCommon(voters.map((a) => a.name))!, ...(group ? { group } : {}), kinds: majorityKinds(voters.map((a) => a.kinds)), link: mostCommon(voters.map((a) => a.link))!, used: c.used, version: oldestVersion(members.map((a) => a.version), MEASURE_VERSION), features: c.features });
  }
  voices.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { accepted, voices, counts };
}

/**
 * 大枠: 半分以上の登録が選んだ印だけ（1 件だけのいたずらで、ほかの大枠に出ないように）。
 * 半分に届いた印が無い時（3 件が VTuber・配信者・歌手と別々に選んだ時など）は、いちばん多く選ばれた印（同じ数なら、その全部）。
 * 大枠の無い声にすると、大枠の絞り込みで一度も出ないため
 */
export function majorityKinds(masks: readonly number[]): number {
  const count = Array.from({ length: 16 }, (_, bit) => masks.filter((m) => (m & (1 << bit)) !== 0).length);
  let out = 0;
  for (let bit = 0; bit < 16; bit++) if (count[bit]! * 2 >= masks.length && masks.length > 0) out |= 1 << bit;
  if (out) return out;
  const most = Math.max(...count);
  if (most > 0) for (let bit = 0; bit < 16; bit++) if (count[bit] === most) out |= 1 << bit;
  return out;
}
