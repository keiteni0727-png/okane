/* ===================== 家計簿：予算（分類ごとの予算） =====================
  ・分類ごとに月度の予算を決めると、使った額・残り・今日から1日に使える額を出す（マスタの分類に b として保存）
  ・入力欄の下と保存したときの知らせにも、その分類の残りを出す
  kb.js / kb-view.js の関数（items・MASTER・save・render など）をそのまま使う */

const budget = { edit: false }; // 予算を書きかえ中か

/* ---------- 取り出し ---------- */
const catEntry = n => MASTER.cats.find(x => x.n === n);
const budgetOf = c => catEntry(c)?.b || 0;
/* ---------- 分類の予算 ---------- */
function budgetData(p = view.month) {
  const
    now = thisPeriod(),
    isNow = p === now,
    dim = FIN.periodDays(p),
    upto = isNow ? FIN.dayIndex(today(), p) + 1 : p > now ? 0 : dim,
    left = isNow ? dim - upto + 1 : 0,
    cur = items.filter(i => inPeriod(i.date, p)),
    td = today();
  const by = {},
    tdBy = {};
  cur.forEach(i => {
    by[i.category] = (by[i.category] || 0) + i.amount;
    if (i.date === td) tdBy[i.category] = (tdBy[i.category] || 0) + i.amount;
  });
  /* 直近3つの月度（この月度は入れない）の平均：予算の目安 */
  const past = [1, 2, 3].map(k => shiftM(p, -k)).filter(m => m >= FIN.KB_MIN);
  const avgOf = c => {
    const v = past.map(m => sumOf(items.filter(i => i.category === c && inPeriod(i.date, m))));
    const n = v.filter(x => x > 0).length;
    return n ? Math.round(v.reduce((s, x) => s + x, 0) / n) : 0;
  };
  const names = [...new Set([...CATS, ...Object.keys(by)])];
  const rows = names.map(c => ({ c, b: budgetOf(c), v: by[c] || 0, t: tdBy[c] || 0, avg: avgOf(c) }));
  const withB = rows.filter(r => r.b);
  const B = withB.reduce((s, r) => s + r.b, 0),
    V = withB.reduce((s, r) => s + r.v, 0),
    free = rows.filter(r => !r.b).reduce((s, r) => s + r.v, 0);
  return { p, isNow, dim, upto, left, rows, B, V, free, has: withB.length > 0 };
}
/* 1日に使える額（今日を入れた残りの日数で割る） */
const perDay = (rest, left) => (left > 0 && rest > 0 ? Math.floor(rest / left) : 0);

/* ---------- 入力欄の下の一言（kb-entry.js から呼ぶ） ---------- */
function budgetHintHTML() {
  const x = entry.d;
  if (!x) return "";
  const a = (x.tk ? -1 : 1) * Math.round(Number(x.amount) || 0),
    ac = entry.split ? splitSumOf(x.category) : a; // 分類の予算には、分けているときはその分類の行の分だけ
  /* 編集のときは元の明細（レシートごとなら分けた明細すべて）を引いてから足す */
  const origs = entry.mode !== "edit" ? [] : items.filter(i => (entry.rid ? i.rid === entry.rid : i.id === entry.id)),
    oid = new Set(origs.map(i => i.id));
  const out = [];
  const now = thisPeriod();
  const b = budgetOf(x.category);
  if (b && inPeriod(x.date, now)) {
    const used = sumOf(items.filter(i => i.category === x.category && inPeriod(i.date, now) && !oid.has(i.id)));
    const rest = b - used - ac,
      left = FIN.periodDays(now) - FIN.dayIndex(today(), now);
    out.push(
      rest >= 0
        ? `<span>${esc(x.category)}の予算 残り <b class="num">${yen(rest)}</b>${left > 0 ? `<small>（1日 ${yen(perDay(rest, left))}）</small>` : ""}</span>`
        : `<span class="bad">${esc(x.category)}の予算を <b class="num">${yen(-rest)}</b> 超えます</span>`,
    );
  }
  return out.join("");
}
/* 保存したときの知らせに足す一言 */
function budgetToast(list) {
  const now = thisPeriod(),
    out = [];
  const cats = [...new Set(list.filter(i => inPeriod(i.date, now)).map(i => i.category))];
  cats.forEach(c => {
    const b = budgetOf(c);
    if (!b) return;
    const rest = b - sumOf(items.filter(i => i.category === c && inPeriod(i.date, now)));
    out.push(rest >= 0 ? `${c} 残り${yen(rest)}` : `${c} ${yen(-rest)}超え`);
  });
  return out.length ? "・" + out.join("・") : "";
}


/* ---------- 描画 ---------- */
const bgBar = (v, b, mark, over) =>
  `<div class="track bg-bar"><span style="width:${Math.max(v ? 2 : 0, Math.min(100, (v / Math.max(1, b)) * 100))}%;background:${over ? "var(--u-danger)" : v > b * (mark ?? 1) ? "var(--u-warn)" : "var(--u-ok)"}"></span>${mark != null && mark < 1 ? `<i style="left:${(mark * 100).toFixed(1)}%" title="今日"></i>` : ""}</div>`;
function renderBudget() {
  if (!$("v-budget")) return;
  const g = budgetData();
  $("bgSum").innerHTML = bgSumHTML(g);
  $("bgCats").innerHTML = bgCatsHTML(g);
}
/* 一番上：予算を決めた分類の合計と、今日から1日に使える額 */
function bgSumHTML(g) {
  const head = `<div class="gh">${FIN.periodLabel(g.p)}の予算<small>${g.upto ? `${g.upto}/${g.dim}日目` : "まだ始まっていません"}</small></div>`;
  if (!g.has)
    return (
      head +
      `<p class="fd-big">予算はまだありません</p>
      <button type="button" class="u-btn pri" data-bg="edit">予算を決める</button>`
    );
  const rest = g.B - g.V,
    pace = g.isNow && g.upto ? g.upto / g.dim : 1;
  return (
    head +
    `<div class="tiles"><div><span>予算</span><b>${yen(g.B)}</b></div><div><span>使った</span><b>${yen(g.V)}</b></div><div><span>残り</span><b class="${rest < 0 ? "neg" : ""}">${yen(rest)}</b></div></div>
    ${bgBar(g.V, g.B, g.isNow ? pace : null, rest < 0)}
    ${g.isNow ? (rest >= 0 ? `<p class="fd-big">今日から1日 <b class="num">${yen(perDay(rest, g.left))}</b> まで<small>予算を決めた分類の合計・残り${g.left}日</small></p>` : `<p class="fd-big bad">予算を <b class="num">${yen(-rest)}</b> 超えています<small>残り${g.left}日は、予算のある分類の買い物を止める日に</small></p>`) : `<p class="fd-big">${rest >= 0 ? `予算より <b class="num">${yen(rest)}</b> 少なく済みました` : `予算を <b class="num">${yen(-rest)}</b> 超えました`}</p>`}
    ${g.free ? `<p class="mu fd-note">予算を決めていない分類で ${yen(g.free)} 使っています。</p>` : ""}`
  );
}
/* 分類ごと */
function bgCatsHTML(g) {
  if (budget.edit) return bgEditHTML(g);
  const pace = g.isNow && g.upto ? g.upto / g.dim : null;
  const rows = g.rows.filter(r => r.b || r.v).sort((a, b) => (b.b ? 1 : 0) - (a.b ? 1 : 0) || (b.b && a.b ? b.v / b.b - a.v / a.b : b.v - a.v));
  return `<div class="gh">分類ごとの予算<button type="button" class="lnk" data-bg="edit">${g.has ? "変える" : "決める"}</button></div>${
    rows.length
      ? rows
          .map(r => {
            const rest = r.b - r.v;
            const sub = !r.b
              ? `予算なし`
              : rest < 0
                ? `<b class="bad">${yen(-rest)} 超え</b>`
                : g.isNow
                  ? `残り ${yen(rest)}・今日から1日 <b>${yen(perDay(rest, g.left))}</b>`
                  : `残り ${yen(rest)}`;
            return `<div class="bg-r${r.b ? "" : " nob"}">${ico(r.c)}<div class="cell"><div class="nm"><span>${esc(r.c)}</span><span class="num">${yen(r.v)}${r.b ? `<small> / ${yen(r.b)}</small>` : ""}</span></div>${r.b ? bgBar(r.v, r.b, pace, rest < 0) : ""}<small class="mu">${sub}${r.t ? `・今日 ${yen(r.t)}` : ""}</small></div></div>`;
          })
          .join("")
      : `<div class="mu">この月度の明細はまだありません。</div>`
  }`;
}
/* 予算を書きかえる：分類ごとの入力欄（空にすると予算なし） */
function bgEditHTML(g) {
  return `<div class="gh">分類ごとの予算を決める</div>
  <div class="bg-ed">${CATS.map(c => {
    const r = g.rows.find(x => x.c === c) || { b: 0, avg: 0 };
    const sug = r.avg ? Math.round((r.avg * 0.9) / 500) * 500 : 0;
    return `<div class="bg-er">${ico(c, 1)}<span class="bg-en">${esc(c)}<small class="mu">${r.avg ? `平均 ${yen(r.avg)}` : "まだ記録なし"}${sug ? `・<button type="button" class="lnk" data-bgsug="${esc(c)}" data-v="${sug}">目安 ${yen(sug)} を入れる</button>` : ""}</small></span><span class="fd-in">¥<input type="number" inputmode="numeric" data-nocalc="1" data-bgb="${esc(c)}" value="${r.b || ""}" placeholder="なし" aria-label="${esc(c)}の予算" autocomplete="off"></span></div>`;
  }).join("")}</div>
  <div class="bg-act"><button type="button" class="u-btn pri" data-bg="save">保存</button><button type="button" class="u-btn txt" data-bg="cancel">やめる</button></div>`;
}
/* ---------- 操作 ---------- */
function budgetSave() {
  let n = 0;
  document.querySelectorAll("#bgCats [data-bgb]").forEach(el => {
    const x = catEntry(el.dataset.bgb);
    if (!x) return;
    const v = Math.round(Number(el.value) || 0);
    if (v > 0) {
      x.b = v;
      n++;
    } else delete x.b;
  });
  saveMaster();
  budget.edit = false;
  render();
  toast(n ? `${n}つの分類に予算を決めました` : "予算をなしにしました");
}
document.addEventListener("click", e => {
  const b = e.target.closest("#v-budget [data-bg], #v-budget [data-bgsug]");
  if (!b) return;
  const d = b.dataset;
  if (d.bgsug) {
    const el = document.querySelector(`#bgCats [data-bgb="${CSS.escape(d.bgsug)}"]`);
    if (el) el.value = d.v;
  } else if (d.bg === "edit") {
    budget.edit = true;
    renderBudget();
    $("bgCats").scrollIntoView({ block: "start" });
    document.querySelector("#bgCats [data-bgb]")?.focus({ preventScroll: true });
  } else if (d.bg === "cancel") {
    budget.edit = false;
    renderBudget();
  } else if (d.bg === "save") budgetSave();
});
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.isComposing || !e.target.closest("#v-budget")) return;
  if (e.target.dataset.bgb) {
    e.preventDefault();
    budgetSave();
  }
});
