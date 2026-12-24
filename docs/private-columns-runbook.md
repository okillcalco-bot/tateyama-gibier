# 個人情報を公開キーで読めなくする（適用手順）

**2026-12-24 に 1〜6 を適用し、本番で確かめた（個人情報の列は読めない・打刻と捕獲票と在庫は動く）。7（旧パスワードの消去）だけ未適用。**

2026-12-25・#393。公開サイトに埋め込まれた鍵（anon）だけで、捕獲者の口座・住所・電話と、スタッフの賃金・電話が読めていたのを止める。
捕獲者の分は 2026-11-08（#419）に画面まで直してあり、最後のDB適用だけが残っていた。

## 順番（入れ替えない）

| 順 | 何を | 画面への影響 |
|---|---|---|
| 1 | `20261225_1_staff_private_rpc.sql` を適用（関数の追加だけ） | なし |
| 2 | #393 をマージして、本番に反映されたことを確かめる（約6分） | スタッフ管理・感想の承認にスタッフキーが要る |
| 3 | `20261108_hunters_private_columns_revoke.sql` を適用 | なし（画面は 11/8 から対応済み） |
| 4 | `20261225_2_private_columns_revoke.sql` を適用 | なし |
| 5 | `20261225_3_voices_staff_key.sql` を適用 | なし |
| 6 | 下の「確かめ方」を流す | — |
| 7 | `20261225_4_portal_password_purge.sql` を適用（**値は戻せない**） | なし（お客様は今のパスワードのまま） |

2 より先に 4 を流すと、スタッフ管理の一覧と、打刻の「休憩の初期値」の保存が止まる。

## スタッフキーが要る画面・要らない画面

- **要る**: スタッフ管理（賃金・電話・登録・変更）、賃金台帳などの労務の書類、公開前の感想の確認・公開・却下、捕獲者台帳の口座・住所・電話（11/8 から）、買取の振込先（11/8 から）
- **要らない（今までどおり）**: 打刻、捕獲票、出荷・精肉・加工・在庫、道の駅の納品、注文ページ、感想の共有ページ、捕獲者向けのページ

## 確かめ方（本番・何も書き換えない）

```sql
do $$ declare m text := ''; c text; begin
  set local role anon;
  foreach c in array array['hourly_wage','monthly_salary','phone'] loop
    begin execute format('select %I from staff limit 1', c); m := m || ' NG:staff.' || c; exception when insufficient_privilege then m := m || ' ok'; end;
  end loop;
  foreach c in array array['account_number','address','phone'] loop
    begin execute format('select %I from hunters limit 1', c); m := m || ' NG:hunters.' || c; exception when insufficient_privilege then m := m || ' ok'; end;
  end loop;
  perform id, name, default_break_min from staff limit 1; perform id, name, memo, furigana from hunters limit 1;
  raise exception 'TESTRESULT:%', m;
end $$;
```

`TESTRESULT: ok ok ok ok ok ok` なら閉じている。続けて、スタッフ管理・打刻・捕獲票・買取の画面を開いて動くことを見る。

## 戻し方

`migrations/rollback/` の `20261225_2_…`・`20261225_3_…`・`20261108_…` を流す（個人情報がまた読めるようになるので、画面が動かないときの一時避難だけ）。

## 当初の #393 から変えたこと

- 閉じる予定だった `mail_import_outlet_day` は、道の駅の売上メールの取込（Google Apps Script）が外から呼んでいるので**閉じない**（2026-12-24 の通信記録で確認）
- ALCO OS（捕獲者LINE など）はサーバー専用の鍵で `hunters` を読むので、列の権限を外しても影響しない
- `staff_voices_list` は、公開済みの一覧だけキーなしのまま残す（`aji.html`・`voices.html` が使う）
- 公開用のVIEWは作らず、捕獲者台帳と同じ「列の権限」で閉じる（今ある画面の読み方がそのまま動く）
- 出店の持ち出し・精算の関数は今回は触らない（在庫の表そのものが公開キーで書けるうちは、関数だけ閉じても守れない。設計書 §11 の5「第2段」で扱う）

## 残っていること

公開キーで氏名・メモの書き換え、出退勤・在庫・出荷・注文の読み書きはまだできる。画面をDBの関数経由に移してから閉じる（設計書 §11 の5）。
