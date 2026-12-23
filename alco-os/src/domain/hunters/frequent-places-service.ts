import type { DbPort } from "@/lib/db/port";

/**
 * 捕獲者ごとの「よく捕れる地区」。引取をたのむときのボタンに使う（2026-12-23 沖）。
 *
 * 既存ジビエ基幹テーブル（individuals / individuals_history）は**読み取りのみ**。
 * 返すのは地区名だけ（座標・わなの場所は返さない）。本人のLINEにしか出さない。
 */

/** ボタンに出す地区の数。5つで、過去の捕獲の96%が入る（2026-12-23 実測・153人/3,555頭） */
export const FREQUENT_PLACE_LIMIT = 5;

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export async function getFrequentPlaces(
  db: DbPort,
  hunterName: string | undefined,
  now: Date,
  limit = FREQUENT_PLACE_LIMIT,
): Promise<string[]> {
  if (!hunterName) return [];
  // 読めなくても連絡は止めない。ボタンが出ないだけで、場所を文字でたずねる
  const read = async (table: string) => {
    try {
      return await db.findMany(table, { hunter_name: hunterName }, 1000);
    } catch {
      return [];
    }
  };
  const [current, history] = await Promise.all([read("individuals"), read("individuals_history")]);

  const stats = new Map<string, { recent: number; total: number; last: string }>();
  const add = (place: unknown, date: unknown) => {
    const name = typeof place === "string" ? place.replace(/[\s　]/g, "") : "";
    if (!name) return;
    const day = typeof date === "string" ? date.slice(0, 10) : "";
    const stat = stats.get(name) ?? { recent: 0, total: 0, last: "" };
    stat.total += 1;
    if (day && now.getTime() - Date.parse(day) < YEAR_MS) stat.recent += 1;
    if (day > stat.last) stat.last = day;
    stats.set(name, stat);
  };
  for (const row of current) if (!row.deleted_at) add(row.capture_area, row.capture_date);
  for (const row of history) add(row.area, row.capture_date);

  // わなの場所は年で変わる。この1年に多い順、同じなら全体で多い順、最後に新しい順
  return [...stats.entries()]
    .sort(([, a], [, b]) => b.recent - a.recent || b.total - a.total || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(([name]) => name);
}
