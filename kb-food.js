/* ===================== 家計簿：食費（朝・昼・夜・おやつ別に見て、減らせる額を探す） =====================
  ・食費の明細に「いつの分か」（use：朝／昼／夜／おやつ／共通）を付けられる。付けていない明細は「未設定」
  ・スーパーのまとめ買いは、入力欄の「分ける」でレシートを朝・昼・夜・おやつに分けて記録（残りは共通）
  ・「食費」画面（data-tab="food"）：今月度の目標と1日に使える額、いつの分ごとの金額、減らせる額の目安、
    今週と先週の比べ、お店ごとの金額、まだ付けていない明細にその場で付ける欄
  kb.js / kb-view.js / kb-entry.js の関数（items・save・render・entry など）をそのまま使う */

const USES = ["朝", "昼", "夜", "おやつ", "共通"];
const USE_EMO = { 朝: "🌅", 昼: "☀️", 夜: "🌙", おやつ: "🍫", 共通: "🧺", 未設定: "❔" };
const USE_COL = { 朝: "#f2a33a", 昼: "#3fa7d6", 夜: "#6c63c7", おやつ: "#e0559a", 共通: "#4caf7a", 未設定: "#a3a3ad" };
const USE_NAME = { 朝: "朝ごはん", 昼: "昼ごはん", 夜: "夜ごはん", おやつ: "おやつ・飲み物", 共通: "共通（米・調味料など）", 未設定: "未設定" };
/* 食費として見る分類（食費・外食のほか、名前に「食」「カフェ」「コンビニ」などが入る分類） */
const isFood = c => /食|カフェ|コンビニ|おやつ|飲/.test(c || "");
const isEatOut = c => /外食|カフェ/.test(c || "");
/* コンビニらしいメモ */
const CONV = /コンビニ|セブン|ローソン|ファミ|ミニストップ|デイリー|ニューデイズ|newdays|セイコーマート|7-?11/i;
const KFG = "okane.foodgoal"; // 月度の食費の目標（この端末に保存）
const food = { split: null, useTouched: false }; // 入力欄：分けているときの金額 {朝:0,…}・いつの分を自分で選んだか

/* ---------- 入力欄（kb-entry.js から呼ぶ） ---------- */
/* いつの分の初期値：同じメモで前に付けた分 → 今日の外食なら時刻から → なし */
function guessUse(d) {
  if (!isFood(d.category)) return "";
  if (d.memo) {
    const prev = [...items].sort((a, b) => (a.date < b.date ? 1 : -1)).find(i => i.memo === d.memo && i.use);
    if (prev) return prev.use;
  }
  if (isEatOut(d.category) && d.date === today()) {
    const h = new Date().getHours();
    return h < 10 ? "朝" : h < 15 ? "昼" : h < 17 ? "おやつ" : "夜";
  }
  return "";
}
function foodEntryOpen() {
  food.split = null;
  food.useTouched = entry.mode === "edit";
  if (entry.mode === "add") entry.d.use = guessUse(entry.d);
}
/* 分類・メモが変わったとき（自分で選んでいなければ選び直す） */
function foodEntryAuto() {
  if (!food.useTouched) entry.d.use = guessUse(entry.d);
  if (!isFood(entry.d.category)) food.split = null;
}
function useRowHTML() {
  const x = entry.d;
  if (!x || !isFood(x.category)) return "";
  const sp = food.split;
  return `<div class="ie-row ie-uses" role="group" aria-label="いつの分">${USES.map(u => {
    const on = !sp && x.use === u;
    return `<button type="button" class="ie-c${on ? " on" : ""}" data-ieuse="${u}" aria-pressed="${on}"><span aria-hidden="true">${USE_EMO[u]}</span>${u}</button>`;
  }).join("")}${entry.mode === "add" ? `<button type="button" class="ie-c ie-spb${sp ? " on" : ""}" data-iesplit="1" aria-pressed="${!!sp}"><span aria-hidden="true">✂️</span>分ける</button>` : ""}</div>${sp ? splitHTML() : ""}`;
}
function splitHTML() {
  const sp = food.split;
  return `<div class="ie-split"><p class="ie-sph">レシートの合計のうち、朝・昼・夜・おやつの分を入れてください。残りは「共通」になります。</p><div class="ie-spg">${USES.slice(0, 4)
    .map(u => `<label><span>${USE_EMO[u]} ${u}</span><input type="number" inputmode="numeric" data-nocalc="1" data-iesp="${u}" value="${sp[u] || ""}" placeholder="0" autocomplete="off"></label>`)
    .join("")}<div class="ie-sprest"><span>${USE_EMO.共通} 共通</span><b id="ieSpRest" class="num"></b></div></div></div>`;
}
function paintSplitRest() {
  const el = $("ieSpRest");
  if (!el || !food.split) return;
  const rest = (entry.d.amount || 0) - USES.slice(0, 4).reduce((s, u) => s + (food.split[u] || 0), 0);
  el.textContent = yen(rest);
  el.classList.toggle("neg", rest < 0);
}
function paintUseRow() {
  const el = $("ieUse");
  if (!el) return;
  el.innerHTML = useRowHTML();
  paintSplitRest();
}
/* 保存するときの明細。分けているときは分けた数だけ。分けた額が合計を超えるときは false */
function foodSplitItems(x) {
  if (!isFood(x.category)) delete x.use;
  else if (!x.use) delete x.use;
  if (entry.mode !== "add" || !food.split || !isFood(x.category)) return null;
  const parts = USES.slice(0, 4).map(u => [u, Math.round(food.split[u] || 0)]);
  const rest = x.amount - parts.reduce((s, p) => s + p[1], 0);
  if (rest < 0) {
    toast("分けた金額がレシートの合計を超えています");
    return false;
  }
  return [...parts, ["共通", rest]].filter(p => p[1] > 0).map(([u, v]) => ({ ...x, amount: v, use: u, id: uid() }));
}
document.addEventListener("click", e => {
  const b = e.target.closest("#ie [data-ieuse], #ie [data-iesplit]");
  if (!b) return;
  e.stopPropagation();
  entry.d.memo = ($("ieMemo")?.value || "").trim();
  if (b.dataset.ieuse) {
    entry.d.use = entry.d.use === b.dataset.ieuse ? "" : b.dataset.ieuse;
    food.useTouched = true;
    food.split = null;
  } else food.split = food.split ? null : {};
  paintUseRow();
  if (food.split) document.querySelector("#ie [data-iesp]")?.focus();
});
document.addEventListener("input", e => {
  if (e.target.dataset && e.target.dataset.iesp && food.split) {
    food.split[e.target.dataset.iesp] = Math.round(Number(e.target.value) || 0);
    paintSplitRest();
  } else if (e.target.id === "ieAmt") paintSplitRest();
});

/* ---------- 集計 ---------- */
const useOf = i => (USES.includes(i.use) ? i.use : "未設定");
function foodData() {
  const p = view.month,
    pm = shiftM(p, -1),
    all = items.filter(i => isFood(i.category)),
    cur = all.filter(i => inPeriod(i.date, p)),
    prev = all.filter(i => inPeriod(i.date, pm)),
    dim = FIN.periodDays(p),
    td = today(),
    isNow = p === thisPeriod(),
    upto = isNow ? FIN.dayIndex(td, p) + 1 : p > thisPeriod() ? 0 : dim,
    tot = sumOf(cur),
    scale = upto > 0 ? dim / upto : 1;
  /* 前の月度の同じ日まで */
  const prevSame = sumOf(prev.filter(i => FIN.dayIndex(i.date, pm) < upto));
  /* 直近3つの月度（今月度は入れない）の平均 */
  const past = [1, 2, 3].map(k => shiftM(p, -k)).filter(m => m >= FIN.MIN_PERIOD);
  const pastSums = past.map(m => sumOf(all.filter(i => inPeriod(i.date, m)))).filter(v => v > 0);
  const pastAvg = pastSums.length ? Math.round(pastSums.reduce((s, v) => s + v, 0) / pastSums.length) : 0;
  const by = {},
    byPrev = {};
  [...USES, "未設定"].forEach(u => {
    by[u] = { all: 0, out: 0, n: 0 };
    byPrev[u] = 0;
  });
  cur.forEach(i => {
    const u = by[useOf(i)];
    u.all += i.amount;
    u.n++;
    if (isEatOut(i.category)) u.out += i.amount;
  });
  prev.forEach(i => (byPrev[useOf(i)] += i.amount));
  return { p, pm, all, cur, prev, dim, upto, isNow, tot, scale, prevSame, pastAvg, by, byPrev, proj: Math.round(tot * scale) };
}

/* 減らせる額の目安（月度あたり。重ならないように分ける：おやつ → 外食 → コンビニ） */
function cutIdeas(g) {
  const { cur, scale, upto } = g;
  if (!upto || !cur.length) return [];
  const ideas = [];
  const snack = cur.filter(i => i.use === "おやつ");
  const out = cur.filter(i => isEatOut(i.category) && i.use !== "おやつ");
  const conv = cur.filter(i => !isEatOut(i.category) && i.use !== "おやつ" && CONV.test(i.memo || ""));
  /* 自炊の1食の目安：外食でもおやつでもない食費 ÷（今日までの日数×3 − 外食の回数） */
  const home = cur.filter(i => !isEatOut(i.category) && i.use !== "おやつ");
  const meals = upto * 3 - out.length;
  const homeMeal = meals > 0 && sumOf(home) ? Math.max(100, Math.round(sumOf(home) / meals)) : 300;
  const sv = sumOf(snack) * scale;
  if (sv > 0)
    ideas.push({ k: "おやつ", t: "おやつ・飲み物を半分に", d: `このペースだと月度で ${yen(Math.round(sv))}（${snack.length}件）`, v: Math.round(sv / 2) });
  if (out.length) {
    const avg = Math.round(sumOf(out) / out.length);
    const v = Math.round(((out.length * scale) / 2) * Math.max(0, avg - homeMeal));
    if (v > 0) ideas.push({ k: "外食", t: "外食の半分を自炊に", d: `外食 ${out.length}回・平均 ${yen(avg)} → 自炊なら1食 約${yen(homeMeal)}`, v });
  }
  const cv = sumOf(conv) * scale;
  if (cv > 0) ideas.push({ k: "コンビニ", t: "コンビニの買い物を半分に", d: `このペースだと月度で ${yen(Math.round(cv))}（${conv.length}回・おやつ以外）`, v: Math.round(cv / 2) });
  return ideas.sort((a, b) => b.v - a.v);
}

/* ---------- 描画 ---------- */
const fdYen = v => `<b class="num">${yen(v)}</b>`;
const fdDiff = (d, base) =>
  base ? `<span class="dl ${dcls(d)}">${d === 0 ? "±0" : (d > 0 ? "▲" : "▼") + yen(Math.abs(d))}</span>` : `<span class="dl">—</span>`;
function renderFood() {
  const root = $("v-food");
  if (!root) return;
  const g = foodData();
  $("fdGoal").innerHTML = fdGoalHTML(g);
  $("fdUse").innerHTML = useHTML(g);
  $("fdCut").innerHTML = cutHTML(g);
  $("fdWeek").innerHTML = weekHTML(g);
  $("fdShop").innerHTML = shopHTML(g);
  $("fdTag").innerHTML = tagHTML(g);
}
/* 目標と、今日から1日に使える額 */
function fdGoalHTML(g) {
  const goal = Number(lsGet(KFG, 0)) || 0;
  const { tot, proj, dim, upto, isNow, prevSame, pastAvg } = g;
  const left = dim - upto + 1; // 今日を入れた残りの日数
  const tile = (a, b, c) => `<div><span>${a}</span><b>${b}</b>${c || ""}</div>`;
  let h = `<div class="gh">${FIN.periodLabel(g.p)}の食費<small>食費・外食など ${upto ? `${upto}/${dim}日目` : "まだ始まっていません"}</small></div>
    <div class="tiles">${tile("いままで", yen(tot), `<small>${fdDiff(tot - prevSame, prevSame)} 前の月度の同じ日まで</small>`)}${tile(isNow ? "月度末の見込み" : "合計", yen(isNow ? proj : tot))}${tile("1日あたり", yen(upto ? Math.round(tot / upto) : 0))}</div>`;
  const editing = !goal || food.goalEdit;
  if (editing) {
    const sug = pastAvg ? Math.round((pastAvg * 0.9) / 1000) * 1000 : 0;
    h += `<div class="fd-goal fd-ge"><label>月度の目標<span class="fd-in">¥<input type="number" inputmode="numeric" id="fdGoalIn" value="${goal || sug || ""}" placeholder="30000" aria-label="月度の食費の目標" autocomplete="off"></span></label><button type="button" class="u-btn pri" data-fgoal="save">決める</button>${goal ? `<button type="button" class="u-btn txt" data-fgoal="cancel">やめる</button>` : ""}</div>
      <p class="mu fd-note">${sug ? `直近の平均は ${yen(pastAvg)}。まずは1割減の ${yen(sug)} を入れています。` : "1か月の食費の上限を決めると、今日から1日にいくらまで使えるかを出します。"}</p>`;
  } else {
    const rest = goal - tot,
      perDay = left > 0 ? Math.floor(rest / left) : 0,
      pct = Math.min(100, (tot / goal) * 100),
      paceOk = !isNow || proj <= goal;
    h += `<div class="fd-goal"><div class="fd-gl"><span>目標 ${yen(goal)}</span><button type="button" class="lnk" data-fgoal="edit">変える</button></div>
      <div class="track fd-bar"><span style="width:${Math.max(2, pct)}%;background:${rest < 0 ? "var(--u-danger)" : paceOk ? "var(--u-ok)" : "var(--u-warn)"}"></span>${isNow ? `<i style="left:${((upto / dim) * 100).toFixed(1)}%" title="今日"></i>` : ""}</div>
      ${
        !isNow
          ? `<p class="fd-big">${rest >= 0 ? `目標より ${fdYen(rest)} 少なく済みました` : `目標を ${fdYen(-rest)} 超えました`}</p>`
          : rest < 0
            ? `<p class="fd-big bad">目標を ${fdYen(-rest)} 超えています。残り${left}日は買い置きでしのぐ日に。</p>`
            : `<p class="fd-big">今日から1日 ${fdYen(perDay)} まで<small>あと ${yen(rest)}・残り${left}日</small></p>
               <p class="mu fd-note">${paceOk ? `このペースなら月度末に ${yen(goal - proj)} 余ります。` : `このペースだと ${yen(proj - goal)} 超えます。1日 ${yen(Math.ceil((proj - goal) / Math.max(1, left)))} ずつ減らすと目標どおりです。`}</p>`
      }</div>`;
  }
  return h;
}
/* いつの分ごと */
function useHTML(g) {
  const { by, byPrev, tot, upto, scale, isNow } = g;
  if (!tot) return `<div class="gh">いつの分ごと</div><div class="mu">この月度の食費の明細はまだありません。</div>`;
  const rows = [...USES, "未設定"].filter(u => by[u].all || byPrev[u]);
  const mx = Math.max(1, ...rows.map(u => by[u].all));
  /* 1日あたり：共通は朝・昼・夜で割り振って見る */
  const meals = ["朝", "昼", "夜"],
    mealSum = meals.reduce((s, u) => s + by[u].all, 0);
  const perMeal = u => {
    if (!upto || !mealSum) return 0;
    const share = by.共通.all * (by[u].all / mealSum);
    return Math.round((by[u].all + share) / upto);
  };
  return `<div class="gh">いつの分ごと<small>${isNow ? "右は前の月度との差（今月度は見込み）" : "右は前の月度との差"}</small></div>${rows
    .map(u => {
      const v = by[u].all,
        pv = byPrev[u],
        cmp = isNow ? Math.round(v * scale) : v,
        out = by[u].out;
      const sub = [
        out ? `うち外食 ${yen(out)}` : "",
        meals.includes(u) && perMeal(u) ? `1日 約${yen(perMeal(u))}（共通を割り振り）` : "",
        `${by[u].n}件`,
      ].filter(Boolean).join("・");
      return `<div class="fd-ur"><span class="fd-ui" aria-hidden="true">${USE_EMO[u]}</span><div class="cell"><div class="nm"><span>${USE_NAME[u]}</span><small>${Math.round((v / tot) * 100)}%</small></div><div class="track"><span style="width:${Math.max(v ? 2 : 0, (v / mx) * 100)}%;background:${USE_COL[u]}"></span></div><small class="mu">${sub}</small></div><div class="rt">${yen(v)}${fdDiff(cmp - pv, pv)}</div></div>`;
    })
    .join("")}${by.未設定.all ? `<p class="mu fd-note">「未設定」が ${yen(by.未設定.all)} あります。下の「いつの分を付ける」で付けると、どこを減らせるかがはっきりします。</p>` : ""}`;
}
/* 減らせる額の目安 */
function cutHTML(g) {
  const ideas = cutIdeas(g);
  const head = `<div class="gh">減らせる額の目安<small>月度あたり</small></div>`;
  if (!ideas.length) return head + `<div class="mu">いつの分を付けた明細がたまると、ここに減らせる額が出ます。</div>`;
  const sum = ideas.reduce((s, x) => s + x.v, 0);
  return (
    head +
    `<p class="fd-big">ぜんぶやると 約 ${fdYen(sum)} / 月<small>返済に回せる額の目安</small></p>` +
    ideas
      .map(x => `<div class="fd-cut"><span class="fd-ui" aria-hidden="true">${x.k === "外食" ? "🍜" : x.k === "コンビニ" ? "🏪" : USE_EMO.おやつ}</span><div class="cell"><b>${x.t}</b><small class="mu">${x.d}</small></div><b class="num fd-cv">−${yen(x.v)}</b></div>`)
      .join("") +
    `<p class="mu fd-note">いちばん上の1つだけに絞って、1週間ためしてみてください。来週ここと「今週と先週」で結果が見られます。</p>`
  );
}
/* 今週（今日までの7日）と先週 */
function weekHTML(g) {
  const td = today(),
    back = n => FIN.ds(new Date(FIN.pd(td).getTime() - n * 864e5));
  const w0 = g.all.filter(i => i.date > back(7) && i.date <= td),
    w1 = g.all.filter(i => i.date > back(14) && i.date <= back(7));
  const a = sumOf(w0),
    b = sumOf(w1);
  const row = u => {
    const x = sumOf(w0.filter(i => useOf(i) === u)),
      y = sumOf(w1.filter(i => useOf(i) === u));
    return x || y ? `<div class="fd-wr"><span>${USE_EMO[u]} ${u}</span><span class="num">${yen(y)}</span><span class="num">${yen(x)}</span>${fdDiff(x - y, y)}</div>` : "";
  };
  return `<div class="gh">今週と先週<small>${md(back(6))}〜${md(td)} と その前の7日</small></div>
    <p class="fd-big">今週 ${fdYen(a)} ${fdDiff(a - b, b)}<small>先週 ${yen(b)}</small></p>
    ${a || b ? `<div class="fd-wr fd-wh"><span></span><span>先週</span><span>今週</span><span></span></div>${[...USES, "未設定"].map(row).join("")}` : `<div class="mu">この2週間の食費の明細はありません。</div>`}`;
}
/* お店（メモ）ごと */
function shopHTML(g) {
  const m = {};
  g.cur.forEach(i => {
    const k = i.memo || i.category;
    (m[k] = m[k] || { v: 0, n: 0 }).v += i.amount;
    m[k].n++;
  });
  const top = Object.entries(m).sort((a, b) => b[1].v - a[1].v).slice(0, 6);
  if (!top.length) return "";
  return `<div class="gh">どこで使っているか<small>メモごと・多い順</small></div>${top
    .map(([k, x]) => `<div class="fd-sr"><span>${esc(k)}</span><small class="mu">${x.n}回・平均 ${yen(Math.round(x.v / x.n))}</small><b class="num">${yen(x.v)}</b></div>`)
    .join("")}`;
}
/* まだ付けていない明細に、その場で付ける */
function tagHTML(g) {
  const un = g.cur.filter(i => !USES.includes(i.use)).sort((a, b) => b.date.localeCompare(a.date));
  if (!un.length) return `<div class="gh">いつの分を付ける</div><div class="mu">この月度の食費は、ぜんぶ付いています。</div>`;
  return `<div class="gh">いつの分を付ける<small>${un.length}件・押すとすぐ保存</small></div>${un
    .slice(0, 30)
    .map(
      i => `<div class="fd-tr"><div class="fd-tt"><span class="mu num">${md(i.date)}</span><b>${esc(i.memo || i.category)}</b><span class="num">${yen(i.amount)}</span></div><div class="fd-tc" role="group" aria-label="いつの分">${USES.map(u => `<button type="button" data-fuse="${esc(i.id)}" data-u="${u}"><span aria-hidden="true">${USE_EMO[u]}</span>${u}</button>`).join("")}</div></div>`,
    )
    .join("")}${un.length > 30 ? `<p class="mu fd-note">ほか ${un.length - 30}件</p>` : ""}`;
}

/* ---------- 食費画面の操作 ---------- */
document.addEventListener("click", e => {
  const b = e.target.closest("#v-food [data-fuse], #v-food [data-fgoal]");
  if (!b) return;
  if (b.dataset.fuse) {
    const k = items.findIndex(i => i.id === b.dataset.fuse);
    if (k < 0) return;
    snap();
    items[k] = { ...items[k], use: b.dataset.u };
    save();
    render();
    toast(`${items[k].memo || items[k].category} を「${b.dataset.u}」にしました`, true);
  } else if (b.dataset.fgoal === "save") goalSave();
  else {
    food.goalEdit = b.dataset.fgoal === "edit";
    renderFood();
    if (food.goalEdit) $("fdGoalIn")?.focus();
  }
});
function goalSave() {
  const v = Math.round(Number($("fdGoalIn")?.value) || 0);
  if (!(v > 0)) return toast("目標の金額を入れてください");
  lsSet(KFG, v);
  food.goalEdit = false;
  renderFood();
  toast(`食費の目標を ${yen(v)} にしました`);
}
document.addEventListener("keydown", e => {
  if (e.target.id === "fdGoalIn" && e.key === "Enter" && !e.isComposing) {
    e.preventDefault();
    goalSave();
  }
});
