import { describe, it, expect, beforeEach } from "vitest";
import {
  deliveryChoices,
  describeDelivery,
  isFollowUp,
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
 * 搬入連絡と引取依頼（2026-12-23）。
 * きっかけ: 11月からの57件が全部「お名前の確認まち」の人からで、どのボタンにも
 * 「受け付けました」としか返していなかった。そのあと沖「やり取りが多いね。初めから搬入なのか
 * 引き取りなのかを判断できるように」で、メニューのあとボタン1回で終わる形にした。
 */
const ORG = "org-1";
const CHANNEL = "hunter-main";
const USER = "Uhunter";
const ctx = { organizationId: ORG, actorId: "staff-1" };

let db: InMemoryDb;
let seq = 0;
const now = new Date("2026-12-23T22:30:00Z"); // 日本時間 12/24 07:30

/** 既定は捕獲報告を受ける設定。本番は受けない（captureReport = false） */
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
const labels = (o: HunterIntakeOutcome) => buildHunterReplyChoices(o).map((c) => c.label);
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
/** 過去の捕獲を入れる（dates の数だけ） */
async function catches(area: string | null, dates: string[], { name = "架空 太郎", species = "イノシシ", table = "individuals" } = {}) {
  for (const d of dates) await db.insert(table, { hunter_name: name, species, capture_date: d, [table === "individuals" ? "capture_area" : "area"]: area });
}

beforeEach(() => { db = new InMemoryDb(); seq = 0; captureReport = true; });

describe("文の読み取り", () => {
  it.each([
    // 文, 持ってくる/取りに行く, 頭数, 種類, 着くころ
    ["搬入連絡", "bring", null, null, null],
    ["引取依頼", "pickup", null, null, null],
    ["搬入連絡 イノシシ2頭 30分くらい", "bring", 2, "イノシシ", "30分くらい"],
    ["イノシシ２頭捕れました", null, 2, "イノシシ", null],
    ["二頭とれた 猪", null, 2, "イノシシ", null],
    ["イノシシ1頭とシカ1頭 これから持っていきます", "bring", 2, "イノシシ1頭・シカ1頭", "いまから"],
    ["搬入連絡 イノシシ1 シカ1", "bring", 2, "イノシシ1頭・シカ1頭", null],
    ["搬入 キョン3頭 9時半ごろ", "bring", 3, "キョン", "9時半ごろ"],
    ["明日の朝8時に搬入します 1頭", "bring", 1, null, "明日朝8時ごろ"],
    ["1頭しか捕れず、これから搬入します", "bring", 1, null, "いまから"],
    ["現場引取を相談します", "pickup", null, null, null],
    // 前の版のボタン（トークに残っているもの）も読める
    ["搬入連絡 1頭 イノシシ 引取をたのみたい 場所：架空町", "pickup", 1, "イノシシ", null],
    // 実際に届いた書き方
    ["おはようございます。架空の太郎です。27㎏のメス1頭持って行きますのでよろしくお願いします。", "bring", 1, null, "いまから"],
    ["28㎏メスと38㎏のメス２頭持って行きます", "bring", 2, null, "いまから"],
    ["イノシシ42㎏メス連れていきます", "bring", null, "イノシシ", "いまから"],
    ["シカ1持っていきます", "bring", 1, "シカ", "いまから"],
    ["イノシシ　オス　1", null, 1, "イノシシ", null],
    ["明日イノシシ1頭持っていきます", "bring", 1, "イノシシ", "明日"],
    ["搬入ではなく、引き取りをお願いします。", "pickup", null, null, null],
  ])("%s", (text, way, count, species, eta) => {
    const n = parseDeliveryNotice(text);
    expect([n.way, n.count, n.species, n.eta]).toEqual([way, count, species, eta]);
  });

  it("ボタンを使わない連絡を拾い、質問や関係ない文は職員に回す", () => {
    for (const t of ["2頭", "イノシシ2頭", "イノシシ2頭捕れました", "2頭かかってた", "２頭獲れた", "シカ1持っていきます", "イノシシ　オス　1", "イノシシオス1です",
      "あらいぐまオス1頭かかりました", "おはようございます。架空の太郎です。27㎏のメス1頭持って行きますのでよろしくお願いします。",
      "イノシシ42㎏メス連れていきますのでおねがいします。", "搬入ではなく、引き取りをお願いします。"]) expect(looksLikeCatch(t), t).toBe(true);
    for (const t of ["2頭まで受け入れできますか？", "昨日は2頭捕れなかった", "あと2頭くらい裏山にいるはず", "ありがとうございます", "先月の2頭の買取はいつですか", "1頭逃げました",
      "イノシシ1、これから止めます。", "タヌキでした。放獣", "イノシシ♀です。", "大井に1頭、神余に1頭", "公民館の裏",
      "先週引き取りして頂いた個体の体重が知りたかったのですが、教えてもらえますか？"]) expect(looksLikeCatch(t), t).toBe(false);
  });

  it("どのボタンも、押した文を読み直すと同じ内容になる（1つずつ聞く道すじも必ず終わる）", () => {
    const usual = { places: ["甲地区", "乙地区"], pairs: [{ place: "甲地区", species: "イノシシ" }, { place: "乙地区", species: "シカ" }] };
    let finished = 0;
    const walk = (text: string, depth: number) => {
      expect(depth, `終わらない: ${text}`).toBeLessThan(6);
      const notice = parseDeliveryNotice(text, usual.places);
      const question = nextDeliveryQuestion(notice, usual, text);
      if (!question) {
        finished += 1;
        expect(notice.count, text).not.toBeNull(); // ボタンの道すじでは、必ず頭数も種類もそろう
        expect(notice.species, text).toBeTruthy();
        expect(notice.way, text).toBe(text.startsWith("引取依頼") ? "pickup" : "bring");
        return;
      }
      const choices = deliveryChoices(notice, question, usual);
      expect(choices.length, text).toBeGreaterThan(0);
      for (const c of choices) {
        expect(c.label.length, c.label).toBeLessThanOrEqual(20); // LINEの上限
        walk(c.text, depth + 1);
      }
    };
    for (const start of ["搬入連絡", "引取依頼", "イノシシ2頭捕れました", "2頭"]) walk(start, 0);
    expect(finished).toBeGreaterThan(60);
  });
});

describe("搬入連絡（お名前の確認まちの人）", () => {
  it("メニューのあと、ボタン1回で受け付ける。職員への知らせは1度だけ", async () => {
    const a = await send("搬入連絡");
    expect(a.kind).toBe("pending");
    expect(a.reply).toContain("何が何頭ですか");
    expect(a.reply).toContain("お名前（フルネーム）"); // 初めての人には名前もたずねる
    expect(labels(a).slice(0, 2)).toEqual(["イノシシ1頭", "イノシシ2頭"]);
    expect(a.delivery).toBeUndefined();
    const b = await tap(a, "イノシシ2頭");
    expect(b.reply).toContain("搬入連絡を受け付けました");
    expect(b.reply).toContain("【イノシシ 2頭】");
    expect(b.reply).not.toContain("お名前"); // 毎回は聞かない
    expect(b.delivery).toEqual({ summary: "イノシシ 2頭", pickup: false });
    // 着く時間は任意。押しても短く返し、職員を2度鳴らさない
    const c = await tap(b, "30分くらい");
    expect(c.reply).toBe("30分くらいですね。ありがとうございます。");
    expect(c.delivery).toBeUndefined();
    expect(labels(c)).toEqual([]);
  });

  it("ボタンにないときは、頭数と種類を1つずつ聞く。種類がちがう2頭は、何が何頭かをたずねる", async () => {
    const count = await tap(await send("搬入連絡"), "そのほか");
    expect(labels(count)).toEqual(["1頭", "2頭", "3頭", "4頭以上"]);
    expect(labels(await tap(count, "1頭"))).not.toContain("種類がちがう");
    const done = await tap(await tap(count, "2頭"), "種類がちがう");
    expect(done.reply).toContain("何が何頭か");
    expect(done.delivery?.summary).toBe("種類はいろいろ 2頭");
  });

  it("「イノシシ2頭捕れました」とだけ来たら、持ってくるのか取りに行くのかを先に聞く", async () => {
    const a = await send("イノシシ2頭捕れました");
    expect(a.menuIntent).toBe("delivery_notice");
    expect(a.reply).toContain("イノシシ 2頭ですね");
    expect(labels(a)).toEqual(["これから持っていく", "取りに来てほしい"]);
    expect((await tap(a, "これから持っていく")).reply).toContain("搬入連絡を受け付けました");
    expect((await tap(a, "取りに来てほしい")).reply).toContain("引取依頼を受け付けました");
    expect(db.tables.get("line_inbound_messages")![0].detected_intent).toBe("delivery_notice");
  });

  it("持ってくると書いてあれば聞かない。全部そろった文は1通で終わり、職員へ1度知らせる", async () => {
    const a = await send("イノシシ2頭持っていきます");
    expect(a.reply).toContain("【イノシシ 2頭・いまから】");
    expect(a.delivery).toEqual({ summary: "イノシシ 2頭・いまから", pickup: false });
    expect(labels(a)).toEqual([]);
    const b = await send("おはようございます。38㎏のメス1頭持って行きますのでお願いします。");
    expect(b.reply).toContain("【1頭・いまから】"); // 種類が書いてなくても聞き返さない
    expect(b.delivery).toEqual({ summary: "1頭・いまから", pickup: false });
    expect((await send("イノシシ42㎏メス連れていきますのでおねがいします。")).reply).toContain("【イノシシ・いまから】");
  });

  it("受け入れを止めている日は、質問をせずにすぐ伝える", async () => {
    await db.insert("org_settings", { key: "gibier_accepting", value: "受入停止" });
    const a = await send("搬入連絡");
    expect(a.reply).toContain("受け入れを止めています");
    expect(labels(a)).toEqual([]);
    expect(a.delivery).toEqual({ summary: null, pickup: false });
  });

  it("受け入れの設定が無い日に、受け入れできると約束しない", async () => {
    const a = await send("搬入連絡 シカ1頭");
    expect(a.reply).toContain("担当者が確認します");
    expect(a.reply).not.toContain("受け入れできます");
  });

  it("受入状況・使い方も、名前の確認を待たずに返る（件数は日本時間の今日・消した行は数えない）", async () => {
    await db.insert("individuals", { capture_date: "2026-12-24" });
    await db.insert("individuals", { capture_date: "2026-12-24", deleted_at: "2026-12-24T00:00:00Z" });
    await db.insert("individuals", { capture_date: "2026-12-23" });
    expect((await send("受入状況")).reply).toContain("1 件");
    const help = (await send("使い方")).reply;
    expect(help).toContain("引取依頼：取りに来てほしいとき");
    expect(help).toContain("搬入連絡：これから持っていくとき");
  });

  it("捕獲報告を受ける設定のとき: 名前の確認が要る理由を伝え、搬入の連絡へ1回で移れる", async () => {
    const a = await send("イノシシ2頭捕獲しました");
    expect(a.reply).toContain("お名前の確認が終わってから");
    expect(db.tables.get("capture_reports") ?? []).toHaveLength(0);
    expect((await tap(a, "搬入を連絡する")).reply).toContain("【イノシシ 2頭】");
  });

  it("名前などの文章には、これまでどおり受け付けたことを返す（AIも動かさない）", async () => {
    await send("搬入連絡");
    const a = await send("架空 太郎です");
    expect(a.reply).toContain("受け付けました");
    expect(a.menuIntent).toBeNull();
  });
});

describe("引取依頼（いつもの地区と獣のボタン）", () => {
  it("メニューのあと、ボタン1回で場所まで受け付ける。グループには場所を流さない", async () => {
    await verified();
    await catches("甲地区", ["2026-12-01", "2026-12-02"]);
    await catches("甲地区", ["2026-12-03"], { species: "シカ" });
    await catches("乙地区", ["2026-11-01"], { table: "individuals_history" });
    const a = await send("引取依頼");
    expect(a.reply).toContain("どこで、何が捕れましたか");
    expect(labels(a)).toEqual(["甲地区 イノシシ1頭", "甲地区 シカ1頭", "乙地区 イノシシ1頭", "2頭以上・ほかの獣", "ほかの場所"]);
    expect(a.delivery).toBeUndefined();
    const b = await tap(a, "甲地区 イノシシ1頭");
    expect(b.reply).toContain("引取依頼を受け付けました");
    expect(b.reply).toContain("【イノシシ 1頭・甲地区】");
    expect(b.reply).toContain("担当者からご連絡します"); // 行くとは約束しない
    expect(b.delivery).toEqual({ summary: "イノシシ 1頭", pickup: true });
    expect(labels(b)).toEqual([]);
  });

  it("2頭以上: 何が何頭 → 場所。場所を選ぶ前に職員へ伝わり、選んだあとは鳴らさない", async () => {
    await verified();
    await catches("甲地区", ["2026-12-01"]);
    const animals = await tap(await send("引取依頼"), "2頭以上・ほかの獣");
    const place = await tap(animals, "イノシシ2頭");
    expect(place.reply).toContain("引取依頼を受け付けました");
    expect(place.delivery).toEqual({ summary: "イノシシ 2頭", pickup: true });
    expect(labels(place)).toEqual(["甲地区", "2か所以上", "ほかの場所"]);
    const done = await tap(place, "甲地区");
    expect(done.reply).toContain("【イノシシ 2頭・甲地区】");
    expect(done.delivery).toBeUndefined();
    expect((await tap(place, "2か所以上")).reply).toContain("1頭ずつの場所を、文字で");
  });

  it("ほかの場所: 何が何頭かを聞き、場所は文字でたずねる", async () => {
    await verified();
    await catches("甲地区", ["2026-12-01"]);
    const done = await tap(await tap(await send("引取依頼"), "ほかの場所"), "キョン1頭");
    expect(done.reply).toContain("【キョン 1頭】");
    expect(done.reply).toContain("場所を、文字で送ってください");
    expect(done.delivery).toEqual({ summary: "キョン 1頭", pickup: true });
  });

  it("この1年に多い順。過年度も数え、消した行・空欄・ほかの人の分は出さない", async () => {
    await verified();
    await catches("甲地区", ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04"], { table: "individuals_history" });
    await catches("乙地区", ["2026-11-01", "2026-11-02"]);
    await catches("丙地区　", ["2026-12-01"]);
    for (const [i, a] of ["丁地区", "戊地区", "己地区"].entries()) await catches(a, [`202${i + 1}-05-01`], { table: "individuals_history" });
    await catches(null, ["2026-12-02"]);
    await catches("他人地区", ["2026-12-01", "2026-12-02", "2026-12-03"], { name: "別の 人" });
    await db.insert("individuals", { hunter_name: "架空 太郎", species: "イノシシ", capture_area: "消した地区", capture_date: "2026-12-05", deleted_at: "2026-12-06" });
    const a = await send("引取依頼");
    expect(labels(a).slice(0, 3)).toEqual(["乙地区 イノシシ1頭", "丙地区 イノシシ1頭", "甲地区 イノシシ1頭"]);
    const place = await tap(await tap(a, "2頭以上・ほかの獣"), "イノシシ1頭");
    expect(labels(place)).toEqual(["乙地区", "丙地区", "甲地区", "己地区", "戊地区", "ほかの場所"]);
  });

  it("文の中に知っている地区があれば聞き直さない。長い地区名を優先する", async () => {
    await verified();
    await catches("黒岩", ["2026-12-01", "2026-12-02"]);
    await catches("和田町黒岩", ["2026-12-01"]);
    const a = await send("和田町黒岩で引取お願いします イノシシ1頭");
    expect(a.reply).toContain("【イノシシ 1頭・和田町黒岩】");
    expect(a.delivery).toEqual({ summary: "イノシシ 1頭", pickup: true });
  });

  it("お名前の確認まちの人・記録のない人には、地区を出さず文字でたずねる", async () => {
    const pending = await tap(await send("引取依頼"), "イノシシ1頭");
    expect(pending.reply).toContain("場所を、文字で送ってください");
    db = new InMemoryDb();
    await verified();
    expect((await tap(await send("引取依頼"), "イノシシ1頭")).reply).toContain("場所を、文字で送ってください");
  });

  it("地区の記録を読めないときも、依頼は受け付ける", async () => {
    await verified();
    const original = db.findMany.bind(db);
    db.findMany = async (table, filter, limit) => {
      if (table.startsWith("individuals")) throw new Error("読めません");
      return original(table, filter, limit);
    };
    expect((await tap(await send("引取依頼"), "イノシシ1頭")).reply).toContain("引取依頼を受け付けました");
  });

  it("場所や時間を足しただけの文だけを「続き」とみなす", () => {
    for (const t of ["引取依頼 イノシシ2頭 場所：甲地区", "搬入連絡 イノシシ1頭 30分くらい", "搬入連絡 イノシシ4頭以上 2時間より後"]) expect(isFollowUp(t), t).toBe(true);
    for (const t of ["引取依頼 場所：甲地区 イノシシ1頭", "搬入連絡 イノシシ1頭", "搬入連絡 30分くらい", "イノシシ1頭 30分くらい"]) expect(isFollowUp(t), t).toBe(false);
  });
});

describe("捕獲報告を使わない設定（本番）", () => {
  beforeEach(() => { captureReport = false; });

  it.each([["確認ずみ", true], ["確認まち", false]])("%s: 前のメニューの「捕獲報告」を押しても、搬入か引取へ進める", async (_name, isVerified) => {
    if (isVerified) await verified();
    const a = await send("捕獲報告");
    expect(a.menuIntent).toBe("delivery_notice");
    expect(a.reply).toContain("捕獲報告は、いまは使っていません");
    expect(labels(a)).toEqual(["これから持っていく", "取りに来てほしい"]);
    expect((await tap(a, "取りに来てほしい")).reply).toContain("引取依頼ですね");
    const c = await send("イノシシ2頭捕獲しました");
    expect(c.reply).toContain("持ってきますか");
    expect(c.reply).not.toContain("使っていません");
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
    expect(text).toContain("【搬入連絡】");
    expect(buildDeliveryNoticeMessage({ hunterName: null, receivedAt: now, accepting: null, pickup: true })).toContain("【引取依頼】");
  });
});
