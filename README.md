# okane（おかね手帳）

おかね手帳のアプリ本体です（データは入っていません。ログインした本人だけが自分のデータを読み書きできます）。

もとは `apps` リポジトリの中の1フォルダでしたが、2026-11-24 に独立したリポジトリに分けました。

- `index.html` … 入口
- `kb.js` … 家計簿、`kb-food.js` … 食費（朝・昼・夜・おやつ別・減らせる額の目安）、`pay.js` … 支払い、`ui.js` / `fin.js` … 画面と補助、見た目は `app.css`
- `life.js` … ストック・食事・買い物リスト（データと計算・レシートの貼り付けの読み取り）、`life-view.js` / `life.css` … 下のタブの画面（ホーム・記録・ストック・お金・返済）
- `shared/` … 共通の土台（ログイン・保存と同期・見た目の決まり）

## 公開

main に反映すると、GitHub Actions（`.github/workflows/pages.yml`）が GitHub Pages に公開します。公開の直前に `.github/scripts/stamp.py` が版の番号（日本時間の日時）を自動で付けます。
（リポジトリの Settings → Pages → Source は「GitHub Actions」にしておく）
