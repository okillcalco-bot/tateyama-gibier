import {
  describeCount,
  describeDelivery,
  MIXED_LABEL,
  OTHER_PLACE_LABEL,
  SEVERAL_PLACES_LABEL,
  type DeliveryNotice,
  type DeliveryQuestion,
} from "./delivery-notice";
import type { HunterMenuIntent } from "./hunter-keywords";

/**
 * 捕獲者へ返す定型文。
 *
 * ルール:
 * - AIが書いた文章は自動送信しない。ここにある定型文だけを即時返信する
 * - 受入の可否や日時を勝手に約束しない（判断は職員）
 * - 高齢の捕獲者が多い。1文を短く、専門用語を使わない
 * - どのメッセージにも必ず返事をする（送りっぱなしにしない）
 */

/** すべての受信に共通の締め。指示書の「受け付けました。担当が確認します」 */
export const ACK_TEXT = "受け付けました。担当が確認します。";

export function captureReportStartReply(templateLines: readonly string[]): string {
  return [
    "捕獲報告をはじめます。",
    "2頭以上のときは、1頭ずつお願いします。1頭目が終わると、続けて報告できます。",
    "",
    "【写真】2枚、続けて送ってください。",
    "① 尻尾を切る前",
    "② 尻尾を切った後",
    "場所は、LINEの「＋」→「位置情報」で送れます。",
    "",
    "【内容】下の型をコピーして、分かるところだけ埋めて1回で送ってください。",
    "分からない項目は空欄のままで大丈夫です。",
    "",
    ...templateLines,
    "",
    "型が難しければ、今までどおり1つずつ聞くこともできます。",
    "そのまま文章で送っていただいても大丈夫です。",
  ].join("\n");
}

/** 不足している必須項目だけを1通でまとめて聞く */
export function missingFieldsQuestionReply(labels: string[]): string {
  return [
    "ありがとうございます。あと少しだけ教えてください。",
    "",
    ...labels.map((label) => `・${label}`),
    "",
    "分かるところだけで大丈夫です。まとめて1回で送れます。",
    "分からない項目は「わからない」と送ってください。担当者が確認します。",
  ].join("\n");
}

/** すべてそろったので捕獲票のダウンロードリンクを渡す */
export function cityFormReadyReply(url: string): string {
  return [
    "捕獲票ができました。",
    "こちらから印刷／PDF保存できます。",
    url,
    "（30日間有効です）",
    "",
    "印刷したものと、捕獲獣の尾を市役所へご提出ください。",
  ].join("\n");
}

/** そろったが写真の枚数が足りないとき */
export function cityFormReadyButPhotosReply(url: string, photoCount: number): string {
  return [
    "捕獲票ができました。",
    "こちらから印刷／PDF保存できます。",
    url,
    "（30日間有効です）",
    "",
    photoCount === 0
      ? "写真がまだ届いていません。尻尾を切る前と切った後の2枚をお願いします。"
      : `写真は${photoCount}枚届いています。尻尾を切る前と切った後の2枚をお願いします。`,
    "お手すきのときに送ってください。",
  ].join("\n");
}

/** 体重が既に記録済みのときに、聞き直さずに知らせる */
export function weightAlreadyRecordedReply(description: string): string {
  return [
    `体重は ${description} で記録済みです。`,
    "変更が必要なときは、そのままメッセージを送ってください。担当者が確認します。",
  ].join("\n");
}

/** 必要な内容がそろっている報告に、あとから文章が届いたとき */
export function reportAlreadyCompleteReply(url: string): string {
  const lines = ["メッセージを受け取りました。", "内容はすでに受け付けています。"];
  if (url) {
    lines.push("");
    lines.push("捕獲票はこちらから印刷／PDF保存できます。");
    lines.push(url);
  }
  lines.push("");
  lines.push("追加や訂正があれば、担当者が確認しますのでそのままお送りください。");
  return lines.join("\n");
}

/**
 * 写真を受け取ったときの返事。
 *
 * 捕獲者には**枚数**で伝える。種別（尻尾を切る前／後）の仕分けは職員の作業なので、
 * 届いているのに「まだ足りない」と催促しない。
 */
export function captureReportPhotoSavedReply(photoCount: number): string {
  if (photoCount >= REQUIRED_PHOTO_COUNT) {
    return [
      `写真${photoCount}枚を受け取りました。ありがとうございます。`,
      "内容は、先ほどの型に記入して1回で送っていただけると助かります。",
    ].join("\n");
  }
  return [
    `写真${photoCount}枚を受け取りました。`,
    "尻尾を切る前と切った後の2枚をお願いします。もう1枚、そのまま送ってください。",
    ACK_TEXT,
  ].join("\n");
}

/** 捕獲者に必要な写真の枚数（種別の仕分けは職員が行う） */
export const REQUIRED_PHOTO_COUNT = 2;

export function captureReportLocationSavedReply(): string {
  return ["場所を受け取りました。", ACK_TEXT].join("\n");
}

export function captureReportDetailSavedReply(): string {
  return [
    "内容を受け取りました。",
    "写真がまだの場合は、このまま送ってください。",
  ].join("\n");
}

/** 体重の計測区分をたずねる（下に出るボタンを押すだけで答えられる） */
export function weightKindQuestionReply(): string {
  return [
    "体重について教えてください。",
    "下のボタンから選んでください。",
    "・センターで計量",
    "・処理施設で計量",
    "・だいたいの重さ（推定）",
  ].join("\n");
}

export function weightValueQuestionReply(measureLabel: string): string {
  return [
    `${measureLabel} ですね。`,
    "重さを数字で送ってください。",
    "例：45",
    "分からないときは「わからない」と送ってください。",
  ].join("\n");
}

export function weightSavedReply(description: string): string {
  return [
    `体重 ${description} で受け取りました。`,
    "報告は以上です。担当者が確認して、あらためてご連絡します。",
  ].join("\n");
}

export function weightSkippedReply(): string {
  return [
    "わかりました。体重は担当者が確認します。",
    "報告は以上です。ありがとうございました。",
  ].join("\n");
}

export function weightNotUnderstoodReply(): string {
  return [
    "すみません、数字が読み取れませんでした。",
    "「45」のように数字だけで送ってください。",
    "分からないときは「わからない」と送ってください。",
  ].join("\n");
}

export interface AcceptanceInfo {
  accepting: boolean | null;
  note: string;
}

/** 受け入れを止めている日は、質問をせずにすぐ伝える */
export function deliveryStoppedReply(note: string): string {
  return [
    "ご連絡ありがとうございます。",
    "本日は受け入れを止めています。担当者からご連絡します。",
    ...(note ? [note] : []),
    "お急ぎのときは、下のメニューの「電話」からご連絡ください。",
  ].join("\n");
}

/** 途中の質問。1回に1つだけ聞く（ボタンを押すだけで答えられる） */
export function deliveryQuestionReply(
  notice: DeliveryNotice,
  question: Exclude<DeliveryQuestion, null>,
): string {
  const title = notice.way === "pickup" ? "引取依頼ですね。" : "搬入連絡ですね。";
  switch (question) {
    case "way":
      return [
        ...(describeDelivery(notice) ? [`${describeDelivery(notice)}ですね。`] : []),
        "センターに持ってきますか？取りに行きますか？",
      ].join("\n");
    case "usual":
      return [title, "どこで、何が捕れましたか？", "下のボタンを押すと、そのまま届きます。"].join("\n");
    case "animals":
      return [title, "何が何頭ですか？下のボタンを押してください。"].join("\n");
    case "count":
      return "何頭ですか？下のボタンを押してください。";
    case "species":
      return `${describeCount(notice)}ですね。獣の種類を、下のボタンから選んでください。`;
    case "place":
      // ここでやめても引取の希望は届いている。先にそれを伝える
      return [
        "引取依頼を受け付けました。",
        `【${describeDelivery(notice)}】`,
        "場所を、下のボタンから選んでください。",
      ].join("\n");
  }
}

/** そろったとき。受け付けた内容をそのまま読み返せるようにする */
export function deliveryCompleteReply(notice: DeliveryNotice, info: AcceptanceInfo): string {
  const pickup = notice.way === "pickup";
  const lines = [
    pickup ? "引取依頼を受け付けました。" : "搬入連絡を受け付けました。",
    `【${describeDelivery(notice)}】`,
  ];
  if (pickup) lines.push("行けるかは、担当者からご連絡します。");
  else if (info.accepting === true) lines.push("本日は受け入れできます。");
  else lines.push("受け入れは、担当者が確認します。");
  if (info.note) lines.push(info.note);
  if (notice.species === MIXED_LABEL) {
    lines.push("何が何頭かを、文字で送ってください。（例：イノシシ1 シカ1）");
  }
  if (pickup) {
    if (notice.place === SEVERAL_PLACES_LABEL) {
      lines.push("1頭ずつの場所を、文字で送ってください。（例：大井に1頭、神余に1頭）");
    } else if (!notice.place || notice.place === OTHER_PLACE_LABEL) {
      lines.push("場所を、文字で送ってください。（例：大井の公民館の裏）");
    } else {
      lines.push("目印があれば、文字で送ってください。");
    }
  } else if (!notice.eta) {
    lines.push("着く時間が分かれば、下のボタンで教えてください。（なくても大丈夫です）");
  }
  return lines.join("\n");
}

/** 着く時間のボタンを押したとき。受け付けは済んでいるので短く返す */
export function etaSavedReply(eta: string): string {
  return `${eta}ですね。ありがとうございます。`;
}

/** 使わなくなった「捕獲報告」のボタンを押した人へ。続けて、搬入か引取かを聞く */
export const CAPTURE_REPORT_MOVED_TEXT = "捕獲報告は、いまは使っていません。";

/** 名前が未確認の人へ。押したボタンの返事のあとに添える */
export function askNameShortReply(): string {
  return "はじめての方は、お名前（フルネーム）も送ってください。職員が確認します。";
}

/** 捕獲報告は住所などを載せた捕獲票を作るため、名前の確認が済んでから使える */
export function captureReportNeedsNameReply(): string {
  return [
    "捕獲報告（市役所に出す捕獲票づくり）は、お名前の確認が終わってから使えます。",
    "お名前（フルネーム）を送ってください。職員が確認します。",
    "",
    "センターへ持ち込むだけなら、いますぐ連絡できます。下のボタンを押してください。",
  ].join("\n");
}

/** もう1頭の報告（同じ場所）。1頭目と同じにした内容を見せて、ちがえば直せるようにする */
export function nextReportStartReply(
  copied: readonly { label: string; value: string }[],
  templateLines: readonly string[],
): string {
  return [
    "もう1頭の報告をはじめます。",
    "",
    "前の1頭と同じにした内容",
    ...copied.map((c) => `・${c.label}：${c.value}`),
    "ちがうところは、その行だけ送ってください。（例：場所：大井）",
    "",
    "【写真】この1頭の写真を2枚送ってください。（尻尾を切る前・切った後）",
    "【内容】下の型をコピーして、埋めて送ってください。",
    ...templateLines,
  ].join("\n");
}

/** 報告が1頭分終わったあとに添える */
export const ANOTHER_HEAD_TEXT = "ほかにも捕れているときは、下のボタンから続けて報告できます。";
export const ANOTHER_HEAD_CHOICES = [
  { label: "もう1頭（同じ場所）", text: "捕獲報告 もう1頭 同じ場所" },
  { label: "もう1頭（ちがう場所）", text: "捕獲報告 もう1頭" },
];

/**
 * 受入状況（仕様確定 2026-07-26）: まずは「本日の受入件数」だけを返す。
 * 受入可否の設定があれば一言だけ添える。
 */
export function acceptanceStatusReply(params: {
  todayCount: number;
  accepting: boolean | null;
  note: string;
}): string {
  const lines = [
    "【本日の受入状況】",
    `本日の受入は ${params.todayCount} 件です。`,
  ];
  if (params.accepting === false) {
    lines.push("本日は受け入れを止めています。");
  }
  if (params.note) lines.push(params.note);
  lines.push("搬入されるときは「搬入連絡」を押してください。");
  return lines.join("\n");
}

export interface PaymentSummaryLine {
  captureDate: string | null;
  species: string | null;
  labelId: string | null;
  amount: number | null;
}

/**
 * 買取状況（仕様確定 2026-07-26）: 当面は「準備中」の案内を返す。
 *
 * 買取額は精肉の歩留まりに連動して決まるため、自動でお伝えすると
 * 誤った金額を伝える恐れがある。金額の自動配信ができるようになるまでは
 * 案内だけを返し、問い合わせ自体は職員一覧に残して人が対応する。
 */
export function paymentStatusReply(): string {
  return [
    "【買取状況】",
    "この機能は準備中です。",
    "お急ぎの場合は職員が確認してご連絡します。このままお待ちください。",
    "お電話でのお問い合わせは、下のメニューの「電話」からお願いします。",
  ].join("\n");
}

/**
 * 使い方（仕様確定 2026-07-26）: 短い説明 + 説明ページへのリンク。
 * ページはログイン不要・大きい文字（/guide）。
 */
export function helpReply(guideUrl: string): string {
  const lines = [
    "【館山ジビエセンター LINEの使い方】",
    "下のメニューを押すだけで手続きができます。",
    "・引取依頼：取りに来てほしいとき",
    "・搬入連絡：これから持っていくとき",
    "　どちらも、このあとボタンを1回押すだけです。まちがえたら、もう一度押してください",
    "・受入状況：本日の受入件数をお知らせします",
    "・買取状況：準備中です",
    "・電話：センターに直接つながります",
  ];
  if (guideUrl) {
    lines.push("");
    lines.push("くわしい使い方はこちら（文字が大きい説明ページ）");
    lines.push(guideUrl);
  }
  lines.push("文章をそのまま送っていただいても大丈夫です。担当者が読みます。");
  return lines.join("\n");
}

/**
 * 初回の案内（B案 / 2026-07-26 確定）。
 * 口座番号はLINEで受け取らない。登録済みの人には入力を求めない。
 */
export function askNameReply(): string {
  return [
    "ご連絡ありがとうございます。",
    "はじめてのご連絡のため、まだお名前が分かりません。",
    "お手数ですが、お名前（フルネーム）を送ってください。",
    "",
    "すでにセンターに登録がある方は、お名前だけで大丈夫です。",
    "住所や生年月日などをあらためて送っていただく必要はありません。",
    "",
    "口座番号は、安全のためLINEでは送らないでください。",
    "必要なときは担当者からお電話でご連絡します。",
  ].join("\n");
}

/** メニュー以外の自由文への返事 */
export function freeTextReply(): string {
  return [ACK_TEXT, "お急ぎのときは、下のメニューの「電話」からご連絡ください。"].join("\n");
}

export const MENU_REPLY_BUILDERS: Record<HunterMenuIntent, string> = {
  capture_report: "captureReportStartReply",
  delivery_notice: "deliveryNoticeReply",
  acceptance_status: "acceptanceStatusReply",
  payment_status: "paymentStatusReply",
  help: "helpReply",
};
