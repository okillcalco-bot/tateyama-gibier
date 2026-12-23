import { matchMenuKeyword } from "./hunter-keywords";

/**
 * 搬入連絡と引取依頼を、メニューのあとボタン1回で終わらせる
 * （2026-12-23 沖「やり取りが多いね。初めから搬入なのか引き取りなのかを判断できるように」）。
 *
 *   「搬入連絡」→ 何が何頭（イノシシ1頭 など） → 受け付けました（着く時間は任意）
 *   「引取依頼」→ いつもの地区と獣（出野尾 イノシシ1頭 など） → 受け付けました
 *
 * ボタンにないときだけ、頭数・種類・場所を1つずつ聞く。
 * 会話の状態はDBに持たない。ボタンを押すと、それまでの答えを足した文
 * （例「引取依頼 場所：大井 イノシシ1頭」）が送られるので、その1通を読めば続きが分かる。
 * 手で「イノシシ2頭捕れました」と打っても同じ流れに入る。
 */

export interface DeliveryNotice {
  /** 持ってくるのか、取りに行くのか。文から分からなければ null（最初に聞く） */
  way: "bring" | "pickup" | null;
  /** 頭数。分からなければ null */
  count: number | null;
  /** 「4頭以上」のように下限だけ分かっているとき true */
  countIsMinimum: boolean;
  /** 獣の種類。2種類以上は「イノシシ1頭・シカ1頭」のようにまとめる */
  species: string | null;
  /** 着くころ（搬入のときだけ・任意） */
  eta: string | null;
  /** 引取に行く場所（地区名）。引取のときだけ */
  place: string | null;
}

export interface Choice {
  label: string;
  text: string;
}

/** その人によくある、地区と獣の組 */
export interface UsualCatch {
  place: string;
  species: string;
}

/** 引取のボタンに使う、その人の過去の捕獲。無ければ空 */
export interface UsualCatches {
  places: readonly string[];
  pairs: readonly UsualCatch[];
}

export const NO_USUAL: UsualCatches = { places: [], pairs: [] };

export const BRING_TEXT = "搬入連絡";
export const PICKUP_TEXT = "引取依頼";
export const MIXED_LABEL = "種類がちがう";
export const OTHER_PLACE_LABEL = "ほかの場所";
export const SEVERAL_PLACES_LABEL = "2か所以上";
/** 「何が何頭」のボタンにないとき。頭数から1つずつ聞く */
const STEP_BY_STEP = "そのほか";
/** 「いつもの地区と獣」のボタンにないとき。「何が何頭」から聞く */
const OTHER_COMBINATION = "ほかの組み合わせ";
const ETA_LABELS = ["30分くらい", "1時間くらい", "2時間より後"];
/** 「場所：大井」。ボタンが付ける印 */
const PLACE_MARK = /場所[:：]\s*([^\s　]+)/;

/** 1回の連絡の97%が入る（2026-12-23 実測・3,130回）。多い順 */
const USUAL_ANIMALS = ["イノシシ1頭", "イノシシ2頭", "キョン1頭", "アライグマ1頭", "ハクビシン1頭", "シカ1頭"];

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
    .replace(/㎏|ｋｇ|KG|Kg/g, "kg") // 「イノシシ42㎏」を42頭と読まない
    .replace(/([一二三四五六])(?=\s*[頭匹])/g, (c) => KANJI_NUMBERS[c])
    .replace(/([頭匹])しか/g, "$1"); // 「1頭しか」をシカと読まない
}

export function findSpecies(text: string): string[] {
  return SPECIES.filter(({ words }) => words.some((word) => text.includes(word))).map((s) => s.value);
}

/** 「イノシシ1頭 シカ1頭」「イノシシ1 シカ1」「イノシシ オス 1」のような書き方を読む */
function readSpeciesCounts(text: string): { species: string; count: number }[] {
  const found: { species: string; count: number }[] = [];
  for (const { value, words } of SPECIES) {
    for (const word of words) {
      const match = text.match(new RegExp(`${word}\\s*(?:の?(?:オス|メス|♂|♀|雄|雌))?\\s*(?:が|を|は)?\\s*(\\d{1,2})(?!\\d|\\s*(?:時|分|kg|キロ))`));
      if (match) {
        found.push({ species: value, count: Number(match[1]) });
        break;
      }
    }
  }
  return found.filter((f) => f.count > 0);
}

const BRINGING = /(持って|連れて|つれて)(い|行)[きく]/;
const ASKS_PICKUP = /引き?取り?.{0,4}(お願い|おねがい|頼|たの)/;

function readEta(text: string): string | null {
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
  if (BRINGING.test(text)) return "いまから"; // 「1頭持って行きます」
  return null;
}

/**
 * @param knownPlaces その人がよく捕れる地区。「大井で引取お願いします」の「大井」を読むのに使う
 */
export function parseDeliveryNotice(
  rawText: string,
  knownPlaces: readonly string[] = [],
): DeliveryNotice {
  const marked = rawText.match(PLACE_MARK);
  // 地区の名前を、頭数や獣の種類と読み違えないよう先に外す
  const text = normalizeNumbers(marked ? rawText.replace(marked[0], " ") : rawText);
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

  const pickup = /引取|引き取り|取りに来/.test(text);
  const eta = pickup ? null : readEta(text);
  const way = pickup ? "pickup" : eta || /搬入|持ち込/.test(text) ? "bring" : null;
  let place = marked?.[1] ?? null;
  if (!place && pickup) {
    // 「和田町黒岩」を「黒岩」と読まないよう、長い名前から探す
    const byLength = [...knownPlaces].sort((a, b) => b.length - a.length);
    place = byLength.find((name) => rawText.includes(name)) ?? null;
  }
  return { way, count, countIsMinimum, species, eta, place };
}

/**
 * もう受け付けた連絡に、場所か着く時間を足しただけの1通か。
 * 職員グループへ2度知らせないために見る（グループへの送信は人数分の通数がかかる）。
 */
export function isFollowUp(rawText: string): boolean {
  return (
    /頭(以上)?\s+場所[:：]\S+$/.test(rawText) ||
    (rawText.startsWith(BRING_TEXT) && /頭/.test(rawText) && ETA_LABELS.some((label) => rawText.endsWith(` ${label}`)))
  );
}

/** あいさつと結び。長さや中身の判定に入れない */
const GREETINGS =
  /おはようございます|こんにちは|こんばんは|お世話になっております|お世話になります|(どうぞ)?よろしく(お願い|おねがい)(い?たし|致し|し)ます|ので(お願い|おねがい)(い?たし|致し|し)ます/g;

/**
 * ボタンを使わずに「イノシシ2頭捕れました」「38kgのメス1頭持って行きます」と送ってきた文か。
 * 長い文は読み違えやすいので対象にしない（職員が読む）。
 */
export function looksLikeCatch(rawText: string): boolean {
  const text = normalizeNumbers(rawText.trim()).replace(GREETINGS, "");
  if (!text || text.length > 40 || matchMenuKeyword(rawText)) return false;
  // 質問や「捕れなかった」は職員が読む
  if (/ですか|でしょうか|[?？]|ない|なかった|ません|逃げ/.test(text)) return false;
  if (ASKS_PICKUP.test(text)) return true;
  const hasSpecies = findSpecies(text).length > 0;
  if (hasSpecies && BRINGING.test(text)) return true; // 「イノシシ42kgメス連れていきます」
  if (!/\d{1,2}\s*[頭匹]/.test(text) && readSpeciesCounts(text).length === 0) return false;
  const rest = text
    .replace(/\d{1,2}\s*[頭匹](以上)?/g, "")
    .replace(/オス|メス|♂|♀|雄|雌|\d+/g, "")
    .replace(new RegExp(SPECIES.flatMap((s) => s.words).join("|"), "g"), "")
    .replace(/です|ます|[\s　、。・,.!！がをはとで]/g, "");
  return rest === "" || /[捕獲とト採]れ|掛か|かか[っり]|入って|入りました|仕留/.test(text) || BRINGING.test(text);
}

export function describeCount(notice: DeliveryNotice): string {
  if (notice.count === null) return "";
  return `${notice.count}頭${notice.countIsMinimum ? "以上" : ""}`;
}

/** 職員が一目で読める1行（例: イノシシ 2頭・30分くらい / イノシシ 1頭・大井） */
export function describeDelivery(notice: DeliveryNotice): string {
  const animals = /\d頭/.test(notice.species ?? "")
    ? notice.species!
    : [notice.species === MIXED_LABEL ? "種類はいろいろ" : notice.species, describeCount(notice)]
        .filter(Boolean)
        .join(" ");
  const place = notice.place === OTHER_PLACE_LABEL ? null : notice.place;
  return [animals, notice.eta, place].filter(Boolean).join("・");
}

/**
 * 次に聞くこと。全部そろったら null（着く時間は任意なので、ここでは聞かない）
 *  - way    … 持ってくるのか、取りに行くのか
 *  - usual  … いつもの地区と獣（引取のとき。ボタン1回で終わる）
 *  - animals… 何が何頭（ボタン1回で両方答えられる）
 *  - count / species / place … ボタンになかったときだけ、1つずつ
 */
export type DeliveryQuestion = "way" | "usual" | "animals" | "count" | "species" | "place" | null;

export function nextDeliveryQuestion(
  notice: DeliveryNotice,
  usual: UsualCatches = NO_USUAL,
  rawText = "",
): DeliveryQuestion {
  if (!notice.way) return "way";
  if (notice.count === null && !notice.species) {
    if (rawText.includes(STEP_BY_STEP)) return "count";
    const canUseUsual = notice.way === "pickup" && !notice.place && usual.pairs.length > 0;
    return canUseUsual && !rawText.includes(OTHER_COMBINATION) ? "usual" : "animals";
  }
  // 「38kgのメス1頭持って行きます」と自分で書いた人には聞き返さない。着けば分かる
  const typed = rawText !== "" && !rawText.startsWith(BRING_TEXT) && !rawText.startsWith(PICKUP_TEXT);
  if (typed && notice.way === "bring") return null;
  if (notice.count === null) return "count";
  if (!notice.species) return "species";
  if (notice.way === "pickup" && !notice.place && usual.places.length > 0) return "place";
  return null;
}

/** それまでの答えを1つの文にする。これを読めば続きが分かる */
function answeredText(notice: DeliveryNotice): string {
  const species = notice.species ?? "";
  return [
    notice.way === "pickup" ? PICKUP_TEXT : BRING_TEXT,
    notice.place ? `場所：${notice.place}` : "",
    // 「イノシシ1頭・シカ1頭」は種類の側に頭数が入っている
    /\d頭/.test(species) ? species : `${species}${describeCount(notice)}`,
    notice.eta ?? "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** 質問に付けるボタン。押すと、それまでの答えを足した文が送られる */
export function deliveryChoices(
  notice: DeliveryNotice,
  question: DeliveryQuestion,
  usual: UsualCatches = NO_USUAL,
): Choice[] {
  const answered = answeredText(notice);
  const add = (label: string, text = label): Choice => ({ label, text: `${answered} ${text}` });

  switch (question) {
    case "way":
      return [
        { label: "これから持っていく", text: answeredText({ ...notice, way: "bring" }) },
        { label: "取りに来てほしい", text: answeredText({ ...notice, way: "pickup" }) },
      ];
    case "usual":
      return [
        ...usual.pairs.map(({ place, species }) =>
          add(`${place} ${species}1頭`, `場所：${place} ${species}1頭`),
        ),
        add("2頭以上・ほかの獣", OTHER_COMBINATION),
        add(OTHER_PLACE_LABEL, `場所：${OTHER_PLACE_LABEL}`),
      ];
    case "animals":
      return [...USUAL_ANIMALS, STEP_BY_STEP].map((label) => add(label));
    case "count":
      return ["1頭", "2頭", "3頭", "4頭以上"].map((label) => ({
        label,
        // 種類が先に分かっているときは「イノシシ2頭」とつなげる
        text: notice.species ? answered.replace(notice.species, `${notice.species}${label}`) : `${answered} ${label}`,
      }));
    case "species":
      return [
        "イノシシ",
        "シカ",
        "キョン",
        ...((notice.count ?? 1) >= 2 ? [MIXED_LABEL] : []),
        "ほかの動物",
      ].map((label) => ({ label, text: answeredText({ ...notice, species: label }) }));
    case "place":
      return [
        ...usual.places,
        ...((notice.count ?? 1) >= 2 ? [SEVERAL_PLACES_LABEL] : []),
        OTHER_PLACE_LABEL,
      ].map((label) => add(label, `場所：${label}`));
    default:
      return [];
  }
}

/** 受け付けたあとに添える、着く時間のボタン（任意）。引取と、もう分かっているときは出さない */
export function etaChoices(notice: DeliveryNotice): Choice[] {
  if (notice.way !== "bring" || notice.eta) return [];
  return ETA_LABELS.map((label) => ({ label, text: `${answeredText(notice)} ${label}` }));
}
