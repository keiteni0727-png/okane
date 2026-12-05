/* ===================== 家計簿：予算（分類ごとの予算・クレカの使いすぎ防止） =====================
  ・分類ごとに月度の予算を決めると、使った額・残り・今日から1日に使える額を出す（マスタの分類に b として保存）
  ・支払い方法をカード（エポス・楽天など）にして締め日・支払日・上限を決めると、
    今回の締めまでに使った額（＝次の支払いの当月利用分になる額）と、上限まで1日にいくら使えるかを出す（マスタの支払い方法に card として保存）
  ・入力欄の下と保存したときの知らせにも、その分類の残り・カードの上限までの残りを出す
  kb.js / kb-view.js の関数（items・MASTER・save・render など）をそのまま使う */

const budget = { edit: false, card: null }; // 予算を書きかえ中か・カードの設定を開いているか（null：閉じている、""：新しいカード、名前：そのカード）

/* ---------- 取り出し ---------- */
const catEntry = n => MASTER.cats.find(x => x.n === n);
const metEntry = n => MASTER.mets.find(x => x.n === n);
const budgetOf = c => catEntry(c)?.b || 0;
const cardOf = m => metEntry(m)?.card || null;
const cardNames = () => MASTER.mets.filter(x => x.card).map(x => x.n);

/* ---------- 日付 ---------- */
const addDays = (d, n) => FIN.ds(new Date(FIN.pd(d).getTime() + n * 864e5));
const dayDiff = (a, b) => Math.round((FIN.pd(b) - FIN.pd(a)) / 864e5);
/* y 年 m 月（0はじまり・はみ出してよい）の day 日。月末を超える日は月末（31＝末日） */
function ymd(y, m, day) {
  const f = new Date(y, m, 1),
    dim = new Date(f.getFullYear(), f.getMonth() + 1, 0).getDate();
  return FIN.ds(new Date(f.getFullYear(), f.getMonth(), Math.min(day, dim)));
}
const dayLabel = d => (d >= 31 ? "末日" : d + "日");

/* ---------- カード：締めの区切り ----------
  date を含む締めの区切り {start, end（締め日）, pay（その分を払う日）} */
function cardCycle(c, date) {
  const y = +date.slice(0, 4),
    m = +date.slice(5, 7) - 1;
  let end = ymd(y, m, c.close);
  if (date > end) end = ymd(y, m + 1, c.close);
  const ey = +end.slice(0, 4),
    em = +end.slice(5, 7) - 1;
  return { start: addDays(ymd(ey, em - 1, c.close), 1), end, pay: ymd(ey, em + c.off, c.pay) };
}
/* カードの数字：今回の締めまで・まだ払っていない締めた分 */
function cardData(n, extra = 0) {
  const c = cardOf(n);
  if (!c) return null;
  const td = today(),
    mine = items.filter(i => i.method === n),
    usedIn = cy => sumOf(mine.filter(i => i.date >= cy.start && i.date <= cy.end));
  const cur = cardCycle(c, td);
  const used = usedIn(cur) + extra,
    days = dayDiff(cur.start, cur.end) + 1,
    done = dayDiff(cur.start, td) + 1,
    left = days - done + 1; // 今日を入れた締めまでの日数
  const proj = Math.round((used / done) * days);
  /* 締めたがまだ払っていない分（翌々月払いなら2回分のこともある） */
  const bills = [];
  let cy = cardCycle(c, addDays(cur.start, -1));
  for (let k = 0; k < 3 && cy.pay >= td; k++) {
    bills.unshift({ ...cy, v: usedIn(cy) });
    cy = cardCycle(c, addDays(cy.start, -1));
  }
  const prev = cardCycle(c, addDays(cur.start, -1));
  return { n, c, cur, used, days, done, left, proj, bills, prevUsed: usedIn(prev), cap: c.cap || 0, rest: (c.cap || 0) - used };
}

/* 支払い管理のカード（借入先の名前）の、その支払日に払う分：家計簿で同じ名前のカードの締めまでの額 */
function cardBill(accName, payDate) {
  const a = norm(accName);
  if (!a || !payDate) return null;
  const n = cardNames().find(x => norm(x) === a) || cardNames().find(x => a.includes(norm(x)) || norm(x).includes(a));
  if (!n) return null;
  const c = cardOf(n),
    y = +payDate.slice(0, 4),
    m = +payDate.slice(5, 7) - 1;
  const cy = cardCycle(c, ymd(y, m - c.off, c.close));
  if (cy.pay.slice(0, 7) !== payDate.slice(0, 7)) return null;
  const v = sumOf(items.filter(i => i.method === n && i.date >= cy.start && i.date <= cy.end));
  return { n, v, start: cy.start, end: cy.end, open: cy.end >= today() };
}
/* 支払い管理の「入れる」：当月利用分の欄に家計簿の額を入れる（入力したのと同じ扱いで合計を計算し直してもらう） */
document.addEventListener("click", e => {
  const b = e.target.closest("[data-kbuse]");
  if (!b) return;
  const el = document.getElementById(b.dataset.kbuse);
  if (!el) return;
  const old = Math.round(Number(el.value) || 0),
    nv = Math.round(Number(b.dataset.v) || 0),
    tot = document.getElementById(b.dataset.kbuse.replace(/-oth$/, "-tot"));
  const fire = x => ["input", "change"].forEach(t => x.dispatchEvent(new Event(t, { bubbles: true })));
  el.value = nv;
  fire(el);
  /* 支払総額も同じだけ増減させる（元金・利息はそのまま） */
  if (tot && tot.value !== "") {
    tot.value = Math.round(Number(tot.value) || 0) + nv - old;
    fire(tot);
  }
});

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
  const past = [1, 2, 3].map(k => shiftM(p, -k)).filter(m => m >= FIN.MIN_PERIOD);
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
  const a = Math.round(Number(x.amount) || 0),
    ac = entry.split ? Math.max(0, splitRest()) : a; // 分類の予算には、分けているときは残りの額だけ
  const orig = entry.mode === "edit" ? items.find(i => i.id === entry.id) : null;
  const out = [];
  const now = thisPeriod();
  const b = budgetOf(x.category);
  if (b && inPeriod(x.date, now)) {
    const used = sumOf(items.filter(i => i.category === x.category && inPeriod(i.date, now) && i.id !== entry.id));
    const rest = b - used - ac,
      left = FIN.periodDays(now) - FIN.dayIndex(today(), now);
    out.push(
      rest >= 0
        ? `<span>${emo(x.category)} ${esc(x.category)}の予算 残り <b class="num">${yen(rest)}</b>${left > 0 ? `<small>（1日 ${yen(perDay(rest, left))}）</small>` : ""}</span>`
        : `<span class="bad">${emo(x.category)} ${esc(x.category)}の予算を <b class="num">${yen(-rest)}</b> 超えます</span>`,
    );
  }
  /* カード：今回の締めの分に入るときだけ（編集なら元の額を引いてから足す） */
  const cc = cardOf(x.method),
    cyc = cc && cardCycle(cc, today()),
    inCyc = d => !!cyc && d >= cyc.start && d <= cyc.end;
  const cd = inCyc(x.date) ? cardData(x.method, a - (orig && orig.method === x.method && inCyc(orig.date) ? orig.amount : 0)) : null;
  if (cd && cd.cap)
    out.push(
      cd.rest >= 0
        ? `<span>${emo(x.method)} ${esc(x.method)}の上限まで <b class="num">${yen(cd.rest)}</b><small>（${md(cd.cur.end)}締め）</small></span>`
        : `<span class="bad">${emo(x.method)} ${esc(x.method)}の上限を <b class="num">${yen(-cd.rest)}</b> 超えます</span>`,
    );
  else if (cd) out.push(`<span>${emo(x.method)} ${esc(x.method)} 今回 <b class="num">${yen(cd.used)}</b><small>（${md(cd.cur.end)}締め・${md(cd.cur.pay)}払い）</small></span>`);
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
  const m = list[0] && list[0].method;
  const cd = m && cardOf(m) ? cardData(m) : null;
  if (cd && cd.cap && list.some(i => i.date >= cd.cur.start)) out.push(cd.rest >= 0 ? `${m} 上限まで${yen(cd.rest)}` : `${m} 上限を${yen(-cd.rest)}超え`);
  return out.length ? "・" + out.join("・") : "";
}

/* ホームの「今月の支出」の下に出す一行（予算・カード） */
function dashBudgetHTML() {
  const g = budgetData(thisPeriod()),
    out = [];
  if (g.has) {
    const rest = g.B - g.V;
    out.push(rest >= 0 ? `<span>予算の残り <b class="num">${yen(rest)}</b>・今日から1日 <b class="num">${yen(perDay(rest, g.left))}</b></span>` : `<span class="bad">予算を <b class="num">${yen(-rest)}</b> 超えています</span>`);
  }
  cardNames().forEach(n => {
    const d = cardData(n);
    out.push(`<span${d.cap && d.rest < 0 ? ' class="bad"' : ""}>${emo(n)} ${esc(n)} 今回 <b class="num">${yen(d.used)}</b>${d.cap ? ` / ${yen(d.cap)}` : ""}</span>`);
  });
  return out.length ? `<button type="button" class="ds-bg" data-tab="budget">${out.join("")}<span class="ds-go" aria-hidden="true">›</span></button>` : "";
}

/* ---------- 描画 ---------- */
const bgBar = (v, b, mark, over) =>
  `<div class="track bg-bar"><span style="width:${Math.max(v ? 2 : 0, Math.min(100, (v / Math.max(1, b)) * 100))}%;background:${over ? "var(--u-danger)" : v > b * (mark ?? 1) ? "var(--u-warn)" : "var(--u-ok)"}"></span>${mark != null && mark < 1 ? `<i style="left:${(mark * 100).toFixed(1)}%" title="今日"></i>` : ""}</div>`;
function renderBudget() {
  if (!$("v-budget")) return;
  const g = budgetData();
  $("bgSum").innerHTML = bgSumHTML(g);
  $("bgCats").innerHTML = bgCatsHTML(g);
  $("bgCards").innerHTML = bgCardsHTML();
}
/* 一番上：予算を決めた分類の合計と、今日から1日に使える額 */
function bgSumHTML(g) {
  const head = `<div class="gh">${FIN.periodLabel(g.p)}の予算<small>${g.upto ? `${g.upto}/${g.dim}日目` : "まだ始まっていません"}</small></div>`;
  if (!g.has)
    return (
      head +
      `<p class="fd-big">分類ごとに上限を決めましょう<small>食費・日用品・娯楽など、分類ごとに月度の予算を決めると「今日から1日にいくらまで使えるか」が出ます。</small></p>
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
  const fg = Number(lsGet(KFG, 0)) || 0;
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
  }${fg ? `<p class="mu fd-note">食費・外食などをまとめた目標（${yen(fg)}）は<button type="button" class="lnk" data-tab="food">食費の画面</button>で見られます。</p>` : ""}`;
}
/* 予算を書きかえる：分類ごとの入力欄（空にすると予算なし） */
function bgEditHTML(g) {
  return `<div class="gh">分類ごとの予算を決める<small>月度あたり・空にすると予算なし</small></div>
  <p class="mu fd-note">「平均」は直近3つの月度の平均、「目安」はその1割減です。減らしたい分類から決めてみてください。</p>
  <div class="bg-ed">${CATS.map(c => {
    const r = g.rows.find(x => x.c === c) || { b: 0, avg: 0 };
    const sug = r.avg ? Math.round((r.avg * 0.9) / 500) * 500 : 0;
    return `<div class="bg-er">${ico(c, 1)}<span class="bg-en">${esc(c)}<small class="mu">${r.avg ? `平均 ${yen(r.avg)}` : "まだ記録なし"}${sug ? `・<button type="button" class="lnk" data-bgsug="${esc(c)}" data-v="${sug}">目安 ${yen(sug)} を入れる</button>` : ""}</small></span><span class="fd-in">¥<input type="number" inputmode="numeric" data-nocalc="1" data-bgb="${esc(c)}" value="${r.b || ""}" placeholder="なし" aria-label="${esc(c)}の予算" autocomplete="off"></span></div>`;
  }).join("")}</div>
  <div class="bg-act"><button type="button" class="u-btn pri" data-bg="save">保存</button><button type="button" class="u-btn txt" data-bg="cancel">やめる</button></div>`;
}
/* カード */
function bgCardsHTML() {
  const names = cardNames();
  const head = `<div class="gh">クレカの使いすぎ防止<small>締めまでに使った額 ＝ 次の支払いの当月利用分</small></div>`;
  if (budget.card != null) return head + cardFormHTML(budget.card);
  if (!names.length)
    return (
      head +
      `<p class="mu fd-note">エポス・楽天などのカードを「支払い方法」として登録し、締め日と上限を決めると、今回の締めまでにいくら使ったか（次に払う当月利用分）と、上限まで1日にいくら使えるかが出ます。明細を入れるときは、支払い方法でそのカードを選んでください。</p>
      <button type="button" class="u-btn pri" data-bgcard="">カードを登録する</button>`
    );
  const ds = names.map(n => cardData(n));
  /* これから払う当月利用分の合計（支払日の近い順） */
  const up = ds.flatMap(d => d.bills.map(b => ({ ...b, n: d.n }))).sort((a, b) => a.pay.localeCompare(b.pay));
  return (
    head +
    ds.map(cardBlockHTML).join("") +
    (up.length
      ? `<div class="bg-bills"><b>これから払う当月利用分（締めた分）</b>${up.map(b => `<div class="bg-bl"><span>${md(b.pay)} ${emo(b.n)} ${esc(b.n)}<small class="mu">${md(b.start)}〜${md(b.end)}の分</small></span><b class="num">${yen(b.v)}</b></div>`).join("")}</div>`
      : "") +
    `<button type="button" class="u-btn txt" data-bgcard="">＋ カードを追加</button>`
  );
}
function cardBlockHTML(d) {
  const { n, c, cur, used, left, proj, cap, rest, days, done, prevUsed } = d;
  const pace = done / days;
  let msg;
  if (!cap) msg = `<p class="mu fd-note">上限を決めると、締めまで1日にいくら使えるかが出ます。${prevUsed ? `前回の締めは ${yen(prevUsed)} でした。` : ""}</p>`;
  else if (rest < 0) msg = `<p class="fd-big bad">上限を <b class="num">${yen(-rest)}</b> 超えています<small>締めの ${md(cur.end)} まで、このカードは使わない日に</small></p>`;
  else
    msg = `<p class="fd-big">締めまで1日 <b class="num">${yen(perDay(rest, left))}</b> まで<small>上限まで あと ${yen(rest)}・残り${left}日</small></p>${proj > cap ? `<p class="mu fd-note bad">このペースだと締めまでに ${yen(proj)}（上限を ${yen(proj - cap)} 超え）。</p>` : `<p class="mu fd-note">このペースなら締めまでに約 ${yen(proj)}。</p>`}`;
  return `<div class="bg-card"><div class="bg-ch">${ico(n)}<div class="cell"><b>${esc(n)}</b><small class="mu">${dayLabel(c.close)}締め・${c.off === 2 ? "翌々月" : "翌月"}${dayLabel(c.pay)}払い</small></div><button type="button" class="lnk" data-bgcard="${esc(n)}">設定</button></div>
    <div class="nm bg-cn"><span class="bg-cl">今回の締め<small class="mu">${md(cur.start)}〜${md(cur.end)}・${md(cur.pay)}に払う</small></span><span class="num"><b>${yen(used)}</b>${cap ? `<small> / ${yen(cap)}</small>` : ""}</span></div>
    ${cap ? bgBar(used, cap, pace, rest < 0) : ""}${msg}</div>`;
}
/* カードの設定：新しいカード（name が ""）か、登録ずみのカード */
function cardFormHTML(name) {
  const c = (name && cardOf(name)) || { close: 31, pay: 27, off: 1 };
  const pc = (FIN.pay.cards && FIN.pay.cards()) || [];
  const free = METHODS.filter(m => !cardOf(m));
  const dayOpts = v => Array.from({ length: 31 }, (_, k) => k + 1).map(k => `<option value="${k}"${k === v ? " selected" : ""}>${dayLabel(k)}</option>`).join("");
  const prev = name ? cardData(name).prevUsed : 0;
  const sug = prev ? Math.round((prev * 0.9) / 1000) * 1000 : 0;
  return `<div class="bg-form">
    ${
      name
        ? `<div class="bg-ch">${ico(name)}<div class="cell"><b>${esc(name)}</b></div></div>`
        : `<label class="bg-fl">カードの名前<input type="text" id="bgcN" list="bgcNs" placeholder="例 エポス" autocomplete="off"></label>
    <datalist id="bgcNs">${[...new Set([...pc.map(x => x.name), ...free])].map(x => `<option value="${esc(x)}">`).join("")}</datalist>
    ${pc.length ? `<div class="bg-pick"><span class="mu">支払い管理のカードから</span>${pc.map(x => `<button type="button" class="ie-c" data-bgpick="${esc(x.name)}" data-day="${x.payDay || ""}">${esc(x.name)}</button>`).join("")}</div>` : ""}
    <p class="mu fd-note">支払い方法にある名前（${free.map(esc).join("・")}）を入れると、それをカードにします。新しい名前なら支払い方法に追加します。</p>`
    }
    <div class="bg-fg">
      <label class="bg-fl">締め日<select id="bgcC">${dayOpts(c.close)}</select></label>
      <label class="bg-fl">支払う月<select id="bgcO"><option value="1"${c.off === 1 ? " selected" : ""}>翌月</option><option value="2"${c.off === 2 ? " selected" : ""}>翌々月</option></select></label>
      <label class="bg-fl">支払日<select id="bgcP">${dayOpts(c.pay)}</select></label>
      <label class="bg-fl">締め1回の上限<span class="fd-in">¥<input type="number" inputmode="numeric" data-nocalc="1" id="bgcCap" value="${c.cap || ""}" placeholder="${sug || "30000"}" autocomplete="off"></span></label>
    </div>
    <p class="mu fd-note">${sug ? `前回の締めは ${yen(prev)}。まずは1割減の ${yen(sug)} くらいがおすすめです。` : "上限は、次の支払いの当月利用分をいくらまでにしたいかで決めてください。空にすると上限なし。"}</p>
    <div class="bg-act"><button type="button" class="u-btn pri" data-bg="csave">保存</button><button type="button" class="u-btn txt" data-bg="ccancel">やめる</button>${name ? `<button type="button" class="u-btn txt danger" data-bg="cdel">カードの設定を外す</button>` : ""}</div>
  </div>`;
}

/* ---------- 操作 ---------- */
/* よく知られたカードの締め日（違っていたら直してもらう） */
const CARD_HINT = [
  [/エポス/, { close: 27, pay: 27 }],
  [/楽天/, { close: 31, pay: 27 }],
];
function cardPick(nm, day) {
  $("bgcN").value = nm;
  const h = CARD_HINT.find(([re]) => re.test(nm));
  if (h) {
    $("bgcC").value = h[1].close;
    $("bgcP").value = h[1].pay;
  }
  if (day) $("bgcP").value = day;
}
function cardSave() {
  const name = budget.card || ($("bgcN")?.value || "").trim();
  if (!name) {
    toast("カードの名前を入れてください");
    $("bgcN")?.focus();
    return;
  }
  let x = metEntry(name);
  if (!x) {
    if (CATS.includes(name)) return toast(`「${name}」は分類にある名前です`);
    x = { ...mkE(name), e: "💳" };
    MASTER.mets.push(x);
    applyMaster();
  } else if (!budget.card && x.card) return toast(`「${name}」はもう登録してあります`);
  x.card = normCard({ close: $("bgcC").value, pay: $("bgcP").value, off: $("bgcO").value, cap: $("bgcCap").value });
  saveMaster();
  budget.card = null;
  render();
  toast(`${name} を ${dayLabel(x.card.close)}締めのカードにしました${x.card.cap ? `（上限 ${yen(x.card.cap)}）` : ""}`);
}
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
  const b = e.target.closest("#v-budget [data-bg], #v-budget [data-bgcard], #v-budget [data-bgpick], #v-budget [data-bgsug]");
  if (!b) return;
  const d = b.dataset;
  if (d.bgcard != null) {
    budget.card = d.bgcard;
    renderBudget();
    if (!d.bgcard) $("bgcN")?.focus();
    $("bgCards").scrollIntoView({ block: "nearest" });
  } else if (d.bgpick) cardPick(d.bgpick, d.day);
  else if (d.bgsug) {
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
  else if (d.bg === "csave") cardSave();
  else if (d.bg === "ccancel") {
    budget.card = null;
    renderBudget();
  } else if (d.bg === "cdel") {
    if (arm("bg-cdel", b, "もう一度押すと外す")) return;
    const x = metEntry(budget.card);
    if (x) delete x.card;
    saveMaster();
    toast(`${budget.card} のカードの設定を外しました（明細はそのまま）`);
    budget.card = null;
    render();
  }
});
document.addEventListener("change", e => {
  if (e.target.id === "bgcN") {
    const nm = e.target.value.trim();
    const h = CARD_HINT.find(([re]) => re.test(nm));
    if (h) {
      $("bgcC").value = h[1].close;
      $("bgcP").value = h[1].pay;
    }
  }
});
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.isComposing || !e.target.closest("#v-budget")) return;
  if (e.target.dataset.bgb) {
    e.preventDefault();
    budgetSave();
  } else if (e.target.closest(".bg-form") && e.target.tagName === "INPUT") {
    e.preventDefault();
    cardSave();
  }
});
