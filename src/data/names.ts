// 画面に出す声の名前と所属。英語のページでは、英語名があればそれを出し、無ければ日本語のまま。
// 同じ声を見分ける鍵には、いつも日本語の name を使う。
import { lang, type Lang } from '../i18n.ts';

/** 個人で活動している人の所属。シートの言葉ではなく、tools/operator-voices-lib.ts の affiliation がそろえて作る決まった言葉なので、英語はサイトの側で決める */
export const INDEPENDENT = { ja: '個人勢', en: 'Independent' } as const;

export const nameOf = (v: { name: string; nameEn?: string | undefined }, l: Lang = lang): string => (l === 'en' && v.nameEn) || v.name;

/** 所属の英語の名前（シートの「所属の英語名」。無くても、個人勢は Independent）。無ければ undefined */
export const groupEnOf = (v: { group?: string | undefined; groupEn?: string | undefined }): string | undefined => v.groupEn || (v.group === INDEPENDENT.ja ? INDEPENDENT.en : undefined);

export const groupOf = (v: { group?: string | undefined; groupEn?: string | undefined }, l: Lang = lang): string | undefined => (l === 'en' && groupEnOf(v)) || v.group;
