import { headers } from "next/headers";
import menuImage from "@/assets/line/hunter-menu-20261223.png";
import { resolveLineChannels } from "@/lib/line/channels";
import { createRichMenuPort } from "@/lib/line/rich-menu";
import type { DbPort } from "@/lib/db/port";

export { menuImage };

/** 画像は公開の静的ファイル（/_next/static）なので、同じサイトから読んでLINEへ渡す */
async function loadMenuImage(): Promise<ArrayBuffer> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const protocol = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const response = await fetch(`${protocol}://${host}${menuImage.src}`, { cache: "no-store" });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/png")) {
    throw new Error("メニューの画像を読み込めませんでした");
  }
  return response.arrayBuffer();
}

export function hunterMenuPort() {
  const channel = resolveLineChannels().find((c) => c.key === "hunter");
  if (!channel?.accessToken) throw new Error("捕獲者LINEの接続が設定されていません");
  return createRichMenuPort(channel.accessToken, loadMenuImage);
}

/** 「電話する」のマスでかかる番号（組織情報の電話番号） */
export async function readCenterPhone(db: DbPort): Promise<string> {
  const rows = await db.findMany("org_settings", { key: "org_phone" }, 1);
  const value = rows[0]?.value;
  return typeof value === "string" ? value.trim() : "";
}
