export const dynamic = "force-static";

export const metadata = {
  title: "館山ジビエセンター LINEの使い方",
  description: "捕獲者のみなさま向け。LINEのボタンの使い方を大きな文字で説明します。",
};

/**
 * 捕獲者向けの公開説明ページ（ログイン不要 / middleware で認証除外）。
 *
 * LINEの「使い方」ボタンから開く。読むのは高齢の捕獲者が中心なので:
 * - 文字を大きく（本文 18px 以上）、行間を広く
 * - 1画面に1つの話題。専門用語を使わない
 * - 色だけで意味を伝えない（見出しに記号を併記）
 * - 390px幅で横スクロールしない
 */

function Step({ mark, title, children }: { mark: string; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border-2 border-stone-200 bg-white p-5">
      <h2 className="text-2xl font-bold text-green-900">
        <span aria-hidden="true">{mark}</span> {title}
      </h2>
      <div className="mt-3 space-y-3 text-lg leading-relaxed text-stone-800">{children}</div>
    </section>
  );
}

export default function GuidePage() {
  return (
    <main className="mx-auto max-w-2xl bg-stone-50 px-4 py-6">
      <h1 className="text-3xl font-bold text-green-900">LINEの使い方</h1>
      <p className="mt-2 text-lg text-stone-700">
        館山ジビエセンターです。画面の下にあるボタンを押すだけで手続きができます。
      </p>

      <div className="mt-5 space-y-4">
        <Step mark="①" title="これから持っていくとき">
          <p>
            下のメニューの<strong>「搬入連絡」</strong>を押してください。
            あとは、出てくる<strong>ボタンを3回押すだけ</strong>です。
          </p>
          <p className="rounded-xl bg-amber-50 p-4 font-bold text-amber-900">
            1回目：何頭ですか
            <br />
            2回目：獣の種類
            <br />
            3回目：いつごろ着きますか
          </p>
          <p>
            <strong>2頭以上でも、1回の連絡で大丈夫です。</strong>
            「2頭」のボタンを押してください。種類がちがうときや、捕れた場所がちがうときは、
            そのあとに文字で送ってください。（例：イノシシ1 シカ1）
          </p>
          <p>
            ボタンを使わず、<strong>「イノシシ2頭捕れました」</strong>と文字で送っても受け付けます。
          </p>
          <p>取りに来てほしいときは、3回目に「引取をたのみたい」を押してください。</p>
        </Step>

        <Step mark="②" title="市役所に出す捕獲票を作るとき">
          <p>
            <strong>「捕獲報告」</strong>を押してください。
            お名前の確認が終わった方が使えます。
          </p>
          <p className="rounded-xl bg-amber-50 p-4 font-bold text-amber-900">
            写真は1頭につき2枚お願いします。
            <br />
            1枚目：尻尾を切る前
            <br />
            2枚目：尻尾を切った後
          </p>
          <p>
            写真のあとに、LINEに出てくる<strong>「型」</strong>をコピーして、
            分かるところだけ埋めて<strong>1回で送ってください</strong>。
            空欄のままでも大丈夫です。
          </p>
          <p>
            <strong>2頭以上のときは、1頭ずつ報告します。</strong>
            1頭目が終わると「もう1頭（同じ場所）」のボタンが出ます。
            押すと、場所や捕獲日は書き直さずに続けられます。
          </p>
          <p className="rounded-xl bg-stone-100 p-4">
            必要な項目がそろうと、<strong>捕獲票のダウンロードリンク</strong>をお送りします。
            そこから印刷またはPDF保存して、捕獲獣の尾とあわせて市役所へご提出ください。
            リンクは30日間使えます。
          </p>
          <p>場所は、LINEの「＋」→「位置情報」でも送れます。</p>
        </Step>

        <Step mark="③" title="今日の受け入れを知りたいとき">
          <p>「受入状況」を押すと、本日の受入件数が返ってきます。</p>
        </Step>

        <Step mark="④" title="買取のこと">
          <p>「買取状況」はいま準備中です。</p>
          <p>お急ぎのときは職員が確認してご連絡します。</p>
        </Step>

        <Step mark="⑤" title="電話したいとき">
          <p>「電話」を押すと、そのままセンターに電話がかかります。</p>
        </Step>

        <Step mark="⑥" title="はじめてご連絡いただくとき">
          <p>お名前（フルネーム）を送ってください。職員が確認します。</p>
          <p className="rounded-xl bg-stone-100 p-4">
            すでにセンターに登録がある方は、あらためて住所などをお送りいただく必要は
            ありません。お名前だけで大丈夫です。
          </p>
          <p className="rounded-xl bg-amber-50 p-4 font-bold text-amber-900">
            口座番号は、安全のためLINEでは送らないでください。
            <br />
            必要なときは担当者からお電話でご連絡します。
          </p>
        </Step>
      </div>

      <p className="mt-6 rounded-2xl bg-white p-5 text-lg leading-relaxed text-stone-800">
        文章をそのまま送っていただいても大丈夫です。職員が読んでお返事します。
        <br />
        すぐに自動で「受け付けました」と返事がきますが、実際の対応は職員が行います。
      </p>

      <p className="mt-4 text-base text-stone-500">館山ジビエセンター（合同会社アルコ）</p>
    </main>
  );
}
