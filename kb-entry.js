/* ===================== 家計簿：明細の入力欄（追加・編集） =====================
  日付の行の＋を押すと、その日付の行のすぐ下に開く小さな入力欄。明細を押すと、その行の場所で同じ欄を開いて編集する。
  ・金額は共通の電卓キー（UI.calc）で打つ。スマホは画面の下に電卓が出るので、入力欄（金額〜支払い方法）が電卓の上に収まるように動かす
    追加は開いたらすぐ電卓も出す。電卓を出したままでも下の「追加」「保存」を押せる。分類・支払い方法・メモを押すと、その欄が開いて電卓は閉じる
  ・分類はよく使う順（昨日までの90日。入れたその場では並びが変わらない）に、全部をタイルで並べる。支払い方法は前回の方法を選んだ状態。メモは直近の候補から選べる（分類も合わせる）
  ・追加は日付を選ばない（その行の日付）。編集だけ日付を変えられる。保存したら閉じる
  ・分類は大分類のタイルを選ぶと、その下に中分類が出る（最初の中分類を選んだ状態。変えるときだけ押す）
  ・「分ける」：1枚のレシートを、大分類・中分類ごとに分けて記録する。分けた残りは上で選んだ分類になる。
    分けた明細には同じ印（rid）を付け、一覧では1枚のレシート（お店の名前＝メモ）としてまとめて出す。まとめの行を押すとレシートごと編集する
  ・支払い方法の下に、その分類の予算の残り・カードの上限までの残りを出す（kb-budget.js）
  kb.js / kb-view.js / kb-events.js の関数（items・save・render など）をそのまま使う */
/* 入力欄の状態 entry は kb.js にある（一覧の描画が先に使うため） */

/* ---------- 開く・閉じる ---------- */
/* from：「もう一度」。その明細の分類・支払い方法・メモを写して、今日の追加として開く（いまのマスタにないものは写さない） */
function openEntry(date, id, rid, from) {
  UI.calcClose && UI.calcClose(); // 前の欄の式が電卓に残らないように
  entry.rid = null;
  if (rid) {
    /* レシートごと：分けた明細をそのまま内訳の行に（最後の行は合計との差が自動で入る） */
    const g = items.filter(i => i.rid === rid);
    if (!g.length) return;
    const f = g[0];
    Object.assign(entry, { open: true, mode: "edit", id: f.id, rid, d: { ...f, amount: sumOf(g) }, catTouched: true, split: g.map((i, k) => ({ c: i.category, s: i.sub || "", a: i.amount, t: k < g.length - 1 })) });
  } else if (id) {
    const src = items.find(i => i.id === id);
    if (!src) return;
    /* 立替の戻り（tk）はマイナスで保存してある。欄にはプラスで出す */
    Object.assign(entry, { open: true, mode: "edit", id, d: { ...src, amount: Math.abs(src.amount), tk: src.amount < 0 || undefined }, catTouched: true, split: null });
  } else {
    /* 開いたときは分類も支払い方法も空（決めつけて登録しない） */
    Object.assign(entry, { open: true, mode: "add", id: null, d: { ...blank(), date: date || today(), amount: 0, category: "", sub: "", method: "", msub: "" }, catTouched: false, split: null });
    if (from) {
      const d = entry.d,
        put = (list, subs, v, s, k, ks) => list.includes(v) && ((d[k] = v), (d[ks] = subs(v).includes(s) ? s : ""));
      put(CATS, subsOf, from.category, from.sub, "category", "sub");
      put(METHODS, msubsOf, from.method, from.msub, "method", "msub");
      d.memo = from.memo || "";
      if (from.amount < 0) d.tk = true;
    }
  }
  view.armed = null;
  entry.dirty = false;
  entry.closeArm = 0;
  document.documentElement.classList.add("ieopen");
  if (!inPeriod(entry.d.date, view.month)) view.month = FIN.periodOf(entry.d.date);
  render();
  /* 追加はすぐ金額を打てるように、開いたら電卓も出す（直すときは金額の欄を押したときだけ） */
  if (entry.mode === "add") $("ieAmt")?.focus({ preventScroll: true });
}
/* 押して閉じる（✕・うしろの一覧・Esc）：打った・選んだところがあれば1回目は知らせて止める（4秒のうちにもう一度で閉じる） */
function askCloseEntry() {
  if (dropOk("閉じます")) closeEntry();
}
/* 打った内容を捨ててよいか（2回目に押したら true）。「もう一度」で写すときも同じ */
function dropOk(then = "進みます") {
  if (!entry.dirty || entry.closeArm > Date.now()) return true;
  entry.closeArm = Date.now() + 4000;
  toast(`入れた内容は保存されません。もう一度押すと${then}`);
  return false;
}
["input", "change"].forEach(ev => document.addEventListener(ev, e => entry.open && e.target.closest?.("#ie") && (entry.dirty = true), true));
function closeEntry(rerender = true) {
  if (!entry.open) return;
  entry.open = false;
  document.documentElement.classList.remove("ieopen");
  UI.calcClose && UI.calcClose();
  if (rerender) render();
}

/* 分類の並び：昨日までの90日によく使った順（同じ回数ならマスタの順）。
   今日の分は数えないので、1件入れるたびに並びが入れかわることはない（変わるのは日が変わったときだけ） */
function catOrder() {
  const td = today(),
    from = FIN.ds(new Date(FIN.pd(td).getTime() - 90 * 864e5));
  const n = {};
  items.forEach(i => i.date >= from && i.date < td && (n[i.category] = (n[i.category] || 0) + 1));
  return CATS.map((c, k) => [c, n[c] || 0, k])
    .sort((a, b) => b[1] - a[1] || a[2] - b[2])
    .map(x => x[0]);
}

/* ---------- 描画（kb-view.js の一覧から呼ぶ） ----------
  日付の行のすぐ下に出す小さな入力欄：金額・分類（大分類 › 中分類）・支払い方法（大分類 › 中分類）・メモ。分類と支払い方法はプルダウン */
function entryHTML() {
  const x = entry.d;
  const ed = entry.mode === "edit";
  const go = ed ? "保存" : "追加";
  const title = entry.rid ? "レシートを直す" : ed ? "明細を直す" : `${md(x.date)}（${"日月火水木金土"[dow(x.date)]}）に追加`;
  return `<div class="ie${ed ? " ie-ed" : ""}${entry.split ? " ie-spl" : ""}" id="ie" data-calcside="1" data-calckeep="1" role="dialog" aria-label="${esc(title)}">
  <div class="ie-hd"><b>${esc(title)}</b><button type="button" class="u-btn icon sm" data-iex="1" aria-label="閉じる">✕</button></div>
  ${entry.split || entry.rid ? "" : `<div class="u-seg ie-kind" role="group" aria-label="種類"><button type="button" data-iekind="0" aria-pressed="${!x.tk}">支出</button><button type="button" data-iekind="1" aria-pressed="${!!x.tk}">立替の戻り</button></div>`}
  <label class="ie-amt${U.TOUCH ? " ie-amt-t" : ""}"><small>${entry.split ? "合計" : "金額"}</small><span class="ie-ex" id="ieEx" aria-hidden="true"></span><span class="ie-y" aria-hidden="true">¥</span><span class="ie-v num" id="ieV" aria-hidden="true">${x.amount ? Number(x.amount).toLocaleString("ja-JP") : "0"}</span><input type="number" id="ieAmt" class="num" inputmode="numeric" value="${x.amount || ""}" placeholder="0" aria-label="${entry.split ? "レシートの合計" : "金額"}" autocomplete="off" data-calcgo="${go}"></label>
  <div class="ie-main">
    ${entry.split ? "" : `<select id="ieCs" class="ie-in ie-cs" style="${hsv(x.category)}" aria-label="分類">${csOpts(x.category, x.sub, "分類", true)}</select>`}
    ${x.tk ? "" : `<select id="ieMs" class="ie-in ie-ms" style="${hsv(x.method)}" aria-label="支払い方法">${msOpts(x.method, x.msub, "支払い方法", true)}</select>`}
    <input type="text" id="ieMemo" class="ie-in ie-memo" value="${esc(x.memo || "")}" placeholder="${entry.split ? "お店の名前" : x.tk ? "だれから" : "メモ"}" aria-label="${entry.split ? "お店の名前" : "メモ"}" autocomplete="off" enterkeyhint="done" role="combobox" aria-autocomplete="list" aria-controls="ieSug" aria-expanded="false">
    ${ed ? `<input type="date" id="ieDate" class="ie-in ie-date" value="${esc(x.date)}" max="${today()}" aria-label="日付">` : ""}
  </div>
  <div class="ie-sug" id="ieSug" role="listbox" hidden></div>
  <div id="ieSplit">${splitHTML()}</div>
  <div class="ie-hint" id="ieHint" aria-live="polite">${budgetHintHTML()}</div>
  <div class="ie-ft">${ed ? `<button type="button" class="u-btn danger" data-iedel="1">削除</button>` : ""}${x.tk ? "" : `<button type="button" class="u-btn" data-iesplit="1" aria-pressed="${!!entry.split}">${entry.split ? "分割しない" : "分割"}</button>`}${ed && !entry.rid ? `<button type="button" class="u-btn" data-ieagain="1">もう一度</button>` : ""}<span class="ie-sp"></span>${ed ? "" : `<button type="button" class="u-btn" data-ienext="1">追加して次へ</button>`}<button type="button" class="u-btn pri ie-save" id="ieSave" data-iesave="1">${go}</button></div>
</div>`;
}
/* 開いたままの書きかえ（全体を描き直すと入力中の欄から外れるので、変わったところだけ） */
function paintEntry() {
  if (!$("ie")) return;
  paintSplitRest();
  paintHint();
}
function paintHint() {
  if ($("ieHint")) $("ieHint").innerHTML = budgetHintHTML();
}

/* ---------- レシートを分ける ---------- */
/* 内訳の行 {c: 大分類, s: 中分類, a: 金額, t: 自分で打った}。自分で打っていない最後の行に、合計との差が自動で入る */
const splitOpts = (c0, s0) => csOpts(c0, s0, "分類", true);
const autoIdx = () => {
  const sp = entry.split || [];
  for (let k = sp.length - 1; k >= 0; k--) if (!sp[k].t) return k;
  return -1;
};
/* 合計 − 内訳の合計（0 でなければ合っていない） */
const splitDiff = () => (entry.d.amount || 0) - (entry.split || []).reduce((s, l) => s + (l.a || 0), 0);
function autoFill() {
  const sp = entry.split,
    k = autoIdx();
  if (!sp || k < 0) return;
  sp[k].a = Math.max(0, (entry.d.amount || 0) - sp.reduce((s, l, i) => s + (i === k ? 0 : l.a || 0), 0));
}
/* 分類の予算に入る額：分けているときはその分類の行の合計 */
const splitSumOf = c => (entry.split || []).filter(l => l.c === c).reduce((s, l) => s + (l.a || 0), 0);
function splitHTML() {
  const sp = entry.split;
  if (!sp) return "";
  return `<div class="ie-split" role="group" aria-label="内訳">${sp
    .map(
      (l, k) => `<div class="ie-sl"><select data-slc="${k}" class="ie-in" style="${hsv(l.c)}" aria-label="分類">${splitOpts(l.c, l.s)}</select><label class="ie-sla${l.t ? "" : " auto"}"><span aria-hidden="true">¥</span><input type="number" inputmode="numeric" id="ieSl${k}" data-sla="${k}" value="${l.a || ""}" placeholder="0" aria-label="金額" autocomplete="off"></label><button type="button" class="u-btn icon sm txt" data-sld="${k}" aria-label="この行を消す">✕</button></div>`,
    )
    .join("")}<div class="ie-sft"><button type="button" class="ie-sadd" data-sladd="1">＋ 行を足す</button><span class="ie-sdiff" id="ieSDiff"></span></div></div>`;
}
/* 打っている欄はそのままに、自動の行の金額と差だけ書きかえる */
function paintSplitRest() {
  if (!entry.split) return;
  const k = autoIdx(),
    el = k >= 0 && $("ieSl" + k);
  if (el && document.activeElement !== el) el.value = entry.split[k].a || "";
  const d = splitDiff(),
    df = $("ieSDiff");
  if (df) df.textContent = d ? `合計との差 ${d > 0 ? "" : "−"}${yen(Math.abs(d))}` : "";
  paintHint();
}
function paintSplit() {
  const f = $("ie");
  if (!f) return;
  f.outerHTML = entryHTML();
  paintSplitRest();
}
/* 分け始め：今の分類の行（自分で打つ）と、空の行（残りが自動で入る。分類は自分で選ぶ） */
function splitStart() {
  const { category: c, sub } = entry.d;
  entry.split = [{ c, s: sub || "", a: 0, t: true }, { c: "", s: "", a: 0, t: false }];
  autoFill();
}
/* 保存するときの明細。分けていない（金額のある行が1つ以下）ときは null、内訳の合計が合わないときは false */
function splitItems(x) {
  const lines = (entry.split || []).filter(l => l.a > 0);
  if (entry.split && lines.length === 1) {
    /* 1行だけなら分けない明細に */
    x.category = lines[0].c;
    x.sub = lines[0].s;
    if (!x.sub) delete x.sub;
  }
  if (lines.length < 2) return null;
  const d = splitDiff();
  if (d) {
    toast(`内訳の合計が金額と ${yen(Math.abs(d))} 合っていません`);
    return false;
  }
  const rid = x.rid || uid();
  const mk = (l, id) => {
    const o = { ...x, category: l.c, amount: l.a, rid, id, sub: l.s };
    if (!l.s) delete o.sub;
    delete o.use;
    delete o.kari;
    return o;
  };
  return lines.map((l, k) => mk(l, k === 0 && entry.mode === "edit" ? entry.id : uid()));
}

/* ---------- 保存・削除 ---------- */
/* next：「追加して次へ」。保存したら同じ日付の空の欄をもう一度開く */
function entrySave(next) {
  const a = Math.round(Number($("ieAmt")?.value) || 0);
  if (!(a > 0)) {
    toast("金額を入れてください");
    $("ieAmt")?.focus();
    return;
  }
  const x = { ...entry.d, amount: a, memo: ($("ieMemo")?.value || "").trim() };
  delete x.use; // 前の版の「いつの分」（朝・昼・夜）は使わない
  if (!subsOf(x.category).includes(x.sub)) delete x.sub;
  if (!msubsOf(x.method).includes(x.msub)) delete x.msub;
  delete x.img; // レシート画像は使わない（前の版の印は保存し直すときに外す）
  /* 分類・支払い方法は必ず選ぶ。中分類のある大分類は中分類まで */
  const lack = (c, sb, subs) => !c || (subs(c).length && !sb);
  const lines = entry.split ? entry.split.filter(l => l.a > 0) : null;
  const bad = (lines || [{ c: x.category, s: x.sub }]).find(l => lack(l.c, l.s, subsOf));
  if (bad) {
    toast(bad.c ? "分類の中分類を選んでください" : "分類を選んでください");
    return;
  }
  if (x.tk) {
    /* 立替の戻り：支払い方法は持たず、マイナスの額でその分類の支出から引く */
    x.amount = -a;
    x.method = "";
    delete x.msub;
  } else delete x.tk;
  if (!x.tk && lack(x.method, x.msub, msubsOf)) {
    toast(x.method ? "支払い方法の中分類を選んでください" : "支払い方法を選んでください");
    return;
  }
  const sp = splitItems(x); // レシートを分けているときは分けた明細
  if (sp === false) return;
  if (sp) {
    snap();
    if (entry.mode === "edit") items = items.filter(i => (entry.rid ? i.rid !== entry.rid : i.id !== entry.id));
    items = items.concat(sp);
    sp.forEach(learn);
    save();
    toast(`${md(x.date)} のレシート ${yen(a)} を記録しました${budgetToast(sp)}`, entry.mode === "edit");
  } else if (entry.mode === "edit") {
    if (entry.rid) {
      /* レシートの分けた行をぜんぶ消した：1件にもどす */
      items = items.filter(i => i.rid !== entry.rid || i.id === entry.id);
      delete x.rid;
    }
    const k = items.findIndex(i => i.id === entry.id);
    if (k >= 0) {
      snap();
      items[k] = { ...x, id: entry.id };
      if (!x.rid) delete items[k].rid;
      delete items[k].kari; // 直して保存したら「仮」（固定費を前回の額で入れた分）は外す
      learn(items[k]);
      save();
      toast("保存しました" + budgetToast([items[k]]), true);
    }
  } else {
    const it = { ...x, id: uid() };
    items = items.concat(it);
    learn(it);
    save();
    toast(`${md(x.date)} に${x.tk ? "立替の戻り" : ""} ${yen(a)} を記録しました${budgetToast([it])}`);
  }
  if (!inPeriod(x.date, view.month)) view.month = FIN.periodOf(x.date);
  if (next === true) return openEntry(x.date);
  closeEntry();
}

/* ---------- 操作 ---------- */
document.addEventListener("click", e => {
  const f = e.target.closest("#ie");
  if (!f) return;
  const b = e.target.closest("[data-iesave],[data-iex],[data-iedel],[data-iesplit],[data-sladd],[data-sld],[data-iekind],[data-ienext],[data-ieagain]");
  if (!b) return;
  const d = b.dataset;
  e.stopPropagation();
  if (d.iekind || d.iesplit || d.sladd || d.sld) entry.dirty = true;
  if (d.iekind) {
    entry.d.memo = ($("ieMemo")?.value || "").trim();
    entry.d.tk = d.iekind === "1" || undefined;
    paintSplit();
  } else if (d.iesave) entrySave();
  else if (d.ienext) entrySave(true);
  else if (d.ieagain) {
    if (dropOk()) openEntry(today(), null, null, items.find(i => i.id === entry.id));
  }
  else if (d.iex) askCloseEntry();
  else if (d.iesplit || d.sladd || d.sld) {
    entry.d.memo = ($("ieMemo")?.value || "").trim();
    if (d.iesplit) {
      if (entry.split) {
        /* やめる：いちばん上の行の分類にもどす */
        const l = entry.split[0];
        [entry.d.category, entry.d.sub] = [l.c, l.s];
        entry.split = null;
      } else splitStart();
    } else if (d.sladd) {
      /* 今の行はそのままにして、新しい行に残りを入れる */
      const last = entry.split[entry.split.length - 1];
      entry.split.forEach(l => (l.t = true));
      entry.split.push({ c: last.c, s: last.s, a: 0, t: false });
      autoFill();
    } else {
      const k = +d.sld,
        wasAuto = k === autoIdx();
      entry.split.splice(k, 1);
      if (entry.split.length < 2) {
        const l = entry.split[0];
        if (l) [entry.d.category, entry.d.sub] = [l.c, l.s];
        entry.split = null;
      } else {
        if (wasAuto || autoIdx() < 0) entry.split[entry.split.length - 1].t = false;
        autoFill();
      }
    }
    if (entry.split) [entry.d.category, entry.d.sub] = [entry.split[0].c, entry.split[0].s];
    UI.calcClose && UI.calcClose();
    paintSplit();
  }
  else if (d.iedel) {
    if (!arm("ie-del", b, "もう一度押すと削除")) {
      const id = entry.id,
        rid = entry.rid;
      closeEntry(false);
      if (rid) {
        snap();
        items = items.filter(i => i.rid !== rid);
        save();
        toast("削除しました", true);
        render();
      } else deleteItem(id);
    }
  }
});
document.addEventListener("input", e => {
  if (!entry.open) return;
  const t = e.target;
  if (t.id === "ieAmt") {
    entry.d.amount = Math.round(Number(t.value) || 0);
    if ($("ieV")) $("ieV").textContent = entry.d.amount.toLocaleString("ja-JP");
    autoFill();
    paintSplitRest();
    if (!entry.split) paintHint();
  } else if (t.id === "ieMemo") entry.d.memo = t.value;
  else if (t.dataset.sla != null && entry.split) {
    const k = +t.dataset.sla,
      l = entry.split[k];
    l.a = Math.round(Number(t.value) || 0);
    l.t = true; // 自分で打った行は自動で変えない
    const lab = t.closest(".ie-sla");
    if (lab) lab.classList.remove("auto");
    autoFill();
    paintSplitRest();
  }
});
document.addEventListener("change", e => {
  const t = e.target;
  if (t.id === "ieDate" && t.value) {
    entry.d.date = t.value;
    paintHint();
  } else if (t.id === "ieCs" && entry.open) {
    [entry.d.category, entry.d.sub] = csSplit(t.value);
    entry.catTouched = true;
    t.setAttribute("style", hsv(entry.d.category));
    paintEntry();
  } else if (t.id === "ieMs" && entry.open) {
    [entry.d.method, entry.d.msub] = csSplit(t.value);
    t.setAttribute("style", hsv(entry.d.method));
    paintHint();
  } else if (entry.split && t.dataset.slc != null) {
    const k = +t.dataset.slc,
      l = entry.split[k];
    [l.c, l.s] = csSplit(t.value);
    t.setAttribute("style", hsv(l.c));
    if (k === 0) [entry.d.category, entry.d.sub] = [l.c, l.s];
    paintHint();
  }
});
/* 金額の欄で Enter を押したら保存。式は金額の欄の左に小さく出す */
document.addEventListener("calcgo", e => {
  if (e.target.id === "ieAmt" && entry.open) entrySave();
});
document.addEventListener("calcexpr", e => {
  if (e.target.id === "ieAmt" && $("ieEx")) $("ieEx").textContent = e.detail.expr ? e.detail.expr + " =" : "";
});
/* 入力欄の外（うしろの一覧）を押したら閉じる。電卓・選ぶ一覧・通知は入力欄の続きなので閉じない */
document.addEventListener(
  "click",
  e => {
    if (!entry.open || !e.target.closest(".kb") || e.target.closest("#ie,#calc,#pkPop")) return;
    e.preventDefault();
    e.stopPropagation();
    askCloseEntry();
  },
  true,
);
/* Enter：メモの欄は保存、Esc は閉じる */
document.addEventListener("keydown", e => {
  if (!entry.open || e.isComposing || e.keyCode === 229) return;
  if (e.key === "Escape" && e.target.closest("#ie")) return askCloseEntry();
  if (e.key === "Enter" && (e.target.id === "ieMemo" || e.target.id === "ieDate")) {
    e.preventDefault();
    entrySave();
  }
});

/* ---------- メモ（お店の名前）の候補 ----------
  打った文字を含むメモを、件数つきで出す（「オリ」→ オリジン 50件・オリジン弁当 10件）。
  ひらがな・カタカナ、全角・半角、大文字・小文字、空白の違いは同じとみなす。前から合うもの → 件数の多い順。
  分けたレシートは1枚で1件と数える */
const memoKey = v =>
  String(v || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/\s+/g, "");
function memoStats() {
  const m = new Map(),
    seen = new Set();
  items.forEach(i => {
    const n = (i.memo || "").trim();
    if (!n || (i.rid && seen.has(i.rid))) return;
    if (i.rid) seen.add(i.rid);
    const o = m.get(n) || { n, k: memoKey(n), c: 0, last: "" };
    o.c++;
    if (i.date > o.last) o.last = i.date;
    m.set(n, o);
  });
  return [...m.values()];
}
let sugAt = -1; // キーボードで選んでいる候補
function memoSug(q) {
  const k = memoKey(q);
  const all = k ? memoStats() : [];
  if (!k) return []; // 打ち始めてから出す（空のときは下のボタンを隠さない）
  return all
    .filter(o => o.k.includes(k) && o.n !== q)
    .sort((a, b) => (b.k.startsWith(k) ? 1 : 0) - (a.k.startsWith(k) ? 1 : 0) || b.c - a.c || b.last.localeCompare(a.last))
    .slice(0, 6);
}
function paintSug() {
  const el = $("ieMemo"),
    box = $("ieSug");
  if (!el || !box) return;
  const L = document.activeElement === el ? memoSug(el.value) : [];
  sugAt = Math.min(sugAt, L.length - 1);
  box.innerHTML = L.map((o, k) => `<button type="button" class="ie-sg${k === sugAt ? " on" : ""}" role="option" aria-selected="${k === sugAt}" data-sug="${esc(o.n)}" tabindex="-1"><span>${esc(o.n)}</span><small class="num">${o.c}件</small></button>`).join("");
  box.hidden = !L.length;
  el.setAttribute("aria-expanded", String(!!L.length));
}
function pickSug(n) {
  const el = $("ieMemo");
  if (!el) return;
  el.value = n;
  entry.d.memo = n;
  sugAt = -1;
  $("ieSug").hidden = true;
  el.setAttribute("aria-expanded", "false");
}
document.addEventListener("focusin", e => {
  if (e.target.id === "ieMemo") {
    sugAt = -1;
    paintSug();
  }
});
document.addEventListener("focusout", e => {
  if (e.target.id === "ieMemo") setTimeout(() => document.activeElement !== $("ieMemo") && $("ieSug") && ($("ieSug").hidden = true), 0);
});
document.addEventListener("input", e => {
  if (e.target.id === "ieMemo") {
    sugAt = -1;
    paintSug();
  }
});
/* 押しても欄から離れないように（押したら入れる） */
document.addEventListener("pointerdown", e => e.target.closest && e.target.closest("#ieSug") && e.preventDefault(), true);
document.addEventListener(
  "click",
  e => {
    const b = e.target.closest && e.target.closest("#ieSug [data-sug]");
    if (!b) return;
    e.stopPropagation();
    pickSug(b.dataset.sug);
  },
  true,
);
/* ↑↓で選んで Enter、Esc で閉じる */
document.addEventListener(
  "keydown",
  e => {
    if (e.target.id !== "ieMemo" || e.isComposing || e.keyCode === 229) return;
    const box = $("ieSug");
    if (!box || box.hidden) return;
    const n = box.querySelectorAll("[data-sug]").length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      /* -1（どれも選んでいない）→ 0 → … → n-1 → -1 と回る */
      sugAt = e.key === "ArrowDown" ? (sugAt + 1 >= n ? -1 : sugAt + 1) : sugAt <= -1 ? n - 1 : sugAt - 1;
      paintSug();
    } else if (e.key === "Enter" && sugAt >= 0) {
      e.preventDefault();
      e.stopImmediatePropagation();
      pickSug(box.querySelectorAll("[data-sug]")[sugAt].dataset.sug);
    } else if (e.key === "Escape") {
      e.stopImmediatePropagation();
      box.hidden = true;
    }
  },
  true,
);
