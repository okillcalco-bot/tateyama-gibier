import type { DbPort } from "@/lib/db/port";
import { findSpecies, NO_USUAL, type UsualCatches } from "./delivery-notice";

/**
 * 捕獲者ごとの「よく捕れる地区」と「地区と獣の組」。引取依頼のボタンに使う（2026-12-23 沖）。
 *
 * 既存ジビエ基幹テーブル（individuals / individuals_history）は**読み取りのみ**。
 * 返すのは地区名だけ（座標・わなの場所は返さない）。本人のLINEにしか出さない。
 */

/** 地区だけを聞くときの数。5つで過去の捕獲の96%が入る（2026-12-23 実測・153人/3,555頭） */
export const FREQUENT_PLACE_LIMIT = 5;
/** 「大井 イノシシ1頭」の数。3つで今年度の引取247件の75%が入る（4つでも77%） */
export const USUAL_PAIR_LIMIT = 3;

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

interface Stat {
  recent: number;
  total: number;
  last: string;
}

/** わなの場所は年で変わる。この1年に多い順、同じなら全体で多い順、最後に新しい順 */
function rank(stats: Map<string, Stat>, limit: number): string[] {
  return [...stats.entries()]
    .sort(([, a], [, b]) => b.recent - a.recent || b.total - a.total || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(([key]) => key);
}

export async function getUsualCatches(
  db: DbPort,
  hunterName: string | undefined,
  now: Date,
): Promise<UsualCatches> {
  if (!hunterName) return NO_USUAL;
  // 読めなくても連絡は止めない。ボタンが出ないだけで、場所を文字でたずねる
  const read = async (table: string) => {
    try {
      return await db.findMany(table, { hunter_name: hunterName }, 1000);
    } catch {
      return [];
    }
  };
  const [current, history] = await Promise.all([read("individuals"), read("individuals_history")]);

  const places = new Map<string, Stat>();
  const pairs = new Map<string, Stat>();
  const count = (stats: Map<string, Stat>, key: string, day: string) => {
    const stat = stats.get(key) ?? { recent: 0, total: 0, last: "" };
    stat.total += 1;
    if (day && now.getTime() - Date.parse(day) < YEAR_MS) stat.recent += 1;
    if (day > stat.last) stat.last = day;
    stats.set(key, stat);
  };
  const add = (area: unknown, species: unknown, date: unknown) => {
    const place = typeof area === "string" ? area.replace(/[\s　]/g, "") : "";
    if (!place) return;
    const day = typeof date === "string" ? date.slice(0, 10) : "";
    count(places, place, day);
    const animal = typeof species === "string" ? findSpecies(species)[0] : undefined;
    if (animal) count(pairs, `${place} ${animal}`, day);
  };
  for (const row of current) if (!row.deleted_at) add(row.capture_area, row.species, row.capture_date);
  for (const row of history) add(row.area, row.species, row.capture_date);

  return {
    places: rank(places, FREQUENT_PLACE_LIMIT),
    pairs: rank(pairs, USUAL_PAIR_LIMIT).map((key) => {
      const [place, species] = key.split(" ");
      return { place, species };
    }),
  };
}
