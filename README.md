# okane（おかね手帳）

おかね手帳のアプリ本体です（データは入っていません。ログインした本人だけが自分のデータを読み書きできます）。

もとは `apps` リポジトリの中の1フォルダでしたが、2026-11-24 に独立したリポジトリに分けました。

- `index.html` … 入口
- `kb.js` … 家計簿のデータと同期、`kb-view.js` / `kb-entry.js` / `kb-events.js` / `kb-budget.js` … 家計簿の画面（明細・入力・予算・グラフ・設定）、`kb2.js` … 大分類・中分類のたたき台と前の分類からの移行・中分類の設定、毎月決まって出るお金（明細へ自動で入れる・毎回変わる額は「仮」）・家計簿の書き出し、`kb-food.js` … 以前の食費画面の部品（今は画面に出していない）、`pay.js` … 支払い、`ui.js` / `fin.js` … 画面と補助、見た目は `app.css`
- 下のタブは「家計簿」「支払い」の2つ
- 家計簿の分類は大分類（マスタ）と中分類（家計簿の設定 `subs`）の2段。明細は `category`（大分類）と `sub`（中分類）
- `shared/` … 共通の土台（ログイン・保存と同期・見た目の決まり）

## 公開

main に反映すると、GitHub Actions（`.github/workflows/pages.yml`）が GitHub Pages に公開します。公開の直前に `.github/scripts/stamp.py` が版の番号（日本時間の日時）を自動で付けます。
（リポジトリの Settings → Pages → Source は「GitHub Actions」にしておく）
