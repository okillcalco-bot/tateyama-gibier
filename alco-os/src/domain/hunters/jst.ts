/**
 * 日本時間の日付・時刻。
 *
 * 本番のサーバーは UTC で動く。`toISOString().slice(0, 10)` や `getHours()` をそのまま使うと、
 * 朝9時までの連絡が「前の日」になる（捕獲の連絡は早朝に多い）。捕獲者まわりの日付は必ずここを通す。
 */
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function shifted(date: Date): Date {
  return new Date(date.getTime() + JST_OFFSET_MS);
}

/** 日本時間の日付（YYYY-MM-DD） */
export function jstDate(date: Date): string {
  return shifted(date).toISOString().slice(0, 10);
}

/** 日本時間の「12月24日 07:05」 */
export function jstDateTimeLabel(date: Date): string {
  const d = shifted(date);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
