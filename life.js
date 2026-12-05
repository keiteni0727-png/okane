/* ===================== 暮らし：ストック・食事・買い物リスト（データと計算） =====================
  ・レシートを貼り付けると、品物ごとに家計簿の明細（買った額。予算・カードの計算に入る）と、ストック（家にある物）ができる
  ・食事（朝・昼・夜・おやつ）はストックから選ぶ。選んだ分の金額が1食の金額になり、ストックが減る
    コンビニ・外食は1回で、家計簿の明細と食事の両方に入る
  ・日用品は「使い切った」を押す。押した日までの日数から1日あたりの額を出す
  ・残りが少なくなった物は、買い物リストに自動で入る。レシートを貼り付けると、買った物にチェックが付く
  保存：端末（localStorage）と、クラウドの data/users/<id>/ の
    life（{v:1, stock:{ID:品物|null}, list:{ID:品物|null}}）と meal-YYYY-MM（{v:1, items:{ID:食事|null}}）
  画面は life-view.js。家計簿の関数（items・save・uid・today など）をそのまま使う */

const MEALS = ["朝", "昼", "夜", "おやつ"];
const LK = { stock: "okane.stock.v1", list: "okane.list.v1", meals: "okane.meals.v1" };
let stock = []; // {id, name, kind:"food"|"daily", unit, q（買った数）, total（数え方での全体）, left, price, date, shop, src（明細ID）, uses:[{s,e}]（日用品：使い始め・使い切り）, open（日用品：いまのを使い始めた日）}
let shop = []; // {id, name, est（目安の額）, auto（自動で入れた）, done（買った）, at}
let meals = []; // {id: "YYYY-MM-DD_朝", date, meal, parts:[{id, s（ストックID）, name, n, unit, cost, k（明細ID）}]}

/* ---------- 端末に保存 ---------- */
function lifeLoad() {
  const g = k => {
    const v = lsGet(LK[k], []);
    return Array.isArray(v) ? v : [];
  };
  stock = g("stock");
  shop = g("list");
  meals = g("meals");
}
function lifeSaveLocal() {
  lsSet(LK.stock, stock);
  lsSet(LK.list, shop);
  lsSet(LK.meals, meals);
}
function lifeSave() {
  lifeSaveLocal();
  lifePush();
}

/* ---------- クラウドとの同期（家計簿の明細と同じく、項目ごとに送る） ---------- */
const lifeShown = {}; // "life|stock" → {ID: JSON}
let lifeLive = false;
const LIFE_FIELDS = { stock: () => stock, list: () => shop };
function lifeDiff(key, arr) {
  const cur = mapOf(arr),
    prev = lifeShown[key];
  const diff = {};
  new Set([...Object.keys(cur), ...Object.keys(prev || {})]).forEach(id => {
    if (cur[id] !== (prev || {})[id]) diff[id] = cur[id] ? JSON.parse(cur[id]) : null;
  });
  return { cur, prev, diff, any: Object.keys(diff).length > 0 };
}
function lifePush() {
  if (!lifeLive || !col) return;
  /* life：ストックと買い物リスト */
  const up = {};
  let whole = false;
  Object.entries(LIFE_FIELDS).forEach(([f, get]) => {
    const d = lifeDiff("life|" + f, get());
    if (!d.any) return;
    if (!d.prev) whole = true;
    lifeShown["life|" + f] = d.cur;
    up[f] = d.diff; // {stock:{ID:中身|null}}：項目ごとに入れ替える（ui.js の update）
  });
  if (whole) {
    const all = { v: 1 };
    Object.entries(LIFE_FIELDS).forEach(([f]) => (all[f] = Object.fromEntries(Object.entries(lifeShown["life|" + f] || {}).map(([id, j]) => [id, JSON.parse(j)]))));
    write(() => col.doc("life").set(all));
  } else if (Object.keys(up).length) write(() => col.doc("life").update(up));
  /* 食事：月ごと */
  const months = new Set([...meals.map(x => x.date.slice(0, 7)), ...Object.keys(lifeShown).filter(k => k.startsWith("meal|")).map(k => k.slice(5))]);
  months.forEach(m => {
    const d = lifeDiff("meal|" + m, meals.filter(x => x.date.startsWith(m)));
    if (!d.any) return;
    lifeShown["meal|" + m] = d.cur;
    if (!d.prev) write(() => col.doc("meal-" + m).set({ v: 1, items: Object.fromEntries(Object.entries(d.cur).map(([id, j]) => [id, JSON.parse(j)])) }));
    else write(() => col.doc("meal-" + m).update({ items: d.diff }));
  });
}
/* クラウドから届いた内容を反映する。最初の1回は、端末にしかない項目（つながる前に入れた分）を残して送る */
function lifeRemote(docs) {
  const first = !lifeLive;
  let changed = false;
  const take = (key, map, local, set) => {
    const remote = Object.values(map || {}).filter(Boolean);
    const ids = new Set(Object.keys(map || {}));
    let next = remote;
    if (first) next = remote.concat(local.filter(x => !ids.has(x.id))); // 消した印（null）がある項目は戻さない
    lifeShown[key] = Object.fromEntries(Object.entries(map || {}).filter(([, v]) => v).map(([id, v]) => [id, cj(v)]));
    if (cj(next) !== cj(local)) {
      set(next);
      changed = true;
    }
  };
  const life = docs.find(d => d.id === "life");
  const lx = life ? life.data() || {} : null;
  if (lx) {
    take("life|stock", lx.stock, stock, v => (stock = v));
    take("life|list", lx.list, shop, v => (shop = v));
  }
  const mdocs = docs.filter(d => d.id.startsWith("meal-"));
  const got = new Set();
  let nm = first ? meals.filter(x => !mdocs.some(d => d.id === "meal-" + x.date.slice(0, 7))) : [];
  mdocs.forEach(d => {
    const m = d.id.slice(5),
      map = (d.data() || {}).items || {};
    got.add(m);
    lifeShown["meal|" + m] = Object.fromEntries(Object.entries(map).filter(([, v]) => v).map(([id, v]) => [id, cj(v)]));
    const remote = Object.values(map).filter(Boolean);
    const ids = new Set(Object.keys(map));
    nm = nm.concat(remote, first ? meals.filter(x => x.date.startsWith(m) && !ids.has(x.id)) : []);
  });
  if (!first) Object.keys(lifeShown).filter(k => k.startsWith("meal|") && !got.has(k.slice(5))).forEach(k => delete lifeShown[k]);
  if (cj(nm) !== cj(meals)) {
    meals = nm;
    changed = true;
  }
  lifeLive = true;
  lifeSaveLocal();
  if (first) lifePush(); // 端末にしかない分を送る
  return changed;
}

/* ---------- ストックの計算 ---------- */
const unitCost = s => (s.total > 0 ? s.price / s.total : 0);
const isLow = s => s.left > 0 && (s.kind === "daily" ? s.left <= 1 && (s.total > 1 ? true : false) : s.total >= 2 ? s.left <= Math.max(1, s.total * 0.25) : false);
/* 家にある物（使い切っていない物）。同じ名前の物は新しい順 */
const inStock = () => stock.filter(s => s.left > 0).sort((a, b) => (a.date < b.date ? 1 : -1));
const normName = s => String(s || "").normalize("NFKC").replace(/\s+/g, "").toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)); // カタカナとひらがなは同じに
/* 前に同じ名前で買った物（数え方を引き継ぐ） */
function prevStock(name) {
  const n = normName(name);
  return [...stock].sort((a, b) => (a.date < b.date ? 1 : -1)).find(s => normName(s.name) === n);
}
/* 日用品：前回、1つを何日で使い切ったか */
function lastDays(s) {
  const all = stock
    .filter(x => normName(x.name) === normName(s.name))
    .flatMap(x => x.uses || [])
    .filter(u => u.s && u.e)
    .sort((a, b) => (a.e < b.e ? 1 : -1));
  return all.length ? Math.max(1, dayDiff(all[0].s, all[0].e)) : 0;
}

/* ---------- 食事 ---------- */
const mealId = (date, meal) => date + "_" + meal;
const mealOf = (date, meal) => meals.find(x => x.id === mealId(date, meal));
const mealCost = m => (m ? m.parts.reduce((s, p) => s + (p.cost || 0), 0) : 0);
function mealGet(date, meal) {
  let m = mealOf(date, meal);
  if (!m) {
    m = { id: mealId(date, meal), date, meal, parts: [] };
    meals.push(m);
  }
  return m;
}
/* ストックから n 個（合・枚…）食べる */
function eatFromStock(date, meal, sid, n = 1) {
  const s = stock.find(x => x.id === sid);
  if (!s || !(s.left > 0)) return null;
  const k = Math.min(n, s.left);
  s.left = Math.round((s.left - k) * 100) / 100;
  const m = mealGet(date, meal);
  /* 同じ物をもう一度押したら、数を足す */
  const same = m.parts.find(p => p.s === sid);
  const c = Math.round(unitCost(s) * k);
  if (same) {
    same.n = Math.round((same.n + k) * 100) / 100;
    same.cost += c;
  } else m.parts.push({ id: uid(), s: sid, name: s.name, n: k, unit: s.unit, cost: c });
  autoList(s);
  lifeSave();
  return s;
}
/* 食事から外す（ストックから出した分は戻す。外食の分は明細も消す） */
function mealRemove(date, meal, pid) {
  const m = mealOf(date, meal);
  if (!m) return;
  const p = m.parts.find(x => x.id === pid);
  if (!p) return;
  if (p.s) {
    const s = stock.find(x => x.id === p.s);
    if (s) s.left = Math.round((s.left + p.n) * 100) / 100;
  }
  if (p.k) {
    items = items.filter(i => i.id !== p.k);
    save();
  }
  m.parts = m.parts.filter(x => x.id !== pid);
  if (!m.parts.length) meals = meals.filter(x => x !== m);
  lifeSave();
}
/* コンビニ・外食：家計簿の明細と食事の両方に入れる */
function eatOut(date, meal, name, amount, method, category) {
  const it = { id: uid(), date, amount, category, method, memo: name, use: meal };
  items.push(it);
  learn(it);
  save();
  mealGet(date, meal).parts.push({ id: uid(), s: null, name, n: 1, unit: "", cost: amount, k: it.id });
  lifeSave();
  return it;
}

/* ---------- 日用品：使い切った ---------- */
function useUp(sid, date = today()) {
  const s = stock.find(x => x.id === sid);
  if (!s || !(s.left > 0)) return null;
  s.uses = s.uses || [];
  s.uses.push({ s: s.open || s.date, e: date });
  s.left = Math.max(0, s.left - 1);
  s.open = s.left > 0 ? date : null;
  /* 同じ物の予備（別のレシートで買った分）があれば、その使い始めを今日に */
  if (!s.left) {
    const next = inStock().filter(x => x.id !== s.id && normName(x.name) === normName(s.name)).pop();
    if (next && !next.open) next.open = date;
  }
  autoList(s);
  lifeSave();
  return s;
}
/* いま使っている日用品（予備も入れて名前ごとに1つ） */
function dailyInUse() {
  const by = {};
  inStock()
    .filter(s => s.kind === "daily")
    .forEach(s => {
      const k = normName(s.name);
      (by[k] = by[k] || []).push(s);
    });
  return Object.values(by).map(list => {
    const cur = list.find(s => s.open) || list[list.length - 1];
    const spare = list.reduce((n, s) => n + s.left, 0) - 1;
    return { s: cur, spare, since: cur.open || cur.date };
  });
}

/* ---------- 買い物リスト ---------- */
/* 残りが少なくなったら自動で入れる（同じ名前がまだ買っていない状態で入っていれば入れない） */
function autoList(s) {
  const n = normName(s.name);
  const total = stock.filter(x => normName(x.name) === n).reduce((a, x) => a + x.left, 0);
  const low = s.kind === "daily" ? total <= 1 : total <= 0 || isLow({ ...s, left: total });
  if (!low) return;
  if (shop.some(x => !x.done && normName(x.name) === n)) return;
  shop.push({ id: uid(), name: s.name, est: s.price || 0, auto: true, done: false, at: today() });
}
function listAdd(name) {
  name = String(name || "").trim();
  if (!name) return null;
  if (shop.some(x => !x.done && normName(x.name) === normName(name))) return null;
  const p = prevStock(name);
  const x = { id: uid(), name, est: p ? p.price : 0, auto: false, done: false, at: today() };
  shop.push(x);
  lifeSave();
  return x;
}
/* よく買う物：直近90日に2回以上買った物（リストに入っていない物） */
function oftenBought(n = 8) {
  const from = FIN.ds(new Date(FIN.pd(today()).getTime() - 90 * 864e5));
  const c = {};
  stock.filter(s => s.date >= from).forEach(s => {
    const k = normName(s.name);
    c[k] = c[k] || { name: s.name, n: 0 };
    c[k].n++;
  });
  const onList = new Set(shop.filter(x => !x.done).map(x => normName(x.name)));
  return Object.entries(c)
    .filter(([k, v]) => v.n >= 2 && !onList.has(k))
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, n)
    .map(([, v]) => v.name);
}

/* ---------- レシートの貼り付け ----------
  Claude で読み取った文字を貼り付ける。形（1枚ごと）：
    【おかね手帳 レシート】
    日付: 2026-12-05
    お店: ライフ
    支払い: エポス          （なくてもよい）
    - 焼きそば | 3パック | 300 | 食費
    - 米 5kg | 1袋 | 1480 | 食費
    合計: 1780
  何枚かまとめて貼り付けてもよい（【おかね手帳 レシート】の行で区切る） */
const STOCK_CATS = c => isFood(c) || /日用品|消耗|生活/.test(c || "");
const stockKind = c => (isFood(c) ? "food" : "daily");
function parseQty(s) {
  const m = String(s || "").normalize("NFKC").match(/([\d.]+)\s*(.*)/);
  if (!m) return { q: 1, unit: String(s || "").trim() || "個" };
  return { q: Math.max(0.01, Number(m[1]) || 1), unit: (m[2] || "個").trim() || "個" };
}
function parseReceipts(text) {
  const t = String(text || "").normalize("NFKC").replace(/\r/g, "");
  const blocks = t.split(/^.*おかね手帳\s*レシート.*$/m).map(b => b.trim()).filter(b => /^\s*[-・*]/m.test(b));
  return blocks.map(b => {
    const r = { date: today(), shop: "", method: "", total: null, lines: [] };
    b.split("\n").forEach(line => {
      const l = line.trim();
      let m;
      if ((m = l.match(/^日付\s*[:：]\s*(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/))) r.date = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
      else if ((m = l.match(/^(お店|店名|店)\s*[:：]\s*(.+)/))) r.shop = m[2].trim();
      else if ((m = l.match(/^(支払い|支払|支払方法)\s*[:：]\s*(.+)/))) r.method = m[2].trim();
      else if ((m = l.match(/^合計\s*[:：]\s*[¥￥]?([\d,]+)/))) r.total = Number(m[1].replace(/,/g, ""));
      else if (/^[-・*]/.test(l)) {
        const p = l.replace(/^[-・*]\s*/, "").split("|").map(x => x.trim());
        if (p.length < 2) return;
        /* 「品名 | 数 | 金額 | 分類」。数が無い「品名 | 金額」も読む */
        const hasQty = p.length >= 3 && !/^-?[¥￥]?[\d,]+$/.test(p[1]);
        const name = p[0],
          qs = hasQty ? p[1] : "1個",
          amt = Number(String(hasQty ? p[2] : p[1]).replace(/[¥￥,円\s]/g, "")) || 0,
          cat = (hasQty ? p[3] : p[2]) || "";
        if (!name && !amt) return;
        /* 値引き（マイナス）は、すぐ上の品物から引く */
        if (amt < 0 && r.lines.length) {
          r.lines[r.lines.length - 1].amount += amt;
          return;
        }
        const { q, unit } = parseQty(qs);
        r.lines.push({ name, q, unit, amount: amt, cat });
      }
    });
    return r;
  });
}
/* 貼り付けた内容を確認画面用にととのえる（分類・支払い方法・数え方の初期値） */
function receiptDraft(r) {
  const lastAt = [...items].filter(i => i.shop && normName(i.shop) === normName(r.shop)).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const metGuess = METHODS.find(m => r.method && normName(r.method).includes(normName(m))) || METHODS.find(m => r.method && normName(m).includes(normName(r.method)));
  return {
    date: r.date,
    shop: r.shop,
    method: metGuess || (lastAt && lastAt.method) || METHODS[0],
    total: r.total,
    lines: r.lines.map(l => {
      /* 分類は「大分類/小分類」でも来る（Claude への頼み方に小分類も書いてある） */
      const [c0, s0] = String(l.cat || "").split(/\s*[>＞/／]\s*/);
      const cat = CATS.find(c => c === c0) || CATS.find(c => c0 && (c.includes(c0) || c0.includes(c))) || (CATS.includes("食費") ? "食費" : CATS[0]);
      const subs = typeof subsOf === "function" ? subsOf(cat) : [];
      const sub = subs.find(x => x === s0) || subs.find(x => s0 && (x.includes(s0) || s0.includes(x))) || "";
      const p = prevStock(l.name);
      /* 前に同じ物を買っていれば、そのときの数え方（例：米 5kg 1袋＝33合）を引き継ぐ */
      const per = p && p.q ? p.total / p.q : null;
      return {
        id: uid(),
        name: l.name,
        amount: l.amount,
        cat,
        q: l.q,
        total: per ? Math.round(per * l.q * 100) / 100 : l.q,
        unit: per ? p.unit : l.unit,
        sub,
        stock: STOCK_CATS(cat),
      };
    }),
  };
}
/* 確認した内容を保存：明細（品物ごと・同じレシートの印つき）＋ストック＋買い物リストのチェック */
function receiptSave(d) {
  const rid = uid();
  const out = [];
  d.lines.forEach(l => {
    if (!l.name && !l.amount) return;
    const it = { id: uid(), date: d.date, amount: Math.round(l.amount), category: l.cat, method: d.method, memo: l.name, shop: d.shop, rid };
    /* 小分類（読み取りで来なければ品名から）・数と単位（kb2.js） */
    if (typeof subsOf === "function") {
      const g = subsOf(l.cat).includes(l.sub) ? { sub: l.sub } : guessCatSub(l.name, d.shop, l.cat);
      if (g && g.sub && (!g.cat || g.cat === l.cat)) it.sub = g.sub;
    }
    if (!d.shop) delete it.shop;
    if (Number(l.q) > 0) {
      it.qty = Number(l.q);
      it.unit = l.unit || "個";
    }
    if (it.amount > 0) out.push(it);
    if (l.stock && l.total > 0) {
      stock.push({
        id: uid(),
        name: l.name,
        kind: stockKind(l.cat),
        unit: l.unit || "個",
        q: l.q,
        total: l.total,
        left: l.total,
        price: Math.max(0, Math.round(l.amount)),
        date: d.date,
        shop: d.shop,
        src: it.id,
        uses: [],
        open: null,
      });
      /* 買い物リストの同じ物にチェック */
      shop.filter(x => !x.done && (normName(x.name) === normName(l.name) || normName(l.name).includes(normName(x.name)))).forEach(x => (x.done = true));
    }
  });
  if (out.length) {
    items = items.concat(out);
    out.forEach(learn);
    save();
  }
  lifeSave();
  return out;
}
/* 貼り付けで作ったレシートを、ストックごと消す（まだ食べていない分だけ。食べた分は食事に残る） */
function receiptDelete(rid) {
  const ids = new Set(items.filter(i => i.rid === rid).map(i => i.id));
  stock = stock.filter(s => !ids.has(s.src));
  items = items.filter(i => i.rid !== rid);
  save();
  lifeSave();
}

/* ---------- 1日のまとめ（ホーム・記録で使う） ---------- */
function dayStatus(d = today()) {
  const its = items.filter(i => i.date === d);
  const rids = new Set(its.filter(i => i.rid).map(i => i.rid));
  const singles = its.filter(i => !i.rid).length;
  const used = stock.flatMap(s => (s.uses || []).filter(u => u.e === d).map(() => s.name));
  return {
    spend: sumOf(its),
    receipts: rids.size + singles,
    lines: its.length,
    meals: MEALS.map(m => ({ m, cost: mealCost(mealOf(d, m)), has: !!mealOf(d, m) })),
    used,
  };
}
/* 1食の平均（その月度に記録した食事。食べた分の金額） */
function mealAvg(p) {
  const out = {};
  MEALS.forEach(m => {
    const list = meals.filter(x => x.meal === m && inPeriod(x.date, p) && x.parts.length);
    out[m] = list.length ? Math.round(list.reduce((s, x) => s + mealCost(x), 0) / list.length) : null;
  });
  return out;
}

/* 食事の品の数を1つ増やす・減らす（ストックの残りも同じだけ動かす）。0になったら外す */
const r2 = v => Math.round(v * 100) / 100;
function mealStep(date, meal, pid, delta) {
  const m = mealOf(date, meal);
  const p = m && m.parts.find(x => x.id === pid);
  if (!p || !p.s) return false;
  const s = stock.find(x => x.id === p.s);
  if (delta > 0) {
    if (!s || !(s.left > 0)) return false;
    const k = Math.min(1, s.left);
    s.left = r2(s.left - k);
    p.n = r2(p.n + k);
    p.cost += Math.round(unitCost(s) * k);
    autoList(s);
  } else {
    const k = Math.min(1, p.n);
    if (s) s.left = r2(s.left + k);
    p.cost = Math.max(0, p.cost - Math.round((p.cost / (p.n || 1)) * k));
    p.n = r2(p.n - k);
    if (p.n <= 0) m.parts = m.parts.filter(x => x !== p);
    if (!m.parts.length) meals = meals.filter(x => x !== m);
  }
  lifeSave();
  return true;
}
/* よく食べる物：直近60日の食事に出た回数（名前ごと） */
function eatCount() {
  const from = FIN.ds(new Date(FIN.pd(today()).getTime() - 60 * 864e5));
  const c = {};
  meals.filter(m => m.date >= from).forEach(m => m.parts.forEach(p => (c[normName(p.name)] = (c[normName(p.name)] || 0) + 1)));
  return c;
}

/* Claude に送っておく頼み方（レシートの写真を、この形の文字にしてもらう） */
function receiptPrompt() {
  return `あなたはレシートの読み取り係です。送られたレシートの写真を読み取り、下の形だけで返してください（説明や前置きは書かない）。レシートが何枚かあれば、1枚ごとにこの形をくり返してください。

【おかね手帳 レシート】
日付: YYYY-MM-DD
お店: 店名（短く。例：ライフ、セブンイレブン）
支払い: 支払い方法（レシートに書いてあれば。クレジットはカード名がわかればカード名。わからなければこの行は書かない）
- 品名 | 数と単位 | 金額 | 大分類/小分類
合計: 合計金額

決まり：
・金額は税込みの円で、数字だけ（カンマ・円は付けない）。外税のレシートは品物ごとに税込みにして（軽減税率8%と10%を正しく）、合計と合うように端数をそろえる
・値引き・割引は、その品物の金額から引いておく（値引きだけの行は作らない）
・品名は略された名前をふつうの名前に直す（例：「Pﾔｷｿﾊﾞ3P」→「焼きそば」）。メーカー名は省いてよい。量は品名に残す（例：米 5kg）
・数と単位は、中に入っている数で書く（例：焼きそば3食入り→3パック、卵10個入り→10個、食パン6枚切り→6枚、米5kg→1袋、牛乳→1本）。同じ物を2つ買ったら数も2倍にする
・分類は「大分類/小分類」の形で、次から選ぶ（小分類がわからなければ大分類だけでよい）：
${CATS.map(c => {
    const s = typeof subsOf === "function" ? subsOf(c) : [];
    return `  ${c}${s.length ? `（${s.join("、")}）` : ""}`;
  }).join("\n")}
  スーパー・コンビニの食べ物と飲み物は食費。洗剤・ティッシュ・シャンプー・レジ袋などは日用品
・読めない文字は推測して、自信がない品名の後ろに（?）を付ける`;
}
