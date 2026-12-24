import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  applyRichMenu,
  buildHunterRichMenu,
  getRichMenuStatus,
  restoreRichMenu,
  RICH_MENU_KEY,
  RICH_MENU_SIZE,
  toTelUri,
  type RichMenuPort,
} from "@/domain/hunters/rich-menu";
import { matchMenuKeyword } from "@/domain/hunters/hunter-keywords";
import { parseDeliveryNotice } from "@/domain/hunters/delivery-notice";
import { createRichMenuPort } from "@/lib/line/rich-menu";
import { InMemoryDb } from "../helpers/in-memory-db";

/** 下のメニューをボタン1つで切り替える（2026-12-23 沖「メニューの画像は任せられない？」） */
const ctx = { organizationId: "org-1", actorId: "staff-1" };
const PHONE = "0470-00-0000";

class FakeLine implements RichMenuPort {
  menus = new Map<string, { name: string; image: boolean }>();
  defaultId: string | null = null;
  failOn: "uploadImage" | "setDefault" | null = null;
  private seq = 0;
  async getDefaultId() { return this.defaultId; }
  async list() { return [...this.menus].map(([id, m]) => ({ id, name: m.name })); }
  async create(menu: { name: string }) { const id = `rm-${++this.seq}`; this.menus.set(id, { name: menu.name, image: false }); return id; }
  async uploadImage(id: string) { if (this.failOn === "uploadImage") throw new Error("画像の登録に失敗"); this.menus.get(id)!.image = true; }
  async setDefault(id: string) {
    if (this.failOn === "setDefault") throw new Error("切り替えに失敗");
    if (!this.menus.has(id)) throw new Error("ない");
    this.defaultId = id;
  }
  async clearDefault() { this.defaultId = null; }
  async remove(id: string) { this.menus.delete(id); if (this.defaultId === id) this.defaultId = null; }
}

describe("メニューの形", () => {
  const menu = buildHunterRichMenu(PHONE);

  it("6マスがすき間も重なりもなく画像を埋める", () => {
    const area = menu.areas.reduce((sum, { bounds: b }) => sum + b.width * b.height, 0);
    expect(area).toBe(RICH_MENU_SIZE.width * RICH_MENU_SIZE.height);
    for (const [i, { bounds: a }] of menu.areas.entries()) {
      expect(a.x + a.width).toBeLessThanOrEqual(RICH_MENU_SIZE.width);
      expect(a.y + a.height).toBeLessThanOrEqual(RICH_MENU_SIZE.height);
      for (const { bounds: b } of menu.areas.slice(i + 1)) {
        expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
      }
    }
  });

  it("左上が引取依頼、その右が搬入連絡。押すと送られる文を、受信側が正しく読める", () => {
    const texts = menu.areas.map((a) => (a.action.type === "message" ? a.action.text : a.action.uri));
    expect(texts).toEqual(["引取依頼", "搬入連絡", "受入状況", "買取状況", "使い方", "tel:0470000000"]);
    expect(texts.slice(0, 5).map(matchMenuKeyword)).toEqual(["delivery_notice", "delivery_notice", "acceptance_status", "payment_status", "help"]);
    expect([parseDeliveryNotice(texts[0]).way, parseDeliveryNotice(texts[1]).way]).toEqual(["pickup", "bring"]);
  });

  it("電話番号が無い・おかしいときは作らない", () => {
    expect(toTelUri("0470-29")).toBeNull();
    expect(() => buildHunterRichMenu("")).toThrow("電話番号");
  });
});

describe("切り替えと、元に戻す", () => {
  let db: InMemoryDb;
  let line: FakeLine;
  beforeEach(() => { db = new InMemoryDb(); line = new FakeLine(); });

  it("画像を入れてから切り替え、記録を残す。もう一度押しても古い分は残らない", async () => {
    expect(await getRichMenuStatus(line)).toBe("manager");
    await applyRichMenu(db, ctx, line, PHONE);
    expect(await getRichMenuStatus(line)).toBe("current");
    expect(line.menus.get(line.defaultId!)!.image).toBe(true);
    await applyRichMenu(db, ctx, line, PHONE);
    expect(line.menus.size).toBe(1);
    expect(db.tables.get("audit_logs")).toHaveLength(2);
    await restoreRichMenu(db, ctx, line);
    expect(await getRichMenuStatus(line)).toBe("manager"); // 管理画面のメニューに戻る
    expect(line.menus.size).toBe(0);
  });

  it("ほかの仕組みで作ったメニューは消さず、2回切り替えたあとでもそこへ戻せる", async () => {
    line.menus.set("old", { name: "前のメニュー", image: true });
    line.defaultId = "old";
    expect(await getRichMenuStatus(line)).toBe("other");
    await applyRichMenu(db, ctx, line, PHONE);
    await applyRichMenu(db, ctx, line, PHONE);
    expect(line.menus.has("old")).toBe(true);
    await restoreRichMenu(db, ctx, line);
    expect(line.defaultId).toBe("old");
  });

  it.each(["uploadImage", "setDefault"] as const)("途中で失敗（%s）したら、いまのメニューのままにして作りかけを消す", async (step) => {
    line.menus.set("old", { name: "前のメニュー", image: true });
    line.defaultId = "old";
    line.failOn = step;
    await expect(applyRichMenu(db, ctx, line, PHONE)).rejects.toThrow();
    expect(line.defaultId).toBe("old");
    expect([...line.menus.keys()]).toEqual(["old"]);
    expect(db.tables.get("audit_logs") ?? []).toHaveLength(0);
  });

  it("前の版が出ているときは、そうと分かる。出ていないものは戻せない", async () => {
    line.menus.set("v0", { name: "hunter-menu-20200101", image: true });
    line.defaultId = "v0";
    expect(await getRichMenuStatus(line)).toBe("outdated");
    line.defaultId = null;
    await expect(restoreRichMenu(db, ctx, line)).rejects.toThrow("戻す必要はありません");
  });
});

describe("LINEへの送り方", () => {
  const calls: { method: string; url: string; type: string | null; auth: string | null }[] = [];
  let status = 200;
  beforeEach(() => {
    calls.length = 0; status = 200;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const h = new Headers(init.headers);
      calls.push({ method: init.method!, url, type: h.get("content-type"), auth: h.get("authorization") });
      return new Response(JSON.stringify({ richMenuId: "rm-1", richmenus: [{ richMenuId: "rm-1", name: RICH_MENU_KEY }] }), { status });
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const port = (bytes = 10) => createRichMenuPort("SECRET-TOKEN", async () => new ArrayBuffer(bytes));

  it("画像だけは api-data へ、PNGとして送る", async () => {
    await port().create(buildHunterRichMenu(PHONE));
    await port().uploadImage("rm-1");
    await port().setDefault("rm-1");
    await port().clearDefault();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "POST https://api.line.me/v2/bot/richmenu",
      "POST https://api-data.line.me/v2/bot/richmenu/rm-1/content",
      "POST https://api.line.me/v2/bot/user/all/richmenu/rm-1",
      "DELETE https://api.line.me/v2/bot/user/all/richmenu",
    ]);
    expect(calls[1].type).toBe("image/png");
    expect(calls.every((c) => c.auth === "Bearer SECRET-TOKEN")).toBe(true);
  });

  it.each([403, 404])("既定が決まっていない・管理画面で決めている（HTTP %i）は、エラーにしない", async (code) => {
    status = code;
    expect(await port().getDefaultId()).toBeNull();
  });

  it("断られたら理由を出し、鍵は出さない。大きすぎる画像は送らない", async () => {
    status = 401;
    const error = await port().setDefault("rm-1").catch((e: Error) => e.message);
    expect(error).toContain("HTTP 401");
    expect(error).not.toContain("SECRET");
    calls.length = 0;
    await expect(port(1024 * 1024 + 1).uploadImage("rm-1")).rejects.toThrow("画像");
    expect(calls).toHaveLength(0);
  });
});
