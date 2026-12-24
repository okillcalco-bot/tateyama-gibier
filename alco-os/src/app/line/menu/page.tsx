import Link from "next/link";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseDb } from "@/lib/db/supabase-db";
import { canApprove } from "@/lib/auth";
import { Card, PageHeader, SetupNotice } from "@/components/ui";
import {
  getRichMenuStatus,
  RICH_MENU_STATUS_LABELS,
  type RichMenuStatus,
} from "@/domain/hunters/rich-menu";
import { hunterMenuPort, menuImage, readCenterPhone } from "./hunter-menu";
import { MenuButtons } from "./menu-buttons";

export const dynamic = "force-dynamic";

/** 捕獲者LINEの下のメニューを切り替える画面（承認権限のある人だけ） */
export default async function LineMenuPage() {
  const header = (
    <PageHeader title="下のメニュー" description="捕獲者LINEのトークの下に出る、大きなボタンの切り替え" />
  );
  if (!isSupabaseConfigured()) {
    return (
      <>
        {header}
        <SetupNotice />
      </>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [approver, phone] = await Promise.all([
    canApprove(supabase),
    readCenterPhone(new SupabaseDb(supabase)).catch(() => ""),
  ]);

  let status: RichMenuStatus | null = null;
  let error: string | null = null;
  try {
    status = await getRichMenuStatus(hunterMenuPort());
  } catch (e) {
    error = e instanceof Error ? e.message : "いまのメニューを確認できませんでした";
  }

  return (
    <>
      {header}
      <div className="space-y-4">
        <Link href="/line" className="inline-block text-base font-bold text-green-800 underline">
          ← 捕獲者LINEへ戻る
        </Link>
        <Card>
          <p className="text-base font-bold text-stone-800">
            いまの状態：{status ? RICH_MENU_STATUS_LABELS[status] : "確認できませんでした"}
          </p>
          {error && (
            <p className="mt-2 rounded-lg bg-red-50 p-2 text-base font-bold text-red-700">⚠ {error}</p>
          )}
        </Card>
        <Card>
          <p className="mb-2 text-base font-bold text-stone-700">切り替えるメニュー</p>
          {/* LINEへ渡すものと同じ画像をそのまま見せる */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={menuImage.src}
            width={menuImage.width}
            height={menuImage.height}
            alt="引取依頼・搬入連絡・今日の受入状況・買取と支払い状況・使い方・電話する"
            className="h-auto w-full rounded-xl border border-stone-300"
          />
          <p className="mt-2 text-base text-stone-600">
            「電話する」でかかる番号：
            <span className="whitespace-nowrap">{phone || "（登録されていません）"}</span>
          </p>
        </Card>
        {approver ? (
          <MenuButtons
            applied={status === "current"}
            canRestore={status === "current" || status === "outdated"}
          />
        ) : (
          <p className="rounded-xl bg-stone-100 p-3 text-base text-stone-700">
            切り替えは、承認権限のある人だけが行えます。
          </p>
        )}
        <p className="text-base text-stone-600">
          押すと、友だち登録している全員のメニューが変わります。メッセージは送られません。
          LINEの管理画面で作ったメニューは消えずに残り、いつでも戻せます。
        </p>
      </div>
    </>
  );
}
