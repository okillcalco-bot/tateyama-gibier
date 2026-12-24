"use client";

import { useState, useTransition } from "react";
import type { ActionResult } from "@/lib/action-result";
import { applyRichMenuAction, restoreRichMenuAction } from "./actions";

const BUTTON_BASE = "w-full min-h-[56px] rounded-xl px-4 text-base font-bold disabled:opacity-50";

export function MenuButtons({ applied, canRestore }: { applied: boolean; canRestore: boolean }) {
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const run = (action: () => Promise<ActionResult>, done: string) => {
    setMessage(null);
    startTransition(async () => {
      const result = await action();
      setMessage(result.ok ? { ok: true, text: done } : { ok: false, text: result.error });
    });
  };

  return (
    <div className="space-y-3">
      {message && (
        <p
          role="status"
          className={`rounded-lg p-3 text-base font-bold ${
            message.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"
          }`}
        >
          {message.ok ? "✓" : "⚠"} {message.text}
        </p>
      )}
      <button
        type="button"
        disabled={isPending}
        onClick={() =>
          run(applyRichMenuAction, "切り替えました。1分ほどしてからトークを開き直すと、新しいメニューが出ます。")
        }
        className={`${BUTTON_BASE} bg-green-700 text-white`}
      >
        {isPending ? "切り替えています…" : applied ? "✓ もう一度この画像で作り直す" : "✓ このメニューに切り替える"}
      </button>
      {canRestore && (
        <button
          type="button"
          disabled={isPending}
          onClick={() => run(restoreRichMenuAction, "前のメニューに戻しました。")}
          className={`${BUTTON_BASE} border-2 border-stone-400 bg-white text-stone-700`}
        >
          ↩ 前のメニューに戻す
        </button>
      )}
    </div>
  );
}
