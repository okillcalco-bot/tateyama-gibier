"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseDb } from "@/lib/db/supabase-db";
import { getCurrentUser, canApprove } from "@/lib/auth";
import { runAction, type ActionResult } from "@/lib/action-result";
import { applyRichMenu, restoreRichMenu } from "@/domain/hunters/rich-menu";
import { hunterMenuPort, readCenterPhone } from "./hunter-menu";

async function approver() {
  const supabase = await createSupabaseServerClient();
  const user = await getCurrentUser(supabase);
  if (!user) throw new Error("ログインが必要です");
  if (!(await canApprove(supabase))) {
    throw new Error("この操作には承認権限が必要です（管理者に依頼してください）");
  }
  return {
    db: new SupabaseDb(supabase),
    ctx: { organizationId: user.organizationId, actorId: user.userId },
  };
}

/** 全員のLINEの下のメニューを、画面に出ている画像のものに切り替える */
export async function applyRichMenuAction(): Promise<ActionResult> {
  return runAction(async () => {
    const { db, ctx } = await approver();
    await applyRichMenu(db, ctx, hunterMenuPort(), await readCenterPhone(db));
    revalidatePath("/line/menu");
  });
}

/** 前に出ていたメニューへ戻す */
export async function restoreRichMenuAction(): Promise<ActionResult> {
  return runAction(async () => {
    const { db, ctx } = await approver();
    await restoreRichMenu(db, ctx, hunterMenuPort());
    revalidatePath("/line/menu");
  });
}
