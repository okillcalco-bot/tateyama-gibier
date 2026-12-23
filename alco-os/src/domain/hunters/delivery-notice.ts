import { matchMenuKeyword } from "./hunter-keywords";

/**
 * 搬入連絡を、ボタンを3回押すだけで終わらせる（2026-12-23 沖「使い方がわかりづらい。
 * 2頭捕れてるときとかの対応も考えて」）。
 *
 *   「搬入連絡」→ 何頭ですか → 獣の種類は → いつごろ着きますか → 受け付けました
 *
 * 会話の状態はDBに持たない。ボタンを押すと、それまでの答えを足した文
 * （例「搬入連絡 2頭 イノシシ」）が送られるので、その1通を読めば続きが分かる。
 * 途中でやめても壊れず、職員は最後の1通で内容が分かる。
 * 手で「イノシシ2頭捕れました」と打っても同じ流れに入る。
 */

export interface DeliveryNotice {
  /** 頭数。分からなければ null */
  count: number | null;
  /** 「4頭以上」のように下限だけ分かっているとき true */
  countIsMinimum: boolean;
  /** 獣の種類。2種類以上は「イノシシ1頭・シカ1頭」のようにまとめる */
  species: string | null;
  /** 着くころ、または引取の希望 */
  eta: string | null;
}

export interface Choice {
  label: string;
  text: string;
}

export const PICKUP_LABEL = "引取をたのみたい";
export const MIXED_LABEL = "種類がちがう";

const SPECIES: { value: string; words: string[] }[] = [
  { value: "イノシシ", words: ["イノシシ", "いのしし", "猪", "シシ"] },
  { value: "シカ", words: ["ニホンジカ", "シカ", "しか", "鹿"] },
  { value: "キョン", words: ["キョン", "きょん"] },
  { value: "アライグマ", words: ["アライグマ", "あらいぐま"] },
  { value: "ハクビシン", words: ["ハクビシン", "はくびしん"] },
  { value: "タヌキ", words: ["タヌキ", "たぬき", "狸"] },
];

const KANJI_NUMBERS: Record<string, string> = { 一: "1", 二: "2", 三: "3", 四: "4", 五: "5", 六: "6" };

/** 全角数字と「二頭」を半角数字にそろえる */
function normalizeNumbers(text: string): string {
  return text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/([一二三四五六])(?=\s*[頭匹])/g, (c) => KANJI_NUMBERS[c])
    .replace(/([頭匹])しか/g, "$1"); // 「1頭しか」をシカと読まない
}

function findSpecies(text: string): string[] {
  return SPECIES.filter(({ words }) => words.some((word) => text.includes(word))).map((s) => s.value);
}

/** 「イノシシ1頭 シカ1頭」「イノシシ1 シカ1」のような書き方を読む */
function readSpeciesCounts(text: string): { species: string; count: number }[] {
  const found: { species: string; count: number }[] = [];
  for (const { value, words } of SPECIES) {
    for (const word of words) {
      const match = text.match(new RegExp(`${word}\\s*(?:が|を|は)?\\s*(\\d{1,2})(?!\\d|\\s*(?:時|分|kg|キロ))`));
      if (match) {
        found.push({ species: value, count: Number(match[1]) });
        break;
      }
    }
  }
  return found.filter((f) => f.count > 0);
}

function readEta(text: string): string | null {
  if (/引取|引き取り|取りに来/.test(text)) return PICKUP_LABEL;
  const clock = text.match(/(明日|あした)?の?(午前|午後|朝|夕方)?\s*(\d{1,2})時(?!間)(半|\d{1,2}分)?/);
  if (clock) {
    return `${clock[1] ? "明日" : ""}${clock[2] ?? ""}${clock[3]}時${clock[4] ?? ""}ごろ`;
  }
  if (/明日|あした/.test(text)) return "明日";
  if (/[2-9]時間/.test(text)) return "2時間より後";
  if (/1時間|一時間/.test(text)) return "1時間くらい";
  const minutes = text.match(/(\d{1,2})分/);
  if (minutes) return `${minutes[1]}分くらい`;
  if (/今から|いまから|これから/.test(text)) return "いまから";
  if (/午後|昼から/.test(text)) return "午後";
  if (/夕方/.test(text)) return "夕方";
  return null;
}

export function parseDeliveryNotice(rawText: string): DeliveryNotice {
  const text = normalizeNumbers(rawText);
  const pairs = readSpeciesCounts(text);

  let count: number | null = null;
  let countIsMinimum = false;
  if (pairs.length >= 2) {
    count = pairs.reduce((sum, pair) => sum + pair.count, 0);
  } else {
    const match = text.match(/(\d{1,2})\s*[頭匹]\s*(以上)?/);
    if (match && Number(match[1]) > 0) {
      count = Number(match[1]);
      countIsMinimum = Boolean(match[2]);
    } else if (pairs.length === 1) {
      count = pairs[0].count;
    }
  }

  let species: string | null = null;
  if (pairs.length >= 2) {
    species = pairs.map((pair) => `${pair.species}${pair.count}頭`).join("・");
  } else if (text.includes(MIXED_LABEL)) {
    species = MIXED_LABEL;
  } else {
    const names = findSpecies(text);
    if (names.length > 0) species = names.join("・");
    else if (text.includes("ほかの動物")) species = "ほかの動物";
  }

  return { count, countIsMinimum, species, eta: readEta(text) };
}

/**
 * ボタンを使わずに「イノシシ2頭捕れました」「2頭」と送ってきた文か。
 * 長い文は読み違えやすいので対象にしない（職員が読む）。
 */
export function looksLikeCatch(rawText: string): boolean {
  const text = normalizeNumbers(rawText.trim());
  if (!text || text.length > 40 || matchMenuKeyword(rawText)) return false;
  // 質問や「捕れなかった」は職員が読む
  if (/ですか|でしょうか|[?？]|ない|なかった|ません|逃げ/.test(text)) return false;
  if (!/\d{1,2}\s*[頭匹]/.test(text)) return false;
  const rest = text
    .replace(/\d{1,2}\s*[頭匹](以上)?/g, "")
    .replace(new RegExp(SPECIES.flatMap((s) => s.words).join("|"), "g"), "")
    .replace(/[\s　、。・,.!！がをはとで]|です|ます/g, "");
  return rest === "" || /[捕獲とト採]れ|掛か|かかっ|入って|入りました|仕留|持って(い|行)/.test(text);
}

export function describeCount(notice: DeliveryNotice): string {
  if (notice.count === null) return "";
  return `${notice.count}頭${notice.countIsMinimum ? "以上" : ""}`;
}

/** 職員が一目で読める1行（例: イノシシ 2頭・30分くらい） */
export function describeDelivery(notice: DeliveryNotice): string {
  const animals = /\d頭/.test(notice.species ?? "")
    ? notice.species!
    : [notice.species === MIXED_LABEL ? "種類はいろいろ" : notice.species, describeCount(notice)]
        .filter(Boolean)
        .join(" ");
  return [animals, notice.eta].filter(Boolean).join("・");
}

/** 次に聞くこと。全部そろったら null */
export type DeliveryQuestion = "count" | "species" | "eta" | null;

export function nextDeliveryQuestion(notice: DeliveryNotice): DeliveryQuestion {
  if (notice.count === null) return "count";
  if (!notice.species) return "species";
  if (!notice.eta) return "eta";
  return null;
}

/** 質問に付けるボタン。押すと、それまでの答えを足した文が送られる */
export function deliveryChoices(notice: DeliveryNotice, question: DeliveryQuestion): Choice[] {
  const speciesText = notice.species ?? "";
  const answered = [
    "搬入連絡",
    // 「イノシシ1頭・シカ1頭」は種類の側に頭数が入っている
    /\d頭/.test(speciesText) ? "" : describeCount(notice),
    speciesText,
    notice.eta ?? "",
  ].filter(Boolean);
  const choice = (label: string): Choice => ({ label, text: [...answered, label].join(" ") });

  switch (question) {
    case "count":
      return ["1頭", "2頭", "3頭", "4頭以上"].map(choice);
    case "species":
      return [
        "イノシシ",
        "シカ",
        "キョン",
        ...((notice.count ?? 1) >= 2 ? [MIXED_LABEL] : []),
        "ほかの動物",
      ].map(choice);
    case "eta":
      return ["30分くらい", "1時間くらい", "2時間より後", PICKUP_LABEL].map(choice);
    default:
      return [];
  }
}
