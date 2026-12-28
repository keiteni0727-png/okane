/* ===================== 描画 ===================== */
/* ---------- 画面の切り替え ---------- */
let prevPay = false;
function setTab(t, fromPop) {
  if (t === "kb") t = KBV.includes(lsRaw(KKB)) ? lsRaw(KKB) : "list"; // 家計簿は前回の画面を開く
  if (t === "pay") t = PAYV.includes(lsRaw(KPAY)) ? lsRaw(KPAY) : "home"; // 支払いは前回の画面（支払い・返済・計画）を開く
  /* 下のメニューは「家計簿」と「支払い」の2つ。ホームと食費の画面はなくした */
  if (t === "dash" || t === "food" || t === "an") t = "list";
  if (t === "budget" && matchMedia("(min-width:900px)").matches) t = "list"; // PCは明細の右に予算を出すので、予算だけの画面は持たない
  if (t === "rules") {
    openRules();
    return;
  }
  closePanels();
  /* ページの履歴：ホームから開くたびに積む（明細とグラフの切り替えは積まずに置きかえる） */
  if (!fromPop && view.tab !== t) {
    const st = history.state || { d: 0 };
    if ((KBV.includes(t) && KBV.includes(view.tab)) || (PAYV.includes(t) && PAYV.includes(view.tab))) history.replaceState({ t, d: st.d || 0 }, "");
    else if (KBV.includes(t) || PAYV.includes(t)) history.replaceState({ t, d: 0 }, ""); // 下のメニュー（家計簿・支払い）は積まない
    else history.pushState({ t, d: (st.d || 0) + 1 }, "");
  }
  if (t === "rules" && view.tab !== "rules") view.prevTab = view.tab;
  view.tab = t;
  document.body.dataset.tab = t;
  markTabs(t);
  gearPressed(String(t === "rules"));
  if (t !== "rules") lsSet(KTAB, t, true);
  if (KBV.includes(t)) lsSet(KKB, t, true);
  if (PAYV.includes(t)) lsSet(KPAY, t, true);
  const wasPay = prevPay;
  prevPay = PAYT.includes(t);
  if (prevPay && !wasPay && FIN.pay.enter) FIN.pay.enter();
  FIN.pay.show && FIN.pay.show(PAYT.includes(t) ? t : "none");
  scrollTo(0, 0);
  if ($("month")) renderMonthBar();
}
/* メニュー（PCは上の帯の 家計簿｜支払い・スマホは下のドック）と、中の切り替えで、いまの画面に印をつける。上の帯にはまとまりの名前（家計簿／支払い） */
function markTabs(t) {
  markCurrent(".anseg [data-tab], .pseg [data-tab]", "tab", t);
  const g = KBV.includes(t) ? "kb" : "pay";
  document.querySelectorAll(".htab [data-tab], .tabbar [data-tab]").forEach(b => (b.dataset.tab === g ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  const ic = document.querySelector(`.tabbar [data-tab="${g}"] svg`);
  const hc = $("hcur");
  if (hc && ic) hc.innerHTML = `<span class="mic" aria-hidden="true">${ic.outerHTML}</span><span class="hname">${g === "kb" ? "家計簿" : "支払い"}</span>`;
}
/* 家計簿の一番上の支出カード：総額の行だけ出して、内訳・件数などはたたむ（最初はたたむ。この端末に保存） */
/* 左メニューの分類の項目（家計簿＝明細・グラフ／支払い管理＝今月の支払い・借入・返済）をたたむ／開く。印はエンタメ管理と同じ「›」 */
/* （左メニューの分類のたたみは、メニューを4つに並べ直したのでなくした） */
function gearPressed(v) {
  $("hgear").setAttribute("aria-pressed", v);
}
/* 設定：画面の中に出す（家計簿・支払いの中身の代わりに。メニューは出したまま）。page を渡すとその画面から開く。
   メニュー（家計簿・支払い）を押すと閉じてその画面へ、⚙ をもう一度押すと前の画面に戻る */
function openRules(page) {
  setting.tab = page || "home";
  setting.edit = { master: false, paym: false };
  $("rulepanel").hidden = false;
  document.documentElement.classList.add("setopen");
  gearPressed("true");
  document.querySelectorAll(".htab [data-tab], .tabbar [data-tab]").forEach(b => b.removeAttribute("aria-current"));
  const hc = $("hcur");
  if (hc) hc.innerHTML = `<span class="mic" aria-hidden="true">${$("hgear").innerHTML}</span><span class="hname">設定</span>`;
  renderSettings();
  scrollTo(0, 0);
}
function closePanels() {
  if ($("rulepanel").hidden) return;
  $("rulepanel").hidden = true;
  document.documentElement.classList.remove("setopen");
  gearPressed("false");
  markTabs(view.tab);
  scrollTo(0, 0);
}

/* ---------- 全体・メッセージ ---------- */
/* fromAll：FIN.renderAll から呼ばれたとき（支払いの画面はそちらで描く） */
/* 上の月度の切り替え：支払い・残高と計画の画面は支払いの月度、ほかは家計簿の月度（別々に動かす） */
const payTab = () => view.tab === "home" || view.tab === "balance";
const barMonth = () => (payTab() && FIN.pay.period ? FIN.pay.period() : view.month);
function setBarMonth(m) {
  if (m < FIN.MIN_PERIOD) m = FIN.MIN_PERIOD;
  if (payTab() && FIN.pay.setPeriod) {
    FIN.pay.setPeriod(m);
    renderMonthBar();
  } else {
    view.month = m;
    render();
  }
}
function renderMonthBar() {
  const cur = barMonth();
  $("month").innerHTML = periodChoices(cur)
    .map(m => `<option value="${m}"${m === cur ? " selected" : ""}>${FIN.periodLabel(m)}</option>`)
    .join("");
  $("mcur").disabled = cur === thisPeriod();
  if ($("mprev")) $("mprev").disabled = cur <= FIN.MIN_PERIOD;
}
/* 家計簿専用の月度の切り替え：前の月度へは戻れる。先の月度へは進めない（未来の支出は入れないので） */
function renderKbMon() {
  const el = $("kbMon");
  if (!el) return;
  const cur = thisPeriod();
  if (view.month > cur) view.month = cur;
  if (view.month < FIN.KB_MIN) view.month = FIN.KB_MIN;
  const isCur = view.month === cur;
  el.innerHTML = `<button type="button" class="km-b" data-kbm="prev" aria-label="前の月度"${view.month <= FIN.KB_MIN ? " disabled" : ""}>‹</button><button type="button" class="km-c" data-kbm="now" aria-label="いまの月度へ">${FIN.periodLabel(view.month).replace(/^\d+年/, "")}の生活費</button><button type="button" class="km-b" data-kbm="next" aria-label="次の月度"${isCur ? " disabled" : ""}>›</button>`;
  /* 帯の数字：いまの月度は大きく「1日に使える」（払うものを払ったあとの残り ÷ 給料日までの日数。flow.js）、横に「使った」。
     手取りも口座・現金もないとき・前の月度は「使った」だけ。予算ののこりは予算の画面に出す */
  const [ps, pe] = FIN.periodRange(view.month),
    used = sumOf(items.filter(i => inPeriod(i.date, view.month)));
  const fd = isCur && FIN.flow ? FIN.flow.daily() : null;
  const big = fd ? [`1日に使える（給料日まであと${fd.days}日）`, fd.perDay, fd.free < 0] : [`使った（${md(ps)}〜${md(pe)}）`, used];
  $("kbHero").innerHTML = `<div class="bh-l"><small>${big[0]}</small><b class="bh-big num${big[2] ? " ng" : ""}">${yen(big[1])}</b></div>${fd ? `<div class="bh-kv"><span><small>使った</small><b class="num">${yen(used)}</b></span></div>` : ""}`;
}
function render(fromAll) {
  renderMonthBar();
  renderKbMon();
  const mi = items.filter(i => inPeriod(i.date, view.month)).sort((a, b) => b.date.localeCompare(a.date));
  renderKari();
  renderList(mi);
  renderSettings();
  renderGraph();
  renderBudget();
  updateSel();
  fillMemos();
  if (!fromAll && PAYT.includes(view.tab) && FIN.pay.render) FIN.pay.render(); // 現金の支出が変わる（ホームの今月の支出も）
}
/* 月度の選択肢：明細・支払いのある月度から、いまの12か月度先まで（新しい順に最大120） */
function periodChoices(shown) {
  const cur = thisPeriod();
  const all = [
    shown || view.month,
    cur,
    ...items.map(i => FIN.periodOf(i.date)),
    ...(FIN.pay.months ? FIN.pay.months() : []),
  ].sort();
  const hi = [shiftM(cur, 12), shown || view.month].sort().pop();
  const lo = [all[0], FIN.MIN_PERIOD].sort().pop(); // 9/25の月度より前へは行かない
  const out = [];
  for (let m = hi; m >= lo && out.length < 120; m = shiftM(m, -1)) out.push(m);
  return out;
}
function setMsg(t, err) {
  const m = $("msg");
  m.textContent = t || "";
  m.className = err ? "err" : "mu";
}
/* 設定の中の知らせ（一覧の下に出る）を、見えるところまで動かす */
function showMsg(id) {
  const el = $(id);
  if (el && el.textContent.trim() && !$("rulepanel").hidden) el.scrollIntoView({ block: "nearest" });
}
function setM(t, err) {
  const d = $("mmsg");
  d.textContent = t || "";
  d.className = err ? "err" : "mu";
  if (err) showMsg("mmsg");
}
/* 通知は共通部品（U.toast）。undo が true なら「元に戻す」で直前の状態に戻す */
function toast(t, undo) {
  U.toast(t, { undo: undo ? undoLast : null });
}

/* ---------- 家計簿：固定費が「仮」のまま入っているときだけ、明細の上に知らせる ---------- */
function renderKari() {
  const el = $("kbKari");
  if (!el) return;
  const k = typeof kariItems === "function" ? kariItems() : [];
  el.innerHTML = k.length ? `<button type="button" class="st-kari" data-kxopen="1">仮のまま ${k.length}件（${esc([...new Set(k.map(i => i.memo))].join("・"))}）→ 直す</button>` : "";
}

/* ---------- 明細の絞り込み（分類・支払い方法）：「絞り込み」ボタンで出るパネルの中身 ---------- */
UI.filter.define("kb", {
  cfg() {
    const mi = ledger.mi || [];
    const cnt = (k, v) => mi.filter(i => i[k] === v).length;
    const used = (k, list) => list.filter(v => cnt(k, v) || ledger.filter[k === "category" ? "c" : "m"] === v);
    return {
      rows: [
        { k: "c", label: "分類", cur: ledger.filter.c, all: mi.length, opts: used("category", CATS).map(v => ({ v, label: v, n: cnt("category", v) })) },
        ...(ledger.filter.c && subsOf(ledger.filter.c).length
          ? [{ k: "s", label: "中分類", cur: ledger.filter.s || "", all: mi.filter(i => i.category === ledger.filter.c).length, opts: subsOf(ledger.filter.c).filter(v => mi.some(i => i.category === ledger.filter.c && i.sub === v) || ledger.filter.s === v).map(v => ({ v, label: v, n: mi.filter(i => i.category === ledger.filter.c && i.sub === v).length })) }]
          : []),
        { k: "m", label: "支払い方法", cur: ledger.filter.m, all: mi.length, opts: used("method", METHODS).map(v => ({ v, label: v, n: cnt("method", v) })) },
        ...(ledger.filter.m && msubsOf(ledger.filter.m).length
          ? [{ k: "ms", label: "支払い方法の中分類", cur: ledger.filter.ms || "", all: mi.filter(i => i.method === ledger.filter.m).length, opts: msubsOf(ledger.filter.m).filter(v => mi.some(i => i.method === ledger.filter.m && i.msub === v) || ledger.filter.ms === v).map(v => ({ v, label: v, n: mi.filter(i => i.method === ledger.filter.m && i.msub === v).length })) }]
          : []),
        /* 中分類を選んでいない明細（前の版の分）だけ */
        ...(mi.some(noSub) || ledger.filter.x ? [{ k: "x", label: "中分類の未選択", cur: ledger.filter.x, all: mi.length, opts: [{ v: "1", label: "中分類なし", n: mi.filter(noSub).length }] }] : []),
      ],
      n: (ledger.shown || []).length,
      unit: "件",
    };
  },
  pick(k, v) {
    ledger.filter[k] = v || "";
    if (k === "c") ledger.filter.s = ""; // 大分類を変えたら中分類の絞り込みは外す
    if (k === "m") ledger.filter.ms = "";
    render();
  },
  reset() {
    ledger.filter.c = "";
    ledger.filter.s = "";
    ledger.filter.m = "";
    ledger.filter.ms = "";
    ledger.filter.x = "";
    render();
  },
});

/* ---------- 明細一覧・編集フォーム・追加前の確認 ---------- */
/* 検索：空白で区切った言葉をすべて含む明細。ひらがな・カタカナ、全角・半角は同じとみなす（memoKey）。数字は金額の前からも合わせる（分けたレシートは合計も） */
function searchFn(text) {
  const ws = text.split(/\s+/).map(memoKey).filter(Boolean);
  if (!ws.length) return null;
  const tot = {};
  items.forEach(i => i.rid && (tot[i.rid] = (tot[i.rid] || 0) + i.amount));
  return i => {
    const t = memoKey([i.memo, i.category, i.sub, i.method, i.msub].filter(Boolean).join("|"));
    return ws.every(w => {
      const n = w.replace(/[¥,円]/g, "");
      return t.includes(w) || (/^\d+$/.test(n) && [i.amount, tot[i.rid]].some(a => a != null && String(Math.abs(a)).startsWith(n)));
    });
  };
}
function renderList(mi) {
  const q = searchFn(ledger.filter.q);
  if (q) mi = items.filter(i => FIN.periodOf(i.date) >= FIN.KB_MIN); // 検索は全部の月から
  const fl = mi.filter(
    i =>
      (!ledger.filter.c || i.category === ledger.filter.c) &&
      (!ledger.filter.s || i.sub === ledger.filter.s) &&
      (!ledger.filter.m || i.method === ledger.filter.m) &&
      (!ledger.filter.ms || i.msub === ledger.filter.ms) &&
      (!ledger.filter.x || noSub(i)) &&
      (!q || q(i)),
  );
  ledger.mi = mi;
  const conds = [ledger.filter.c ? catLabel(ledger.filter.c, ledger.filter.s) : "", ledger.filter.m ? metLabel(ledger.filter.m, ledger.filter.ms) : "", ledger.filter.x ? "中分類なし" : ""].filter(Boolean);
  const selOn = ledger.selMode || ledger.sel.size > 0;
  $("list").classList.toggle("selmode", selOn);
  $("fqw").hidden = !ledger.search;
  $("kbAdd").hidden = selOn || !!ledger.search || view.month !== thisPeriod(); // 右下の＋（スマホ）は今日の分を足すので、いまの月度だけ
  $("fbarK").innerHTML = `<div class="fline">${UI.filter.btn("kb", conds.length)}<button type="button" class="selbtn sq${ledger.search ? " on" : ""}" data-fqo="1" aria-pressed="${!!ledger.search}" aria-label="検索"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg></button><button type="button" class="selbtn${selOn ? " on" : ""}" data-selmode="1" aria-pressed="${selOn}">${selOn ? "選択をやめる" : "選択"}</button><span class="fcnt">${fl.length}件${conds.length || q ? `<b class="num">${yen(sumOf(fl))}</b>` : ""}</span></div>`;
  $("fsum").innerHTML = UI.filter.sum("kb", conds);
  ledger.shown = fl;
  if (UI.filter.isOpen("kb")) UI.filter.refresh();
  /* 並べる日付：絞り込みなし＝月度の初日から今日まで（過去の月度は最後の日まで）全部。記録のない日もわかるように出す。絞り込み中は明細のある日だけ */
  const fon = !!(ledger.filter.c || ledger.filter.m || ledger.filter.x || q);
  const days = new Set(fl.map(i => i.date));
  if (!fon) {
    const [ps, pe] = FIN.periodRange(view.month);
    const last = [pe, today()].sort()[0];
    for (let d = ps; d <= last; d = FIN.ds(new Date(FIN.pd(d).getTime() + 864e5))) days.add(d);
  }
  const adding = entry.open && entry.mode === "add" ? entry.d.date : null;
  if (adding && inPeriod(adding, view.month)) days.add(adding);
  const by = {};
  fl.forEach(i => (by[i.date] = by[i.date] || []).push(i));
  const td = today();
  let html = "";
  /* 記録のない日が2日以上続くところは1行にまとめる（押すと開く。今日と入力中の日はまとめない） */
  const nobuy = new Set(KS.nobuy || []); // 買い物なしの日（まとめない）
  let gap = [];
  const flush = () => {
    const g = gap;
    gap = [];
    if (!g.length) return;
    const key = g[g.length - 1];
    if (g.length > 1 && !gapOpen.has(key))
      return (html += `<div class="day none gap"><button type="button" class="dtog" data-gap="${key}" aria-expanded="false">${FOLD_IC}<span class="dd">${md(g[g.length - 1])}〜${md(g[0])}</span><span class="dn">記録なし ${g.length}日</span></button></div>`);
    g.forEach(dayRow);
  };
  /* 日付の行：左に日付（今日は「・今日」）、右にその日の合計（記録のない日は「買い物なし」）と＋ */
  const dayRow = d => {
    const l = by[d] || [],
      w = dow(d),
      shut = l.length && !q && kbFold.d.has(d) && adding !== d; // たたんだ日（追加中の日は開く）
    const dl = `${md(d)} <small>${"日月火水木金土"[w]}</small>${d === td ? "<em>・今日</em>" : ""}`;
    html += `<div data-day="${d}" class="day ${["sun", "", "", "", "", "", "sat"][w]}${l.length ? "" : " none"}${!l.length && nobuy.has(d) ? " nb" : ""}${d === td ? " today" : ""}">${l.length ? `<button type="button" class="dtog" data-dfold="${d}" aria-expanded="${!shut}">${FOLD_IC}<span class="dd">${dl}${shut ? `<span class="dn">${l.length}件</span>` : ""}</span></button>` : `<span class="dtog">${FOLD_IC}<span class="dd">${dl}</span></span>`}${l.length ? `<span class="dsum num">${yen(sumOf(l))}</span>` : `<button type="button" class="u-chip sm nobuy${nobuy.has(d) ? " on" : ""}" data-nobuy="${d}" aria-pressed="${nobuy.has(d)}">${nobuy.has(d) ? "✓ " : ""}買い物なし</button>`}<button type="button" class="dadd" data-dadd="${d}" aria-label="${md(d)}に追加"${adding === d ? ' aria-expanded="true"' : ""}>＋</button></div>`;
    if (adding === d) html += entryHTML();
    if (shut) return;
    /* 同じレシートを分けた明細（rid が同じ）は、1枚のレシートとしてまとめる */
    const groups = [],
      byRid = {};
    l.forEach(i => {
      if (!i.rid) return groups.push([i]);
      if (!byRid[i.rid]) groups.push((byRid[i.rid] = []));
      byRid[i.rid].push(i);
    });
    /* 同じ日の中は設定の分類の順 → 中分類の順 → 同じ中分類は金額の高い順（分割したレシートはいちばん上、中の明細は同じ順） */
    const ci = c => (k => (k < 0 ? 1e4 : k))(CATS.indexOf(c));
    const si = i => (k => (k < 0 ? 1e4 : k))(subsOf(i.category).indexOf(i.sub));
    const byKey = (a, b) => ci(a.category) - ci(b.category) || si(a) - si(b);
    groups.forEach(g => g.sort((a, b) => byKey(a, b) || b.amount - a.amount));
    groups.sort((a, b) => (b.length > 1) - (a.length > 1) || byKey(a[0], b[0]) || sumOf(b) - sumOf(a)); // 分割したレシートはいちばん上
    groups.forEach(g => {
      if (g.length < 2) return (html += itemHTML(g[0]));
      const f = g[0];
      const red = entry.open && entry.rid === f.rid; // レシートをまとめて直している：行は残して入力欄を浮かべる
      const on = red || g.every(i => ledger.sel.has(i.id));
      html += `<div class="rc${on ? " on" : ""}"><div class="it it3 rc-h" data-rcedit="${esc(f.rid)}"><span class="lic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg></span><div class="itm3"><b class="i-t">${esc(f.memo || "お店の名前なし")}</b><span class="i-s">${g.length}つに分割</span></div>${amtHTML(sumOf(g), g)}</div><div class="rc-b">${g.map(i => itemHTML(i, f.memo || "", g.every(x => x.method === f.method && x.msub === f.msub))).join("")}</div></div>${red ? entryHTML() : ""}`;
    });
  };
  /* 週（月曜はじまり）の見出し：期間・その週の合計。押すとその週をたたむ */
  let wk = null;
  const wsum = {};
  fl.forEach(i => (wsum[monOf(i.date)] = (wsum[monOf(i.date)] || 0) + i.amount));
  [...days].sort().reverse().forEach(d => {
    const m = monOf(d);
    if (m !== wk) {
      flush();
      wk = m;
      const sun = FIN.ds(new Date(FIN.pd(m).getTime() + 6 * 864e5)),
        shut = !q && kbFold.w.has(m) && !(adding && monOf(adding) === m);
      html += `<div class="wk"><button type="button" class="wtog" data-wfold="${m}" aria-expanded="${!shut}">${FOLD_IC}<b>${q && m.slice(0, 4) !== td.slice(0, 4) ? m.slice(0, 4) + "年 " : ""}${md(m)}〜${md(sun)}</b></button><span class="wsum num">${yen(wsum[m] || 0)}</span></div>`;
    }
    if (!q && kbFold.w.has(m) && !(adding && monOf(adding) === m)) return;
    if (!fon && !(by[d] || []).length && d !== td && d !== adding && !nobuy.has(d)) return gap.push(d);
    flush();
    dayRow(d);
  });
  flush();
  $("list").innerHTML = html || `<div class="mu empty">${fon ? "条件に合う明細はありません" : "この月度はまだ始まっていません"}</div>`;
}
/* 明細の1行：分類の色の1文字・メモ（なければ中分類）・小さく「中分類・支払い方法」・金額。rc（文字列）はレシートの中の行のときのレシートのメモ。sameMet は支払い方法がレシートで1つのとき（お店の行だけに出す） */
function itemHTML(i, rc, sameMet) {
  const ed = entry.open && entry.mode === "edit" && !entry.rid && i.id === entry.id; // 直している明細：行は残して色を付け、入力欄はその上に浮かべる
  const inRc = rc != null,
    memo = i.memo && i.memo !== i.category && i.memo !== i.sub && (!inRc || i.memo !== rc),
    sub = memo ? i.sub || i.category : inRc ? "" : i.category;
  return `<div class="it it3${inRc ? " rc-it" : ""}${ledger.sel.has(i.id) || ed ? " on" : ""}" data-edit="${i.id}"><input type="checkbox" class="ck" data-ck="${i.id}" aria-label="選択"${ledger.sel.has(i.id) ? " checked" : ""}>${licHTML(i.category, i.sub)}<div class="itm3"><b class="i-t">${esc(memo ? i.memo : i.sub || i.category)}${noSub(i) ? `<span class="i-w" title="中分類が選ばれていません" aria-label="中分類なし">!</span>` : ""}</b><span class="i-s">${esc(sub)}${i.kari ? `<span class="i-k">仮</span>` : ""}</span></div>${amtHTML(i.amount, sameMet ? [] : [i])}</div>${ed ? entryHTML() : ""}`;
}
/* 金額と、その下に支払い方法の札（中分類の絵文字・中分類の名前。レシートは使った支払い方法をすべて） */
function amtHTML(a, l) {
  /* 立替の戻り（マイナスの額・支払い方法なし）は札を「立替の戻り」に */
  const ms = [...new Map(l.map(i => [i.method + "|" + (i.msub || ""), i])).values()].map(i => (i.amount < 0 && !i.method ? "立替の戻り" : (e => `${e ? e + " " : ""}${i.msub || i.method}`)(micOf(i.method, i.msub))));
  return `<span class="amtw"><span class="amt${a < 0 ? " ok" : ""}">${yen(a)}</span>${ms.map(m => `<span class="i-m">${esc(m)}</span>`).join("")}</span>`;
}
function fillMemos() {
  $("memos").innerHTML = recentMemos("", MEMO_LIST)
    .map(m => `<option value="${esc(m)}">`)
    .join("");
}
function selItems() {
  return items.filter(i => ledger.sel.has(i.id));
}
function updateSel() {
  [...ledger.sel].forEach(id => {
    if (!items.some(i => i.id === id)) ledger.sel.delete(id);
  });
  const a = selItems(),
    on = a.length > 0;
  $("selbar").hidden = !on;
  document.body.classList.toggle("sel", on);
  if (!on) ledger.bf = "";
  if (on) {
    $("selcnt").textContent = a.length + "件選択";
    $("selsum").textContent = yen(sumOf(a));
    $("qdel").textContent = "削除";
    $("qdel").classList.remove("armed");
    if (view.armed === "qdel") view.armed = null;
  }
  paintSelEd();
}
/* ---------- 選んだ明細の編集：下のバーの「分類・支払い方法・日付・メモ」を押すと、その1項目だけを変える欄をバーの中に出す ---------- */
const BF_LABEL = { cs: "分類", method: "支払い方法", date: "日付", memo: "メモ" };
function paintSelEd() {
  const f = $("selbar").hidden ? "" : ledger.bf || "";
  document.querySelectorAll("#selbar [data-bf]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.bf === f)));
  const ed = $("sbed");
  ed.hidden = !f;
  $("sbbk").hidden = !f;
  if (!f) {
    ed.innerHTML = "";
    ed.dataset.f = "";
    return;
  }
  if (ed.dataset.f === f) return; // 開いている欄は描き直さない（入力中の値を残す）
  ed.dataset.f = f;
  const a = selItems();
  /* 選んだ明細がみな同じ値なら、それを最初から入れておく */
  const same = g => {
    const v = a.map(g);
    return v.every(x => x === v[0]) ? v[0] : "";
  };
  let ctl;
  if (f === "cs") {
    const v = same(i => csVal(i.category, CATS.includes(i.category) && subsOf(i.category).includes(i.sub) ? i.sub : ""));
    const [c, sb] = v ? csSplit(v) : ["", ""];
    ctl = `<select id="sbv" aria-label="分類">${csOpts(c, sb, v ? null : "選んでください")}</select>`;
  } else if (f === "method") {
    const v = same(i => csVal(i.method, METHODS.includes(i.method) && msubsOf(i.method).includes(i.msub) ? i.msub : ""));
    const [m, ms] = v ? csSplit(v) : ["", ""];
    ctl = `<select id="sbv" aria-label="支払い方法">${msOpts(m, ms, v ? null : "選んでください")}</select>`;
  } else if (f === "date") {
    ctl = `<input type="date" id="sbv" value="${esc(same(i => i.date))}" aria-label="日付">`;
  } else {
    ctl = `<input type="text" id="sbv" list="memos" value="${esc(same(i => i.memo || ""))}" placeholder="メモ（空にすると消します）" aria-label="メモ" autocomplete="off">`;
  }
  /* 真ん中に出す小さな画面（後ろは暗くする）。下のバーの中だと見えにくいので */
  ed.innerHTML = `<div class="sbed-h"><b>${a.length}件の${BF_LABEL[f]}を変更</b><button type="button" class="u-btn icon sm soft" id="sbno" aria-label="やめる">✕</button></div>${ctl}<div class="sbed-b"><button type="button" class="u-btn txt" data-sbno="1">やめる</button><button type="button" class="u-btn pri" id="sbok">変更</button></div>`;
}

/* ---------- グラフ ---------- */
/* グラフの上：集計の単位・期間はボタンで選ぶ（中身は今までのプルダウンと同じ値）。スマホは見るグラフをタブで1つずつ */
const GPER = [["cur", "当月"], ["3", "3か月"], ["6", "6か月"], ["12", "12か月"], ["all", "全期間"]];
const GTAB = [["sum", "内訳"], ["trend", "推移"], ["pace", "ペース"], ["wd", "曜日"]];
function renderGraphCtl() {
  $("gchips").innerHTML = `<div class="gseg" role="group" aria-label="集計の単位">${[["category", "分類別"], ["method", "支払い方法別"]].map(([v, l]) => `<button type="button" data-gby="${v}" aria-pressed="${graph.by === v}">${l}</button>`).join("")}</div>
    <div class="gseg gper" role="group" aria-label="期間">${GPER.map(([v, l]) => `<button type="button" data-gper="${v}" aria-pressed="${graph.per === v}">${l}</button>`).join("")}</div>`;
  const tab = graph.tab || "sum";
  $("gtabs").innerHTML = GTAB.map(([v, l]) => `<button type="button" data-gtab="${v}" aria-current="${tab === v ? "page" : "false"}">${l}</button>`).join("");
  $("v-graph").dataset.gtab = tab;
}
function renderGraph() {
  renderGraphCtl();
  const g = graphData();
  $("gsel").innerHTML = iconOpts(g.names, g.sel, "全項目");
  $("gavg").innerHTML = graphSummaryHTML(g);
  $("gtrend").innerHTML = g.cur ? dailyHTML(g) : monthlyHTML(g);
  $("gdet").innerHTML = graphDetailHTML(g);
  $("gpace").innerHTML = paceHTML(g);
  $("gwd").innerHTML = weekdayHTML(g);
}
function donutSVG(parts, total) {
  const R = 52,
    C = 2 * Math.PI * R;
  let off = 0;
  const segs = parts
    .map(([k, v]) => {
      const len = (v / total) * C,
        gap = parts.length > 1 ? Math.min(2, len * 0.4) : 0;
      const el = `<circle r="${R}" cx="66" cy="66" fill="none" stroke="${bcol(k)}" stroke-width="20" stroke-dasharray="${Math.max(0.01, len - gap).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 66 66)"><title>${esc(k)} ${yen(v)}（${Math.round((v / total) * 100)}%）</title></circle>`;
      off += len;
      return el;
    })
    .join("");
  return `<svg class="donut" viewBox="0 0 132 132" role="img" aria-label="構成比"><circle r="${R}" cx="66" cy="66" fill="none" stroke="var(--u-bg)" stroke-width="20"/>${segs}<text x="66" y="61" text-anchor="middle" class="dk">合計</text><text x="66" y="80" text-anchor="middle" class="dv">${short(total)}</text></svg>`;
}
/* 左：期間・合計の枠、構成比ドーナツ、項目ごとの前月比 */
function graphSummaryHTML(g) {
  const { cur, ms, n, sel, rows, tot, cv, pv, ps, cm, pmn } = g;
  const tile = (a, b, c) => `<div><span>${a}</span><b>${b}</b>${c || ""}</div>`;
  const dl = (d, b) => `<small class="dl ${dcls(d)}">${b ? (g.sameDay ? "同じ日まで " : "") + dstr(d, b) : "前月データなし"}</small>`;
  const period = cur
    ? FIN.periodLabel(view.month) + `（${md(FIN.periodRange(view.month)[0])}〜${md(FIN.periodRange(view.month)[1])}）`
    : `${FIN.periodLabel(ms[0])}〜${FIN.periodNum(ms[n - 1])}月分（${n}か月）`;
  let h =
    `<div class="row sp"><span class="mu">${period}</span>${sel ? `<button class="u-btn txt" data-g="">← すべての項目</button>` : ""}</div>` +
    (sel
      ? `<div class="row sp gselh"><span class="row">${ico(sel, 1)}<b>${esc(sel)}</b></span><button class="btn-s" data-gview="${esc(sel)}">この項目の明細を見る</button></div>`
      : "") +
    `<div class="tiles">` +
    (cur
      ? tile(cm + "月度の合計", yen(cv), dl(cv - ps, ps)) +
        tile(pmn + "月度", yen(pv)) +
        tile("件数", g.curI.length + "件") +
        tile("1日平均", yen(Math.round(cv / (view.month === thisPeriod() ? FIN.dayIndex(today(), view.month) + 1 : FIN.periodDays(view.month)))))
      : tile("月度の平均", yen(Math.round(g.avg))) +
        tile("期間合計", yen(tot)) +
        tile(cm + "月度", yen(cv), dl(cv - ps, ps))) +
    `</div>`;
  if (!sel && tot) {
    const top = rows.slice(0, 7),
      rest = rows.slice(7).reduce((s, r) => s + r[1], 0);
    if (rest > 0) top.push(["その他", rest]);
    const mx = Math.max(1, ...rows.map(r => r[1]));
    h +=
      `<div class="gh">構成比と${cur ? "前月比" : "月平均"}</div><div class="donutwrap">${donutSVG(top, tot)}<div class="lg2 col">${top.map(([k, v]) => `<span><i style="background:${bcol(k)}"></i>${esc(k)} <b class="num">${Math.round((v / tot) * 100)}%</b></span>`).join("")}</div></div>` +
      `<div class="mt8">${rows.map(([k, v]) => itemRowHTML(g, k, v, mx)).join("")}</div>`;
  }
  if (sel && tot && gSubs(sel).length) h += subBreakHTML(g);
  if (!tot) h += '<div class="mu mt12">この期間の明細はありません。</div>';
  return h;
}
/* 大分類を選んだとき：中分類ごとの内訳（割合の棒・金額・前月比） */
/* グラフの単位（分類・支払い方法）ごとの中分類の一覧と、明細の中分類 */
const gSubs = k => (graph.by === "method" ? msubsOf(k) : subsOf(k));
const gSubOf = i => (graph.by === "method" ? i.msub : i.sub);
function subBreakHTML(g) {
  const { base, cur, n, tot, sel, cm, key } = g;
  const nm = i => (gSubs(sel).includes(gSubOf(i)) ? gSubOf(i) : "中分類なし");
  const sum = {},
    ck = {},
    pk = {};
  base.forEach(i => (sum[nm(i)] = (sum[nm(i)] || 0) + i.amount));
  items.forEach(i => key(i) === sel && FIN.periodOf(i.date) === view.month && (ck[nm(i)] = (ck[nm(i)] || 0) + i.amount));
  prevItems(view.month, i => key(i) === sel).forEach(i => (pk[nm(i)] = (pk[nm(i)] || 0) + i.amount));
  const order = [...gSubs(sel), "中分類なし"];
  const rows = Object.entries(sum).sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]));
  const mx = Math.max(1, ...rows.map(r => r[1]));
  return (
    `<div class="gh">中分類の内訳<small>タップでその中分類の明細</small></div><div class="mt8">` +
    rows
      .map(([k, v]) => {
        const d = (ck[k] || 0) - (pk[k] || 0),
          p = pk[k] || 0;
        const pct = p && d ? " " + (d > 0 ? "+" : "-") + Math.round((Math.abs(d) / p) * 100) + "%" : !p && d ? " 新規" : "";
        return `<div class="irow sbrow" data-gsub="${esc(k === "中分類なし" ? "" : k)}"><div class="cell"><div class="nm"><span>${esc(k)}</span><small>${Math.round((v / tot) * 100)}%</small></div><div class="track"><span style="width:${Math.max(2, (v / mx) * 100)}%;background:${bcol(sel)}"></span></div></div><div class="rt">${yen(cur ? v : Math.round(v / n))}${cur ? "" : `<small class="permo">/月度</small>`}<span class="dl ${dcls(d)}">${g.sameDay ? "同じ日まで" : cm + "月度"} ${d === 0 ? "±0" : (d > 0 ? "▲" : "▼") + yen(Math.abs(d))}${pct}</span></div></div>`;
      })
      .join("") +
    `</div>`
  );
}
/* 項目ごとの行：割合の棒、金額（期間なら月平均）、当月の前月比 */
function itemRowHTML(g, k, v, mx) {
  const { cur, n, tot, ck, pk, cm } = g;
  const d = (ck[k] || 0) - (pk[k] || 0),
    p = pk[k] || 0,
    shownV = cur ? v : Math.round(v / n);
  const pct = p && d ? " " + (d > 0 ? "+" : "-") + Math.round((Math.abs(d) / p) * 100) + "%" : !p && d ? " 新規" : "";
  return `<div class="irow" data-g="${esc(k)}">${ico(k, 1)}<div class="cell"><div class="nm"><span>${esc(k)}</span><small>${Math.round((v / tot) * 100)}%</small></div><div class="track"><span style="width:${Math.max(2, (v / mx) * 100)}%;background:${bcol(k)}"></span></div></div><div class="rt">${yen(shownV)}${cur ? "" : `<small class="permo">/月度</small>`}<span class="dl ${dcls(d)}">${g.sameDay ? "同じ日まで" : cm + "月度"} ${d === 0 ? "±0" : (d > 0 ? "▲" : "▼") + yen(Math.abs(d))}${pct}</span></div></div>`;
}
/* 右：当月を選んだときは日別の棒 */
function dailyHTML(g) {
  const dim = FIN.periodDays(view.month),
    dv = new Array(dim).fill(0);
  g.curI.forEach(i => {
    const k = FIN.dayIndex(i.date, view.month);
    if (k >= 0 && k < dim) dv[k] += i.amount;
  });
  const vm = Math.max(1, ...dv);
  const bars = dv
    .map((v, k) => {
      const dd = FIN.dateAt(view.month, k);
      return `<div class="col" data-gm="${dd}" title="${md(dd)} ${yen(v)}"><span style="background:${g.color};height:${(v / vm) * 100}%;opacity:${!graph.m || graph.m === dd ? 1 : 0.35}"></span></div>`;
    })
    .join("");
  /* 目盛りは月度の最初・5日おき・最後（日付で出す） */
  const labels = dv
    .map((v, k) => `<div>${[0, 5, 10, 15, 20, 25, dim - 1].includes(k) ? md(FIN.dateAt(view.month, k)) : ""}</div>`)
    .join("");
  return `<div class="gh">日別の支出</div><div class="chart daily">${bars}</div><div class="xlab">${labels}</div>`;
}
/* 右：期間を選んだときは月別推移（項目で積み上げ） */
function monthlyHTML(g) {
  const { ms, base, avg, sel, rows, key } = g;
  const vals = ms.map(m => sumOf(base.filter(i => inPeriod(i.date, m)))),
    vm = Math.max(1, ...vals, avg);
  const stackKeys = sel ? [] : rows.slice(0, 6).map(r => r[0]);
  const bars = ms
    .map((m, k) => {
      const op = !graph.m || graph.m === m ? 1 : 0.35,
        ttl = `${FIN.periodLabel(m)} ${yen(vals[k])}`;
      if (sel)
        return `<div class="col" data-gm="${m}" title="${ttl}"><span style="background:${bcol(sel)};height:${(vals[k] / vm) * 100}%;opacity:${op}"></span></div>`;
      const by = {};
      base
        .filter(i => inPeriod(i.date, m))
        .forEach(i => {
          const kk = stackKeys.includes(key(i)) ? key(i) : "その他";
          by[kk] = (by[kk] || 0) + i.amount;
        });
      const segs = [...stackKeys, "その他"]
        .filter(kk => by[kk])
        .map(
          kk =>
            `<i style="height:${(by[kk] / vals[k]) * 100}%;background:${bcol(kk)}" title="${FIN.periodNum(m)}月度 ${esc(kk)} ${yen(by[kk])}"></i>`,
        )
        .join("");
      return `<div class="col" data-gm="${m}" title="${ttl}"><span class="stk" style="height:${(vals[k] / vm) * 100}%;opacity:${op}">${segs}</span></div>`;
    })
    .join("");
  const labels = ms
    .map(
      (m, k) => `<div data-gm="${m}" class="${graph.m === m ? "on" : ""}">${FIN.periodNum(m)}月度<br>${short(vals[k])}</div>`,
    )
    .join("");
  const legend = sel
    ? ""
    : `<div class="lg2">${[...stackKeys, "その他"]
        .filter(kk => kk !== "その他" || rows.length > 6)
        .map(kk => `<span><i style="background:${bcol(kk)}"></i>${esc(kk)}</span>`)
        .join("")}</div>`;
  return (
    `<div class="gh">月別推移${sel ? "" : "（項目ごとの積み上げ）"}<small>点線は平均 ${yen(Math.round(avg))}</small></div><div class="chart"><div class="avg" style="bottom:${(avg / vm) * 100}%"></div>${bars}</div>` +
    `<div class="xlab">${labels}</div>` +
    legend
  );
}
/* 棒を選んだときの、その月・日の明細 */
function graphDetailHTML(g) {
  const { base, sel } = g;
  if (!graph.m) return "";
  const det = base
    .filter(i => (graph.m.length === 10 ? i.date === graph.m : inPeriod(i.date, graph.m)))
    .sort((a, b) => b.date.localeCompare(a.date));
  const lbl = graph.m.length === 10 ? md(graph.m) : FIN.periodLabel(graph.m);
  return (
    `<div class="row sp mt14"><b>${lbl}の明細${sel ? "（" + esc(sel) + "）" : ""}</b><span class="amt">${yen(sumOf(det))}</span></div>` +
    (det.length
      ? det
          .map(
            i =>
              `<div class="it ro">${ico(i.category, 1)}<div class="itm"><div class="memo">${esc(i.memo || i.category)}</div><div class="tag"><span class="mu">${i.date.slice(5).replace("-", "/")}</span>${chip(i.category)}${mchip(i.method)}</div></div><span class="amt">${yen(i.amount)}</span></div>`,
          )
          .join("")
      : '<div class="mu">明細なし</div>')
  );
}
/* 当月のペース：前月との累計比較と月末見込み */
function paceHTML(g) {
  const { curI, prevI, pm, pv, cm, pmn, color } = g;
  const cA = cumDays(curI, view.month),
    pA = cumDays(prevI, pm),
    isNow = view.month === thisPeriod(),
    upto = isNow ? FIN.dayIndex(today(), view.month) + 1 : cA.length;
  const cS = cA.slice(0, upto),
    ym = Math.max(1, ...cS, ...pA),
    span = Math.max(cA.length, pA.length) - 1, // 横軸は長い方の月度に合わせる
    X = d => ((d / span) * 300).toFixed(1),
    Y = v => (130 - (v / ym) * 124).toFixed(1);
  const pts = a => a.map((v, k) => `${X(k)},${Y(v)}`).join(" ");
  const same = pA[Math.min(upto, pA.length) - 1] || 0,
    now = cS[cS.length - 1] || 0,
    diff = now - same;
  const grid = [0.25, 0.5, 0.75]
    .map(
      f =>
        `<line x1="0" x2="300" y1="${(130 - f * 124).toFixed(1)}" y2="${(130 - f * 124).toFixed(1)}" stroke="var(--u-line)" stroke-width="1" vector-effect="non-scaling-stroke"/>`,
    )
    .join("");
  return (
    `<div class="gh">${cm}月度のペース（前の月度との累計比較）</div><div class="pace"><span class="yl">${short(ym)}</span><svg viewBox="0 0 300 130" preserveAspectRatio="none" role="img" aria-label="累計支出の比較">` +
    grid +
    `<line x1="0" x2="300" y1="130" y2="130" stroke="var(--u-strong)" stroke-width="1" vector-effect="non-scaling-stroke"/>` +
    (pv
      ? `<polyline points="${pts(pA)}" fill="none" stroke="var(--u-sub)" stroke-width="2" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"><title>${pmn}月の累計</title></polyline>`
      : "") +
    `<polyline points="${pts(cS)}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"><title>${cm}月の累計</title></polyline></svg></div>` +
    `<div class="xlab"><div class="l">${md(FIN.periodRange(view.month)[0])}</div><div>10日目</div><div>20日目</div><div class="r">${md(FIN.periodRange(view.month)[1])}</div></div>` +
    `<div class="lg2"><span><i class="ln" style="background:${color}"></i>${cm}月度</span>${pv ? `<span><i class="dash"></i>${pmn}月度</span>` : ""}</div>` +
    (pv
      ? `<div class="pnote">${upto}日目時点で前の月度の同じ日より <b class="dl ${dcls(diff)}">${diff >= 0 ? "＋" : "−"}${yen(Math.abs(diff))}</b>${isNow ? `。このままだと月度末は約 <b>${yen(Math.round((now / upto) * cA.length))}</b>` : ""}</div>`
      : "")
  );
}
/* 曜日別の支出（月曜はじまり） */
function weekdayHTML(g) {
  const { base, tot, cur, color } = g;
  if (!tot) return "";
  const wd = [0, 0, 0, 0, 0, 0, 0];
  base.forEach(i => (wd[dow(i.date)] += i.amount));
  const wm = Math.max(1, ...wd);
  return (
    `<div class="gh">曜日別の支出<small>${cur ? "当月" : "期間"}の合計</small></div>` +
    [1, 2, 3, 4, 5, 6, 0]
      .map(
        w =>
          `<div class="wdr"><span class="wd${w === 0 ? " sun" : w === 6 ? " sat" : ""}">${"日月火水木金土"[w]}</span><div class="track"><span style="width:${Math.max(wd[w] ? 2 : 0, (wd[w] / wm) * 100)}%;background:${color}"></span></div><span>${yen(wd[w])}</span></div>`,
      )
      .join("")
  );
}

/* ---------- 設定：項目の切り替え・マスタ ---------- */
const SET_IC = {
  fix: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4M9 15l2 2 4-4"/>',
  kexp: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>',
  theme: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  cats: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  mets: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/>',
  inc: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9v.01M18 15v.01"/>',
  pacc: '<rect x="2.5" y="6" width="19" height="13" rx="2.5"/><path d="M2.5 10.5h19M6.5 15h4M6 3.5h12"/>',
  paym: '<path d="M3 10 12 4l9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  save: '<path d="M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18z"/><path d="m9.5 13.5 2 2 3.5-4"/>',
  out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11"/>',
  exp: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 17v3h16v-3"/>',
};
const setIc = k => `<svg class="seti" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SET_IC[k]}</svg>`;
const SET_CV = `<svg class="setcv" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`;
const SET_PG = { home: "設定", cats: "分類", mets: "支払い方法", fix: "固定費", sub: "中分類", kexp: "家計簿の書き出し", inc: "収入と給料日", pacc: "支払い先", paym: "振込・引落の方法", exp: "バックアップ" };
const SET_EDIT = { cats: "master", mets: "master", paym: "paym" };
const PAY_PG = ["inc", "pacc", "paym", "exp"];
/* 設定の一覧（家計簿の設定・支払い管理の設定・共通） */
function renderSetHome() {
  const th = U.theme();
  const cfg = (FIN.pay.cfg && FIN.pay.cfg()) || {};
  const row = (k, lab, val) => `<button type="button" class="setrow" data-stab="${k}">${setIc(k)}<span class="setl">${lab}</span><span class="setv">${val}</span>${SET_CV}</button>`;
  const sv = $("saveSt");
  $("st-home").innerHTML = `<div class="setsec">家計簿の設定</div>
    <div class="setgrp">${row("cats", "分類", CATS.length)}${row("mets", "支払い方法", METHODS.length)}${row("fix", "固定費", typeof fixSummary === "function" ? fixSummary() : "")}${row("kexp", "家計簿の書き出し", "JSON・CSV")}</div>
    <div class="setsec">支払い・返済の設定</div>
    <div class="setgrp">${row("inc", "収入と給料日", `${cfg.income ? yen(cfg.income) + "・" : ""}${FIN.paydayNum()}日`)}${row("pacc", "支払い先", (FIN.pay.accCount && FIN.pay.accCount()) || 0)}${row("paym", "振込・引落の方法", (cfg.methods || []).length)}${row("exp", "バックアップ", "書き出す・戻す")}</div>
    <div class="setsec">共通</div>
    <div class="setgrp"><div class="setrow static">${setIc("theme")}<span class="setl">テーマ</span><div class="seg thseg" role="group" aria-label="テーマ">${[["auto", "自動"], ["light", "ライト"], ["dark", "ダーク"]].map(([v, l]) => `<button type="button" data-theme="${v}"${th === v ? ' aria-current="page"' : ""}>${l}</button>`).join("")}</div></div>
    <div class="setrow static">${setIc("save")}<span class="setl">保存と同期</span><span class="setv"><span class="${sv ? sv.className : "savest"}">${sv ? esc(sv.textContent) : ""}</span></span></div><button type="button" class="setrow danger" data-logout="1">${setIc("out")}<span class="setl">ログアウト</span></button></div>`;
}
function renderSettings() {
  const pg = SET_PG[setting.tab] ? setting.tab : "home";
  $("stTitle").textContent = pg === "sub" ? `中分類（${kx.subOf}）` : SET_PG[pg];
  document.querySelector("#rulepanel .setback").hidden = pg === "home";
  document.querySelector("#rulepanel .sethd").classList.toggle("home", pg === "home");
  document.querySelector("#rulepanel .setback").dataset.stab = pg === "sub" ? kx.subK : "home"; // 中分類からは分類（支払い方法）に戻る
  const ek = SET_EDIT[pg] || "";
  const eb = $("stEdit");
  eb.hidden = !ek;
  eb.dataset.setedit = ek;
  if (ek) paintSetEdit(ek, setting.edit[ek]);
  $("st-home").hidden = pg !== "home";
  $("st-master").hidden = pg !== "cats" && pg !== "mets";
  $("st-pay").hidden = !PAY_PG.includes(pg);
  const k2 = ["fix", "kexp", "sub"].includes(pg);
  $("st-kb2").hidden = !k2;
  if (k2 && typeof kb2Settings === "function") kb2Settings(pg); // kb2.js
  document.querySelectorAll("#st-pay [data-pg]").forEach(e => (e.hidden = e.dataset.pg !== pg));
  $("mMethods").classList.toggle("editing", setting.edit.paym);
  if (pg === "home") renderSetHome();
  if (pg === "cats" || pg === "mets") {
    setting.kind = pg;
    renderMaster();
  }
  if (PAY_PG.includes(pg) && FIN.pay.renderSettings) FIN.pay.renderSettings();
}
/* 設定のその項目を開いているか（支払いの設定を描き直すかどうか） */
const settingsOpen = tab => !$("rulepanel").hidden && (tab === "pay" ? PAY_PG.includes(setting.tab) : setting.tab === tab);
function mUse(kind, n) {
  const f = kind === "cats" ? "category" : "method";
  return { c: items.filter(i => i[f] === n).length };
}
/* ラベルの色：アイコンを押すと色の一覧が出る（選ぶとその色になる。灰色は -1） */
const LABEL_HUES = [0, 22, 42, 90, 130, 165, 190, 212, 240, 270, 300, 330, -1];
function palHTML(x) {
  const cur = hue(x.n);
  return `<div class="mpal" role="group" aria-label="${esc(x.n)}のラベルの色">${LABEL_HUES.map(h => `<button type="button" class="mpal-c" data-mpal="${h}" style="--h:${h < 0 ? 0 : h};${h < 0 ? "--s:8%;" : ""}" aria-pressed="${cur === h}" aria-label="${h < 0 ? "灰色" : "色 " + h}"></button>`).join("")}</div>`;
}
function renderMaster() {
  const L = MASTER[setting.kind];
  $("maddn").placeholder = setting.kind === "cats" ? "新しい分類の名前" : "新しい支払い方法の名前";
  const ed = setting.edit.master;
  paintSetEdit("master", ed);
  $("mlist").classList.toggle("editing", ed);
  $("mlist").innerHTML = L.map((x, i) => {
    const u = mUse(setting.kind, x.n),
      used = u.c > 0;
    /* 色つきの1文字（一覧の行と同じ）。見るときは押すと色を選ぶ、行の残りを押すと中分類 */
    const ic = `${esc([...x.n][0] || "?")}`;
    if (!ed) {
      const ss = setting.kind === "cats" ? subsOf(x.n) : msubsOf(x.n);
      return `<div class="mrow view" data-sortrow data-mi="${i}">${GRIP("kbm")}<button type="button" class="lic me" style="${hs(x.n)}" data-mcol="${i}" aria-expanded="${setting.colorOf === i}" aria-label="${esc(x.n)}の色を選ぶ">${ic}</button><button type="button" class="msub" data-subof="${esc(x.n)}" data-subk="${setting.kind}"><span class="mtx"><b class="mn">${esc(x.n)}</b><small class="msub-l">${ss.length ? esc(ss.join("・")) : "中分類なし"}</small></span><span class="cnt">${u.c}件</span>${SET_CV}</button>${setting.colorOf === i ? palHTML(x) : ""}</div>`;
    }
    return `<div class="mrow${used ? " used" : ""}" data-sortrow data-mi="${i}">${GRIP("kbm")}<span class="lic me" style="${hs(x.n)}" aria-hidden="true">${ic}</span><input type="text" class="mn" data-mn="${i}" value="${esc(x.n)}" aria-label="名前"><span class="cnt">${u.c}件</span><button class="u-btn sm txt danger" data-mdel="${i}">削除</button></div>`;
  }).join("");
  const mg = setting.merge;
  $("mconf").innerHTML = mg && mg.del
    ? `<div class="mcf">「${esc(mg.old)}」を削除します。明細 ${mUse(mg.kind, mg.old).c}件の${mg.kind === "cats" ? "分類" : "支払い方法"}を、選んだ先に移します。<label class="mcto">移す先<select id="mcto">${MASTER[mg.kind].filter(y => y.n !== mg.old).map(y => `<option${y.n === mg.nn ? " selected" : ""}>${esc(y.n)}</option>`).join("")}</select></label><div class="row"><button class="u-btn pri danger" data-mcok="1">移して削除する</button><button class="u-btn txt" data-mcno="1">やめる</button></div></div>`
    : setting.merge
    ? `<div class="mcf">「${esc(setting.merge.old)}」を「${esc(setting.merge.nn)}」に統合します。明細 ${mUse(setting.merge.kind, setting.merge.old).c}件の${setting.merge.kind === "cats" ? "分類" : "支払い方法"}が「${esc(setting.merge.nn)}」に変わり、「${esc(setting.merge.old)}」はマスタから消えます。<div class="row"><button class="u-btn pri" data-mcok="1">統合する</button><button class="u-btn txt" data-mcno="1">やめる</button></div></div>`
    : "";
}

/* 右上の「編集」ボタン（押すと「完了」） */
function paintSetEdit(k, on) {
  document.querySelectorAll(`[data-setedit="${k}"]`).forEach(b => {
    b.textContent = on ? "完了" : "編集";
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  });
}

