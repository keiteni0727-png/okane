/* ===================== 家計簿の設定に足したもの =====================
  ・毎月決まって出るお金：家賃・携帯などを登録すると、その日に明細へ自動で入る。毎回変わるもの（電気・ガス）は前回の額で「仮」として入り、届いたら直す
  ・家計簿の書き出し：分類・支払い方法・毎月決まって出るお金・明細を1つのファイル（JSON / CSV）に
  ・はじめての移行：分類をたたき台にそろえる（前の名前は合わせ、足りない分類を足す）
  画面は設定（歯車）の中。データは kb.js の KS（家計簿の設定。マスタとは別の文書）と items（明細）。
  KS の小分類（subs）・印（look）・種類（kinds, mkind）・見張り（watch）は前の版の名残で、今は使わない */

/* ===================== はじめての移行（分類をたたき台にそろえる） ===================== */
/* [分類, 前の名前] */
const KB_DRAFT = [
  ["食費", []],
  ["外食", []],
  ["日用品", []],
  ["住まい", []],
  ["光熱費", []],
  ["通信費", []],
  ["サブスク", []],
  ["交通費", []],
  ["美容・衣服", ["美容/衣服"]],
  ["医療費", []],
  ["娯楽・交際", ["娯楽"]],
  ["その他", []],
];
/* 分類の名前を変える（同じ名前があればまとめる）。明細・ルール・決まって出るお金も付け替える */
function catRenameCore(old, nn) {
  const L = MASTER.cats,
    idx = L.findIndex(x => x.n === old),
    ex = L.findIndex(x => x.n === nn);
  if (idx < 0 || old === nn) return 0;
  let k = 0;
  items = items.map(i => (i.category === old ? (k++, { ...i, category: nn }) : i));
  rules = rules.map(r => {
    const x = JSON.parse(JSON.stringify(r));
    if (x.cat === old) x.cat = nn;
    if (x.from === old) x.from = nn;
    if (x.to === old) x.to = nn;
    if (x.set && x.set.category === old) x.set.category = nn;
    return x;
  });
  if (ex >= 0) {
    if (!L[ex].b && L[idx].b) L[ex].b = L[idx].b;
    L.splice(idx, 1);
  } else L[idx].n = nn;
  kbRenameRef("cats", old, nn);
  applyMaster();
  return k;
}
/* 設定で分類・支払い方法の名前を変えた（まとめた）とき：決まって出るお金の分も付け替える（kb-events.js の mRenameApply から） */
function kbRenameRef(kind, old, nn) {
  if (!KS) return;
  let ch = false;
  KS.fixed.forEach(f => {
    if (kind === "cats" && f.cat === old) (f.cat = nn), (ch = true);
    if (kind === "mets" && f.met === old) (f.met = nn), (ch = true);
  });
  if (ch) saveKS();
}
function kbMigrate() {
  if (!KS || KS.v >= 1) return false;
  KB_DRAFT.forEach(([n, alias]) => {
    if (CATS.includes(n)) return;
    const a = alias.find(x => CATS.includes(x));
    if (a) catRenameCore(a, n);
    else MASTER.cats.push(mkE(n));
  });
  /* 並び：たたき台の順 → ほかの分類 → その他 */
  const order = KB_DRAFT.map(d => d[0]);
  const draft = order.filter(n => n !== "その他").map(n => MASTER.cats.find(x => x.n === n));
  const rest = MASTER.cats.filter(x => !order.includes(x.n));
  MASTER.cats = [...draft, ...rest, MASTER.cats.find(x => x.n === "その他")].filter(Boolean);
  applyMaster();
  KS.v = 1;
  kbSaveAll();
  return true;
}
/* 明細・マスタ・ルール・家計簿の設定をまとめて保存（送るのは変わったところだけ） */
function kbSaveAll() {
  saveMasterLocal();
  saveRulesLocal();
  saveKSLocal();
  save();
}

/* ===================== 毎月決まって出るお金 =====================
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
/* クラウドから読み込んだあと（kb.js の onRemote）：移行と自動入力 */
function kbAfterSync() {
  const a = kbMigrate(),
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
  form: null, // 決まって出るお金の入力欄 {id, past, f}
  armed: null,
  exp: { secs: { cats: true, mets: true, fixed: true, items: true }, per: "all", pm: "", fmt: "json" },
};
function kb2Settings(pg) {
  const el = $("st-kb2");
  if (!el || !KS) return;
  el.innerHTML = pg === "kexp" ? expHTML() : fixHTML();
}
const kRe = () => kb2Settings(setting.tab);
const optsOf = (arr, v) => arr.map(x => `<option${x === v ? " selected" : ""}>${esc(x)}</option>`).join("");
const DAY_OPTS = v => Array.from({ length: 31 }, (_, k) => k + 1).map(d => `<option value="${d}"${d === v ? " selected" : ""}>${d === 31 ? "末日" : d + "日"}</option>`).join("");

function fixHTML() {
  const p = thisPeriod(),
    [ps, pe] = FIN.periodRange(p);
  const kari = kariItems();
  const kb = kari.length
    ? `<div class="setsec">仮のまま（届いた額に直してください）</div><div class="setgrp">${kari
        .map(
          i => `<div class="kxk"><div class="kxk-t"><b>${esc(i.memo)}</b><span class="mu">${md(i.date)} に前回の額 ${yen(i.amount)} で入った分</span></div><div class="kxk-r"><input type="number" inputmode="numeric" data-nocalc id="kxk-${esc(i.id)}" placeholder="届いた額" aria-label="${esc(i.memo)}の届いた額"><button type="button" class="pri" data-kxkfix="${esc(i.id)}">直す</button><button type="button" class="ghost" data-kxkok="${esc(i.id)}">この額で合っている</button></div></div>`,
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
        html: `<button type="button" class="setrow kxf${ended ? " end" : ""}" data-kxf="${esc(f.id)}"><span class="kxf-d">${f.day === 31 ? "末" : f.day}<small>日</small></span><span class="setl"><b>${esc(f.n)}</b><small class="mu">${esc([f.cat, f.met, f.vary ? "毎回変わる" : ""].filter(Boolean).join("・"))}</small></span><span class="setv"><b class="num">${yen(fxAmount(f))}</b><small class="mu">${st}</small></span>${SET_CV}</button>`,
      };
    })
    .sort((a, b) => by(a.key, b.key))
    .map(x => x.html)
    .join("");
  const act = KS.fixed.filter(f => !fxEnded(f));
  const tot = act.reduce((s, f) => s + fxAmount(f), 0);
  return `<div class="mu st-desc">家賃・携帯・サブスクのように毎月出るお金を登録すると、その日に明細へ自動で入ります。電気・ガスのように毎回変わるものは、前回の額で「仮」として入ります（明細に「仮」と付きます）。</div>
  ${kb}
  ${KS.fixed.length ? `<div class="setsec">登録したもの<span class="kxtot">月 ${yen(tot)}</span></div><div class="setgrp">${rows}</div>` : ""}
  ${kx.form ? fixFormHTML() : `<div class="row mt8"><button type="button" class="pri grow" data-kxnew="1">＋ 決まって出るお金を追加</button></div>`}`;
}
function fixFormHTML() {
  const s = kx.form,
    f = s.f,
    orig = s.id ? KS.fixed.find(x => x.id === s.id) : null;
  return `<div class="rform kxform" id="kxform"><b>${s.id ? `「${esc(orig ? orig.n : "")}」を直す` : "決まって出るお金を追加"}</b>
  <div class="rv">
    <label class="full">名前<input type="text" data-kxf2="n" value="${esc(f.n)}" placeholder="例：家賃・携帯・電気" autocomplete="off"></label>
    <label>金額<input type="number" inputmode="numeric" data-nocalc data-kxf2="a" value="${esc(f.a)}" placeholder="${f.vary ? "前回の額" : "毎月の額"}"></label>
    <label>毎月<select data-kxf2="day">${DAY_OPTS(Number(f.day))}</select></label>
    <label class="full kxck"><input type="checkbox" class="ck" data-kxvary${f.vary ? " checked" : ""}> 毎回額が変わる（前回の額で「仮」として入れる）</label>
    <label>分類<select data-kxf2="cat">${optsOf(CATS, f.cat)}</select></label>
    <label>支払い方法<select data-kxf2="met">${optsOf(METHODS, f.met)}</select></label>
    <label class="full">メモ<input type="text" data-kxf2="memo" value="${esc(f.memo)}" placeholder="なくてもよい" autocomplete="off"></label>
    ${s.id ? "" : `<label class="full kxck"><input type="checkbox" class="ck" data-kxpast${s.past ? " checked" : ""}> 今月度にもう過ぎた日の分も入れる</label>`}
  </div>
  <div class="row"><button type="button" class="pri grow" data-kxsave="1">${s.id ? "保存する" : "登録する"}</button><button type="button" class="ghost" data-kxno="1">やめる</button></div>
  ${
    s.id
      ? `<div class="row kxfoot"><button type="button" class="ghost" data-kxend="1">${orig && orig.until ? (fxEnded(orig) ? "再開する" : `${+orig.until.slice(5)}月で終わり（取り消す）`) : "今月で終わりにする"}</button><button type="button" class="ghost delbtn" data-kxdel="1">消す</button></div><div class="mu">「終わりにする」は来月から入らなくなるだけで、今までの明細は残ります。消しても今までの明細は残ります。</div>`
      : ""
  }</div>`;
}
function fixOpen(id) {
  const f = id ? KS.fixed.find(x => x.id === id) : null;
  const last = [...items].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  kx.form = { id: f ? f.id : null, past: true, f: f ? { ...f } : { n: "", a: "", vary: false, cat: CATS[0], day: Number(today().slice(8)), met: last && METHODS.includes(last.method) ? last.method : METHODS[0], memo: "" } };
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
  const r = { n, a, vary: !!f.vary, cat: f.cat, sub: "", day: Math.min(31, Math.max(1, Number(f.day) || 1)), met: f.met, memo: String(f.memo || "").trim() };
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
  return `<div class="mu st-desc">家計簿の設定と明細を1つのファイルにまとめます。</div>
  <div class="setsec">入れるもの</div>
  <div class="setgrp">${ck("cats", "分類（予算も）", CATS.length)}${ck("mets", "明細の支払い方法", METHODS.length)}${ck("fixed", "毎月決まって出るお金", KS.fixed.length)}${ck("items", "明細", `${expItems().length.toLocaleString("ja-JP")}件`)}</div>
  <div class="setsec">明細の期間</div>
  <div class="setgrp">${rd("kxper", "all", e.per, "全部")}${rd("kxper", "cur", e.per, `今の月度（${FIN.periodLabel(thisPeriod())}）`)}${rd("kxper", "pick", e.per, "月度を選ぶ")}${
    e.per === "pick" ? `<div class="setrow static"><select data-kxpm aria-label="月度">${ps.map(p => `<option value="${p}"${p === e.pm ? " selected" : ""}>${FIN.periodLabel(p)}</option>`).join("")}</select></div>` : ""
  }</div>
  <div class="setsec">形式</div>
  <div class="setgrp">${rd("kxfmt", "json", e.fmt, "JSON（全部入り）")}${rd("kxfmt", "csv", e.fmt, "CSV（明細だけ。表計算ソフトで開く用）")}</div>
  <div class="row mt8"><button type="button" class="pri grow" data-kxgo="1">okane-kakeibo-${today()}.${e.fmt} を書き出す</button></div>`;
}
function expData() {
  const e = kx.exp,
    out = { app: "おかね手帳", kind: "家計簿の書き出し", v: 2, at: new Date().toISOString(), payday: FIN.paydayNum(), period: { now: thisPeriod(), range: FIN.periodRange(thisPeriod()) } };
  if (e.secs.cats) out.categories = MASTER.cats.map(x => ({ name: x.n, icon: x.e, budget: x.b || null }));
  if (e.secs.mets) out.methods = MASTER.mets.map(x => ({ name: x.n, icon: x.e, card: x.card || null }));
  if (e.secs.fixed) out.fixed = KS.fixed.map(f => ({ id: f.id, name: f.n, amount: f.a, varies: f.vary, category: f.cat, method: f.met, day: f.day, memo: f.memo, last: f.last || null, until: f.until || null }));
  if (e.secs.items) {
    out.itemsPeriod = e.per === "all" ? "all" : e.per === "cur" ? thisPeriod() : e.pm;
    out.items = expItems()
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
      .map(i => {
        const o = { id: i.id, date: i.date, period: FIN.periodOf(i.date), amount: i.amount, category: i.category, method: i.method, memo: i.memo && i.memo !== i.category ? i.memo : "" };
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
  const head = ["日付", "月度", "金額", "分類", "支払い方法", "メモ", "仮", "決まって出るお金"];
  const rows = expItems()
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map(i => [i.date, FIN.periodOf(i.date), i.amount, i.category, i.method, i.memo && i.memo !== i.category ? i.memo : "", i.kari ? "仮" : "", i.fx ? (KS.fixed.find(f => f.id === i.fx) || {}).n || "" : ""]);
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
      b.textContent = "もう一度押すと消す";
      b.classList.add("armed");
      return;
    }
    const o = KS.fixed.find(x => x.id === kx.form.id);
    KS.fixed = KS.fixed.filter(x => x.id !== kx.form.id);
    kx.form = null;
    saveKS();
    kRe();
    return toast(`「${o ? o.n : ""}」を消しました（今までの明細は残ります）`);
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
    if (d.kxf2 !== undefined) kx.form.f[d.kxf2] = d.kxf2 === "day" ? Number(t.value) : t.value;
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

/* クラウドに接続できなかったとき（kb.js の initSync）は、ここで移行・自動入力する */
if (window.kbNoCloud) kbAfterSync();
