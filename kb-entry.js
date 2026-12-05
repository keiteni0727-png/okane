/* ===================== 家計簿：明細の入力欄（追加・編集） =====================
  日付の行の＋を押すと、その日付の行のすぐ下に開く小さな入力欄。明細を押すと、その行の場所で同じ欄を開いて編集する。
  ・金額は共通の電卓キー（UI.calc）で打つ。スマホは画面の下に電卓が出るので、入力欄（金額〜支払い方法）が電卓の上に収まるように動かす
    電卓の右下のキーは「追加」（編集は「保存」）で、そのまま保存する。分類・支払い方法を押しても電卓は閉じない
  ・分類はよく使う順（昨日までの90日。入れたその場では並びが変わらない）に、全部をタイルで並べる。支払い方法は前回の方法を選んだ状態。メモは直近の候補から選べる（分類も合わせる）
  ・追加は日付を選ばない（その行の日付）。編集だけ日付を変えられる。保存したら閉じる
  ・「分ける」：1枚のレシートを、分類（食費ならいつの分も）ごとに分けて記録する。分けた残りは上で選んだ分類になる。
    分けた明細には同じ印（rid）を付け、一覧では1枚のレシートとしてまとめて出す
  ・支払い方法の下に、その分類の予算の残り・カードの上限までの残りを出す（kb-budget.js）
  kb.js / kb-view.js / kb-events.js の関数（items・save・render など）をそのまま使う */
/* 入力欄の状態 entry は kb.js にある（一覧の描画が先に使うため） */

/* ---------- 開く・閉じる ---------- */
function openEntry(date, id) {
  if (id) {
    const src = items.find(i => i.id === id);
    if (!src) return;
    Object.assign(entry, { open: true, mode: "edit", id, d: { ...src }, catTouched: true, split: null });
    foodEntryOpen();
  } else {
    const last = items.length ? [...items].sort((a, b) => (a.date < b.date ? 1 : -1))[0] : null;
    Object.assign(entry, {
      open: true,
      mode: "add",
      id: null,
      d: { ...blank(), date: date || today(), amount: 0, category: catOrder()[0], method: last && METHODS.includes(last.method) ? last.method : METHODS[0] },
      catTouched: false,
      split: null,
    });
    foodEntryOpen();
    dayFold.delete(entry.d.date);
    saveDayFold();
  }
  view.armed = null;
  document.documentElement.classList.add("ieopen");
  if (!inPeriod(entry.d.date, view.month)) view.month = FIN.periodOf(entry.d.date);
  render();
  const f = $("ie");
  if (!f) return;
  /* 開いた欄を見える位置に動かしてから、金額の欄に入る（スマホは電卓が出る） */
  const top = entryTop();
  scrollBy(0, entryAnchor(f).getBoundingClientRect().top - top);
  /* スマホは分類・支払い方法を横に並べるので、選んでいるものが見えるように横に動かす */
  f.querySelectorAll(".ie-row").forEach(row => {
    const b = row.querySelector(".on");
    if (!b || row.scrollWidth <= row.clientWidth) return;
    const rr = row.getBoundingClientRect(),
      br = b.getBoundingClientRect();
    if (br.left < rr.left || br.right > rr.right) row.scrollLeft += br.left - rr.left - (rr.width - br.width) / 2;
  });
  $("ieAmt")?.focus({ preventScroll: true });
}
function closeEntry(rerender = true) {
  if (!entry.open) return;
  entry.open = false;
  document.documentElement.classList.remove("ieopen");
  UI.calcClose && UI.calcClose();
  if (rerender) render();
}

/* 画面の上に貼りついている部分（上のバー・明細の絞り込み）の下端。入力欄はここより下に出す */
/* どの日に入れているかは入力欄の見出しに出すので、入力欄そのものを見せる */
const entryAnchor = f => f;
function entryTop() {
  const a = document.querySelector(".appbar")?.getBoundingClientRect().bottom || 56;
  /* 絞り込みの行は、上に貼りつくときだけ高さを足す（スマホは入力中は貼りつかせない） */
  const lh = $("lhead");
  const sticky = lh && getComputedStyle(lh).position === "sticky";
  return a + (sticky ? lh.offsetHeight : 0) + 8;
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

/* ---------- 描画（kb-view.js の一覧から呼ぶ） ---------- */
function entryHTML() {
  const x = entry.d;
  const ed = entry.mode === "edit";
  const ttl = ed ? "明細を編集" : `${md(x.date)}（${"日月火水木金土"[dow(x.date)]}）の支出`;
  const go = ed ? "保存" : "追加";
  return `<div class="ie${ed ? " ie-ed" : ""}" id="ie" data-calcside="1" data-calckeep="1" role="group" aria-label="${ttl}">
  <div class="ie-hd"><b>${ttl}</b><button type="button" class="ie-spl${entry.split ? " on" : ""}" data-iesplit="1" aria-pressed="${!!entry.split}"><span aria-hidden="true">✂️</span>${entry.split ? "分けない" : "レシートを分ける"}</button><button type="button" class="u-btn icon sm soft ie-x" data-iex="1" aria-label="閉じる">×</button></div>
  <div class="ie-top">
    <label class="ie-amt${U.TOUCH ? " ie-amt-t" : ""}"><span class="ie-y" aria-hidden="true">¥</span><span class="ie-ex" id="ieEx" aria-hidden="true"></span><span class="ie-v num" id="ieV" aria-hidden="true">${x.amount ? Number(x.amount).toLocaleString("ja-JP") : "0"}</span><input type="number" id="ieAmt" class="num" inputmode="numeric" value="${x.amount || ""}" placeholder="0" aria-label="金額" autocomplete="off" data-calcgo="${go}"></label>
    <button type="button" class="u-btn pri ie-save" id="ieSave" data-iesave="1">${go}</button>
  </div>
  <div class="ie-cats" role="group" aria-label="分類">${catOrder()
    .map(c => `<button type="button" class="ie-t${x.category === c ? " on" : ""}" data-iecat="${esc(c)}" aria-pressed="${x.category === c}"><span class="ie-te" aria-hidden="true">${emo(c)}</span><span class="ie-tl">${esc(c)}</span></button>`)
    .join("")}</div>
  <div class="ie-row ie-subs" id="ieSubs" role="group" aria-label="小分類">${subChipsHTML()}</div>
  <div id="ieUse">${useRowHTML()}</div>
  <div id="ieSplit">${splitHTML()}</div>
  <div class="ie-row ie-mets" role="group" aria-label="支払い方法">${METHODS.map(
    m => `<button type="button" class="ie-c${x.method === m ? " on" : ""}" data-iemet="${esc(m)}" aria-pressed="${x.method === m}"><span aria-hidden="true">${emo(m)}</span>${esc(m)}</button>`,
  ).join("")}</div>
  <div class="ie-hint" id="ieHint" aria-live="polite">${budgetHintHTML()}</div>
  <div class="ie-memo"><input type="text" id="ieMemo" value="${esc(x.memo || "")}" placeholder="メモ（お店・品物など）" aria-label="メモ" autocomplete="off" enterkeyhint="done"></div>
  <div class="ie-row ie-mcs" id="ieMcs" role="group" aria-label="直近のメモ">${memoChipsHTML()}</div>
  ${ed ? `<div class="ie-ft"><label class="ie-date">日付<input type="date" id="ieDate" value="${esc(x.date)}" max="${today()}"></label><button type="button" class="u-btn txt danger ie-del" data-iedel="1">削除</button></div>` : ""}
</div>`;
}
/* 小分類（kb2.js）：選んでいる大分類の小分類。選ばなくてもよい */
function subChipsHTML() {
  const subs = typeof subsOf === "function" ? subsOf(entry.d.category) : [];
  return subs.map(c => `<button type="button" class="ie-c${entry.d.sub === c ? " on" : ""}" data-iesub="${esc(c)}" aria-pressed="${entry.d.sub === c}">${esc(c)}</button>`).join("");
}
function memoChipsHTML() {
  return recentMemos(entry.d.category, MEMO_CHIPS)
    .map(m => `<button type="button" class="ie-mc${m === entry.d.memo ? " on" : ""}" data-iememo="${esc(m)}">${esc(m)}</button>`)
    .join("");
}
/* 開いたままの書きかえ（全体を描き直すと入力中の欄から外れるので、変わったところだけ） */
function paintEntry() {
  const f = $("ie");
  if (!f) return;
  const x = entry.d;
  f.querySelectorAll("[data-iecat]").forEach(b => {
    const on = b.dataset.iecat === x.category;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on);
  });
  f.querySelectorAll("[data-iemet]").forEach(b => {
    const on = b.dataset.iemet === x.method;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on);
  });
  if ($("ieMemo").value !== (x.memo || "")) $("ieMemo").value = x.memo || "";
  if ($("ieSubs")) $("ieSubs").innerHTML = subChipsHTML();
  $("ieMcs").innerHTML = memoChipsHTML();
  paintUseRow();
  paintSplit();
  paintHint();
}
function paintHint() {
  if ($("ieHint")) $("ieHint").innerHTML = budgetHintHTML();
}

/* ---------- レシートを分ける ---------- */
/* 行の分類の選択肢：食費・外食などは「いつの分」つきの選択肢も並べる（値は「分類|いつの分」） */
const splitOpts = (c0, u0) =>
  CATS.flatMap(c => [[c, ""], ...(isFood(c) ? USES.map(u => [c, u]) : [])])
    .map(([c, u]) => `<option value="${esc(c)}|${u}"${c === c0 && u === (u0 || "") ? " selected" : ""}>${emo(c)} ${esc(c)}${u ? `・${USE_EMO[u]}${u}` : ""}</option>`)
    .join("");
function splitHTML() {
  const sp = entry.split;
  if (!sp) return "";
  const x = entry.d;
  return `<div class="ie-split" role="group" aria-label="レシートの内訳">
    <p class="ie-sph">合計のうち、別にしたい分を入れてください。残りは上で選んだ分類になります。</p>
    ${sp
      .map(
        (l, k) => `<div class="ie-sl"><select data-slc="${k}" aria-label="分類">${splitOpts(l.c, l.u)}</select><label class="ie-sla"><span aria-hidden="true">¥</span><input type="number" inputmode="numeric" data-nocalc="1" data-sla="${k}" value="${l.a || ""}" placeholder="0" aria-label="金額" autocomplete="off"></label><button type="button" class="ie-sld" data-sld="${k}" aria-label="この行を消す">×</button></div>`,
      )
      .join("")}
    <button type="button" class="ie-sadd" data-sladd="1">＋ 行を足す</button>
    <div class="ie-srest">残り <b id="ieSpRest" class="num"></b> は ${emo(x.category)} ${esc(x.category)}${isFood(x.category) ? `（${x.use || "共通"}）` : ""}</div>
  </div>`;
}
function paintSplitRest() {
  const el = $("ieSpRest");
  if (!el || !entry.split) return;
  const rest = splitRest();
  el.textContent = yen(rest);
  el.classList.toggle("neg", rest < 0);
  paintHint();
}
/* 分けているときの残り（上で選んだ分類に入る額） */
const splitRest = () => (entry.d.amount || 0) - (entry.split || []).reduce((s, l) => s + (l.a || 0), 0);
function paintSplit() {
  const el = $("ieSplit");
  if (!el) return;
  el.innerHTML = splitHTML();
  paintSplitRest();
  const b = document.querySelector("#ie [data-iesplit]");
  if (b) {
    b.classList.toggle("on", !!entry.split);
    b.setAttribute("aria-pressed", !!entry.split);
    b.lastChild.textContent = entry.split ? "分けない" : "レシートを分ける";
  }
}
/* 分け始めの行：食費なら朝・昼・夜・おやつ（スーパーのまとめ買い）、ほかは別の分類を1行 */
function splitStart() {
  const c = entry.d.category;
  if (isFood(c)) return ["朝", "昼", "夜", "おやつ"].map(u => ({ c, u, a: 0 }));
  const o = catOrder().find(x => x !== c) || c;
  return [{ c: o, u: "", a: 0 }];
}
/* 保存するときの明細。分けていない（行に金額がない）ときは null、分けた額が合計を超えるときは false */
function splitItems(x) {
  const lines = (entry.split || []).filter(l => l.a > 0);
  if (!lines.length) return null;
  const rest = x.amount - lines.reduce((s, l) => s + l.a, 0);
  if (rest < 0) {
    toast("分けた金額がレシートの合計を超えています");
    return false;
  }
  const rid = x.rid || uid();
  const mk = (c, u, a, id) => {
    const o = { ...x, category: c, amount: a, rid, id, use: u };
    foodClean(o);
    return o;
  };
  const out = lines.map(l => mk(l.c, l.u, l.a, uid()));
  if (rest > 0) out.unshift(mk(x.category, x.use || "共通", rest, entry.mode === "edit" ? entry.id : uid()));
  return out;
}

/* ---------- 保存・削除 ---------- */
function entrySave() {
  const a = Math.round(Number($("ieAmt")?.value) || 0);
  if (!(a > 0)) {
    toast("金額を入れてください");
    $("ieAmt")?.focus();
    return;
  }
  const x = { ...entry.d, amount: a, memo: ($("ieMemo")?.value || "").trim() };
  foodClean(x); // 食費でなければ「いつの分」を外す（kb-food.js）
  const sp = splitItems(x); // レシートを分けているときは分けた明細
  if (sp === false) return;
  if (sp) {
    /* 分けた明細は、自分で分類を決めているのでルールで変えない */
    snap();
    if (entry.mode === "edit") items = items.filter(i => i.id !== entry.id);
    items = items.concat(sp);
    sp.forEach(learn);
    save();
    toast(`${md(x.date)} のレシート ${yen(a)} を${sp.length}つに分けて記録しました${budgetToast(sp)}`, entry.mode === "edit");
  } else if (entry.mode === "edit") {
    const k = items.findIndex(i => i.id === entry.id);
    if (k >= 0) {
      snap();
      items[k] = { ...x, id: entry.id };
      delete items[k].kari; // 直して保存したら「仮」は外す
      learn(items[k]);
      save();
      toast("保存しました" + budgetToast([items[k]]), true);
    }
  } else {
    if (!x.sub && typeof guessCatSub === "function") {
      const g = guessCatSub(x.memo, x.shop, x.category);
      if (g && g.cat === x.category) x.sub = g.sub;
    }
    const nw = runRules([{ ...x, id: uid() }]);
    items = items.concat(nw.out);
    nw.out.forEach(learn);
    save();
    toast(`${md(x.date)} に ${yen(a)} を記録しました${nw.changed ? "（ルールで変更）" : ""}${budgetToast(nw.out)}`);
  }
  if (!inPeriod(x.date, view.month)) view.month = FIN.periodOf(x.date);
  closeEntry();
}

/* ---------- 操作 ---------- */
document.addEventListener("click", e => {
  const f = e.target.closest("#ie");
  if (!f) return;
  const b = e.target.closest("[data-iesave],[data-iex],[data-iecat],[data-iesub],[data-iemet],[data-iememo],[data-iedel],[data-iesplit],[data-sladd],[data-sld]");
  if (!b) return;
  const d = b.dataset;
  e.stopPropagation();
  if (d.iesave) entrySave();
  else if (d.iex) closeEntry();
  else if (d.iesplit || d.sladd || d.sld) {
    entry.d.memo = ($("ieMemo")?.value || "").trim();
    if (d.iesplit) entry.split = entry.split ? null : splitStart();
    else if (d.sladd) {
      const last = entry.split[entry.split.length - 1];
      entry.split.push({ c: last ? last.c : entry.d.category, u: "", a: 0 });
    } else {
      entry.split.splice(+d.sld, 1);
      if (!entry.split.length) entry.split = null;
    }
    UI.calcClose && UI.calcClose();
    paintUseRow();
    paintSplit();
    /* 足した行（分け始めは最初の行）の金額に入る */
    const ins = document.querySelectorAll("#ie [data-sla]");
    const t = d.sladd ? ins[ins.length - 1] : d.iesplit ? ins[0] : null;
    if (t) {
      t.focus({ preventScroll: true });
      t.scrollIntoView({ block: "nearest" });
    }
  }
  else if (d.iedel) {
    if (!arm("ie-del", b, "もう一度押すと削除")) {
      const id = entry.id;
      closeEntry(false);
      deleteItem(id);
    }
  } else {
    entry.d.memo = ($("ieMemo")?.value || "").trim();
    if (d.iecat) {
      entry.d.category = d.iecat;
      entry.catTouched = true;
      if (typeof subsOf === "function" && !subsOf(d.iecat).includes(entry.d.sub)) delete entry.d.sub;
    } else if (d.iesub) {
      if (entry.d.sub === d.iesub) delete entry.d.sub;
      else entry.d.sub = d.iesub;
    } else if (d.iemet) entry.d.method = d.iemet;
    else if (d.iememo) {
      entry.d.memo = d.iememo;
      /* メモの候補を選んだら、そのメモで前に使った分類にそろえる（自分で分類を選んでいなければ） */
      const prev = [...items].sort((a, c) => (a.date < c.date ? 1 : -1)).find(i => i.memo === d.iememo);
      if (prev && !entry.catTouched) entry.d.category = prev.category;
    }
    foodEntryAuto();
    paintEntry();
  }
});
document.addEventListener("input", e => {
  if (!entry.open) return;
  const t = e.target;
  if (t.id === "ieAmt") {
    entry.d.amount = Math.round(Number(t.value) || 0);
    if ($("ieV")) $("ieV").textContent = entry.d.amount.toLocaleString("ja-JP");
    paintSplitRest();
    if (!entry.split) paintHint();
  } else if (t.id === "ieMemo") entry.d.memo = t.value;
  else if (t.dataset.sla != null && entry.split) {
    entry.split[+t.dataset.sla].a = Math.round(Number(t.value) || 0);
    paintSplitRest();
  }
});
document.addEventListener("change", e => {
  const t = e.target;
  if (t.id === "ieDate" && t.value) {
    entry.d.date = t.value;
    paintHint();
  } else if (entry.split && t.dataset.slc != null) {
    const l = entry.split[+t.dataset.slc],
      k = t.value.lastIndexOf("|");
    l.c = t.value.slice(0, k);
    l.u = t.value.slice(k + 1);
  }
});
/* スマホ：電卓が出たら、入力欄ぜんぶ（金額・分類・支払い方法）が電卓の上に見えるように動かす */
function entryFit() {
  const f = $("ie"),
    c = document.getElementById("calc");
  if (!f || !c || !c.classList.contains("sheet-m") || c.hidden) return;
  const lim = c.getBoundingClientRect().top - 8,
    top = entryTop(),
    r = entryAnchor(f).getBoundingClientRect(),
    mets = f.querySelector(".ie-mets").getBoundingClientRect();
  /* 支払い方法まで電卓の上に入れる。入りきらないときは欄の上端を上の帯のすぐ下に */
  const d = mets.bottom > lim ? Math.min(mets.bottom - lim, r.top - top) : r.top < top ? r.top - top : 0;
  if (d) scrollBy(0, d);
}
/* 電卓の右下のキー（追加・保存）で保存。式は金額の欄の左に小さく出す */
document.addEventListener("calcgo", e => {
  if (e.target.id === "ieAmt" && entry.open) entrySave();
});
document.addEventListener("calcexpr", e => {
  if (e.target.id === "ieAmt" && $("ieEx")) $("ieEx").textContent = e.detail.expr ? e.detail.expr + " =" : "";
});
/* スマホ：電卓を開いたまま画面を動かして、金額の欄が見えなくなったら電卓を閉じる（電卓だけが一覧の上に残らないように） */
addEventListener(
  "scroll",
  () => {
    const c = document.getElementById("calc"),
      a = $("ieAmt");
    if (!entry.open || !a || !c || c.hidden || !c.classList.contains("sheet-m")) return;
    const r = a.getBoundingClientRect(),
      hd = document.querySelector(".appbar")?.getBoundingClientRect().bottom || 56;
    if (r.bottom < hd || r.top > c.getBoundingClientRect().top) UI.calcClose();
  },
  { passive: true },
);
/* 電卓が出て位置が決まってから合わせる（電卓の位置決めのあと） */
document.addEventListener("focusin", e => {
  if (e.target.id === "ieAmt") setTimeout(entryFit, 300);
});
/* Enter：メモの欄は保存、Esc は閉じる */
document.addEventListener("keydown", e => {
  if (!entry.open || e.isComposing || e.keyCode === 229) return;
  if (e.key === "Escape" && e.target.closest("#ie")) return closeEntry();
  if (e.key === "Enter" && (e.target.id === "ieMemo" || e.target.id === "ieDate")) {
    e.preventDefault();
    entrySave();
  }
});
