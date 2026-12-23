import { describe, it, expect, beforeEach } from "vitest";
import {
  deliveryChoices,
  describeDelivery,
  looksLikeCatch,
  nextDeliveryQuestion,
  parseDeliveryNotice,
} from "@/domain/hunters/delivery-notice";
import { parseJapaneseDate } from "@/domain/hunters/capture-form-parser";
import { intakeHunterEvent, type HunterIntakeOutcome } from "@/domain/hunters/hunter-message-service";
import { createPendingLink, verifyLink } from "@/domain/hunters/hunter-link-service";
import { buildDeliveryNoticeMessage } from "@/domain/hunters/staff-group-service";
import { buildHunterReplyChoices } from "@/lib/line/hunter-intake";
import { InMemoryDb } from "../helpers/in-memory-db";

/**
 * 搬入連絡をボタン3回で終わらせる流れと、2頭以上のとき（2026-12-23）。
 * きっかけ: 11月からの57件が全部「お名前の確認まち」の人からで、どのボタンにも
 * 「受け付けました」としか返していなかった。
 */
const ORG = "org-1";
const CHANNEL = "hunter-main";
const USER = "Uhunter";
const ctx = { organizationId: ORG, actorId: "staff-1" };

let db: InMemoryDb;
let seq = 0;
const now = new Date("2026-12-23T22:30:00Z"); // 日本時間 12/24 07:30

async function send(text: string | null, extra: Record<string, unknown> = {}) {
  const outcome = await intakeHunterEvent(
    { db, organizationId: ORG, siteUrl: "https://example.test", guideUrl: "https://example.test/guide", now: () => now },
    {
      channelId: CHANNEL, channelKey: "hunter", webhookEventId: `evt-${++seq}`, eventType: "message",
      messageType: "text", lineUserId: USER, text, hasLocation: false, ...extra,
    },
  );
  if (outcome.kind !== "pending" && outcome.kind !== "received") throw new Error(outcome.kind);
  return outcome;
}
/** 返事に付いたボタンを押す */
async function tap(outcome: HunterIntakeOutcome, label: string) {
  const choice = buildHunterReplyChoices(outcome).find((c) => c.label === label);
  if (!choice) throw new Error(`ボタンが無い: ${label} / ${JSON.stringify(buildHunterReplyChoices(outcome))}`);
  return send(choice.text);
}
async function verified() {
  const hunter = await db.insert("hunters", { name: "架空 太郎" });
  const link = await createPendingLink(db, { organizationId: ORG, lineChannelId: CHANNEL, lineUserId: USER });
  await verifyLink(db, ctx, { linkId: link.id as string, hunterId: hunter.id as string });
}

beforeEach(() => { db = new InMemoryDb(); seq = 0; });

describe("文の読み取り", () => {
  it.each([
    ["搬入連絡", null, null, null],
    ["搬入連絡 2頭", 2, null, null],
    ["搬入連絡 2頭 イノシシ 30分くらい", 2, "イノシシ", "30分くらい"],
    ["イノシシ２頭捕れました", 2, "イノシシ", null],
    ["二頭とれた 猪", 2, "イノシシ", null],
    ["イノシシ1頭とシカ1頭 これから持っていきます", 2, "イノシシ1頭・シカ1頭", "いまから"],
    ["搬入連絡 イノシシ1 シカ1", 2, "イノシシ1頭・シカ1頭", null],
    ["搬入 キョン3頭 9時半ごろ", 3, "キョン", "9時半ごろ"],
    ["明日の朝8時に搬入します 1頭", 1, null, "明日朝8時ごろ"],
    ["搬入連絡 イノシシ 30分くらい", null, "イノシシ", "30分くらい"],
    ["1頭しか捕れず、これから搬入します", 1, null, "いまから"],
    ["現場引取を相談します", null, null, "引取をたのみたい"],
  ])("%s", (text, count, species, eta) => {
    const n = parseDeliveryNotice(text);
    expect([n.count, n.species, n.eta]).toEqual([count, species, eta]);
  });

  it("ボタンを使わない連絡を拾い、質問や関係ない文は職員に回す", () => {
    for (const t of ["2頭", "イノシシ2頭", "イノシシ2頭捕れました", "2頭かかってた", "２頭獲れた"]) expect(looksLikeCatch(t), t).toBe(true);
    for (const t of ["2頭まで受け入れできますか？", "昨日は2頭捕れなかった", "あと2頭くらい裏山にいるはず", "ありがとうございます", "先月の2頭の買取はいつですか", "1頭逃げました"]) expect(looksLikeCatch(t), t).toBe(false);
  });

  it("「種類がちがう」は2頭以上のときだけ出す", () => {
    const labels = (count: number) => deliveryChoices(parseDeliveryNotice(`搬入連絡 ${count}頭`), "species").map((c) => c.label);
    expect(labels(1)).not.toContain("種類がちがう");
    expect(labels(2)).toContain("種類がちがう");
  });

  it("ボタンの答えは、次に読んでも同じ内容になる（4頭以上・引取も）", () => {
    for (const c of ["1頭", "2頭", "4頭以上"]) for (const s of ["イノシシ", "種類がちがう", "ほかの動物"]) for (const e of ["30分くらい", "1時間くらい", "2時間より後", "引取をたのみたい"]) {
      const n = parseDeliveryNotice(`搬入連絡 ${c} ${s} ${e}`);
      expect(nextDeliveryQuestion(n), `${c} ${s} ${e}`).toBeNull();
      expect([n.species, n.eta]).toEqual([s, e]);
      expect(describeDelivery(n)).toContain(e);
    }
  });
});

describe("搬入連絡（お名前の確認まちの人）", () => {
  it("2頭: ボタンを3回押すだけで終わる。職員へは最初と最後の2回だけ知らせる", async () => {
    const a = await send("搬入連絡");
    expect(a.kind).toBe("pending");
    expect(a.reply).toContain("何頭ですか");
    expect(a.reply).toContain("お名前（フルネーム）"); // 初めての人には名前もたずねる
    expect(a.delivery).toEqual({ summary: null });
    const b = await tap(a, "2頭");
    expect(b.reply).toContain("2頭ですね");
    expect(b.reply).not.toContain("お名前"); // 毎回は聞かない
    expect(b.delivery).toBeUndefined();
    const c = await tap(b, "イノシシ");
    expect(c.reply).toContain("いつごろ");
    expect(c.delivery).toBeUndefined();
    const d = await tap(c, "30分くらい");
    expect(d.reply).toContain("【イノシシ 2頭・30分くらい】");
    expect(d.reply).toContain("1頭ずつの場所");
    expect(d.delivery).toEqual({ summary: "イノシシ 2頭・30分くらい" });
    expect(buildHunterReplyChoices(d)).toEqual([]);
  });

  it("手で「イノシシ2頭捕れました」と送っても続きから始まり、途中でやめても職員に伝わる", async () => {
    const a = await send("イノシシ2頭捕れました");
    expect(a.menuIntent).toBe("delivery_notice");
    expect(a.reply).toContain("いつごろ");
    expect(a.delivery).toEqual({ summary: "イノシシ 2頭" });
    const messages = db.tables.get("line_inbound_messages")!;
    expect(messages[0].detected_intent).toBe("delivery_notice");
  });

  it("種類がちがう2頭: 何が何頭かをたずね、返事で内容がそろう", async () => {
    const a = await tap(await tap(await tap(await send("搬入連絡"), "2頭"), "種類がちがう"), "1時間くらい");
    expect(a.reply).toContain("何が何頭か");
    expect(a.delivery?.summary).toBe("種類はいろいろ 2頭・1時間くらい");
  });

  it("受け入れを止めている日は、質問をせずにすぐ伝える", async () => {
    await db.insert("org_settings", { key: "gibier_accepting", value: "受入停止" });
    const a = await send("搬入連絡");
    expect(a.reply).toContain("受け入れを止めています");
    expect(buildHunterReplyChoices(a)).toEqual([]);
    expect(a.delivery).toEqual({ summary: null });
  });

  it("受け入れの設定が無い日に、受け入れできると約束しない", async () => {
    const a = await send("搬入連絡 1頭 シカ 30分くらい");
    expect(a.reply).toContain("担当者が確認します");
    expect(a.reply).not.toContain("受け入れできます");
  });

  it("受入状況・使い方も、名前の確認を待たずに返る（件数は日本時間の今日・消した行は数えない）", async () => {
    await db.insert("individuals", { capture_date: "2026-12-24" });
    await db.insert("individuals", { capture_date: "2026-12-24", deleted_at: "2026-12-24T00:00:00Z" });
    await db.insert("individuals", { capture_date: "2026-12-23" });
    expect((await send("受入状況")).reply).toContain("1 件");
    expect((await send("使い方")).reply).toContain("LINEの使い方");
  });

  it("捕獲報告は名前の確認が要る。理由を伝え、搬入の連絡へ1回で移れる", async () => {
    const a = await send("イノシシ2頭捕獲しました");
    expect(a.reply).toContain("お名前の確認が終わってから");
    expect(db.tables.get("capture_reports") ?? []).toHaveLength(0);
    const b = await tap(a, "搬入を連絡する");
    expect(b.reply).toContain("いつごろ");
  });

  it("名前などの文章には、これまでどおり受け付けたことを返す（AIも動かさない）", async () => {
    await send("搬入連絡");
    const a = await send("架空 太郎です");
    expect(a.reply).toContain("受け付けました");
    expect(a.menuIntent).toBeNull();
  });
});

describe("捕獲報告（2頭）", () => {
  const FORM = "獣種：イノシシ\n捕獲方法：くくり罠\n場所：架空町大字例\n体重：45\n体重の測り方：推定\n性別：オス\n止め刺し：刺殺";

  it("1頭目が終わると、場所などを引き継いで2頭目を報告できる。1頭ずつ別の報告になる", async () => {
    await verified();
    await send("捕獲報告");
    await send(null, { messageType: "location", hasLocation: true, latitude: 35.0, longitude: 139.8 });
    const first = await send(FORM);
    expect(first.reply).toContain("捕獲票ができました");
    expect(first.reply).toContain("ほかにも捕れているとき");
    const second = await tap(first, "もう1頭（同じ場所）");
    expect(second.reply).toContain("・場所：架空町大字例");
    expect(second.reply).toContain("・捕獲日：12月24日"); // 日本時間の今日
    expect(second.reply).not.toContain("\n場所：");
    const done = await send("獣種：イノシシ\n体重：20\n体重の測り方：推定\n性別：メス\n止め刺し：刺殺");
    expect(done.reply).toContain("捕獲票ができました");
    const reports = db.tables.get("capture_reports")!;
    expect(reports).toHaveLength(2);
    expect(reports.map((r) => [r.weight_kg, r.sex, r.capture_place, r.capture_lat])).toEqual([
      [45, "オス", "架空町大字例", 35.0], [20, "メス", "架空町大字例", 35.0],
    ]);
    expect(reports[0].share_token).not.toBe(reports[1].share_token);
  });

  it("ちがう場所の1頭は、何も引き継がない", async () => {
    await verified();
    await send("捕獲報告");
    const next = await tap(await send(FORM), "もう1頭（ちがう場所）");
    expect(next.reply).toContain("捕獲報告をはじめます");
    expect(db.tables.get("capture_reports")![1].capture_place).toBeUndefined();
  });

  it("引き継いだ場所も、その行だけ送れば直せる", async () => {
    await verified();
    await send("捕獲報告");
    await tap(await send(FORM), "もう1頭（同じ場所）");
    await send("場所：別の大字");
    const reports = db.tables.get("capture_reports")!;
    expect([reports[0].capture_place, reports[1].capture_place]).toEqual(["架空町大字例", "別の大字"]);
  });

  it("報告の記入中に「2頭」と書いても、搬入連絡に切り替わらない", async () => {
    await verified();
    await send("捕獲報告");
    const a = await send("イノシシ2頭捕れました");
    expect(a.menuIntent).toBeNull();
    expect(db.tables.get("line_conversation_states")![0].state).not.toBe("idle");
  });
});

describe("日本時間", () => {
  it("年明けの早朝に「12/31」と書いたら前の年、「1/1」は新しい年", () => {
    const newYear = new Date("2026-12-31T22:00:00Z"); // 日本時間 2027/1/1 07:00
    expect(parseJapaneseDate("12/31", newYear)).toBe("2026-12-31");
    expect(parseJapaneseDate("1/1", newYear)).toBe("2027-01-01");
  });

  it("職員グループの通知: 頭数と種類・日本時間で出し、場所は出さない", () => {
    const text = buildDeliveryNoticeMessage({ hunterName: null, receivedAt: now, accepting: null, summary: "イノシシ 2頭・30分くらい" });
    expect(text).toContain("内容：イノシシ 2頭・30分くらい");
    expect(text).toContain("12月24日 07:30");
    expect(text).toContain("お名前の確認まちの方");
  });
});
