/* ===================== 家計簿の設定に足したもの =====================
  ・分類は大分類と中分類の2段（マネーフォワードの分け方を土台に）。大分類は MASTER.cats（名前・並び・予算）、中分類は KS.subs[大分類]（並び順）
    明細は category（大分類）と sub（中分類。なしも可）
  ・固定費：家賃・携帯などを登録すると、その日に明細へ自動で入る。毎回変わるもの（電気・ガス）は前回の額で「仮」として入り、届いたら直す
  ・家計簿の書き出し：分類・支払い方法・固定費・明細を1つのファイル（JSON / CSV）に
  ・はじめて使うときは、大分類・中分類をたたき台（KB_TREE）の形にする（1回だけ。KS.v = 2）
  画面は設定（歯車）の中。データは kb.js の KS（家計簿の設定。マスタとは別の文書）と items（明細）。 */

/* ===================== 大分類と中分類のたたき台 ===================== */
/* [大分類, アイコン, [中分類…]] */
const KB_TREE = [
  ["食費", "🍚", ["食料品", "外食", "カフェ", "配達", "おやつ・飲み物", "その他食費"]],
  ["日用品", "🧴", ["日用品", "ドラッグストア", "タバコ", "その他日用品"]],
  ["交際費", "🍻", ["飲み会", "プレゼント", "冠婚葬祭", "その他交際費"]],
  ["趣味・娯楽", "🎮", ["映画・音楽・ゲーム", "本", "旅行", "スポーツ", "その他趣味・娯楽"]],
  ["衣服・美容", "👕", ["衣服", "美容院", "化粧品", "クリーニング", "その他衣服・美容"]],
  ["健康・医療", "💊", ["病院", "薬", "フィットネス", "その他健康・医療"]],
  ["交通費", "🚃", ["電車", "バス", "タクシー", "その他交通費"]],
  ["住宅", "🏠", ["家賃", "その他住宅"]],
  ["水道・光熱費", "💡", ["電気代", "ガス代", "水道代"]],
  ["通信費", "📱", ["携帯電話", "インターネット", "サブスク", "宅配便"]],
  ["教養・教育", "📚", ["書籍", "習いごと", "その他教養・教育"]],
  ["保険", "🛡️", ["生命保険", "医療保険"]],
  ["税・社会保障", "🏛️", ["住民税", "年金", "健康保険"]],
  ["特別な支出", "🎁", ["家具・家電", "その他特別な支出"]],
  ["その他", "…", ["雑費"]],
];
/* ===================== はじめての分類（KS.v が 2 より前のとき1回だけ） =====================
   大分類・中分類をたたき台の形にする。今ある大分類（アイコン・色・予算）はそのまま残す */
function kbSeed() {
  if (!KS || KS.v >= 2) return false;
  const old = MASTER.cats.slice(),
    tree = KB_TREE.map(t => t[0]);
  MASTER.cats = [...KB_TREE.map(([n, e]) => old.find(x => x.n === n) || { ...mkE(n), e }), ...old.filter(x => !tree.includes(x.n) && !CH.hasOwnProperty(x.n))];
  KB_TREE.forEach(([n, , ss]) => (KS.subs[n] = KS.subs[n] && KS.subs[n].length ? KS.subs[n] : ss.slice()));
  applyMaster();
  KS.v = 2;
  kbSaveAll();
  return true;
}
/* 設定で大分類の名前を変えた（まとめた）とき：中分類・固定費の分も付け替える（kb-events.js の mRenameApply から） */
function kbRenameRef(kind, old, nn) {
  if (!KS) return;
  const st = kind === "cats" ? KS.subs : KS.msubs; // 中分類も新しい名前の下へ（同じ名前があればまとめる）
  st[nn] = [...new Set([...(st[nn] || []), ...(st[old] || [])])];
  delete st[old];
  /* 中分類の絵文字も新しい名前へ */
  const ic = KS[kind === "cats" ? "sicon" : "micon"] || {};
  Object.keys(ic).forEach(k => {
    const [c, s] = csSplit(k);
    if (c !== old) return;
    ic[csVal(nn, s)] ||= ic[k];
    delete ic[k];
  });
  KS.fixed.forEach(f => {
    if (kind === "cats" && f.cat === old) f.cat = nn;
    if (kind === "mets" && f.met === old) f.met = nn;
  });
  saveKS();
}
/* 明細・マスタ・家計簿の設定をまとめて保存（送るのは変わったところだけ） */
function kbSaveAll() {
  saveMasterLocal();
  saveKSLocal();
  save();
}
/* 設定で消す前の控え。返す関数を呼ぶと、明細・マスタ・家計簿の設定をその時に戻す（「元に戻す」用） */
function kbKeep() {
  const b = { items, j: JSON.stringify({ KS, MASTER }) };
  return () => {
    const o = JSON.parse(b.j);
    items = b.items;
    KS = o.KS;
    MASTER = o.MASTER;
    applyMaster();
    kbSaveAll();
    saveKS();
    saveMaster();
    render();
    if (!$("rulepanel").hidden) renderSettings();
    U.toast("元に戻しました");
  };
}

/* ===================== 固定費 =====================
  {id, n:名前, a:金額（毎回変わるものは最初の額）, cat, day:毎月何日（31=末日）, met, vary:毎回変わる, memo, last:入れ終わった月 YYYY-MM, until:この月で終わり}
  その日になると明細に入る（明細の ID は "fx-<id>-<月>" にして、2台で同時に入れても1件になるように）。
  毎回変わるものは前回の額で「仮」（kari）として入り、直すまで明細に「仮」が付く */
function fixedDate(m, day) {
  const [y, mm] = m.split("-").map(Number);
  const last = new Date(y, mm, 0).getDate();
  return `${m}-${String(Math.min(day, last)).padStart(2, "0")}`;
}
const fxItems = f => items.filter(i => i.fx === f.id).sort((a, b) => (a.date < b.date ? 1 : -1));
const fxAmount = f => (f.vary ? (fxItems(f)[0] || { amount: f.a }).amount : f.a);
const fxEnded = f => !!f.until && f.until < today().slice(0, 7);
function fxNext(f) {
  const m = f.last ? shiftM(f.last, 1) : today().slice(0, 7);
  if (f.until && m > f.until) return null;
  return fixedDate(m, f.day);
}
function fixedRun() {
  if (!KS || !KS.v) return false;
  const td = today(),
    cur = td.slice(0, 7);
  let n = 0;
  KS.fixed.forEach(f => {
    let m = f.last ? shiftM(f.last, 1) : cur;
    while (m <= cur && (!f.until || m <= f.until)) {
      const date = fixedDate(m, f.day);
      if (date > td) break;
      const id = `fx-${f.id}-${m}`;
      if (!items.some(i => i.id === id)) {
        const it = { id, date, amount: fxAmount(f), category: f.cat, method: f.met, memo: f.n, fx: f.id };
        if (f.sub) it.sub = f.sub;
        if (f.msub) it.msub = f.msub;
        if (f.vary) it.kari = true;
        items.push(it);
        learn(it);
      }
      f.last = m;
      n++;
      m = shiftM(m, 1);
    }
  });
  if (n) {
    saveKSLocal();
    save();
  }
  return n > 0;
}
/* あとで請求が来る支払い方法か：設定（マスタの later）、決めていなければ名前から（クレカ・カード・後払い・チャージなど。デビット・プリペイドは除く） */
function isLater(n) {
  const x = MASTER.mets.find(y => y.n === n);
  if (x && typeof x.later === "boolean") return x.later;
  return /クレ|カード|後払|あと払|チャージ/.test(n || "") && !/デビット|プリペイド/.test(n);
}
/* 月度 p にこれから入る固定費のうち、口座・現金からすぐ出る分の合計 */
function fixedAhead(p) {
  const [s, e] = FIN.periodRange(p),
    td = today();
  let t = 0;
  KS.fixed.forEach(f => {
    if (isLater(f.met)) return;
    [p, shiftM(p, 1)].forEach(m => {
      const d = fixedDate(m, f.day);
      if (d < s || d > e || d <= td || (f.until && m > f.until) || (f.last && m <= f.last)) return;
      t += fxAmount(f);
    });
  });
  return t;
}
Object.assign(FIN.kb, {
  /* お金の流れ（flow.js）：口座・現金からすぐ出た額（立替の戻りは引く）・この月度にこれから入る固定費 */
  spentNow: p => sumOf(items.filter(i => inPeriod(i.date, p) && !isLater(i.method))),
  fixedAhead,
  /* カードの利用分の候補（支払いの編集）：支払い方法の名前が name の明細の、s〜e の件数と合計 */
  usedBy: (name, s, e) => {
    const l = items.filter(i => (i.msub || i.method) === name && i.date >= s && i.date <= e);
    return { n: l.length, sum: sumOf(l) };
  },
  laterHTML: () => MASTER.mets.map((x, k) => `<button type="button" class="u-chip${isLater(x.n) ? " on" : ""}" data-mlater="${k}" aria-pressed="${isLater(x.n)}">${esc(x.n)}</button>`).join(""),
});
/* 新しく登録したとき：今月度にもう過ぎた日の分も入れるか（past）で、どこから入れるかを決める */
function fixedStart(f, past) {
  const td = today(),
    cur = td.slice(0, 7),
    prev = shiftM(cur, -1),
    ps = FIN.periodRange(thisPeriod())[0];
  if (past) f.last = fixedDate(prev, f.day) >= ps ? shiftM(cur, -2) : prev;
  else f.last = fixedDate(cur, f.day) <= td ? cur : prev;
}
const kariItems = () => items.filter(i => i.kari).sort((a, b) => (a.date < b.date ? -1 : 1));
/* クラウドから読み込んだあと（kb.js の onRemote）：はじめての分類と固定費の自動入力 */
function kbAfterSync() {
  const a = kbSeed(),
    b = fixedRun();
  if (a || b) render();
}
/* 設定の一覧に出す一言 */
function fixSummary() {
  if (!KS) return "";
  const act = KS.fixed.filter(f => !fxEnded(f)),
    k = kariItems().length;
  return act.length ? `${act.length}件・月 ${yen(act.reduce((s, f) => s + fxAmount(f), 0))}${k ? `・仮 ${k}件` : ""}` : "まだありません";
}

/* ===================== 設定の画面（#st-kb2） ===================== */
const kx = {
  form: null, // 固定費の入力欄 {id, past, f}
  armed: null,
  exp: { secs: { cats: true, mets: true, fixed: true, items: true }, per: "all", pm: "", fmt: "json" },
};
function kb2Settings(pg) {
  const el = $("st-kb2");
  if (!el || !KS) return;
  el.innerHTML = pg === "kexp" ? expHTML() : pg === "sub" ? subHTML() : fixHTML();
}
const kRe = () => kb2Settings(setting.tab);
const DAY_OPTS = v => Array.from({ length: 31 }, (_, k) => k + 1).map(d => `<option value="${d}"${d === v ? " selected" : ""}>${d === 31 ? "末日" : d + "日"}</option>`).join("");

function fixHTML() {
  const p = thisPeriod(),
    [ps, pe] = FIN.periodRange(p);
  const kari = kariItems();
  const kb = kari.length
    ? `<div class="setsec">仮のまま</div><div class="setgrp">${kari
        .map(
          i => `<div class="kxk"><div class="kxk-t"><b>${esc(i.memo)}</b><span class="mu">${md(i.date)} に前回の額 ${yen(i.amount)} で入った分</span></div><div class="kxk-r"><input type="number" inputmode="numeric" data-nocalc id="kxk-${esc(i.id)}" placeholder="届いた額" aria-label="${esc(i.memo)}の届いた額"><button type="button" class="u-btn pri" data-kxkfix="${esc(i.id)}">直す</button><button type="button" class="u-btn txt" data-kxkok="${esc(i.id)}">この額で合っている</button></div></div>`,
        )
        .join("")}</div>`
    : "";
  const by = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const rows = KS.fixed
    .map(f => {
      const ended = fxEnded(f),
        nx = ended ? null : fxNext(f),
        got = fxItems(f).filter(i => i.date >= ps && i.date <= pe)[0];
      const st = ended || !nx ? `${f.until ? `${+f.until.slice(5)}月で終わり` : "終わり"}` : got ? `${md(got.date)} 入った${got.kari ? "（仮）" : ""}` : `${md(nx)} に入る`;
      return {
        key: ended || !nx ? "9" : nx,
        html: `<button type="button" class="setrow kxf${ended ? " end" : ""}" data-kxf="${esc(f.id)}"><span class="kxf-d">${f.day === 31 ? "末" : f.day}<small>日</small></span><span class="setl"><b>${esc(f.n)}</b><small class="mu">${esc([catLabel(f.cat, f.sub), metLabel(f.met, f.msub), f.vary ? "毎回変わる" : ""].filter(Boolean).join("・"))}</small></span><span class="setv"><b class="num">${yen(fxAmount(f))}</b><small class="mu">${st}</small></span>${SET_CV}</button>`,
      };
    })
    .sort((a, b) => by(a.key, b.key))
    .map(x => x.html)
    .join("");
  const act = KS.fixed.filter(f => !fxEnded(f));
  const tot = act.reduce((s, f) => s + fxAmount(f), 0);
  return `${kb}
  ${KS.fixed.length ? `<div class="setsec">登録したもの<span class="kxtot">月 ${yen(tot)}</span></div><div class="setgrp">${rows}</div>` : ""}
  ${kx.form ? fixFormHTML() : `<div class="row mt8"><button type="button" class="u-btn pri grow" data-kxnew="1">＋ 固定費を追加</button></div>`}`;
}
function fixFormHTML() {
  const s = kx.form,
    f = s.f,
    orig = s.id ? KS.fixed.find(x => x.id === s.id) : null;
  return `<div class="rform kxform" id="kxform"><b>${s.id ? `「${esc(orig ? orig.n : "")}」を直す` : "固定費を追加"}</b>
  <div class="rv">
    <label class="full">名前<input type="text" data-kxf2="n" value="${esc(f.n)}" placeholder="例：家賃・携帯・電気" autocomplete="off"></label>
    <label>金額<input type="number" inputmode="numeric" data-nocalc data-kxf2="a" value="${esc(f.a)}" placeholder="${f.vary ? "前回の額" : "毎月の額"}"></label>
    <label>毎月<select data-kxf2="day">${DAY_OPTS(Number(f.day))}</select></label>
    <label class="full kxck"><input type="checkbox" class="ck" data-kxvary${f.vary ? " checked" : ""}> 毎回額が変わる（前回の額で「仮」として入れる）</label>
    <label class="full">分類<select data-kxf2="cs">${csOpts(f.cat, f.sub)}</select></label>
    <label>支払い方法<select data-kxf2="ms">${msOpts(f.met, f.msub)}</select></label>
    <label class="full">メモ<input type="text" data-kxf2="memo" value="${esc(f.memo)}" placeholder="なくてもよい" autocomplete="off"></label>
    ${s.id ? "" : `<label class="full kxck"><input type="checkbox" class="ck" data-kxpast${s.past ? " checked" : ""}> 今月度にもう過ぎた日の分も入れる</label>`}
  </div>
  <div class="row"><button type="button" class="u-btn pri grow" data-kxsave="1">${s.id ? "保存する" : "登録する"}</button><button type="button" class="u-btn txt" data-kxno="1">やめる</button></div>
  ${
    s.id
      ? `<div class="row kxfoot"><button type="button" class="u-btn txt" data-kxend="1">${orig && orig.until ? (fxEnded(orig) ? "再開する" : `${+orig.until.slice(5)}月で終わり（取り消す）`) : "今月で終わりにする"}</button><button type="button" class="u-btn danger" data-kxdel="1">削除</button></div>`
      : ""
  }</div>`;
}
function fixOpen(id) {
  const f = id ? KS.fixed.find(x => x.id === id) : null;
  const last = [...items].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  kx.form = { id: f ? f.id : null, past: true, f: f ? { ...f } : { n: "", a: "", vary: false, cat: CATS[0], sub: subFirst(CATS[0]), day: Number(today().slice(8)), met: last && METHODS.includes(last.method) ? last.method : METHODS[0], msub: (last && METHODS.includes(last.method) && last.msub) || "", memo: "" } };
  kx.armed = null;
  kRe();
  const el = $("kxform");
  if (el) {
    el.scrollIntoView({ block: "nearest" });
    if (!id) el.querySelector('[data-kxf2="n"]').focus();
  }
}
function fixedSave() {
  const s = kx.form,
    f = s.f;
  const n = String(f.n || "").trim(),
    a = Math.round(Number(f.a) || 0);
  if (!n) return toast("名前を入れてください");
  if (!(a > 0)) return toast("金額を入れてください");
  if (!CATS.includes(f.cat)) return toast("分類を選んでください");
  if (!METHODS.includes(f.met)) return toast("支払い方法を選んでください");
  const r = { n, a, vary: !!f.vary, cat: f.cat, sub: subsOf(f.cat).includes(f.sub) ? f.sub : "", day: Math.min(31, Math.max(1, Number(f.day) || 1)), met: f.met, msub: msubsOf(f.met).includes(f.msub) ? f.msub : "", memo: String(f.memo || "").trim() };
  if (!KS.v) KS.v = 1; // 移行の前でも保存できるように
  if (s.id) Object.assign(KS.fixed.find(x => x.id === s.id), r);
  else {
    const x = { id: uid(), ...r };
    fixedStart(x, s.past);
    KS.fixed.push(x);
  }
  kx.form = null;
  saveKS();
  fixedRun();
  render();
  kRe();
  toast(s.id ? `「${n}」を保存しました` : `「${n}」を登録しました`);
}
/* 仮の額を直す（v が null なら、いまの額で合っている） */
function kariFix(id, v) {
  const i = items.find(x => x.id === id);
  if (!i) return;
  snap();
  items = items.map(x => {
    if (x.id !== id) return x;
    const y = { ...x };
    if (v != null) y.amount = v;
    delete y.kari;
    return y;
  });
  save();
  render();
  kRe();
  toast(`${i.memo} を ${yen(v != null ? v : i.amount)} にしました`, true);
}

/* ===================== 家計簿の書き出し ===================== */
const expPeriods = () => [...new Set(items.map(i => FIN.periodOf(i.date)))].sort().reverse();
function expItems() {
  const e = kx.exp;
  if (e.per === "cur") return items.filter(i => inPeriod(i.date, thisPeriod()));
  if (e.per === "pick") return items.filter(i => inPeriod(i.date, e.pm || thisPeriod()));
  return items.slice();
}
function expHTML() {
  const e = kx.exp,
    ps = expPeriods();
  if (!e.pm) e.pm = ps[0] || thisPeriod();
  const ck = (k, t, n) => `<label class="setrow kxck"><input type="checkbox" class="ck" data-kxs="${k}"${e.secs[k] ? " checked" : ""}><span class="setl">${t}</span><span class="setv">${n}</span></label>`;
  const rd = (name, k, v, t) => `<label class="setrow kxck"><input type="radio" name="${name}" data-${name}="${k}"${v === k ? " checked" : ""}><span class="setl">${t}</span></label>`;
  return `<div class="setsec">入れるもの</div>
  <div class="setgrp">${ck("cats", "分類（中分類・予算も）", CATS.length)}${ck("mets", "支払い方法", METHODS.length)}${ck("fixed", "固定費", KS.fixed.length)}${ck("items", "明細", `${expItems().length.toLocaleString("ja-JP")}件`)}</div>
  <div class="setsec">明細の期間</div>
  <div class="setgrp">${rd("kxper", "all", e.per, "全部")}${rd("kxper", "cur", e.per, `今の月（${FIN.periodLabel(thisPeriod())}）`)}${rd("kxper", "pick", e.per, "月度を選ぶ")}${
    e.per === "pick" ? `<div class="setrow static"><select data-kxpm aria-label="月度">${ps.map(p => `<option value="${p}"${p === e.pm ? " selected" : ""}>${FIN.periodLabel(p)}</option>`).join("")}</select></div>` : ""
  }</div>
  <div class="setsec">形式</div>
  <div class="setgrp">${rd("kxfmt", "json", e.fmt, "JSON（全部入り）")}${rd("kxfmt", "csv", e.fmt, "CSV（明細だけ。表計算ソフトで開く用）")}</div>
  <div class="row mt8"><button type="button" class="u-btn pri grow" data-kxgo="1">${e.fmt === "csv" ? "CSV" : "JSON"}で書き出す</button></div>`;
}
function expData() {
  const e = kx.exp,
    out = { app: "おかね手帳", kind: "家計簿の書き出し", v: 2, at: new Date().toISOString(), payday: FIN.paydayNum(), period: { now: thisPeriod(), range: FIN.periodRange(thisPeriod()) } };
  if (e.secs.cats) out.categories = MASTER.cats.map(x => ({ name: x.n, icon: x.e, budget: x.b || null, subs: subsOf(x.n) }));
  if (e.secs.mets) out.methods = MASTER.mets.map(x => ({ name: x.n, icon: x.e, subs: msubsOf(x.n) }));
  if (e.secs.fixed) out.fixed = KS.fixed.map(f => ({ id: f.id, name: f.n, amount: f.a, varies: f.vary, category: f.cat, sub: f.sub || null, method: f.met, methodSub: f.msub || null, day: f.day, memo: f.memo, last: f.last || null, until: f.until || null }));
  if (e.secs.items) {
    out.itemsPeriod = e.per === "all" ? "all" : e.per === "cur" ? thisPeriod() : e.pm;
    out.items = expItems()
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
      .map(i => {
        const o = { id: i.id, date: i.date, period: FIN.periodOf(i.date), amount: i.amount, category: i.category, sub: i.sub || "", method: i.method, methodSub: i.msub || "", memo: i.memo && i.memo !== i.category ? i.memo : "" };
        if (i.shop) o.shop = i.shop;
        if (i.fx) o.fixed = i.fx;
        if (i.kari) o.kari = true;
        if (i.rid) o.receipt = i.rid;
        return o;
      });
  }
  return out;
}
function expCSV() {
  const q = v => {
    const s = String(v == null ? "" : v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["日付", "月度", "金額", "大分類", "中分類", "支払い方法", "支払い方法の中分類", "メモ", "仮", "固定費"];
  const rows = expItems()
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map(i => [i.date, FIN.periodOf(i.date), i.amount, i.category, i.sub || "", i.method, i.msub || "", i.memo && i.memo !== i.category ? i.memo : "", i.kari ? "仮" : "", i.fx ? (KS.fixed.find(f => f.id === i.fx) || {}).n || "" : ""]);
  return "﻿" + [head, ...rows].map(r => r.map(q).join(",")).join("\r\n");
}
function expGo() {
  const e = kx.exp;
  if (!Object.values(e.secs).some(Boolean)) return toast("入れるものを選んでください");
  const text = e.fmt === "csv" ? expCSV() : JSON.stringify(expData(), null, 1);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: e.fmt === "csv" ? "text/csv" : "application/json" }));
  a.download = `okane-kakeibo-${today()}.${e.fmt}`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
  toast("書き出しました");
}

/* ===================== 操作 ===================== */
/* 明細の上の「仮のまま」から開く */
document.addEventListener("click", e => {
  if (e.target.closest("[data-kxopen]")) openRules("fix");
});
document.addEventListener("click", e => {
  const b = e.target.closest("#st-kb2 button");
  if (!b) return;
  const d = b.dataset;
  if (d.kxnew) return fixOpen(null);
  if (d.kxf) return fixOpen(d.kxf);
  if (d.kxno) {
    kx.form = null;
    return kRe();
  }
  if (d.kxsave) return fixedSave();
  if (d.kxend) {
    const o = KS.fixed.find(x => x.id === kx.form.id);
    if (!o) return;
    if (o.until) {
      delete o.until;
      toast(`「${o.n}」をまた入るようにしました`);
    } else {
      o.until = today().slice(0, 7);
      toast(`「${o.n}」は今月で終わりにしました（来月から入りません）`);
    }
    kx.form = null;
    saveKS();
    fixedRun();
    render();
    return kRe();
  }
  if (d.kxdel) {
    if (kx.armed !== "del") {
      kx.armed = "del";
      b.textContent = "もう一度押すと削除";
      b.classList.add("armed");
      return;
    }
    const o = KS.fixed.find(x => x.id === kx.form.id);
    const undo = kbKeep();
    KS.fixed = KS.fixed.filter(x => x.id !== kx.form.id);
    kx.form = null;
    saveKS();
    kRe();
    return U.toast(`「${o ? o.n : ""}」を削除しました（今までの明細は残ります）`, { undo });
  }
  if (d.kxkfix) {
    const el = $("kxk-" + d.kxkfix),
      v = Math.round(Number(el && el.value) || 0);
    if (!(v > 0)) return toast("届いた額を入れてください");
    return kariFix(d.kxkfix, v);
  }
  if (d.kxkok) return kariFix(d.kxkok, null);
  if (d.kxgo) return expGo();
});
document.addEventListener("input", e => {
  const t = e.target;
  if (!t.closest("#st-kb2") || !kx.form) return;
  if (t.dataset.kxf2 !== undefined) kx.form.f[t.dataset.kxf2] = t.value;
});
document.addEventListener("change", e => {
  const t = e.target,
    d = t.dataset || {};
  if (!t.closest || !t.closest("#st-kb2")) return;
  if (kx.form) {
    if (d.kxf2 === "cs") [kx.form.f.cat, kx.form.f.sub] = csSplit(t.value);
    else if (d.kxf2 === "ms") [kx.form.f.met, kx.form.f.msub] = csSplit(t.value);
    else if (d.kxf2 !== undefined) kx.form.f[d.kxf2] = d.kxf2 === "day" ? Number(t.value) : t.value;
    if (d.kxvary !== undefined) {
      kx.form.f.vary = t.checked;
      return kRe();
    }
    if (d.kxpast !== undefined) kx.form.past = t.checked;
  }
  if (d.kxs) kx.exp.secs[d.kxs] = t.checked;
  if (d.kxper) kx.exp.per = d.kxper;
  if (d.kxfmt) kx.exp.fmt = d.kxfmt;
  if (d.kxpm !== undefined) kx.exp.pm = t.value;
  if (d.kxs || d.kxper || d.kxfmt || d.kxpm !== undefined) kRe();
});

/* ===================== 設定：中分類（大分類ごと。分類と支払い方法の両方） =====================
  設定の「分類」「支払い方法」で大分類の行の「中分類 ›」を押すと開く。追加・名前の変更（同じ名前ならまとめる）・並べ替え・削除（明細は選んだ中分類へ移す）
  kx.subK：cats（分類。明細の category / sub、KS.subs）か mets（支払い方法。明細の method / msub、KS.msubs） */
kx.subOf = "";
kx.subK = "cats";
kx.sdel = null; // 削除の確認 {old, to}
const SUBK = {
  cats: { list: () => CATS, store: () => KS.subs, ik: "category", is: "sub", fk: "cat", fs: "sub", fc: "c", fsub: "s" },
  mets: { list: () => METHODS, store: () => KS.msubs, ik: "method", is: "msub", fk: "met", fs: "msub", fc: "m", fsub: "ms" },
};
const sk = () => SUBK[kx.subK] || SUBK.cats;
const subList = c => sk().store()[c] || [];
const subCnt = (c, s) => {
  const k = sk();
  return items.filter(i => i[k.ik] === c && (s ? i[k.is] === s : !i[k.is] || !subList(c).includes(i[k.is]))).length;
};
function subHTML() {
  const c = kx.subOf;
  if (!sk().list().includes(c)) return `<div class="mu">見つかりません。</div>`;
  const L = subList(c),
    none = subCnt(c, ""),
    met = kx.subK === "mets";
  const rows = L.map(
    (sb, k) => `<div class="setrow static kxs-r" data-sortrow data-si="${k}">${GRIP("kbsub")}<label class="kxs-icw"><span class="lic" style="${hs(c)}" aria-hidden="true">${esc([...c][0])}</span><input type="text" class="kxs-ic" data-kxsic="${esc(sb)}" value="${esc((met ? micOf : sicOf)(c, sb))}" placeholder=" " maxlength="4" aria-label="${esc(sb)}の絵文字" autocomplete="off"></label><input type="text" class="kxs-n" data-kxsn="${k}" value="${esc(sb)}" aria-label="中分類の名前"><span class="kxs-c mu">${subCnt(c, sb)}件</span><button type="button" class="u-btn sm txt danger" data-kxsdel="${k}">削除</button></div>`,
  ).join("");
  const dl = kx.sdel;
  const conf = dl
    ? `<div class="mcf">「${esc(dl.old)}」を削除します。明細 ${subCnt(c, dl.old)}件を移す先<label class="mcto"><select id="kxsto">${[...L.filter(x => x !== dl.old), ""].map(x => `<option value="${esc(x)}"${x === dl.to ? " selected" : ""}>${x ? esc(x) : "中分類なし"}</option>`).join("")}</select></label><div class="row"><button type="button" class="u-btn pri danger" data-kxsok="1">移して削除する</button><button type="button" class="u-btn txt" data-kxsno="1">やめる</button></div></div>`
    : "";
  return `<div class="setgrp"><div class="kxs-l">${rows}</div>${rows ? "" : `<div class="setrow static"><span class="setl mu">中分類はありません</span></div>`}${none ? `<div class="setrow static kxs-r kxs-none"><span class="mgrip kxs-gh" aria-hidden="true">⠿</span><span class="kxs-icw kxs-gh" aria-hidden="true"></span><span class="kxs-n mu">中分類なし</span><span class="kxs-c mu">${none}件</span><span class="u-btn sm txt kxs-gh" aria-hidden="true">削除</span></div>` : ""}</div>
  ${conf}
  <div class="madd setadd"><input type="text" id="kxsadd" placeholder="新しい中分類の名前" aria-label="新しい中分類の名前" autocomplete="off"><button type="button" class="u-btn" data-kxsaddb="1">＋ 追加</button></div>`;
}
/* 明細・固定費の中分類を付け替える（to が "" なら中分類なし） */
function subMoveRefs(c, old, to) {
  const K = sk();
  let k = 0;
  items = items.map(i => {
    if (i[K.ik] !== c || i[K.is] !== old) return i;
    k++;
    const x = { ...i, [K.is]: to };
    if (!to) delete x[K.is];
    return x;
  });
  KS.fixed.forEach(f => f[K.fk] === c && f[K.fs] === old && (f[K.fs] = to));
  const ic = KS[kx.subK === "mets" ? "micon" : "sicon"];
  if (ic) {
    const a = csVal(c, old), b = csVal(c, to);
    if (to && ic[a] && !ic[b]) ic[b] = ic[a];
    delete ic[a];
  }
  if (entry.open && entry.d[K.ik] === c && entry.d[K.is] === old) entry.d[K.is] = to;
  if (ledger.filter[K.fc] === c && ledger.filter[K.fsub] === old) ledger.filter[K.fsub] = to;
  return k;
}
function subSave() {
  kbSaveAll();
  render();
  kRe();
}
const subSet = (c, L) => (sk().store()[c] = L);
function subRename(k, nn) {
  const c = kx.subOf,
    L = subSet(c, subList(c).slice()),
    old = L[k];
  nn = String(nn || "").trim();
  if (old == null || nn === old) return;
  if (!nn) {
    toast("名前を空にはできません");
    return kRe();
  }
  const ex = L.includes(nn);
  const n = subMoveRefs(c, old, nn);
  if (ex) L.splice(k, 1);
  else L[k] = nn;
  subSave();
  toast(ex ? `「${old}」を「${nn}」にまとめました（明細 ${n}件）` : `「${old}」を「${nn}」に変えました（明細 ${n}件）`);
}
function subDelete(old, to) {
  const undo = kbKeep();
  const c = kx.subOf,
    L = subSet(c, subList(c).filter(x => x !== old));
  const n = subMoveRefs(c, old, to);
  kx.sdel = null;
  subSave();
  U.toast(`「${old}」を削除しました${n ? `（明細 ${n}件を${to ? `「${to}」` : "中分類なし"}に）` : ""}`, { undo });
  return L;
}
function subAdd() {
  const el = $("kxsadd"),
    n = String((el && el.value) || "").trim(),
    c = kx.subOf;
  if (!n) return toast("名前を入れてください");
  const L = subSet(c, subList(c).slice());
  if (L.includes(n)) return toast(`「${n}」はもうあります`);
  L.push(n);
  subSave();
  toast(`「${n}」を足しました`);
  const a = $("kxsadd");
  if (a) a.focus();
}
document.addEventListener("click", e => {
  const o = e.target.closest("[data-subof]");
  if (o) {
    kx.subOf = o.dataset.subof;
    kx.subK = o.dataset.subk === "mets" ? "mets" : "cats";
    kx.sdel = null;
    setting.tab = "sub";
    renderSettings();
    scrollTo(0, 0);
    return;
  }
  const b = e.target.closest("#st-kb2 button");
  if (!b || setting.tab !== "sub") return;
  const d = b.dataset,
    c = kx.subOf;
  if (d.kxsdel) {
    const old = subList(c)[+d.kxsdel];
    if (!subCnt(c, old)) return arm("ks" + c + old, b, "もう一度押すと削除") || subDelete(old, "");
    kx.sdel = { old, to: subList(c).find(x => x !== old && /^その他/.test(x)) || subList(c).find(x => x !== old) || "" };
    kRe();
  } else if (d.kxsok && kx.sdel) subDelete(kx.sdel.old, kx.sdel.to);
  else if (d.kxsno) {
    kx.sdel = null;
    kRe();
  } else if (d.kxsaddb) subAdd();
});
/* 中分類の並び替え：⠿を押さえたまま上下に動かす（分類・支払い方法と同じしくみ。ui.js の GRIP） */
SORT_DONE.kbsub = (box, rows) => {
  const c = kx.subOf,
    L = subList(c);
  const nl = rows.map(x => L[+x.dataset.si]).filter(x => x != null);
  if (nl.length === L.length && nl.some((x, k) => x !== L[k])) {
    subSet(c, nl);
    saveKS();
    render();
  }
  kRe();
};
document.addEventListener("change", e => {
  const t = e.target;
  if (!t.closest || !t.closest("#st-kb2") || setting.tab !== "sub") return;
  if (t.dataset.kxsn !== undefined) subRename(+t.dataset.kxsn, t.value);
  else if (t.id === "kxsto" && kx.sdel) kx.sdel.to = t.value;
  else if (t.dataset.kxsic !== undefined) {
    /* 中分類の絵文字：空にすると大分類の頭文字にもどる */
    const k = csVal(kx.subOf, t.dataset.kxsic), v = [...t.value.trim()].slice(0, 4).join("");
    const f = kx.subK === "mets" ? "micon" : "sicon";
    KS[f] = KS[f] || {};
    if (v) KS[f][k] = v;
    else delete KS[f][k];
    saveKS();
    render();
    kRe();
  }
});
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
  if (e.target.id === "kxsadd") {
    e.preventDefault();
    subAdd();
  } else if (e.target.dataset && (e.target.dataset.kxsn !== undefined || e.target.dataset.kxsic !== undefined)) e.target.blur();
});

/* クラウドに接続できなかったとき（kb.js の initSync）は、ここで自動入力する */
if (window.kbNoCloud) kbAfterSync();
