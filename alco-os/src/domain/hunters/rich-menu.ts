import type { DbPort } from "@/lib/db/port";
import { writeAuditLog, type AuditContext } from "@/domain/audit/audit-log-service";
import { PICKUP_TEXT } from "./delivery-notice";
import { RICH_MENU_TEXTS } from "./hunter-keywords";

/**
 * 捕獲者LINEの下のメニュー（リッチメニュー）。
 *
 * LINE公式アカウントの管理画面で手で直す代わりに、画面のボタン1つで切り替える
 * （2026-12-23 沖「メニューの画像は任せられない？」）。
 *
 * - LINE側の優先順位は「APIで決めたメニュー ＞ 管理画面で決めたメニュー」。
 *   管理画面のメニューは消えずに残り、APIの指定を外すと元に戻る
 * - 送った画像は差し替えられない。直すときは新しいメニューを作って切り替える
 * - 切り替えと元に戻す操作は、承認権限のある人がボタンを押したときだけ行う
 */

/** 画像を変えたら、この名前と画像ファイルの日付も変える */
export const RICH_MENU_KEY = "hunter-menu-20261223";
/** このアプリが作ったメニューの目印。これ以外のメニューは消さない */
const OWN_PREFIX = "hunter-menu-";
const PREVIOUS_MARK = " prev:";

export const RICH_MENU_SIZE = { width: 2500, height: 1686 } as const;
/** LINEの上限（1MB） */
export const RICH_MENU_IMAGE_MAX_BYTES = 1024 * 1024;

export interface RichMenuArea {
  bounds: { x: number; y: number; width: number; height: number };
  action: { type: "message"; label: string; text: string } | { type: "uri"; label: string; uri: string };
}

export interface RichMenu {
  size: { width: number; height: number };
  selected: boolean;
  name: string;
  chatBarText: string;
  areas: RichMenuArea[];
}

/** 「0470-00-0000」→「tel:0470000000」。電話番号でなければ null */
export function toTelUri(phone: string): string | null {
  const digits = phone.replace(/[^0-9]/g, "");
  return /^0\d{9,10}$/.test(digits) ? `tel:${digits}` : null;
}

export function buildHunterRichMenu(phone: string, previousId: string | null = null): RichMenu {
  const tel = toTelUri(phone);
  if (!tel) throw new Error("センターの電話番号が登録されていません（組織情報を確認してください）");
  const message = (label: string, text: string) => ({ type: "message" as const, label, text });
  const top = { y: 0, height: 843 };
  const bottom = { y: 843, height: 843 };
  return {
    size: { ...RICH_MENU_SIZE },
    selected: true, // トークを開いたときにメニューを出しておく
    name: `${RICH_MENU_KEY}${previousId ? `${PREVIOUS_MARK}${previousId}` : ""}`,
    chatBarText: "メニュー",
    areas: [
      { bounds: { x: 0, width: 833, ...top }, action: message("引取依頼", PICKUP_TEXT) },
      { bounds: { x: 833, width: 834, ...top }, action: message("搬入連絡", RICH_MENU_TEXTS.delivery_notice) },
      { bounds: { x: 1667, width: 833, ...top }, action: message("受入状況", RICH_MENU_TEXTS.acceptance_status) },
      { bounds: { x: 0, width: 833, ...bottom }, action: message("買取状況", RICH_MENU_TEXTS.payment_status) },
      { bounds: { x: 833, width: 834, ...bottom }, action: message("使い方", RICH_MENU_TEXTS.help) },
      { bounds: { x: 1667, width: 833, ...bottom }, action: { type: "uri", label: "電話する", uri: tel } },
    ],
  };
}

/** LINEへの操作（インフラ側で実装する）。失敗したら理由つきの Error を投げる */
export interface RichMenuPort {
  /** いま全員に出ているメニュー。APIで決めていなければ null（管理画面のメニューが出ている） */
  getDefaultId(): Promise<string | null>;
  list(): Promise<{ id: string; name: string }[]>;
  create(menu: RichMenu): Promise<string>;
  uploadImage(id: string): Promise<void>;
  setDefault(id: string): Promise<void>;
  /** APIの指定を外す（管理画面のメニューに戻る） */
  clearDefault(): Promise<void>;
  remove(id: string): Promise<void>;
}

export type RichMenuStatus = "current" | "outdated" | "other" | "manager";

export const RICH_MENU_STATUS_LABELS: Record<RichMenuStatus, string> = {
  current: "下の画像のメニューが出ています",
  outdated: "前の版のメニューが出ています",
  other: "ほかの仕組みで作ったメニューが出ています",
  manager: "LINEの管理画面で作ったメニューが出ています",
};

const isOwn = (name: string) => name.startsWith(OWN_PREFIX);
const previousOf = (name: string) => name.split(PREVIOUS_MARK)[1] ?? null;

async function readCurrent(port: RichMenuPort) {
  const [id, menus] = await Promise.all([port.getDefaultId(), port.list()]);
  return { id, menus, name: menus.find((m) => m.id === id)?.name ?? "" };
}

export async function getRichMenuStatus(port: RichMenuPort): Promise<RichMenuStatus> {
  const { id, name } = await readCurrent(port);
  if (!id) return "manager";
  if (!isOwn(name)) return "other";
  return name.split(PREVIOUS_MARK)[0] === RICH_MENU_KEY ? "current" : "outdated";
}

/**
 * 新しいメニューを作り、画像を入れてから全員に出す。
 * 途中で失敗したら作りかけを消す。いま出ているメニューは、切り替わるまでそのまま。
 */
export async function applyRichMenu(
  db: DbPort,
  ctx: AuditContext,
  port: RichMenuPort,
  phone: string,
): Promise<void> {
  const current = await readCurrent(port);
  // 元に戻せるよう、このアプリより前に出ていたメニューを覚えておく
  const previousId = current.id && !isOwn(current.name) ? current.id : previousOf(current.name);

  const id = await port.create(buildHunterRichMenu(phone, previousId));
  try {
    await port.uploadImage(id);
    await port.setDefault(id);
  } catch (error) {
    await port.remove(id).catch(() => undefined);
    throw error;
  }
  await writeAuditLog(db, ctx, {
    action: "update",
    tableName: "line_rich_menu",
    before: { rich_menu_id: current.id, name: current.name || null },
    after: { rich_menu_id: id, name: RICH_MENU_KEY },
    note: "捕獲者LINEの下のメニューを切り替え",
  });
  await removeOwnMenus(port, current.menus, id);
}

/** このアプリのメニューをやめ、前に出ていたメニューへ戻す */
export async function restoreRichMenu(
  db: DbPort,
  ctx: AuditContext,
  port: RichMenuPort,
): Promise<void> {
  const current = await readCurrent(port);
  if (!current.id || !isOwn(current.name)) {
    throw new Error("このアプリのメニューは出ていないので、戻す必要はありません");
  }
  const previousId = previousOf(current.name);
  const target = current.menus.find((m) => m.id === previousId)?.id ?? null;
  if (target) await port.setDefault(target);
  else await port.clearDefault();

  await writeAuditLog(db, ctx, {
    action: "update",
    tableName: "line_rich_menu",
    before: { rich_menu_id: current.id, name: current.name },
    after: { rich_menu_id: target },
    note: "捕獲者LINEの下のメニューを元に戻した",
  });
  await removeOwnMenus(port, current.menus, null);
}

/** 使わなくなった自分のメニューを片づける。消せなくても表示には影響しない */
async function removeOwnMenus(
  port: RichMenuPort,
  menus: { id: string; name: string }[],
  keepId: string | null,
): Promise<void> {
  for (const menu of menus) {
    if (isOwn(menu.name) && menu.id !== keepId) await port.remove(menu.id).catch(() => undefined);
  }
}
