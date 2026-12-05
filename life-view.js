/* ===================== 新しい画面：ホーム・記録・ストック（買い物リスト）・お金・返済 =====================
  下のタブ（PCは左のメニュー）で切り替える。詳しい画面（明細・予算・食費・グラフ・支払い・借入・計画）は
  お金・返済の中から開き、左上の「‹」で戻る。データは life.js（ストック・食事・買い物リスト）と、
  家計簿（kb*.js）・支払い（pay.js の FIN.pay.life）のものを使う */
lifeLoad();
const lv = {
  day: null, // 記録している日（null は今日）
  meal: null, // 記録中の食事（朝・昼・夜・おやつ）
  q: "", // ストックから探す
  sheet: null, // 開いている下からの画面 {k:"paste"|"draft"|"eat"|"stock"}
  queue: [], // 確認待ちのレシート
  qi: 0,
  armed: null, // 2回押すと消すボタン
};
const LG = t => (t === "stock" || t === "shop" ? "stock" : t === "money" || KBV.includes(t) || KB2_T.includes(t) ? "money" : t === "repay" || PAYV.includes(t) ? "repay" : t === "rec" ? "rec" : "top");
const lwd = d => "日月火水木金土"[FIN.pd(d).getDay()];
const ldd = (a, b) => Math.round((FIN.pd(b) - FIN.pd(a)) / 864e5);
const nf = v => (Math.round(v * 100) / 100).toLocaleString("ja-JP");
const pct = (v, b) => Math.max(0, Math.min(100, b > 0 ? (v / b) * 100 : 0)).toFixed(1);
const lday = () => lv.day || today();
const whenTxt = n => (n < 0 ? `${-n}日過ぎ` : n === 0 ? "今日" : n === 1 ? "明日" : `あと${n}日`);
const GEAR = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`;
const CHECK = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>`;
const head = (title, sub, right = "") => `<header class="lh"><div class="lh-t"><h1>${title}</h1>${sub ? `<span class="lh-s">${sub}</span>` : ""}</div>${right}<button type="button" class="lh-gear" data-tab="kset" aria-label="家計簿の設定">${GEAR}</button></header>`;
const sec = (title, right, body, cls = "") => `<section class="lc ${cls}">${title ? `<div class="lc-h"><h2>${title}</h2>${right ? `<span class="lc-r">${right}</span>` : ""}</div>` : ""}${body}</section>`;
const more = (tab, label) => `<button type="button" class="lmore" data-tab="${tab}">${label} ›</button>`;

/* ===================== 画面の切り替え（kb-view.js の setTab から呼ばれる） ===================== */
FIN.lifeTab = t => {
  document.body.classList.toggle("lon", LIFE_T.includes(t) || KB2_T.includes(t));
  document.querySelectorAll("[data-ltab]").forEach(b => (b.dataset.ltab === LG(t) ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  if (lv.sheet) closeSheet();
  if (t === "rec" && !lv.meal) lv.meal = autoMeal(lday());
  lifeRender();
};
FIN.lifeRender = () => {
  const t = view.tab;
  try {
    if (t === "top") renderTop();
    else if (t === "rec") renderRec();
    else if (t === "stock" || t === "shop") renderStock();
    else if (t === "money") renderMoney();
    else if (t === "repay") renderRepay();
    else if (KB2_T.includes(t)) kb2Render(t); // 家計簿の設定・集計（kb2.js）
  } catch (e) {
    console.error(e);
  }
};
const lifeRender = () => FIN.lifeRender();
/* まだ記録していない最初の食事（夜まで済んでいれば夜） */
function autoMeal(d) {
  return ["朝", "昼", "夜"].find(m => !mealOf(d, m)) || "夜";
}

/* ===================== ホーム ===================== */
/* 今日あと使える額：予算のある分類の、今日の始まりの残り ÷ 残りの日数 − 今日使った額 */
function todayBudget() {
  const g = budgetData(thisPeriod());
  if (!g.has) return null;
  const spent = g.rows.filter(r => r.b).reduce((s, r) => s + r.t, 0);
  const base = perDay(g.B - (g.V - spent), g.left);
  return { g, base, spent, left: base - spent, rest: g.B - g.V, days: g.left };
}
function renderTop() {
  const td = today(),
    P = FIN.pay.life ? FIN.pay.life() : null;
  const sub = P ? `次の給料日 ${md(P.nextPay)}（${whenTxt(ldd(td, P.nextPay))}）` : "";
  $("v-top").innerHTML =
    head(`${md(td)}（${lwd(td)}）`, sub) +
    `<div class="lgrid"><div class="lcol">${topKariHTML()}${topBudgetHTML(todayBudget())}${topDayHTML(dayStatus(td))}</div><div class="lcol">${topCardsHTML()}${topPayHTML(P)}${topListHTML()}</div></div>`;
}
/* 毎月決まって出るお金のうち、前回の額で仮に入っているもの（kb2.js） */
function topKariHTML() {
  const k = typeof kariItems === "function" ? kariItems() : [];
  if (!k.length) return "";
  return `<button type="button" class="kbanner kbtn" data-tab="kfix">${KI.warn}<span><b>仮のまま ${k.length}件</b><br>${esc([...new Set(k.map(i => i.memo))].join("・"))}を届いた額に直してください</span>${KI.chev}</button>`;
}
function topBudgetHTML(tb) {
  if (!tb)
    return `<section class="lc lhero"><span class="lhero-k">今日あと使える額</span><p class="lhero-p">分類ごとの予算を決めると、今日あといくら使えるかがここに出ます。</p><button type="button" class="lbtn wht" data-tab="budget">予算を決める</button></section>`;
  const over = tb.left < 0;
  return `<section class="lc lhero${over ? " over" : ""}">
    <span class="lhero-k">${over ? "今日の分を超えています" : "今日あと使える額"}</span>
    <div class="lhero-v"><span>${over ? "−¥" : "¥"}</span><b class="num">${Math.abs(tb.left).toLocaleString("ja-JP")}</b></div>
    <div class="lbar on-dark"><i style="width:${pct(tb.spent, tb.base)}%"></i></div>
    <div class="lhero-r"><span>${tb.rest >= 0 ? `今月の予算 残り <b class="num">${yen(tb.rest)}</b>` : `今月の予算を <b class="num">${yen(-tb.rest)}</b> 超えています`}</span><span>あと${tb.days}日</span></div>
  </section>`;
}
function topDayHTML(ds) {
  const row = (ok, name, val) => `<div class="ldone-r${ok ? " ok" : ""}"><span class="ldone-i">${ok ? CHECK : ""}</span><span class="ldone-n">${name}</span><span class="ldone-v">${val}</span></div>`;
  const meals = `<span class="lmchips">${ds.meals.map(m => `<span class="${m.has ? "on" : ""}">${m.m}</span>`).join("")}</span>`;
  return sec(
    "今日の記録",
    `今日の支出 <b class="num">${yen(ds.spend)}</b>`,
    `<div class="ldone">${row(ds.receipts > 0, "支出", ds.receipts ? `${ds.receipts}件・${ds.lines}品` : "まだ")}${row(ds.meals.some(m => m.has), "食事", meals)}${row(ds.used.length > 0, "使い切った物", ds.used.length ? esc(ds.used.join("・")) : "まだ")}</div>
    <button type="button" class="lbtn pri big" data-tab="rec"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>今日を記録する</button>`,
  );
}
/* カード：今回の締めまでの利用（＝次に払う当月利用分）。上限があるものは棒で */
function topCardsHTML() {
  const names = cardNames();
  if (!names.length)
    return sec("カード 今回の利用", "", `<p class="lp">カードの締め日と上限を入れると、次に払う額と使いすぎがわかります。</p><button type="button" class="lbtn" data-tab="budget">カードを設定する</button>`);
  const ds = names.map(n => cardData(n));
  const capped = ds.filter(d => d.cap),
    plain = ds.filter(d => !d.cap);
  const others = otherMethods();
  return sec(
    "カード 今回の利用",
    "＝次に払う当月利用分",
    capped
      .map(
        d => `<div class="lcard"><div class="lcard-t"><span><b>${esc(d.n)}</b><small>${md(d.cur.end)}締め</small></span><span class="num"><b>${yen(d.used)}</b><small> / ${short(d.cap)}</small></span></div>
        <div class="lbar${d.used > d.cap ? " bad" : d.proj > d.cap ? " warn" : ""}"><i style="width:${pct(d.used, d.cap)}%"></i></div>
        ${d.used > d.cap ? `<span class="lwarn">上限を ${yen(d.used - d.cap)} 超えています</span>` : d.proj > d.cap ? `<span class="lwarn">このペースだと上限を ${yen(d.proj - d.cap)} 超えます</span>` : ""}</div>`,
      )
      .join("") +
      (plain.length || others.length
        ? `<div class="lchips">${plain.map(d => `<span>${esc(d.n)} <b class="num">${yen(d.used)}</b></span>`).join("")}${others.map(o => `<span>${esc(o.n)} <b class="num">${yen(o.v)}</b></span>`).join("")}</div>`
        : ""),
  );
}
/* カードの設定がない支払い方法（現金は除く）の、この月度の額 */
function otherMethods() {
  const p = thisPeriod(),
    cards = new Set(cardNames());
  const by = {};
  items.filter(i => inPeriod(i.date, p) && i.method && !cards.has(i.method) && i.method !== FIN.CASH).forEach(i => (by[i.method] = (by[i.method] || 0) + i.amount));
  return Object.entries(by)
    .sort((a, b) => b[1] - a[1])
    .map(([n, v]) => ({ n, v }));
}
function topPayHTML(P) {
  if (!P) return sec("次の支払い", "", `<p class="lp mu">読み込み中…</p>`);
  const td = today();
  const up = P.up.slice(0, 3);
  const rows = up.length
    ? up
        .map(i => {
          const n = ldd(td, i.date);
          return `<div class="lnext${n <= 5 ? " soon" : ""}"><span class="lnext-d"><b class="num">${md(i.date)}</b><em>${whenTxt(n)}</em></span><span class="lnext-n">${esc(i.name)}</span><b class="num">${yen(i.amount)}</b></div>`;
        })
        .join("")
    : `<p class="lp">予定している支払いはありません</p>`;
  return sec("次の支払い", "", rows + more("repay", "支払い予定をすべて見る"));
}
function topListHTML() {
  const un = shop.filter(x => !x.done);
  const est = un.reduce((s, x) => s + (x.est || 0), 0);
  return sec(
    "買い物リスト",
    un.length ? `${un.length}品${est ? `・約${yen(est)}` : ""}` : "",
    (un.length ? `<div class="lchips">${un.map(x => `<span${x.auto ? ' class="auto"' : ""}>${esc(x.name)}</span>`).join("")}</div>` : `<p class="lp">買う物はありません</p>`) + more("shop", "リストを開く"),
  );
}

/* ===================== 記録 ===================== */
function renderRec() {
  const d = lday(),
    td = today();
  if (!lv.meal) lv.meal = autoMeal(d);
  const nav = `<div class="ldaynav"><button type="button" data-lday="-1" aria-label="前の日">‹</button><b>${d === td ? "今日" : `${md(d)}（${lwd(d)}）`}</b><button type="button" data-lday="1" aria-label="次の日"${d >= td ? " disabled" : ""}>›</button></div>`;
  $("v-rec").innerHTML =
    head("記録", d === td ? `${md(d)}（${lwd(d)}）` : "前の日を記録しています", nav) +
    `<div class="lgrid lrecg">${recReceiptHTML(d)}${recMealHTML(d)}${recUseHTML(d)}</div>`;
}
/* 1 レシート（その日の支出。同じレシートの品物はまとめる） */
function recReceiptHTML(d) {
  const its = items.filter(i => i.date === d);
  const groups = [],
    by = {};
  its.forEach(i => {
    if (i.rid) {
      if (!by[i.rid]) groups.push((by[i.rid] = { rid: i.rid, list: [] }));
      by[i.rid].list.push(i);
    } else groups.push({ list: [i] });
  });
  const rows = groups
    .map(g => {
      const a = g.list[0],
        v = sumOf(g.list);
      const name = g.rid ? a.shop || "レシート" : a.memo || a.category;
      const sub = g.rid ? `${a.method}・${g.list.length}品` : `${a.method}${a.use && USES.includes(a.use) ? `・${a.use}` : ""}・${a.category}${a.sub ? "＞" + a.sub : ""}${a.kari ? "・仮" : ""}`;
      return `<button type="button" class="lrc" ${g.rid ? `data-jump="${d}"` : `data-kedit="${esc(a.id)}"`}><span><b>${esc(name)}</b><small>${esc(sub)}</small></span><span class="num">${yen(v)}</span></button>`;
    })
    .join("");
  return sec(
    `<i class="lno">1</i>${d === today() ? "今日" : md(d)}の支出`,
    its.length ? `<b class="num">${yen(sumOf(its))}</b>` : "",
    (rows || `<p class="lp">まだありません。レシートを貼り付けるか、手で入れてください。</p>`) +
      `<div class="lrow2"><button type="button" class="lbtn dash wide" data-lpaste>＋ レシートを貼り付け</button><button type="button" class="lbtn" data-kentry="${d}">手で入れる</button></div>`,
    "lrec-a",
  );
}
/* 2 食事：朝・昼・夜・おやつを選んで、ストックから足す */
function recMealHTML(d) {
  const m = mealOf(d, lv.meal);
  const tabs = MEALS.map(x => {
    const mm = mealOf(d, x);
    return `<button type="button" role="tab" data-lmeal="${x}" aria-selected="${x === lv.meal}"><b>${x}</b><span class="num">${mm ? yen(mealCost(mm)) : "まだ"}</span></button>`;
  }).join("");
  const parts = m
    ? m.parts
        .map(
          p => `<div class="lpart"><span class="lpart-n"><b>${esc(p.name)}</b> ${p.s ? `${nf(p.n)}${esc(p.unit || "")}` : `<small>外で・支出にも入っています</small>`}</span><span class="num">${yen(p.cost)}</span>
          ${p.s ? `<span class="lpm"><button type="button" data-lpstep="${p.id}" data-v="-1" aria-label="${esc(p.name)}を1つ減らす">−</button><button type="button" data-lpstep="${p.id}" data-v="1" aria-label="${esc(p.name)}を1つ増やす">＋</button></span>` : ""}
          <button type="button" class="lx" data-lprm="${p.id}" aria-label="${esc(p.name)}を外す">×</button></div>`,
        )
        .join("")
    : "";
  return sec(
    `<i class="lno">2</i>${d === today() ? "今日" : md(d)}の食事`,
    "",
    `<div class="lmeal" role="tablist" aria-label="いつの食事">${tabs}</div>
    <div class="lparts">${parts || `<p class="lp mu">${lv.meal}はまだ記録していません</p>`}${m && m.parts.length ? `<div class="lpart-sum"><span>${lv.meal}の合計</span><b class="num">${yen(mealCost(m))}</b></div>` : ""}</div>
    <label class="lsearch"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input type="search" id="l-q" placeholder="ストックから探す" aria-label="ストックから探す" value="${esc(lv.q)}" autocomplete="off"></label>
    <div id="l-pick">${pickHTML()}</div>
    <button type="button" class="lbtn col" data-leat>コンビニ・外食を入れる<small>支出にも入ります</small></button>`,
    "lmealsec lrec-b",
  );
}
/* ストックの食品（同じ名前は古い物から食べる） */
function pickHTML() {
  const by = {};
  inStock()
    .filter(s => s.kind === "food")
    .reverse()
    .forEach(s => {
      const k = normName(s.name);
      if (!by[k]) by[k] = { s, left: 0 };
      by[k].left += s.left;
    });
  let list = Object.entries(by);
  const q = normName(lv.q);
  if (q) list = list.filter(([k]) => k.includes(q));
  const cnt = eatCount();
  list.sort((a, b) => (cnt[b[0]] || 0) - (cnt[a[0]] || 0) || (a[1].s.date < b[1].s.date ? 1 : -1));
  if (!list.length)
    return `<p class="lp mu">${q ? "ストックに見つかりません" : "食品のストックはまだありません。レシートを貼り付けると増えます。"}</p>`;
  return `<span class="lpick-h">${q ? "見つかった物" : "よく食べる物"}（押すと1つ足す）</span><div class="lpick">${list
    .slice(0, q ? 30 : 14)
    .map(([, x]) => `<button type="button" data-lpick="${x.s.id}">${esc(x.s.name)} <span>残り${nf(x.left)}${esc(x.s.unit)}</span></button>`)
    .join("")}</div>`;
}
/* 3 使い切った日用品 */
function recUseHTML(d) {
  const list = dailyInUse();
  const done = stock.flatMap(s => (s.uses || []).filter(u => u.e === d).map(() => s.name));
  return sec(
    `<i class="lno">3</i>使い切った日用品`,
    "",
    `<p class="lp">使い切った物だけ押してください。なければそのままで大丈夫です。</p>
    ${list.length ? `<div class="lpick">${list.map(x => `<button type="button" data-luse="${x.s.id}">${esc(x.s.name)} <span>${ldd(x.since, d) + 1}日目</span></button>`).join("")}</div>` : `<p class="lp mu">日用品のストックはまだありません。</p>`}
    ${done.length ? `<p class="lp ok">${CHECK} 使い切った：${esc(done.join("・"))}</p>` : ""}`,
    "lrec-c",
  );
}

/* ===================== ストック・買い物リスト ===================== */
function renderStock() {
  const isList = view.tab === "shop";
  const un = shop.filter(x => !x.done).length;
  const seg = `<div class="lseg"><button type="button" data-tab="stock" aria-current="${!isList ? "page" : "false"}">家にある物</button><button type="button" data-tab="shop" aria-current="${isList ? "page" : "false"}">買い物リスト${un ? ` <b>${un}</b>` : ""}</button></div>`;
  $("v-stock").innerHTML = head("ストック", "") + seg + (isList ? listHTML() : haveHTML());
}
function haveHTML() {
  const foods = inStock()
    .filter(s => s.kind === "food")
    .sort((a, b) => a.name.localeCompare(b.name, "ja") || (a.date < b.date ? -1 : 1));
  const onList = new Set(shop.filter(x => !x.done).map(x => normName(x.name)));
  const fRows = foods
    .map(s => {
      const low = isLow(s);
      const sub = low && onList.has(normName(s.name)) ? "残り少ないので買い物リストに入れました" : `1${esc(s.unit)} ${yen(Math.round(unitCost(s)))}・${md(s.date)}${s.shop ? ` ${esc(s.shop)}で` : ""} ${yen(s.price)}`;
      return `<button type="button" class="lst" data-lstock="${s.id}"><span class="lst-t"><b>${esc(s.name)}</b><span class="num">残り <b>${nf(s.left)}</b> / ${nf(s.total)}${esc(s.unit)}</span></span><span class="lbar sm${low ? " warn" : ""}"><i style="width:${pct(s.left, s.total)}%"></i></span><span class="lst-s${low ? " warn" : ""}">${sub}</span></button>`;
    })
    .join("");
  const td = today();
  const dRows = dailyInUse()
    .map(x => {
      const ld = lastDays(x.s);
      const days = ldd(x.since, td) + 1;
      const sub = [`使って${days}日目`, ld ? `前回は${ld}日（1日 ${yen(Math.round(x.s.price / Math.max(1, x.s.total) / ld))}）` : "", x.spare > 0 ? `予備${nf(x.spare)}${esc(x.s.unit)}` : ""].filter(Boolean).join("・");
      return `<div class="ldaily"><button type="button" class="ldaily-t" data-lstock="${x.s.id}"><b>${esc(x.s.name)}</b><span>${sub}</span></button><button type="button" class="lbtn sm" data-luse="${x.s.id}">使い切った</button></div>`;
    })
    .join("");
  return `<div class="lgrid"><div class="lcol">${sec("食品", "食べたら記録で減る", fRows || `<p class="lp mu">食品のストックはありません</p>`)}</div>
    <div class="lcol">${sec("日用品", "使い切ったら押す", dRows || `<p class="lp mu">日用品のストックはありません</p>`)}
    <button type="button" class="lbtn dash" data-lstockadd>＋ 家にある物を手で足す</button>
    <p class="lp lfoot">ストックは、レシートを貼り付けると自動で増えます。食品は食事の記録で減り、日用品は「使い切った」で次の1つに切り替わります。押すと数や数え方を直せます。</p></div></div>`;
}
function listHTML() {
  const un = shop.filter(x => !x.done),
    done = shop.filter(x => x.done);
  const est = un.reduce((s, x) => s + (x.est || 0), 0);
  const row = x => {
    const have = stock.filter(s => normName(s.name) === normName(x.name));
    const left = have.reduce((v, s) => v + s.left, 0);
    const last = [...have].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    const sub = [last && !x.done ? `残り${nf(left)}${esc(last.unit)}` : "", last && last.shop ? `前回 ${esc(last.shop)}` : ""].filter(Boolean).join("／");
    return `<div class="lchk${x.done ? " done" : ""}"><label><input type="checkbox" data-lshop="${x.id}"${x.done ? " checked" : ""}><span class="lchk-t"><span><b>${esc(x.name)}</b>${x.auto && !x.done ? '<em class="ltag">自動</em>' : ""}</span>${sub ? `<small>${sub}</small>` : ""}</span></label><b class="num">${x.est ? yen(x.est) : ""}</b><button type="button" class="lx" data-lshoprm="${x.id}" aria-label="${esc(x.name)}をリストから消す">×</button></div>`;
  };
  const often = oftenBought();
  return `<div class="ladd"><input type="text" id="l-add" placeholder="買う物を足す（例：卵）" aria-label="買う物を足す" enterkeyhint="done" autocomplete="off" list="l-names"><button type="button" class="lbtn pri" data-ladd>足す</button></div>
  <datalist id="l-names">${nameOpts()}</datalist>
  <div class="lgrid"><div class="lcol">${sec("買う物", est ? `予算の目安 <b class="num">約${yen(est)}</b>` : "", un.map(row).join("") || `<p class="lp mu">買う物はありません</p>`)}
  ${done.length ? sec("買った物", `<button type="button" class="llink" data-lshopclear>チェックした物を消す</button>`, done.map(row).join("")) : ""}</div>
  <div class="lcol">${often.length ? sec("よく買う物", "押すとリストに入る", `<div class="lpick">${often.map(n => `<button type="button" data-loften="${esc(n)}">${esc(n)}</button>`).join("")}</div>`) : ""}
  ${sec("買ったら", "", `<p class="lp">レシートを貼り付けると、リストの品物に自動でチェックが付いて、ストックに入ります。チェックだけ先に付けてもかまいません。残りが少なくなった物は自動でリストに入ります。</p>`)}</div></div>`;
}
/* 入力候補：前に買った物・明細のメモ */
function nameOpts() {
  const seen = new Set(),
    out = [];
  [...stock].sort((a, b) => (a.date < b.date ? 1 : -1)).forEach(s => {
    const k = normName(s.name);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(s.name);
    }
  });
  return out
    .slice(0, 200)
    .map(n => `<option value="${esc(n)}"></option>`)
    .join("");
}

/* ===================== お金 ===================== */
function renderMoney() {
  const p = thisPeriod(),
    [ps, pe] = FIN.periodRange(p);
  $("v-money").innerHTML =
    head("お金", `${FIN.periodLabel(p)}（${md(ps)}〜${md(pe)}）`) +
    `<div class="lgrid"><div class="lcol">${moneyBudgetHTML(p)}${moneyMealHTML(p)}</div><div class="lcol">${moneyCardsHTML()}${moneyLinksHTML()}</div></div>`;
}
function moneyBudgetHTML(p) {
  const g = budgetData(p);
  if (!g.has) return sec("分類ごとの予算", "", `<p class="lp">分類ごとに「買った額」の予算を決めると、残りと1日に使える額が出ます。</p><button type="button" class="lbtn pri" data-tab="budget">予算を決める</button>`);
  const mark = g.upto / g.dim;
  const rows = g.rows
    .filter(r => r.b)
    .map(r => {
      const rest = r.b - r.v;
      const over = rest < 0,
        warn = !over && r.v > r.b * mark;
      const sub = over ? `<span class="bad">${yen(-rest)} 超えています</span>` : rest < r.b * 0.1 ? `残り ${yen(rest)}・今月はもう控える` : `残り ${yen(rest)}・今日から1日 ${yen(perDay(rest, g.left))}`;
      return `<div class="lbg"><div class="lbg-t"><b>${esc(r.c)}</b><span class="num"><b>${yen(r.v)}</b><small> / ${yen(r.b)}</small></span></div><div class="lbar${over ? " bad" : warn ? " warn" : ""}"><i style="width:${pct(r.v, r.b)}%"></i><u style="left:${(mark * 100).toFixed(1)}%"></u></div><span class="lbg-s">${sub}</span></div>`;
    })
    .join("");
  const free = g.rows.filter(r => !r.b && r.v);
  return sec(
    "分類ごとの予算",
    `<button type="button" class="llink" data-tab="budget">変える</button>`,
    `<div class="lbg-sum"><span>買った額 <b class="num">${yen(g.V)}</b> / ${yen(g.B)}</span><span>${g.upto}日目 / ${g.dim}日</span></div>${rows}${free.length ? `<div class="lchips">${free.map(r => `<span>${esc(r.c)} <b class="num">${yen(r.v)}</b></span>`).join("")}</div>` : ""}`,
  );
}
function moneyMealHTML(p) {
  const cur = mealAvg(p),
    prev = mealAvg(shiftM(p, -1));
  const cells = MEALS.map(m => {
    const v = cur[m],
      pv = prev[m];
    const d = v != null && pv != null ? v - pv : null;
    return `<div class="lavg"><span>${m}</span><b class="num">${v != null ? yen(v) : "—"}</b><small class="${d > 0 ? "up" : d < 0 ? "dn" : ""}">${d == null ? "" : d > 0 ? `＋${yen(d)}` : d < 0 ? `−${yen(-d)}` : "±0"}</small></div>`;
  }).join("");
  return sec("1食の平均", "食べた分の金額・前の月度との差", `<div class="lavgs">${cells}</div>` + more("rec", "日ごとの食事を記録する"));
}
function moneyCardsHTML() {
  const names = cardNames();
  const rows = names
    .map(n => {
      const d = cardData(n),
        c = d.c;
      return `<div class="lcd"><span><b>${esc(n)}</b><small>${dayLabel(c.close)}締め・${c.off === 2 ? "翌々月" : "翌月"}${dayLabel(c.pay)}払い</small></span><span class="lcd-r"><b class="num">${yen(d.used)}</b><small class="${d.cap && d.rest < 0 ? "bad" : ""}">${d.cap ? (d.rest >= 0 ? `上限${short(d.cap)}まで ${yen(d.rest)}` : `上限を ${yen(-d.rest)} 超え`) : "上限なし"}</small></span></div>`;
    })
    .join("");
  const others = otherMethods()
    .map(o => `<div class="lcd"><span><b>${esc(o.n)}</b><small>締め日が未設定（この月度の額）</small></span><b class="num">${yen(o.v)}</b></div>`)
    .join("");
  return sec("カード", "今回の利用＝次の当月利用分", (rows + others || `<p class="lp mu">まだカードの利用はありません</p>`) + `<p class="lp lfoot">締め日・支払日・上限は「予算とカード」で設定します。</p>` + more("budget", "カードを設定する"));
}
function moneyLinksHTML() {
  const L = (tab, t, s) => `<button type="button" class="llk" data-tab="${tab}"><b>${t}</b><small>${s}</small></button>`;
  return sec(
    "詳しく見る",
    "",
    `<div class="llks">${L("ksum", "集計", "分類・お店・支払い方法ごと")}${L("list", "明細", "1件ずつの支出・直す")}${L("budget", "予算とカード", "予算・締め日・上限")}${L("food", "食費", "朝昼夜の食費・減らせる額")}${L("graph", "グラフ", "月ごとの推移・平均")}${L("kset", "家計簿の設定", "分類・支払い方法・決まって出るお金")}</div>`,
  );
}

/* ===================== 返済 ===================== */
function renderRepay() {
  const el = $("v-repay");
  if (!el) return;
  const P = FIN.pay.life ? FIN.pay.life() : null;
  if (!P) {
    el.innerHTML = head("返済", "") + `<section class="lc"><p class="lp mu">読み込み中…</p></section>`;
    return;
  }
  el.innerHTML = head("返済", "") + `<div class="lgrid"><div class="lcol">${repayGoalHTML(P)}${repayFlowHTML(P)}</div><div class="lcol">${repayListHTML(P)}${repayLinksHTML()}</div></div>`;
}
function repayGoalHTML(P) {
  const g = P.g,
    td = today();
  if (!g.left) return `<section class="lc ldark"><span class="ldark-k">完済まで</span><b class="ldark-v">借入はありません</b></section>`;
  const end = g.last && g.last.info ? g.last.info.end : null;
  const months = end ? (+end.slice(0, 4) - +td.slice(0, 4)) * 12 + (+end.slice(5, 7) - +td.slice(5, 7)) : null;
  return `<section class="lc ldark">
    <span class="ldark-k">完済まで</span>
    ${end ? `<div class="ldark-m"><span>あと</span><b class="num">${Math.max(0, months)}</b><span>か月</span><em>${end.slice(0, 4)}年${+end.slice(5, 7)}月</em></div>` : `<b class="ldark-v">返済の予定が入っていない借入先があります</b>`}
    <div class="lbar on-dark mint"><i style="width:${(g.rate * 100).toFixed(1)}%"></i></div>
    <div class="ldark-r"><span>残高 <b class="num">${yen(g.left)}</b></span><span>返した ${yen(g.paid)}（${Math.round(g.rate * 100)}%）</span></div>
  </section>`;
}
/* 今月のお金の流れ：手取り − 支払い・返済 − 現金の支出 ＝ 残る見込み。そこから予算の残り（これから使う分）を引いた分を繰上げに */
function repayFlowHTML(P) {
  const st = P.st,
    m = P.money;
  const g = budgetData(thisPeriod());
  const bRest = g.has ? Math.max(0, g.B - g.V) : 0;
  const free = m.rest - bRest;
  const x = Math.floor(Math.max(0, free) / 1000) * 1000;
  const eff = x >= 1000 ? P.prepay(x) : null;
  const L = (k, v, cls = "") => `<div class="lfl ${cls}"><span>${k}</span><span class="num">${v}</span></div>`;
  const flow = sec(
    "今月のお金の流れ",
    `${md(st.s)}〜${md(st.e)}`,
    L(`手取り${m.real ? "" : "（いつもの額）"}`, `<b>${yen(m.inc)}</b>`) +
      L("− 支払い・返済", yen(st.t), "sub") +
      L("− 現金で使った額", yen(m.cash), "sub") +
      L("<b>残る見込み</b>", `<b class="${m.rest < 0 ? "bad" : "ok"}">${yen(m.rest)}</b>`, "tot") +
      (g.has ? L("− 予算の残り（これから使う分）", yen(bRest), "sub") + L("<b>繰上げに回せそうな額</b>", `<b class="${free < 0 ? "bad" : "ok"}">${yen(free)}</b>`, "tot") : `<p class="lp lfoot">予算を決めると、繰上げに回せそうな額も出ます。</p>`),
  );
  const pre = sec(
    "浮いたお金を返すと",
    "",
    eff && (eff.months || eff.int)
      ? `<p class="lp">${yen(x)} を ${esc(eff.a.name)}（年${eff.a.rate}%）に繰上げ返済すると</p>
      <div class="lgain"><div><span>完済が早まる</span><b class="num">${eff.months ? `約${eff.months}か月` : "1か月未満"}</b></div><div><span>減る利息</span><b class="num">約${yen(eff.int)}</b></div></div>
      <p class="lp lfoot">見込みの額です。いちばん年利の高い借入先に返すと、減る利息がいちばん大きくなります。実際に回す額は「計画」で決めてください。</p>
      <button type="button" class="lbtn pri" data-tab="plan">計画で試す・予定に入れる</button>`
      : `<p class="lp">今月は、まだ繰上げに回せる余裕が見込めません。予算の内側で過ごすと、ここに金額と効果が出ます。</p><button type="button" class="lbtn" data-tab="plan">計画で試す</button>`,
  );
  return flow + pre;
}
function repayListHTML(P) {
  const td = today(),
    st = P.st;
  const over = P.up.filter(i => i.date < st.s);
  const list = [...over, ...st.its.filter(i => i.status !== "deferred")].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const rows = list
    .map(i => {
      if (i.status === "paid")
        return `<div class="lpay done"><span class="lpay-ck">${CHECK}</span><span class="lpay-d num">${md(i.date)}</span><span class="lpay-n">${esc(i.name)}</span><span class="num">${yen(i.paidAmount ?? i.amount)}</span></div>`;
      const n = ldd(td, i.date);
      return `<div class="lpay${n < 0 ? " late" : n <= 5 ? " soon" : ""}"><span class="lpay-d"><b class="num">${md(i.date)}</b><em>${whenTxt(n)}</em></span><button type="button" class="lpay-n" data-edit="${i.id}">${P.fxTag(i)}<b>${esc(i.name)}</b><small>${esc(i.method || "")}</small></button><b class="num">${yen(i.amount)}</b>${P.fxBtn(i)}</div>`;
    })
    .join("");
  /* 次の月度の最初のほう（給料日のあとすぐ払うもの） */
  const nx = P.up.filter(i => i.date > st.e).slice(0, 3);
  const nrows = nx.map(i => `<div class="lpay next"><span class="lpay-d"><b class="num">${md(i.date)}</b><em>${whenTxt(ldd(td, i.date))}</em></span><button type="button" class="lpay-n" data-edit="${i.id}">${P.fxTag(i)}<b>${esc(i.name)}</b><small>${esc(i.method || "")}</small></button><b class="num">${yen(i.amount)}</b></div>`).join("");
  return sec("支払い予定", `この月度 ${st.np}/${st.n}件 済み`, (rows || `<p class="lp mu">この月度の支払いはありません</p>`) + (nrows ? `<div class="lpay-sub">次の月度（${md(P.nextPay)}の給料日から）</div>${nrows}` : ""), "lpays");
}
function repayLinksHTML() {
  const L = (tab, t, s) => `<button type="button" class="llk" data-tab="${tab}"><b>${t}</b><small>${s}</small></button>`;
  return sec("詳しく見る", "", `<div class="llks">${L("home", "支払い", "月ごとの一覧・追加・確定")}${L("balance", "借入と完済", "残高・借入先・見通し")}${L("plan", "計画", "繰上げ・補填を試す")}</div>`);
}

/* ===================== 下からの画面（シート） ===================== */
function openSheet(s) {
  lv.sheet = s;
  lv.armed = null;
  document.documentElement.classList.add("lsopen");
  renderSheet();
  const f = $("lsheet").querySelector("[data-focus]");
  if (f) setTimeout(() => f.focus(), 60);
}
function closeSheet() {
  lv.sheet = null;
  lv.queue = [];
  document.documentElement.classList.remove("lsopen");
  const el = $("lsheet");
  el.hidden = true;
  el.innerHTML = "";
}
/* シートの中身を作る関数（kb2.js が家計簿の設定・入力のシートを足す） */
const LSHEETS = { paste: pasteHTML, draft: draftHTML, eat: eatHTML, stock: stockFormHTML };
function renderSheet() {
  const s = lv.sheet,
    el = $("lsheet");
  if (!s) return closeSheet();
  const body = el.querySelector(".ls-b");
  const top = body ? body.scrollTop : 0;
  const v = LSHEETS[s.k]();
  el.innerHTML = `<div class="ls-bk" data-lclose></div><div class="ls-p" role="dialog" aria-modal="true" aria-label="${esc(v.t)}"><div class="ls-h"><b>${v.t}</b><button type="button" class="ls-x" data-lclose aria-label="閉じる">×</button></div><div class="ls-b">${v.b}</div>${v.f ? `<div class="ls-f">${v.f}</div>` : ""}</div>`;
  el.hidden = false;
  const nb = el.querySelector(".ls-b");
  if (nb && top) nb.scrollTop = top;
}

/* ---------- レシートの貼り付け ---------- */
function pasteHTML() {
  return {
    t: "レシートを貼り付け",
    b: `<ol class="lsteps"><li>はじめの1回だけ、下の「Claudeへの頼み方」をコピーして、Claude のチャット（プロジェクトの指示）に貼っておきます</li><li>レシートの写真を Claude に送ります（何枚でも）</li><li>返ってきた文字をすべてコピーして、ここに貼り付けます</li></ol>
    <textarea id="l-paste" rows="9" placeholder="【おかね手帳 レシート】&#10;日付: 2026-12-05&#10;お店: ライフ&#10;- 焼きそば | 3パック | 300 | 食費" data-focus>${esc(lv.sheet.text || "")}</textarea>
    <div class="lrow2"><button type="button" class="lbtn" data-lprompt>Claudeへの頼み方をコピー</button><button type="button" class="lbtn" data-lmanual>貼り付けずに手で入れる</button></div>
    <div id="l-prompt"></div>`,
    f: `<button type="button" class="lbtn pri big" data-lparse>読み込む</button>`,
  };
}
const blankLine = () => ({ id: uid(), name: "", amount: 0, cat: CATS.includes("食費") ? "食費" : CATS[0], q: 1, total: 1, unit: "個", stock: true });
function startDrafts(list) {
  lv.queue = list;
  lv.qi = 0;
  openSheet({ k: "draft" });
}
/* ---------- レシートの確認（貼り付けた内容・手で入れる内容） ---------- */
const dSum = d => d.lines.reduce((s, l) => s + (Math.round(Number(l.amount)) || 0), 0);
function dSumHTML(d) {
  const s = dSum(d),
    n = d.lines.filter(l => l.name || l.amount).length;
  const gap = d.total != null && d.total !== s ? d.total - s : 0;
  return `<span>${n}品 <b class="num">${yen(s)}</b></span>${gap ? `<span class="bad">レシートの合計 ${yen(d.total)} と ${yen(Math.abs(gap))} ずれています</span>` : d.total != null ? `<span class="ok">${CHECK}合計と合っています</span>` : ""}`;
}
const lineHint = l => (l.stock && l.total > 0 && l.amount > 0 ? `1${esc(l.unit || "個")} ${yen(Math.round(l.amount / l.total))}` : "");
function draftHTML() {
  const d = lv.queue[lv.qi];
  const shops = [...new Set(items.map(i => i.shop).filter(Boolean))];
  const lines = d.lines
    .map(
      (l, k) => `<div class="ldl${l.stock ? "" : " off"}">
      <div class="ldl-1"><input type="text" class="ldl-n" data-ll="name" data-k="${k}" value="${esc(l.name)}" placeholder="品名" aria-label="品名" list="l-names2" autocomplete="off"><label class="ldl-a"><span aria-hidden="true">¥</span><input type="number" inputmode="numeric" data-nocalc="1" data-ll="amount" data-k="${k}" value="${l.amount || ""}" placeholder="0" aria-label="金額" autocomplete="off"></label><button type="button" class="lx" data-lldel="${k}" aria-label="この行を消す">×</button></div>
      <div class="ldl-2"><select data-ll="cat" data-k="${k}" aria-label="分類">${opts(CATS, l.cat)}</select><label class="ldl-ck"><input type="checkbox" data-ll="stock" data-k="${k}"${l.stock ? " checked" : ""}>ストック</label>${
        l.stock
          ? `<span class="ldl-q"><input type="number" inputmode="decimal" step="any" data-nocalc="1" data-ll="total" data-k="${k}" value="${l.total}" aria-label="数" autocomplete="off"><input type="text" data-ll="unit" data-k="${k}" value="${esc(l.unit)}" aria-label="単位" autocomplete="off"></span>`
          : ""
      }<span class="ldl-h" id="l-h${k}">${lineHint(l)}</span></div></div>`,
    )
    .join("");
  return {
    t: `レシートの確認${lv.queue.length > 1 ? `（${lv.qi + 1}/${lv.queue.length}）` : ""}`,
    b: `<div class="ldf"><label>日付<input type="date" data-ld="date" value="${d.date}" max="${today()}"></label><label>お店<input type="text" data-ld="shop" value="${esc(d.shop)}" list="l-shops" placeholder="例：ライフ" autocomplete="off"></label><label>支払い<select data-ld="method">${opts(METHODS, d.method)}</select></label></div>
    <datalist id="l-shops">${shops.map(x => `<option value="${esc(x)}"></option>`).join("")}</datalist><datalist id="l-names2">${nameOpts()}</datalist>
    <div class="ldls">${lines}</div>
    <button type="button" class="lbtn dash" data-lladd>＋ 品物を足す</button>
    <p class="lp lfoot">「ストック」に入れた物は、食事や使い切りで減らせます。米・調味料は「33 合」「30 回分」のように使う単位で入れると、1回分の金額が出ます（次からは同じ数え方になります）。</p>`,
    f: `<div class="ldsum" id="l-dsum">${dSumHTML(d)}</div><div class="lrow2">${lv.queue.length > 1 ? `<button type="button" class="lbtn" data-ldskip>とばす</button>` : ""}<button type="button" class="lbtn pri big" data-ldsave>保存する</button></div>`,
  };
}
/* ---------- コンビニ・外食 ---------- */
function eatHTML() {
  const e = lv.sheet.e;
  const memo = [...new Set(items.filter(i => isFood(i.category) && i.memo).sort((a, b) => (a.date < b.date ? 1 : -1)).map(i => i.memo))].slice(0, 40);
  return {
    t: `コンビニ・外食（${md(lday())}）`,
    b: `<div class="lmeal sm" role="tablist" aria-label="いつの食事">${MEALS.map(m => `<button type="button" role="tab" data-lem="${m}" aria-selected="${m === e.meal}"><b>${m}</b></button>`).join("")}</div>
    <label class="lfld">何を食べた？<input type="text" data-le="name" value="${esc(e.name)}" placeholder="例：おにぎり2個とお茶" list="l-eatm" autocomplete="off" data-focus></label>
    <datalist id="l-eatm">${memo.map(x => `<option value="${esc(x)}"></option>`).join("")}</datalist>
    <div class="lfld2"><label class="lfld">金額<span class="ldl-a big"><span aria-hidden="true">¥</span><input type="number" inputmode="numeric" data-nocalc="1" data-le="amount" value="${e.amount || ""}" placeholder="0" autocomplete="off"></span></label>
    <label class="lfld">支払い<select data-le="method">${opts(METHODS, e.method)}</select></label></div>
    <label class="lfld">分類<select data-le="cat">${opts(CATS, e.cat)}</select></label>
    <p class="lp lfoot">支出（明細）と、その食事の両方に入ります。</p>`,
    f: `<button type="button" class="lbtn pri big" data-lesave>保存する</button>`,
  };
}
/* ---------- ストックを直す・手で足す ---------- */
function stockFormHTML() {
  const f = lv.sheet.f;
  const isNew = !lv.sheet.id;
  return {
    t: isNew ? "家にある物を足す" : "ストックを直す",
    b: `<label class="lfld">品名<input type="text" data-lf="name" value="${esc(f.name)}" placeholder="例：米 5kg" list="l-names3" autocomplete="off"${isNew ? " data-focus" : ""}></label>
    <datalist id="l-names3">${nameOpts()}</datalist>
    <div class="lseg sm"><button type="button" data-lfk="food" aria-current="${f.kind === "food" ? "page" : "false"}">食品（食べたら減る）</button><button type="button" data-lfk="daily" aria-current="${f.kind === "daily" ? "page" : "false"}">日用品（使い切ったら押す）</button></div>
    <div class="lfld2"><label class="lfld">全部で<input type="number" inputmode="decimal" step="any" data-nocalc="1" data-lf="total" value="${f.total}" autocomplete="off"></label><label class="lfld">単位<input type="text" data-lf="unit" value="${esc(f.unit)}" placeholder="個・合・枚・回分" autocomplete="off"></label></div>
    <div class="lfld2"><label class="lfld">いまの残り<input type="number" inputmode="decimal" step="any" data-nocalc="1" data-lf="left" value="${f.left}" autocomplete="off"></label><label class="lfld">買った額<span class="ldl-a big"><span aria-hidden="true">¥</span><input type="number" inputmode="numeric" data-nocalc="1" data-lf="price" value="${f.price || ""}" placeholder="0" autocomplete="off"></span></label></div>
    <p class="lp lfoot" id="l-fh">${f.total > 0 && f.price > 0 ? `1${esc(f.unit)} ${yen(Math.round(f.price / f.total))}` : isNew ? "前からあった物は、値段0のままでもかまいません（食事の金額には入りません）。" : ""}</p>`,
    f: `<div class="lrow2">${isNew ? "" : `<button type="button" class="lbtn${lv.armed === "sdel" ? " bad" : ""}" data-lfdel>${lv.armed === "sdel" ? "もう一度押すと消す" : "消す"}</button>`}<button type="button" class="lbtn pri big" data-lfsave>保存する</button></div>`,
  };
}

/* ===================== 操作 ===================== */
/* 元に戻す：ストック・買い物リスト・食事・明細を、押す前の状態に戻す */
function lifeSnap() {
  const s = { st: cj(stock), sh: cj(shop), me: cj(meals), it: cj(items) };
  return () => {
    stock = JSON.parse(s.st);
    shop = JSON.parse(s.sh);
    meals = JSON.parse(s.me);
    items = JSON.parse(s.it);
    save();
    lifeSave();
    render();
  };
}
const ltoast = (msg, undo) => U.toast(msg, { undo });
document.addEventListener("click", e => {
  const root = e.target.closest("#life, #lsheet, #v-repay");
  if (!root) return;
  const b = e.target.closest("button, [data-lclose]");
  if (!b) return;
  const d = b.dataset;
  if (d.lclose !== undefined) return closeSheet();
  /* 記録 */
  if (d.lday) {
    const nd = FIN.ds(new Date(FIN.pd(lday()).getTime() + Number(d.lday) * 864e5));
    if (nd > today()) return;
    lv.day = nd === today() ? null : nd;
    lv.meal = autoMeal(nd);
    return renderRec();
  }
  if (d.lmeal) {
    lv.meal = d.lmeal;
    return renderRec();
  }
  if (d.lpick) {
    const s = eatFromStock(lday(), lv.meal, d.lpick, 1);
    if (s) ltoast(`${lv.meal}に ${s.name} を足しました（残り${nf(s.left)}${s.unit}）`);
    return renderRec();
  }
  if (d.lpstep) {
    mealStep(lday(), lv.meal, d.lpstep, Number(d.v));
    return renderRec();
  }
  if (d.lprm) {
    const undo = lifeSnap();
    mealRemove(lday(), lv.meal, d.lprm);
    render();
    return ltoast("外しました", undo);
  }
  if (d.luse !== undefined && d.luse) {
    const undo = lifeSnap();
    const s = useUp(d.luse, lday());
    if (s) ltoast(`${s.name} を使い切りました${shop.some(x => !x.done && normName(x.name) === normName(s.name)) ? "（買い物リストに入れました）" : ""}`, undo);
    return lifeRender();
  }
  if (d.leat !== undefined) return openSheet({ k: "eat", e: { meal: lv.meal || autoMeal(lday()), name: "", amount: 0, method: lastMethod(), cat: CATS.includes("外食") ? "外食" : CATS[0] } });
  if (d.lem) {
    lv.sheet.e.meal = d.lem;
    return renderSheet();
  }
  if (d.lesave !== undefined) {
    const x = lv.sheet.e;
    const amt = Math.round(Number(x.amount) || 0);
    if (!(amt > 0)) return ltoast("金額を入れてください");
    eatOut(lday(), x.meal, String(x.name || "").trim() || x.cat, amt, x.method, x.cat);
    lv.meal = x.meal;
    closeSheet();
    render();
    return ltoast(`${x.meal}に入れました（${yen(amt)}${typeof budgetToast === "function" ? budgetToast([{ date: lday(), category: x.cat, method: x.method }]) : ""}）`);
  }
  /* レシート */
  if (d.lpaste !== undefined) return openSheet({ k: "paste", text: "" });
  if (d.lmanual !== undefined) return startDrafts([{ date: lday(), shop: "", method: lastMethod(), total: null, lines: [blankLine()] }]);
  if (d.lprompt !== undefined) {
    const txt = receiptPrompt();
    const done = () => ltoast("頼み方をコピーしました。Claude に貼り付けてください");
    const show = () => {
      $("l-prompt").innerHTML = `<p class="lp lfoot">下の文を長押しで全部選んでコピーしてください。</p><textarea readonly rows="8" class="lprompt">${esc(txt)}</textarea>`;
      $("l-prompt").querySelector("textarea").select();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, show);
    else show();
    return;
  }
  if (d.lparse !== undefined) {
    const text = $("l-paste").value;
    lv.sheet.text = text;
    const rs = parseReceipts(text);
    if (!rs.length || !rs.some(r => r.lines.length)) return ltoast("読み取れませんでした。「【おかね手帳 レシート】」から下を全部貼り付けてください");
    return startDrafts(rs.filter(r => r.lines.length).map(receiptDraft));
  }
  if (d.lladd !== undefined) {
    lv.queue[lv.qi].lines.push(blankLine());
    renderSheet();
    const ins = $("lsheet").querySelectorAll(".ldl-n");
    if (ins.length) ins[ins.length - 1].focus();
    return;
  }
  if (d.lldel) {
    lv.queue[lv.qi].lines.splice(Number(d.lldel), 1);
    return renderSheet();
  }
  if (d.ldskip !== undefined) return nextDraft();
  if (d.ldsave !== undefined) {
    const dr = lv.queue[lv.qi];
    dr.lines = dr.lines.filter(l => String(l.name).trim() || Number(l.amount));
    if (!dr.lines.length) return ltoast("品物を入れてください");
    if (!dr.date) return ltoast("日付を入れてください");
    dr.lines.forEach(l => {
      l.name = String(l.name).trim() || l.cat;
      l.amount = Math.round(Number(l.amount) || 0);
      l.total = Number(l.total) > 0 ? Number(l.total) : 1;
      l.unit = String(l.unit || "").trim() || "個";
    });
    const undo = lifeSnap();
    const out = receiptSave(dr);
    const ns = dr.lines.filter(l => l.stock).length;
    ltoast(`${dr.shop || "レシート"} ${out.length}品・${yen(sumOf(out))} を保存${ns ? `（ストックに${ns}品）` : ""}${typeof budgetToast === "function" ? budgetToast(out) : ""}`, undo);
    if (dr.date !== today() && dr.date < today()) lv.day = dr.date;
    return nextDraft();
  }
  /* ストック */
  if (d.lstock) {
    const s = stock.find(x => x.id === d.lstock);
    if (s) openSheet({ k: "stock", id: s.id, f: { name: s.name, kind: s.kind, unit: s.unit, total: s.total, left: s.left, price: s.price } });
    return;
  }
  if (d.lstockadd !== undefined) return openSheet({ k: "stock", id: null, f: { name: "", kind: "food", unit: "個", total: 1, left: 1, price: 0 } });
  if (d.lfk) {
    lv.sheet.f.kind = d.lfk;
    return renderSheet();
  }
  if (d.lfsave !== undefined) return stockFormSave();
  if (d.lfdel !== undefined) {
    if (lv.armed !== "sdel") {
      lv.armed = "sdel";
      return renderSheet();
    }
    const undo = lifeSnap();
    stock = stock.filter(x => x.id !== lv.sheet.id);
    lifeSave();
    closeSheet();
    lifeRender();
    return ltoast("ストックから消しました", undo);
  }
  /* 買い物リスト */
  if (d.ladd !== undefined) return listAddFromInput();
  if (d.loften) {
    listAdd(d.loften);
    return renderStock();
  }
  if (d.lshoprm) {
    shop = shop.filter(x => x.id !== d.lshoprm);
    lifeSave();
    return renderStock();
  }
  if (d.lshopclear !== undefined) {
    const undo = lifeSnap();
    shop = shop.filter(x => !x.done);
    lifeSave();
    renderStock();
    return ltoast("チェックした物を消しました", undo);
  }
  if (d.lsettings) return openRules(d.lsettings);
});
function lastMethod() {
  const last = [...items].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  return last && METHODS.includes(last.method) ? last.method : METHODS[0];
}
function nextDraft() {
  if (lv.qi + 1 < lv.queue.length) {
    lv.qi++;
    renderSheet();
    $("lsheet").querySelector(".ls-b").scrollTop = 0;
  } else {
    closeSheet();
    render();
  }
}
function listAddFromInput() {
  const el = $("l-add");
  const x = listAdd(el.value);
  if (!x && el.value.trim()) ltoast("もうリストに入っています");
  renderStock();
  const n = $("l-add");
  if (n) n.focus();
}
function stockFormSave() {
  const f = lv.sheet.f;
  const name = String(f.name || "").trim();
  if (!name) return ltoast("品名を入れてください");
  const total = Number(f.total) > 0 ? Number(f.total) : 1;
  const left = Math.max(0, Math.min(total, Number(f.left) >= 0 ? Number(f.left) : total));
  const v = { name, kind: f.kind, unit: String(f.unit || "").trim() || "個", total, left, price: Math.max(0, Math.round(Number(f.price) || 0)) };
  if (lv.sheet.id) {
    const s = stock.find(x => x.id === lv.sheet.id);
    if (s) Object.assign(s, v);
  } else stock.push({ id: uid(), ...v, q: 1, date: today(), shop: "", src: null, uses: [], open: null });
  lifeSave();
  closeSheet();
  lifeRender();
  ltoast("保存しました");
}
/* 入力：シートの欄は描き直さずに中身だけ覚える（打っている途中で欄が消えないように） */
document.addEventListener("input", e => {
  const t = e.target;
  if (t.id === "l-q") {
    lv.q = t.value;
    $("l-pick").innerHTML = pickHTML();
    return;
  }
  if (!lv.sheet) return;
  const d = t.dataset;
  if (d.ld) lv.queue[lv.qi][d.ld] = t.value;
  else if (d.ll && d.ll !== "stock" && d.ll !== "cat") {
    const l = lv.queue[lv.qi].lines[Number(d.k)];
    l[d.ll] = d.ll === "amount" || d.ll === "total" ? Number(t.value) || 0 : t.value;
    const h = $("l-h" + d.k);
    if (h) h.innerHTML = lineHint(l);
    $("l-dsum").innerHTML = dSumHTML(lv.queue[lv.qi]);
  } else if (d.le) lv.sheet.e[d.le] = t.value;
  else if (d.lf) {
    const f = lv.sheet.f;
    f[d.lf] = d.lf === "name" || d.lf === "unit" ? t.value : Number(t.value) || 0;
    if (d.lf === "total" && !lv.sheet.id) f.left = f.total; // 足すときは、残りも同じに
    const h = $("l-fh");
    if (h) h.innerHTML = f.total > 0 && f.price > 0 ? `1${esc(f.unit)} ${yen(Math.round(f.price / f.total))}` : "";
    if (d.lf === "total" && !lv.sheet.id) {
      const lf = $("lsheet").querySelector('[data-lf="left"]');
      if (lf) lf.value = f.left;
    }
  }
});
document.addEventListener("change", e => {
  const t = e.target,
    d = t.dataset;
  if (d.lshop) {
    const x = shop.find(y => y.id === d.lshop);
    if (x) {
      x.done = t.checked;
      lifeSave();
      renderStock();
    }
    return;
  }
  if (!lv.sheet || !d.ll) {
    if (lv.sheet && d.lf === "name" && !lv.sheet.id) {
      /* 前に買った物なら、数え方を引き継ぐ */
      const p = prevStock(t.value);
      if (p) {
        Object.assign(lv.sheet.f, { kind: p.kind, unit: p.unit, total: p.total, left: p.total, price: p.price });
        renderSheet();
      }
    }
    return;
  }
  const l = lv.queue[lv.qi].lines[Number(d.k)];
  if (d.ll === "stock") {
    l.stock = t.checked;
    renderSheet();
  } else if (d.ll === "cat") {
    l.cat = t.value;
    l.stock = STOCK_CATS(l.cat);
    renderSheet();
  } else if (d.ll === "name") {
    /* 前に買った物なら、数え方と分類を引き継ぐ */
    const p = prevStock(t.value);
    if (p && l.unit === "個" && l.total === l.q) {
      const per = p.q ? p.total / p.q : p.total;
      Object.assign(l, { unit: p.unit, total: r2(per * (l.q || 1)), stock: true });
      if (!l.amount) l.amount = p.price;
      renderSheet();
    }
  }
});
document.addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.id === "l-add" && !e.isComposing) {
    e.preventDefault();
    listAddFromInput();
  }
  if (e.key === "Escape" && lv.sheet) closeSheet();
});

/* 起動：kb-events.js の setTab はこのファイルより先に動くので、ここで最初の画面を描く */
FIN.lifeTab(view.tab);
