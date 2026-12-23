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

/** 本番と同じ設定（捕獲報告を受けない）で送る */
let captureReport = true;
async function send(text: string | null, extra: Record<string, unknown> = {}) {
  const outcome = await intakeHunterEvent(
    { db, organizationId: ORG, captureReport, siteUrl: "https://example.test", guideUrl: "https://example.test/guide", now: () => now },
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

beforeEach(() => { db = new InMemoryDb(); seq = 0; captureReport = true; });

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
    // 実際に届いた書き方
    ["おはようございます。架空の太郎です。27㎏のメス1頭持って行きますのでよろしくお願いします。", 1, null, "いまから"],
    ["28㎏メスと38㎏のメス２頭持って行きます", 2, null, "いまから"],
    ["イノシシ42㎏メス連れていきます", null, "イノシシ", "いまから"],
    ["シカ1持っていきます", 1, "シカ", "いまから"],
    ["イノシシ　オス　1", 1, "イノシシ", null],
    ["明日イノシシ1頭持っていきます", 1, "イノシシ", "明日"],
  ])("%s", (text, count, species, eta) => {
    const n = parseDeliveryNotice(text);
    expect([n.count, n.species, n.eta]).toEqual([count, species, eta]);
  });

  it("ボタンを使わない連絡を拾い、質問や関係ない文は職員に回す", () => {
    for (const t of ["2頭", "イノシシ2頭", "イノシシ2頭捕れました", "2頭かかってた", "２頭獲れた", "シカ1持っていきます", "イノシシ　オス　1", "イノシシオス1です",
      "あらいぐまオス1頭かかりました", "おはようございます。架空の太郎です。27㎏のメス1頭持って行きますのでよろしくお願いします。",
      "イノシシ42㎏メス連れていきますのでおねがいします。", "搬入ではなく、引き取りをお願いします。"]) expect(looksLikeCatch(t), t).toBe(true);
    for (const t of ["2頭まで受け入れできますか？", "昨日は2頭捕れなかった", "あと2頭くらい裏山にいるはず", "ありがとうございます", "先月の2頭の買取はいつですか", "1頭逃げました",
      "イノシシ1、これから止めます。", "タヌキでした。放獣", "イノシシ♀です。", "大井に1頭、神余に1頭", "公民館の裏",
      "先週引き取りして頂いた個体の体重が知りたかったのですが、教えてもらえますか？"]) expect(looksLikeCatch(t), t).toBe(false);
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

describe("引取をたのむ（よく捕れる地区のボタン）", () => {
  const labels = (o: HunterIntakeOutcome) => buildHunterReplyChoices(o).map((c) => c.label);
  async function catches(name: string, area: string | null, dates: string[], table = "individuals") {
    for (const d of dates) await db.insert(table, { hunter_name: name, capture_date: d, [table === "individuals" ? "capture_area" : "area"]: area });
  }
  async function untilPickup(count: string) {
    return tap(await tap(await tap(await send("搬入連絡"), count), "イノシシ"), "引取をたのみたい");
  }

  it("この1年に多い順に5つまで。過年度も数え、消した行・空欄・ほかの人の地区は出さない", async () => {
    await verified();
    await catches("架空 太郎", "甲地区", ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04"], "individuals_history");
    await catches("架空 太郎", "乙地区", ["2026-11-01", "2026-11-02"]);
    await catches("架空 太郎", "丙地区　", ["2026-12-01"]);
    for (const [i, a] of ["丁地区", "戊地区", "己地区"].entries()) await catches("架空 太郎", a, [`202${i + 1}-05-01`], "individuals_history");
    await catches("架空 太郎", null, ["2026-12-02"]);
    await catches("別の 人", "他人地区", ["2026-12-01", "2026-12-02", "2026-12-03"]);
    await db.insert("individuals", { hunter_name: "架空 太郎", capture_area: "消した地区", capture_date: "2026-12-05", deleted_at: "2026-12-06" });
    const a = await untilPickup("1頭");
    expect(labels(a)).toEqual(["乙地区", "丙地区", "甲地区", "己地区", "戊地区", "ほかの場所"]);
  });

  it("引取の希望は場所を選ぶ前に職員へ伝わり、選ぶと場所まで受け付ける。グループには場所を流さない", async () => {
    await verified();
    await catches("架空 太郎", "甲地区", ["2026-12-01"]);
    const a = await untilPickup("2頭");
    expect(a.reply).toContain("引取の希望を受け付けました");
    expect(a.reply).toContain("場所はどこですか");
    expect(a.delivery).toEqual({ summary: "イノシシ 2頭・引取をたのみたい" });
    expect(labels(a)).toEqual(["甲地区", "2か所以上", "ほかの場所"]);
    const b = await tap(a, "甲地区");
    expect(b.reply).toContain("【イノシシ 2頭・引取をたのみたい・甲地区】");
    expect(b.reply).not.toContain("捕れた場所がちがうとき");
    expect(b.delivery).toBeUndefined(); // 同じ連絡で2度鳴らさない
    expect(labels(b)).toEqual([]);
    expect((await tap(a, "2か所以上")).reply).toContain("1頭ずつの場所を、文字で");
    const other = await tap(a, "ほかの場所");
    expect(other.reply).toContain("場所を文字で送ってください");
    expect(other.reply).toContain("【イノシシ 2頭・引取をたのみたい】");
  });

  it("文の中に知っている地区があれば聞き直さない。長い地区名を優先し、グループには流さない", async () => {
    await verified();
    await catches("架空 太郎", "黒岩", ["2026-12-01", "2026-12-02"]);
    await catches("架空 太郎", "和田町黒岩", ["2026-12-01"]);
    const a = await send("和田町黒岩で引取お願いします イノシシ1頭");
    expect(a.reply).toContain("引取をたのみたい・和田町黒岩】");
    expect(a.delivery).toEqual({ summary: "イノシシ 1頭・引取をたのみたい" });
  });

  it("お名前の確認まちの人・記録のない人には、地区を出さず文字でたずねる", async () => {
    const pending = await untilPickup("1頭");
    expect(labels(pending)).toEqual([]);
    expect(pending.reply).toContain("場所を文字で送ってください");
    db = new InMemoryDb();
    await verified();
    expect(labels(await untilPickup("1頭"))).toEqual([]);
  });

  it("持ち込みのときは場所を聞かない", async () => {
    await verified();
    await catches("架空 太郎", "甲地区", ["2026-12-01"]);
    const a = await tap(await tap(await tap(await send("搬入連絡"), "1頭"), "シカ"), "30分くらい");
    expect(labels(a)).toEqual([]);
    expect(a.reply).toContain("搬入連絡を受け付けました");
  });

  it("地区の記録を読めないときも、連絡は受け付ける", async () => {
    await verified();
    const original = db.findMany.bind(db);
    db.findMany = async (table, filter, limit) => {
      if (table.startsWith("individuals")) throw new Error("読めません");
      return original(table, filter, limit);
    };
    const a = await untilPickup("1頭");
    expect(a.reply).toContain("引取の希望を受け付けました");
    expect(a.reply).toContain("場所を文字で");
  });
});

describe("捕獲報告を使わない設定（本番）", () => {
  beforeEach(() => { captureReport = false; });

  it.each([["確認ずみ", true], ["確認まち", false]])("%s: 「捕獲報告」を押しても、搬入連絡として続けられる", async (_name, isVerified) => {
    if (isVerified) await verified();
    const a = await send("捕獲報告");
    expect(a.menuIntent).toBe("delivery_notice");
    expect(a.reply).toContain("捕獲報告は「搬入連絡」にまとめました");
    const b = await tap(a, "2頭");
    expect(b.reply).not.toContain("まとめました");
    const c = await send("イノシシ2頭捕獲しました");
    expect(c.reply).toContain("いつごろ");
    expect(c.reply).not.toContain("まとめました");
  });

  it("写真・位置情報で報告を作らず、受け付けたことは必ず返す。途中だった報告にも足さない", async () => {
    await verified();
    captureReport = true;
    await send("捕獲報告"); // 止める前に始めていた報告
    captureReport = false;
    expect((await send(null, { messageType: "image", messageId: "m1" })).reply).toContain("受け付けました");
    expect((await send(null, { messageType: "location", hasLocation: true, latitude: 35, longitude: 139.8 })).reply).toContain("受け付けました");
    expect((await send("公民館の裏です")).reply).toContain("受け付けました");
    expect((await send("イノシシ2頭捕れました")).menuIntent).toBe("delivery_notice");
    const reports = db.tables.get("capture_reports")!;
    expect(reports).toHaveLength(1);
    expect(reports[0].capture_lat).toBeUndefined();
    expect(reports[0].raw_text ?? null).toBeNull();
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
