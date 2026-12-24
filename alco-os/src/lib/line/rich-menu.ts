import {
  RICH_MENU_IMAGE_MAX_BYTES,
  type RichMenu,
  type RichMenuPort,
} from "@/domain/hunters/rich-menu";

/**
 * 下のメニュー（リッチメニュー）の LINE Messaging API。
 * アクセストークンは引数で受け取り、エラーの文面・ログへ出さない。
 */

const API = "https://api.line.me/v2/bot";
/** 画像だけはホストが違う */
const DATA_API = "https://api-data.line.me/v2/bot";
const TIMEOUT_MS = 10_000;

async function call(
  accessToken: string,
  method: "GET" | "POST" | "DELETE",
  url: string,
  what: string,
  options: { body?: BodyInit; contentType?: string; allow?: number[] } = {},
): Promise<Response> {
  if (!accessToken) throw new Error("捕獲者LINEの接続が設定されていません");
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${accessToken}`,
        ...(options.contentType ? { "content-type": options.contentType } : {}),
      },
      body: options.body,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new Error(`LINEにつながりませんでした（${what}）。少し待ってからもう一度押してください`);
  }
  if (!response.ok && !options.allow?.includes(response.status)) {
    throw new Error(`LINEに断られました（${what}・HTTP ${response.status}）`);
  }
  return response;
}

export function createRichMenuPort(
  accessToken: string,
  loadImage: () => Promise<ArrayBuffer>,
): RichMenuPort {
  const path = (id: string) => encodeURIComponent(id);
  return {
    async getDefaultId() {
      // 404＝決めていない / 403＝管理画面など、ほかの所で決めている
      const res = await call(accessToken, "GET", `${API}/user/all/richmenu`, "いまのメニューの確認", {
        allow: [403, 404],
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { richMenuId?: unknown };
      return typeof body.richMenuId === "string" ? body.richMenuId : null;
    },
    async list() {
      const res = await call(accessToken, "GET", `${API}/richmenu/list`, "メニューの一覧");
      const body = (await res.json()) as { richmenus?: { richMenuId: string; name: string }[] };
      return (body.richmenus ?? []).map((m) => ({ id: m.richMenuId, name: m.name ?? "" }));
    },
    async create(menu: RichMenu) {
      const res = await call(accessToken, "POST", `${API}/richmenu`, "メニューの作成", {
        body: JSON.stringify(menu),
        contentType: "application/json",
      });
      const body = (await res.json()) as { richMenuId?: unknown };
      if (typeof body.richMenuId !== "string") throw new Error("LINEからメニューの番号が返りませんでした");
      return body.richMenuId;
    },
    async uploadImage(id) {
      const image = await loadImage();
      if (image.byteLength === 0 || image.byteLength > RICH_MENU_IMAGE_MAX_BYTES) {
        throw new Error("メニューの画像を読み込めませんでした");
      }
      await call(accessToken, "POST", `${DATA_API}/richmenu/${path(id)}/content`, "画像の登録", {
        body: image,
        contentType: "image/png",
      });
    },
    async setDefault(id) {
      await call(accessToken, "POST", `${API}/user/all/richmenu/${path(id)}`, "メニューの切り替え");
    },
    async clearDefault() {
      await call(accessToken, "DELETE", `${API}/user/all/richmenu`, "元のメニューに戻す");
    },
    async remove(id) {
      await call(accessToken, "DELETE", `${API}/richmenu/${path(id)}`, "古いメニューの片づけ", {
        allow: [404],
      });
    },
  };
}
