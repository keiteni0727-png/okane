/* ===================== 支払い（支払管理だった部分） =====================
  家計簿の画面（kb.js）とは FIN（fin.js）を通してやりとりする。ここで決めた名前は外に出ない */
(() => {
  /* ===================== 定数 ===================== */
  /* 支払い先の区分（大分類）。l＝正式名、s＝一覧の短い名前、col＝「お金の流れ」の列・色（card / loan / other / personal）
    other は前の版の「その他」（読み込んだときに post へ移す。選ぶ候補には出さない） */
  const CAT = {
    card: { l: "カード（利用中）", s: "カード", col: "card" },
    cardx: { l: "カード（返済のみ）", s: "カード", col: "card" },
    post: { l: "後払い・チャージ", s: "後払い", col: "other" },
    loan: { l: "ローン", s: "ローン", col: "loan" },
    regular: { l: "奨学金・定額", s: "定額", col: "other" },
    personal: { l: "個人", s: "個人", col: "personal" },
    other: { l: "その他", s: "その他", col: "other" },
  };
  const CAT_SEL = ["card", "cardx", "post", "loan", "regular", "personal"]; // 選ぶ候補・一覧の並び
  const colKey = c => (CAT[c] || CAT.other).col;
  const COLS = ["card", "loan", "other"];
  const COL_L = { card: "カード", loan: "ローン", other: "後払い・定額など" };
  const MGMT_START = "2026-10-01"; // この日以降の支払から管理
  const DEFAULT_PAYDAY = 25; // 給料日の既定値（設定で変えられる）
  const DEFAULT_ACC_DAY = 27; // 支払い先の支払日の既定値
  const REGEN_MONTHS = 36; // 支払予定を作り直す期間（月）
  const SCHEDULE_MAX = 600; // 返済予定表を計算する最大の回数
  const KFOLD = "shiharai.fold"; // 折りたたみの開閉（この端末だけに保存）
  const FOLD_DEF = { "g-personal": true, "g-other": true, "g-regular": true }; // 支払い先の区分ごとの折りたたみ。true＝最初は閉じておく

  /* ===================== 状態 ===================== */
  const S = {
    accounts: {}, // 支払い先 {支払い先ID: 支払い先}（クラウドの accounts/）
    months: {}, // 支払 {"YYYY-MM": {items: [...]}}（クラウドの months/）
    cfg: { methods: ["口座引落", "振込", "カード"], income: 0, payday: DEFAULT_PAYDAY }, // 設定（config/master）
    sched: {}, // 支払い先ごとの返済予定表（描画のたびに計算し直す）
    view: "none", // home / balance（家計簿の画面を開いているときは none）
    filter: "all", // 一覧の絞り込み all / unpaid / late
    ad: null, // 開いている支払い先の画面 {id}
    fold: {}, // 折りたたみの開閉
    db: null,
    dbFail: false,
    loaded: { a: false, m: false },
    last: {},
    cached: false, // 前回の控えで表示している（クラウドにつながるまで）
  };
  /* 表示中の月度は家計簿とは別（FIN.payPeriod）。まだ決まっていなければ、いまの月度 */
  Object.defineProperty(S, "period", { get: () => FIN.payPeriod || FIN.currentPeriod(), set: v => (FIN.payPeriod = v) });
  FIN.paydayNum = () => S.cfg.payday || DEFAULT_PAYDAY;
  /* 画面の部品の状態 */
  const ui = { manualP: false }; // manualP：月度を自分で切り替えた

  /* ===================== 小さな関数 ===================== */
  const $ = id => document.getElementById(id);
  const yen = v =>
    v == null || v === "" || isNaN(v) ? "—" : (v < 0 ? "-¥" : "¥") + Math.abs(Math.round(v)).toLocaleString("ja-JP");
  const man = v => (v >= 10000 ? (Math.round(v / 1000) / 10).toLocaleString("ja-JP") + "万" : yen(v));
  const esc = U.esc;
  const { pad, ds, pd, today, addMonths } = FIN; // 日付の小さな関数は fin.js と共通
  const ymOf = s => s.slice(0, 7);
  const md = s => {
    const d = pd(s);
    return d.getMonth() + 1 + "/" + d.getDate();
  };
  const wd = s => "日月火水木金土"[pd(s).getDay()];
  const ymLabel = ym => {
    const [y, m] = ym.split("-");
    return y + "年" + Number(m) + "月";
  };
  const daysIn = (y, m) => new Date(y, m, 0).getDate(); // m: 1-12
  // 支払日が土日なら翌平日（請求の月は bm に持つ）
  const bizDay = s => {
    const d = pd(s);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    return ds(d);
  };
  const bmOf = i => i.bm || ymOf(i.date);
  const uid = () => "i" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const numOrNull = v => (v === "" || v == null ? null : Number(v));
  const opt = (list, val) =>
    list
      .map(
        ([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val ?? "") ? "selected" : ""}>${esc(l)}</option>`,
      )
      .join("");
  const mopt = v =>
    opt(
      [...new Set([...S.cfg.methods, ...(v ? [v] : [])])].map(m => [m, m]),
      v,
    );
  /* 「2回押す」方式の削除（confirm() が使えないため）。1回目は文字を変えて false を返す */
  function armed(btn, label) {
    if (btn.dataset.sure) return true;
    btn.dataset.sure = 1;
    btn.textContent = label;
    return false;
  }

  /* ===================== 計算（画面は変えない） ===================== */
  /* ---------- 給料日サイクル（計算は fin.js。家計簿と共通） ---------- */
  const payday = FIN.paydayOf,
    periodOf = FIN.periodOf,
    periodRange = FIN.periodRange,
    periodLabel = FIN.payPeriodLabel; // 支払いは始まる月の名前（家計簿は終わる月）

  /* ---------- データの取り出し ---------- */
  const accList = () =>
    Object.entries(S.accounts)
      .map(([id, a]) => ({ id, ...a }))
      .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  const debtAccs = () => accList().filter(a => a.active !== false && hasBal(a)); // 返済中（残高を持つ）支払い先
  function allItems() {
    const out = [];
    for (const [ym, doc] of Object.entries(S.months)) (doc.items || []).forEach(it => out.push({ ...it, _m: ym }));
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }
  function itemsIn(s, e) {
    return allItems().filter(i => i.date >= s && i.date <= e);
  }
  function findItem(id) {
    for (const [ym, doc] of Object.entries(S.months)) {
      const i = (doc.items || []).findIndex(x => x.id === id);
      if (i >= 0) return { ym, i, it: doc.items[i] };
    }
    return null;
  }
  /* 支払いの区分は、支払い先の今の区分（支払い先を変えたら支払いも合わせる）。支払い先のない支払いは自分の区分 */
  /* 支払の区分：支払い先の区分。支払い先がなければ支払の区分（前の版の other は後払い・チャージ） */
  const catOf = it => {
    const c = S.accounts[it.accountId]?.category || it.category || "post";
    return c === "other" ? "post" : c;
  };
  const colOf = it => {
    const k = colKey(catOf(it));
    return k === "personal" ? "other" : k;
  };
  /* その他の内容：エポスは家賃、ほかは当月利用分（入力では選ばない） */
  const otherKind = acc => (acc && /エポス/.test(acc.name || "") ? "家賃" : "当月利用分");
  /* 家賃の額：その支払のメモ（家賃：113,330）→ 元の請求（延滞にした分）のメモ → その支払い先で最後に分かっている家賃 */
  function rentOf(i) {
    const fromMemo = m => {
      const mm = String(m || "").match(/家賃[：:]\s*([\d,]+)/);
      return mm ? Number(mm[1].replace(/,/g, "")) : null;
    };
    let v = i.otherRent ?? fromMemo(i.memo);
    if (v == null && i.origin) {
      const o = findItem(i.origin);
      if (o) v = o.it.otherRent ?? fromMemo(o.it.memo);
    }
    if (v == null) {
      const prev = allItems()
        .filter(x => x.accountId === i.accountId && x.id !== i.id && (x.otherRent != null || fromMemo(x.memo) != null))
        .sort((a, b) => (Math.abs(pd(a.date) - pd(i.date)) < Math.abs(pd(b.date) - pd(i.date)) ? -1 : 1))[0];
      if (prev) v = prev.otherRent ?? fromMemo(prev.memo);
    }
    return v || 0;
  }
  /* その他の内訳の表示：エポスは「家賃 ¥x・当月 ¥y」、ほかは「当月利用分」 */
  function otherSplit(i, acc, withAmt) {
    if (otherKind(acc) !== "家賃") return withAmt ? `当月利用分 <b class="num">${yen(i.other)}</b>` : "当月利用分";
    let rent = i.otherRent,
      use = i.otherUse;
    if (rent == null) {
      rent = Math.min(rentOf(i), i.other || 0);
      use = Math.max(0, (i.other || 0) - rent);
    }
    return `家賃 ${withAmt ? `<b class="num">${yen(rent)}</b>` : yen(rent)}・当月 ${withAmt ? `<b class="num">${yen(use)}</b>` : yen(use)}`;
  }
  const isDebt = a => !!(a && a.repayType && a.repayType !== "none");
  /* 定額（利息なし）で残高を持つ支払い先（奨学金・個人など）：払った額だけ残高が減る（元金＝払った額） */
  const isFlat = a => !!(a && a.repayType === "none" && a.balance != null);
  const hasBal = a => isDebt(a) || isFlat(a);
  /* 残高を減らす額：元金。定額で元金が入っていない支払は、払った額（延滞利息を除く） */
  const prOf = (i, a) => i.principal ?? (isFlat(a) ? Math.max(0, ((i.status === "paid" ? (i.paidAmount ?? i.amount) : i.amount) || 0) - (i.lateFee || 0)) : 0);
  const amtOf = i => (i.status === "paid" ? (i.paidAmount ?? i.amount) : i.amount) || 0;
  const byDateAmt = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : amtOf(b) - amtOf(a));
  const incomeOf = p => S.cfg.incomeBy?.[p] ?? S.cfg.income ?? 0;
  const typeLabel = a =>
    a.repayType === "principal"
      ? isSlide(a)
        ? `残高スライド 元金 ${yen(a.principalPay)}（残高 ${yen(a.slideStep)} ごとに ${yen(a.slideDown)} 減る）`
        : `元金定額 ${yen(a.principalPay)}＋利息`
      : a.repayType === "level"
        ? `元利定額 ${yen(a.payment)}`
        : "定額（利息なし）";

  /* ---------- 利息と返済予定表 ---------- */
  function interestFor(bal, rate, date) {
    const d = pd(date);
    const pm = new Date(d.getFullYear(), d.getMonth(), 0);
    return Math.floor((((bal * (rate || 0)) / 100) * pm.getDate()) / 365);
  }
  /* 延滞分の元の期日（延滞手数料＝遅延損害金は、この日から払う日までの日数で計算する） */
  function dueOf(it) {
    if (!it) return null;
    if (it.kind !== "late") return it.date;
    if (it.dueDate) return it.dueDate;
    const o = it.origin && findItem(it.origin);
    return o ? dueOf(o.it) : null;
  }
  /* 延滞分の延滞利息のもと：延滞にした元の請求の額（延滞利息は除く）。見つからなければ null */
  function lateBaseOf(it) {
    const o = it && it.kind === "late" && it.origin && findItem(it.origin);
    return o ? Math.max(0, (o.it.amount || 0) - (o.it.lateFee || 0)) || null : null;
  }
  const daysBetween = (a, b) => Math.max(0, Math.round((pd(b) - pd(a)) / 864e5));
  function lateFeeFor(base, rate, due, payDate) {
    if (!base || !rate || !due || !payDate) return 0;
    return Math.floor((((base * rate) / 100) * daysBetween(due, payDate)) / 365);
  }
  const lateOf = mv => ("lateFee" in mv ? { lateFee: mv.lateFee, lateFeeManual: mv.lateFeeManual } : {});
  /* 金額の仮・確定：予定（planned）は毎月すべて「仮」から始まり、明細どおりの金額を確かめたら「確定」（fixed） */
  const isKari = i => i.status === "planned" && !i.fixed;
  const fxTag = i => (i.status !== "planned" ? "" : i.fixed ? '<span class="fxt ok">確定</span>' : '<span class="fxt kari">仮</span>');
  /* 支払いの行の右端のボタン：仮は「確定」、確定は「支払う」 */
  const fxBtn = i =>
    i.status !== "planned" ? "" : i.fixed ? `<button type="button" class="u-btn paybtn pri" data-pay="${i.id}">支払う</button>` : `<button type="button" class="paybtn fx" data-fix="${i.id}">確定</button>`;
  function nextStart() {
    return payday(addMonths(periodOf(today()), 1));
  }
  /* 残高スライド（元金を同じ額ずつ返すカード）：残高が slideStep 減るたびに元金が slideDown 減る。保存したときの残高（slideBal）で元金が principalPay */
  const isSlide = a => a.repayType === "principal" && a.slideStep > 0 && a.slideDown > 0 && a.slideBal > 0;
  function stepVal(a, ym, bal) {
    let v = a.repayType === "principal" ? a.principalPay || 0 : a.payment || 0;
    (a.steps || [])
      .filter(x => x.from <= ym)
      .sort((x, y) => (x.from < y.from ? -1 : 1))
      .forEach(x => (v = x.value));
    if (bal != null && isSlide(a)) v = Math.max(a.slideDown, v + a.slideDown * (Math.ceil(bal / a.slideStep) - Math.ceil(a.slideBal / a.slideStep)));
    return v;
  }
  function schedule(a, opt = {}) {
    if (!a || !a.balance || a.balance <= 0 || !hasBal(a)) return { rows: [], stalled: false };
    const rate = isDebt(a) ? a.rate : 0; // 定額（利息なし）は利息なし
    // 今期までに登録済みの未払と延滞分を先に反映し、次の給料日以降は残高・年利・支払い先の設定の条件で計算する
    // 延滞分（元金がわかるもの）は、払えばその分だけ残高が減るので、期日に返済として入れる
    const from = nextStart();
    const ev = allItems().filter(
      i =>
        i.accountId === a.id &&
        i.status === "planned" &&
        i.id !== opt.skip &&
        (i.date < from || i.manual || i.kind === "late"),
    );
    // 次の給料日以降に手で直した（確定した）支払がある月は、その支払がその月の返済。同じ月の返済を二重に数えない
    const evBM = new Set(ev.filter(i => i.kind !== "late" && i.date >= from).map(bmOf));
    /* 次の給料日以降でもう払った（延滞にした）月も、その月の返済は済み（元金はいまの残高から引いてある） */
    allItems()
      .filter(i => i.accountId === a.id && i.id !== opt.skip && i.kind !== "late" && i.status !== "planned" && i.date >= from)
      .forEach(i => evBM.add(bmOf(i)));
    const slot = ym => {
      const [y, m] = ym.split("-").map(Number);
      return bizDay(`${ym}-${pad(Math.min(a.payDay || DEFAULT_ACC_DAY, daysIn(y, m)))}`);
    };
    let ym = ymOf(from);
    if (slot(ym) < from) ym = addMonths(ym, 1);
    let bal = a.balance,
      rows = [],
      stalled = false,
      e = 0;
    /* スキップした月（最後に払った後）は払わない。その月の利息は、次に払う月の利息にまとめて足す */
    const lastPaid = allItems()
      .filter(i => i.accountId === a.id && i.status === "paid")
      .reduce((m, i) => (i.date > m ? i.date : m), "");
    const skips = allItems().filter(i => i.accountId === a.id && i.status === "skipped" && i.date > lastPaid);
    let carry = skips.filter(i => i.date < from).reduce((t, i) => t + interestFor(bal, rate, i.date), 0);
    const skipBM = new Set(skips.filter(i => i.date >= from).map(bmOf));
    const applyEv = i => {
      if (bal <= 0) return;
      const interest = i.interest ?? interestFor(bal, rate, i.date);
      let pr = i.principal;
      if (pr == null) {
        if (i.kind === "late") return;
        pr = (i.amount || 0) - (a.extra || 0) - interest;
      }
      pr = Math.max(0, Math.min(bal, pr));
      rows.push({
        date: i.date,
        before: bal,
        interest,
        principal: pr,
        payment: pr + interest,
        after: bal - pr,
        fixed: true,
        late: i.kind === "late",
      });
      bal -= pr;
    };
    for (let n = 0; n < SCHEDULE_MAX && bal > 0; n++) {
      const d = slot(ym);
      while (e < ev.length && ev[e].date <= d) applyEv(ev[e++]);
      if (bal <= 0) break;
      if (evBM.has(ym)) {
        if (skipBM.has(ym)) carry += interestFor(bal, rate, d);
        ym = addMonths(ym, 1);
        continue;
      }
      const interest = interestFor(bal, rate, d) + carry;
      carry = 0;
      const sv = stepVal(a, ym, bal);
      let pr = a.repayType === "principal" ? sv : sv - interest;
      /* 計画（plan.js）・「もしも」の上乗せ：その月だけ・その月から毎月、元金に上乗せする */
      if (opt.extra) pr += opt.extra(ym) || 0;
      if (pr <= 0) {
        stalled = true;
        break;
      }
      pr = Math.min(pr, bal);
      rows.push({ date: d, bm: ym, before: bal, interest, principal: pr, payment: pr + interest, after: bal - pr });
      bal -= pr;
      ym = addMonths(ym, 1);
    }
    while (e < ev.length && bal > 0) applyEv(ev[e++]);
    return { rows, stalled };
  }
  /* 返済予定表の月数（同じ月に延滞分と通常の返済があっても1か月と数える） */
  const monthsOf = rows => new Set(rows.map(r => r.bm || ymOf(r.date))).size;
  function computeSched() {
    S.sched = {};
    debtAccs().forEach(a => (S.sched[a.id] = schedule(a)));
  }
  function payoffInfo(a) {
    const s = S.sched[a.id] || { rows: [] };
    const r = s.rows;
    if (!r.length) return null;
    const last = r[r.length - 1];
    return { months: monthsOf(r), end: last.date, interest: r.reduce((t, x) => t + x.interest, 0), stalled: s.stalled };
  }
  function monthsLeftAfter(a, principalPaid, skip) {
    const fake = { ...a, balance: Math.max(0, (a.balance || 0) - (principalPaid || 0)) };
    if (fake.balance <= 0) return { months: 0, end: null };
    const s = schedule(fake, { skip });
    const r = s.rows;
    return { months: monthsOf(r), end: r.length ? r[r.length - 1].date : null, stalled: s.stalled };
  }
  // 次の給料日以降の支払予定を、支払い先ごとの返済予定表から作り直す（延滞分・支払済・手入力の支払い先なしの支払はそのまま）
  function regenFuture(ids, months = REGEN_MONTHS) {
    const from = nextStart();
    const lim = addMonths(ymOf(from), months);
    const accs = debtAccs().filter(a => !ids || ids.includes(a.id));
    const set = new Set(accs.map(a => a.id));
    if (ids) ids.forEach(id => set.add(id));
    const touched = new Set();
    for (const [ym, doc] of Object.entries(S.months)) {
      if (ym < ymOf(from)) continue;
      const items = doc.items || [];
      const keep = items.filter(
        i => !(set.has(i.accountId) && i.kind !== "late" && i.status === "planned" && !i.manual && i.date >= from),
      );
      if (keep.length !== items.length) {
        S.months[ym] = { items: keep };
        touched.add(ym);
      }
    }
    for (const a of accs) {
      const rows = schedule(a).rows;
      const done = new Set();
      const keptBM = new Set(
        allItems()
          .filter(i => i.accountId === a.id && i.kind !== "late")
          .map(bmOf),
      ); // 支払済・翌月へずらした月は作らない
      rows
        .filter(r => !r.fixed && r.date >= from && r.bm < lim)
        .forEach(r => {
          done.add(r.bm);
          if (keptBM.has(r.bm)) return;
          touched.add(
            putItem({
              id: uid(),
              name: a.name,
              accountId: a.id,
              category: a.category,
              kind: "normal",
              amount: r.payment + (a.extra || 0),
              principal: r.principal,
              interest: r.interest,
              other: a.extra || 0,
              balanceBefore: r.before,
              date: r.date,
              bm: r.bm,
              method: a.method || "",
              status: "planned",
              memo: "",
              applied: false,
              source: "plan",
            }),
          );
        });
      // 家賃などの「それ以外の支払額」は、リボを完済したあとも毎月続ける
      if (a.extra > 0) {
        const day = a.payDay || DEFAULT_ACC_DAY;
        let ym = ymOf(from);
        for (; ym < lim; ym = addMonths(ym, 1)) {
          const [y, m] = ym.split("-").map(Number);
          const d = bizDay(`${ym}-${pad(Math.min(day, daysIn(y, m)))}`);
          if (d < from || done.has(ym) || keptBM.has(ym)) continue;
          touched.add(
            putItem({
              id: uid(),
              name: a.name,
              accountId: a.id,
              category: a.category,
              kind: "normal",
              amount: a.extra,
              principal: 0,
              interest: 0,
              other: a.extra,
              balanceBefore: 0,
              date: d,
              bm: ym,
              method: a.method || "",
              status: "planned",
              memo: "",
              applied: false,
              source: "plan",
            }),
          );
        }
      }
    }
    return [...touched].sort();
  }
  /* 家賃などの返済以外の請求は完済後も続くので含めない */
  function regPay(a) {
    const r = (S.sched[a.id]?.rows || []).find(x => !x.fixed);
    return r ? r.payment : a.repayType === "level" ? a.payment || 0 : a.principalPay || 0;
  }

  /* ---------- 集計 ---------- */
  function periodStats(p) {
    const [s, e] = periodRange(p);
    const its = itemsIn(s, e);
    let t = 0,
      paid = 0,
      late = 0,
      def = 0,
      np = 0,
      n = 0;
    its.forEach(i => {
      if (i.status === "deferred") {
        def += i.amount || 0;
        return;
      }
      if (i.status === "skipped") return;
      n++;
      t += amtOf(i); // 払った支払は実際に払った額で数える（予定額と違っても、未払がずれないように）
      if (i.status === "paid") {
        paid += (i.paidAmount ?? i.amount) || 0;
        np++;
      }
      if (i.kind === "late") late += i.amount || 0;
    });
    return { p, s, e, its, t, paid, unpaid: t - paid, late, def, n, np };
  }
  function outlookData() {
    const acc = debtAccs().filter(a => a.balance > 0 && a.category !== "personal"); // 個人からの借入は総残高に入れない
    const start = ymOf(nextStart());
    const rows = acc.map(a => {
      const r = S.sched[a.id]?.rows || [];
      const first = r.find(x => !x.fixed) || r[0];
      return {
        a,
        r,
        end: r.length && r[r.length - 1].after === 0 ? ymOf(r[r.length - 1].date) : null,
        months: monthsOf(r),
        pay: first ? first.payment : 0,
        int: first ? first.interest : 0,
        stalled: !!S.sched[a.id]?.stalled,
      };
    });
    const balAt = ym =>
      rows.reduce((t, x) => {
        let v = x.a.balance;
        for (const r of x.r) {
          if (ymOf(r.date) <= ym) v = r.after;
          else break;
        }
        return t + v;
      }, 0);
    const now = rows.reduce((t, x) => t + x.a.balance, 0);
    const last = rows.filter(x => x.end).sort((x, y) => (x.end < y.end ? 1 : -1))[0];
    const curPay = rows.reduce((t, x) => t + x.pay, 0),
      curInt = rows.reduce((t, x) => t + x.int, 0);
    const y1 = balAt(addMonths(start, 11));
    const marks = [];
    for (const k of [12, 24, 36, 60]) {
      const ym = addMonths(start, k - 1);
      if (!last || ym <= last.end) marks.push({ k, ym, bal: balAt(ym) });
    }
    const next = rows.filter(x => x.end).sort((x, y) => (x.end < y.end ? -1 : 1));
    return { rows, now, last, curPay, curInt, y1, marks, next, start };
  }
  /* ---------- 返済の進み具合（やる気が続くように：返した額・残り日数・減らせた利息） ---------- */
  const isPrepay = i => i.memo === "繰上げ返済" || /繰上げ返済$/.test(i.name || "");
  /* 支払い先ごと：管理を始めてから返した元金（残高に反映済みの支払済）と、そのときの残高 */
  /* 取り込んだ履歴（imported）も含める。支払前残高（balanceBefore）が前回の「残高−元金」より増えていたら、
     追加借入・リボの増加として「増えた額」に数える。返した割合＝返した元金 ÷（はじめの残高＋増えた額） */
  function progressOf(a) {
    const its = allItems()
      .filter(i => i.accountId === a.id && i.status === "paid" && (i.applied || i.imported))
      .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
    const paid = its.reduce((t, i) => t + prOf(i, a), 0);
    const pre = its.filter(isPrepay).reduce((t, i) => t + (i.principal || 0), 0);
    const pts = its.filter(i => i.balanceBefore != null);
    let inc = 0;
    for (let k = 1; k < pts.length; k++) {
      const exp = pts[k - 1].balanceBefore - prOf(pts[k - 1], a);
      if (pts[k].balanceBefore > exp + 1) inc += pts[k].balanceBefore - exp;
    }
    if (pts.length) {
      const last = pts[pts.length - 1];
      const exp = last.balanceBefore - prOf(last, a);
      if ((a.balance || 0) > exp + 1) inc += (a.balance || 0) - exp;
    }
    const start = pts.length ? pts[0].balanceBefore : (a.balance || 0) + paid;
    const total = start + inc;
    return { paid, pre, start, inc, total, rate: total ? Math.min(1, paid / total) : 0 };
  }
  /* 繰上げ返済で減らせた利息（繰上げしなかった場合の返済予定と比べた見込み）と、早まった月数 */
  function savedOf(a, pre) {
    if (!pre || !a.repayType || a.repayType === "none") return { int: 0, months: 0 };
    const now = payoffInfo(a);
    const s = schedule({ ...a, balance: (a.balance || 0) + pre });
    const int = s.rows.reduce((t, x) => t + x.interest, 0);
    return { int: Math.max(0, int - (now ? now.interest : 0)), months: Math.max(0, monthsOf(s.rows) - (now ? now.months : 0)) };
  }
  /* 全体：総残高に入る支払い先（個人からの借入は除く）の合計と、いちばん遅い完済日までの日数 */
  function goalData() {
    const accs = accList().filter(a => a.category !== "personal" && a.balance != null && a.active !== false);
    const per = accs.map(a => {
      const pg = progressOf(a);
      return { a, ...pg, saved: savedOf(a, pg.pre), info: a.balance > 0 ? payoffInfo(a) : null };
    });
    const paid = per.reduce((t, x) => t + x.paid, 0),
      start = per.reduce((t, x) => t + x.total, 0),
      inc = per.reduce((t, x) => t + x.inc, 0),
      left = per.reduce((t, x) => t + (x.a.balance || 0), 0);
    const ends = per.filter(x => x.info && x.info.end).sort((x, y) => (x.info.end < y.info.end ? 1 : -1));
    const last = ends[0] || null;
    const days = last ? Math.max(0, Math.round((pd(last.info.end) - pd(today())) / 864e5)) : null;
    const saved = per.reduce((t, x) => t + x.saved.int, 0),
      savedM = Math.max(0, ...per.map(x => x.saved.months));
    const nextDone = per.filter(x => x.info && x.info.end).sort((x, y) => (x.info.end < y.info.end ? -1 : 1))[0] || null;
    /* 段階の目標：返済予定のある支払い先を、早く完済できる順に1つずつ（完済した支払い先は先頭に ✓） */
    const stages = [
      ...per.filter(x => x.a.balance === 0 && x.total > 0),
      ...per.filter(x => x.a.balance > 0 && x.info && x.info.end).sort((x, y) => (x.info.end < y.info.end ? -1 : 1)),
    ];
    const cur = stages.find(x => x.a.balance > 0) || null;
    return { per, paid, start, inc, left, rate: start ? Math.min(1, paid / start) : 0, last, days, saved, savedM, nextDone, stages, cur, noPlan: per.filter(x => x.a.balance > 0 && !x.info).length };
  }
  const ymd = s => {
    const d = pd(s);
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  };

  /* ---------- 金額の内訳（リボ支払額／それ以外） ---------- */
  function splitOf(it, a) {
    // 支払額（支払済なら実際に払った額）を リボ支払額＝元金＋利息 と それ以外 に分ける。合計は必ず支払額に一致させる
    // 延滞手数料は元金にも利息にも入れない（支払額から先に除いて分ける）
    const amt = Math.max(0, ((it.status === "paid" ? (it.paidAmount ?? it.amount) : it.amount) || 0) - (it.lateFee || 0));
    let p = it.principal,
      i = it.interest,
      o = it.other;
    if (p != null && i != null) {
      if (o == null) o = Math.max(0, amt - p - i);
      let d = amt - (p + i + o);
      if (d > 0) o += d;
      else if (d < 0) {
        const cut = Math.min(o, -d);
        o -= cut;
        d += cut;
        if (d < 0) {
          const ci = Math.min(i, -d);
          i -= ci;
          d += ci;
        }
        if (d < 0) p = Math.max(0, p + d);
      }
    } else {
      // 内訳が入っていない支払（Notionから取り込んだ延滞分など）：支払い先の毎月のリボ支払額までをリボ、残りをそれ以外として扱う
      const bal = it.balanceBefore ?? a.balance ?? 0;
      const ym = bmOf(it);
      i = interestFor(bal, a.rate, it.date);
      const reg = a.repayType === "principal" ? stepVal(a, ym, bal) + i : stepVal(a, ym);
      if (o == null) o = Math.max(0, amt - reg);
      const revo = Math.max(0, amt - o);
      i = Math.min(i, revo);
      p = revo - i;
    }
    return { amount: amt, principal: p, interest: i, other: o };
  }

  /* ---------- 支払の追加・削除（S.months の中だけ。保存は別） ---------- */
  function putItem(it) {
    const ym = ymOf(it.date);
    if (!S.months[ym]) S.months[ym] = { items: [] };
    const arr = [...(S.months[ym].items || [])];
    const i = arr.findIndex(x => x.id === it.id);
    if (i >= 0) arr[i] = it;
    else arr.push(it);
    arr.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    S.months[ym] = { items: arr };
    return ym;
  }
  function dropItem(id) {
    const f = findItem(id);
    if (!f) return null;
    S.months[f.ym] = { items: S.months[f.ym].items.filter(x => x.id !== id) };
    return f.ym;
  }
  // 「元に戻す」用に、変更前の月と支払い先を控える
  function snapOf(yms, ids) {
    const m = {},
      a = {};
    [...new Set(yms || [])]
      .filter(Boolean)
      .forEach(ym => (m[ym] = S.months[ym] ? { items: [...(S.months[ym].items || [])] } : null));
    [...new Set(ids || [])].filter(Boolean).forEach(id => (a[id] = S.accounts[id] ? { ...S.accounts[id] } : null));
    return { m, a };
  }

  /* ===================== 保存 =====================
    保存中・未保存・自動での保存し直しは共通の U.sync（u-core.js）が見張る。表示も家計簿・エンタメ管理と同じ */
  const SV_CLS = { ok: "ok", busy: "busy", wait: "wait", err: "err" };
  function paintSave() {
    const el = $("saveSt");
    if (!el) return;
    const [k, t, why] = S.db ? U.sync.view(S.loaded.m) : S.dbFail ? ["err", "保存できません", ""] : ["wait", "接続中…", ""];
    [el, $("sbSave")].forEach(e => {
      if (!e) return;
      e.className = "savest " + SV_CLS[k];
      e.textContent = t;
      e.title = why;
    });
  }
  U.sync.on(paintSave);
  /* 書き込み1回分。失敗したら理由を出す（電波などの一時的なものは U.sync が自動で保存し直す） */
  async function guard(fn) {
    if (!S.db) {
      status("保存先に接続できていないため、変更は保存されません。", true);
      return false;
    }
    try {
      await fn();
      status("");
      return true;
    } catch (e) {
      const c = e?.code;
      status(
        c === "permission-denied" || c === "invalid-argument"
          ? `保存できませんでした（${c}）。開き直してからもう一度お試しください。`
          : c === "resource-exhausted"
            ? "保存容量の上限に達しました。古いデータを削除してください。"
            : "保存できませんでした。自動で保存し直します。",
        true,
      );
      return false;
    }
  }
  /* 月の文書を書く（支払がなくなった月は文書ごと消す） */
  function writeMonth(ym, items) {
    return guard(() => (items.length ? S.db.doc("months/" + ym).set({ items }) : S.db.doc("months/" + ym).delete()));
  }
  function saveMonth(ym) {
    return writeMonth(ym, S.months[ym]?.items || []);
  }
  /* 複数の月をまとめて保存する（順番待ちせずに一度に送る。電波が悪くても全部送信待ちに入る） */
  async function saveMonths(list) {
    const r = await Promise.all(list.map(ym => writeMonth(ym, [...(S.months[ym]?.items || [])])));
    return r.every(Boolean);
  }
  function saveAcc(id) {
    return guard(() => S.db.collection("accounts").doc(id).set({ ...S.accounts[id] }));
  }
  function deleteAcc(id) {
    return guard(() => S.db.collection("accounts").doc(id).delete());
  }
  function saveCfg() {
    return guard(() => S.db.doc("config/master").set({ ...S.cfg }));
  }
  function saveFold() {
    try {
      localStorage.setItem(KFOLD, JSON.stringify(S.fold));
    } catch (e) {}
  }
  function loadFold() {
    try {
      return { ...FOLD_DEF, ...JSON.parse(localStorage.getItem(KFOLD) || "{}") };
    } catch (e) {
      return { ...FOLD_DEF };
    }
  }

  /* ===================== 描画 ===================== */
  /* ---------- 全体・ヘッダー・画面の切り替え ---------- */
  function render() {
    if (waiting()) return renderWait();
    computeSched();
    const view = {
      plan: () => {
        $("plGoal").innerHTML = goalHTML(goalData(), outlookData());
        FIN.plan && FIN.plan.render();
      },
      home: renderHome,
      balance: renderBalance,
    }[S.view];
    if (view) view();
    if (FIN.kb.settingsOpen && FIN.kb.settingsOpen("pay")) renderMaster();
  }
  /* データが届くまで：数字の欄に「読み込み中」を出す（¥0 や「すべて済み」と見まちがえないように） */
  function renderWait() {
    const ids = { home: ["cKpi", "cList"], balance: ["bGroups"], plan: ["plGoal"] }[S.view] || [];
    ids.forEach(id => $(id) && ($(id).innerHTML = WAIT));
    if (S.view === "home") {
      renderPyMon();
      $("cFbar").innerHTML = "";
    }
  }
  /* 家計簿のタブから呼ぶ：支払い（home）・残高と計画（balance）、それ以外は none */
  function show(v) {
    S.view = v;
    render();
  }
  function status(msg, err) {
    const el = $("status");
    el.hidden = !msg;
    el.textContent = msg || "";
    el.className = "status" + (err ? " err" : "");
    const pm = $("pmsg"); // 設定の「支払い」にも出す
    if (pm) {
      pm.textContent = msg || "";
      pm.className = "mu" + (err ? " err" : "");
    }
  }
  // undo: 変更前の状態（snapOf）を渡すと「元に戻す」ボタンを出す
  /* 通知は共通部品（U.toast）。undo に snapOf の結果を渡すと「元に戻す」で戻せる */
  function toast(html, undo) {
    U.toast(html, { html: true, undo: undo ? () => restoreSnap(undo) : null, });
  }


  /* ---------- 支払い：アラート・次の引き落とし・集計 ---------- */
  /* 日付・年の見出しの折りたたみ（この端末に保存）。key は "pay:2026-11-27" "hist:s1:2026" "plan:2027" "dash:soon" など */
  const FKEY = "okane.fold2";
  const fset = (() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(FKEY) || "[]"));
    } catch (_) {
      return new Set();
    }
  })();
  const isF = k => fset.has(k);
  function togF(k) {
    fset.has(k) ? fset.delete(k) : fset.add(k);
    try {
      localStorage.setItem(FKEY, JSON.stringify([...fset].slice(-600)));
    } catch (_) {}
  }
  const FIC = f => FOLD_IC.replace('class="fic"', `class="fic${f ? "" : " open"}"`); // 折りたたみの印は共通（ui.js の FOLD_IC）。f＝たたんでいる
  /* 支払いのいちばん上：この月度の支払いの進み具合（返済の目標と同じ形のカード） */
  function payHeroHTML(st) {
    const rate = st.t ? st.paid / st.t : 0;
    const pct = Math.round(rate * 100);
    const t = today();
    const nx = st.its.filter(i => i.status === "planned").sort(byDateAmt)[0];
    const over = st.its.filter(i => i.status === "planned" && i.date < t);
    const m = moneyOf(st);
    const R = 34,
      C = 2 * Math.PI * R;
    const days = nx ? Math.round((pd(nx.date) - pd(t)) / 864e5) : null;
    const when = days == null ? "" : days < 0 ? `${-days}日過ぎ` : days === 0 ? "今日" : days === 1 ? "明日" : `あと${days}日`;
    const msg = !st.n
      ? "この月度の支払いはまだありません"
      : !st.unpaid
        ? "🎉 この月度の支払いはすべて済みました"
        : over.length
          ? `期日を過ぎた支払いが <b>${over.length}件</b> あります。先に済ませましょう`
          : `あと <b>${st.n - st.np}件</b>・<b class="num">${yen(st.unpaid)}</b> で、この月度の支払いは完了です`;
    const fo = !isF("pay:flow-closed") && isF("pay:flow");
    return `<div class="pc2">
      <div class="pc2-top">
        <div class="pc2-l"><span class="pc2-lb">のこり</span><b class="num pc2-big">${yen(st.unpaid)}</b></div>
        <div class="pc2-kv">
          <div><span>支払予定</span><b class="num">${yen(st.t)}</b></div>
          <div><span>支払済</span><b class="num ok">${yen(st.paid)}</b></div>
          <div><span>手元に残る</span><b class="num ${m.rest < 0 ? "ng" : ""}">${yen(m.rest)}</b></div>
        </div>
        <div class="pc2-pct"><small>支払済（金額）</small><b class="num">${pct}%</b><small>${st.n}件中 ${st.np}件</small></div>
      </div>
      ${fxSumHTML(st)}
      <span class="pc2-bar"><i style="width:${pct}%"></i></span>
      ${over.length ? `<div class="pc2-warn">期日を過ぎた支払いが ${over.length}件 あります</div>` : !st.unpaid && st.n ? `<div class="pc2-done">🎉 この月度の支払いはすべて済みました</div>` : ""}
      <button type="button" class="pc2-fold" data-f2="pay:flow" aria-expanded="${fo}">${FIC(!fo)}<span>お金の流れ（手取りから手元に残るまで）</span></button>
      ${fo ? `<div class="cf pc2-flow">${flowHTML(st)}</div>` : ""}
    </div>`;
  }
  /* のこり（未払）を「確定」と「仮（未確定）」に分けた合計 */
  function fxSumHTML(st) {
    const un = st.its.filter(i => i.status === "planned");
    if (!un.length) return "";
    const s = a => a.reduce((x, i) => x + (i.amount || 0), 0);
    const ok = un.filter(i => i.fixed),
      ka = un.filter(i => !i.fixed);
    return `<div class="pc2-fx"><div class="ok"><span class="fxt ok">確定</span><small>${ok.length}件</small><b class="num">${yen(s(ok))}</b></div><div class="kari"><span class="fxt kari">仮（未確定）</span><small>${ka.length}件</small><b class="num">${yen(s(ka))}</b></div></div>`;
  }
  /* 支払い専用の月度の切り替え（タブの横・枠の外。家計簿と同じ形）。2026年1月より前へは戻れない */
  function renderPyMon() {
    const el = $("pyMon");
    if (!el) return;
    const p = S.period,
      cur = periodOf(today());
    const [ps, pe] = periodRange(p);
    const nm = periodLabel(p).replace(/^(\d+)年/, "<small>$1年</small>");
    const first = p <= FIN.MIN_PERIOD;
    el.innerHTML = `${first ? `<span class="km-b km-off" aria-hidden="true"></span>` : `<button type="button" class="km-b" data-pym="-1" aria-label="前の月度">‹</button>`}
      <div class="km-c"><b>${nm}</b><span class="num">${md(ps)}〜${md(pe)}</span></div>
      <button type="button" class="km-b" data-pym="1" aria-label="次の月度">›</button>
      <button type="button" class="km-now"${p === cur ? ' disabled aria-hidden="true" tabindex="-1"' : ""} data-pym="0">今月度へ</button>`; // 今月度でも場所は空けておく（矢印の位置を変えない）
  }
  function renderHome() {
    renderPyMon();
    $("cKpi").innerHTML = payHeroHTML(periodStats(S.period));
    renderCycle();
  }
  function alertHTML() {
    const t = today();
    const [vs, ve] = periodRange(S.period);
    const all = allItems().filter(i => i.status === "planned" && i.date >= MGMT_START && (i.date < vs || i.date > ve));
    const [, pe] = periodRange(periodOf(t));
    const over = all.filter(i => i.date < t),
      late = all.filter(i => i.kind === "late" && i.date >= t && i.date <= pe);
    if (!over.length && !late.length) return "";
    const sum = a => a.reduce((s, i) => s + (i.amount || 0), 0);
    const row = (i, tag, cls) =>
      `<div class="arow${isKari(i) ? " kari" : ""}"><span class="atag ${cls}">${tag}</span><span class="ad num">${md(i.date)}</span><button class="linkbtn an" data-edit="${i.id}">${fxTag(i)}${esc(i.name)}</button><span class="aa num">${yen(i.amount)}</span>${fxBtn(i)}</div>`;
    return `<div class="alert" role="alert">
    <div class="alert-h"><span class="ico" aria-hidden="true">!</span><div><b>今月対応が必要な支払が ${over.length + late.length}件 あります</b><div class="note">${over.length ? `期日超過 ${yen(sum(over))}` : ""}${over.length && late.length ? " ・ " : ""}${late.length ? `延滞分の返済予定 ${yen(sum(late))}` : ""}</div></div></div>
    <div class="alert-list">${over.map(i => row(i, i.kind === "late" ? "延滞分・期日超過" : "期日超過", "over")).join("")}${late.map(i => row(i, "延滞分", "late")).join("")}</div>
  </div>`;
  }
  /* 家計簿の明細のうち、その月度に現金で払った額 */
  const cashOf = p => (FIN.kb.cashIn ? FIN.kb.cashIn(p) : 0);
  /* 手取り・現金の支出・残るお金（お金の流れと上の数字で共用） */
  function moneyOf(st) {
    const inc = incomeOf(st.p);
    const cash = cashOf(st.p);
    return { inc, cash, left: inc - st.t, rest: inc - st.t - cash, real: S.cfg.incomeBy?.[st.p] != null };
  }

  /* ---------- 支払い：一覧とお金の流れ ---------- */
  function renderCycle() {
    $("cAlert").innerHTML = alertHTML();
    const st = periodStats(S.period);
    let its = [...st.its].sort(byDateAmt).filter(FILTER_FN[S.filter] || Boolean);
    $("cFbar").innerHTML = `<div class="fline fchips">${[["all", "すべて"], ["unpaid", "未払"], ["late", "延滞"]].map(([v, l]) => `<button type="button" class="fchip3${S.filter === v ? " on" : ""}" data-f="${v}">${l}</button>`).join("")}<span class="fcnt">${its.length}件<b class="num">${yen(its.filter(i => i.status !== "deferred").reduce((s, i) => s + amtOf(i), 0))}</b></span></div>${its.length || S.filter !== "all" ? `<button type="button" class="u-btn sm padd" data-add="1" aria-label="支払を追加">＋<span class="lbl">支払を追加</span><span class="lbs">追加</span></button>` : ""}<div class="stlg"><span><i style="background:#3b5bdb"></i>未払</span><span><i style="background:#d0453a"></i>前月延滞分・期日超過</span><span><i style="background:#2e9a5e"></i>支払済</span><span><i style="background:#d98a1c"></i>翌月へ延滞</span><span><i style="background:var(--u-sub)"></i>スキップ</span></div>`;
    if (!its.length)
      $("cList").innerHTML =
        S.filter !== "all"
          ? `<div class="empty">条件に合う支払はありません</div>`
          : `<div class="empty">この期間の支払はまだありません<button data-add="1" class="u-btn pri">支払を追加</button></div>`;
    else {
      /* 済んだ支払い（支払済・スキップ）は上に1行でたたむ。翌月へ延滞した請求はその下にまとめる。残り（これから払う分）は日付ごと */
      const { done, def, rest } = splitDone(its);
      let h = done.length ? doneHeadHTML(done) : "",
        cur = null;
      if (done.length && isF(DONE_KEY)) h += done.map(i => rowHTML(i, true)).join("");
      if (def.length) {
        const fold = isF(DEF_KEY);
        h += `<div class="dayhead donehead defhead fh" data-f2="${DEF_KEY}" role="button" tabindex="0" aria-expanded="${!fold}">${FIC(fold)}<span class="dh-d">→ 翌月へ延滞 ${def.length}件</span><span class="dh-t num">${yen(def.reduce((t, i) => t + amtOf(i), 0))}</span></div>`;
        if (!fold) h += def.map(i => rowHTML(i, true)).join("");
      }
      const perDay = {};
      rest.forEach(i => (perDay[i.date] = (perDay[i.date] || 0) + 1));
      rest.forEach(i => {
        /* 1件だけの日は見出しを出さず、行に日付を入れる */
        if (perDay[i.date] === 1) {
          cur = null;
          h += rowHTML(i, true);
          return;
        }
        if (i.date !== cur) {
          cur = i.date;
          h += dayHeadHTML(rest, cur);
        }
        if (isF("pay:" + i.date)) return; // たたんだ日の支払は出さない
        h += rowHTML(i, false);
      });
      $("cList").innerHTML = h;
    }
    applyFold();
  }
  /* 済んだ支払い（支払済）をまとめる行。開いているときだけ DONE_KEY が入っている（最初はたたむ） */
  const DONE_KEY = "pay:done-open";
  const DEF_KEY = "pay:def-fold"; // 翌月へ延滞のまとまり（最初は開く。たたむと入る）
  function splitDone(its) {
    if (S.filter !== "all") return { done: [], def: [], rest: its };
    const isDone = i => i.status === "paid" || i.status === "skipped"; // 延滞（翌月へ）はまだ払っていないので、別にまとめる
    return { done: its.filter(isDone), def: its.filter(i => i.status === "deferred"), rest: its.filter(i => !isDone(i) && i.status !== "deferred") };
  }
  function doneHeadHTML(done) {
    const open = isF(DONE_KEY),
      paid = done.filter(i => i.status === "paid"),
      sk = done.length - paid.length;
    return `<div class="dayhead donehead fh" data-f2="${DONE_KEY}" role="button" tabindex="0" aria-expanded="${open}">${FIC(!open)}<span class="dh-d">✓ 済んだ支払い ${done.length}件</span><span class="dh-m"><span class="dh-done">${paid.length ? `支払済 ${paid.length}件` : ""}${paid.length && sk ? "・" : ""}${sk ? `スキップ ${sk}件` : ""}</span></span><span class="dh-t num">${yen(paid.reduce((t, i) => t + amtOf(i), 0))}</span></div>`;
  }
  /* 一覧の絞り込み：状態（未払・前月延滞分）。ボタンは一覧の上に常時表示（data-f で切り替え）
     前月延滞分＝前の月から回ってきた延滞分だけ。この月に払わず翌月へ回した分（deferred）は出さない */
  /* 延滞＝前の月から回ってきた延滞分と、この月に払わず翌月へ回した分（deferred）の両方 */
  const FILTER_FN = { unpaid: i => i.status === "planned", late: i => i.kind === "late" || i.status === "deferred" };
  /* 最初に出す月度：いまの月度の支払を全部処理し終えていたら（未払が残っていなければ）翌月度 */
  function autoPeriod() {
    const cur = periodOf(today());
    if (!S.loaded.m) return cur;
    return periodStats(cur).its.some(i => i.status === "planned") ? cur : addMonths(cur, 1);
  }
  /* 支払いの画面を開いたとき：自分で月度を動かしていなければ、最初に出す月度に合わせる */
  function enter() {
    if (!ui.manualP) S.period = autoPeriod();
  }
  /* 日付の見出し：その日の合計と、まだ払っていない分の支払方法ごとの額 */
  function dayHeadHTML(its, cur) {
    const day = its.filter(x => x.date === cur && x.status !== "deferred" && x.status !== "skipped");
    const sum = day.reduce((s, x) => s + amtOf(x), 0);
    const un = day.filter(x => x.status === "planned");
    const byM = {};
    un.forEach(x => {
      const m = x.method || "未設定";
      byM[m] = (byM[m] || 0) + (x.amount || 0);
    });
    const need = Object.entries(byM).sort((a, b) => b[1] - a[1]);
    const fk = "pay:" + cur;
    return `<div class="dayhead fh" data-f2="${fk}" role="button" tabindex="0" aria-expanded="${!isF(fk)}">${FIC(isF(fk))}<span class="dh-d">${md(cur)}（${wd(cur)}）</span><span class="dh-m">${need.length ? need.map(([m, v]) => `<span class="mtag">${esc(m)} <b>${yen(v)}</b></span>`).join("") : day.length ? `<span class="dh-done">✓ 支払済</span>` : ""}</span><span class="dh-t num">${yen(sum)}</span></div>`;
  }
  /* 状態の表示名（カード表示と表表示で共用） */
  function stLbl(i, over, late) {
    if (i.status === "paid") return `支払済 ${i.paidDate ? md(i.paidDate) : ""}`;
    if (i.status === "deferred") {
      const l = i.deferredTo && findItem(i.deferredTo);
      return `延滞 → ${l ? md(l.it.date) + "に支払" : "翌月へ"}`;
    }
    if (i.status === "skipped") return "スキップ";
    if (late) return over ? "延滞中・期日超過" : "延滞分・要支払";
    return over ? "期日超過" : "未払";
  }
  /* 支払の行：状態（支払済・延滞→翌月・延滞分・未払）で色と印を変える */
  function rowHTML(i, showDate) {
    const c = catOf(i);
    const late = i.kind === "late";
    const over = i.status === "planned" && i.date < today();
    const st = i.status === "paid" ? "paid" : i.status === "deferred" ? "deferred" : i.status === "skipped" ? "skipped" : late ? "late" : "planned";
    const ico = { paid: "✓", deferred: "→", skipped: "−", late: "!", planned: "" }[st];
    const lbl = stLbl(i, over, late);
    return `<div class="row st-${st}${over ? " over" : ""}${isKari(i) ? " kari" : ""}" data-edit="${i.id}" role="button" tabindex="0">
      <span class="sico" aria-hidden="true">${ico}</span>
      <div class="rmain"><div class="nm">${showDate ? `<span class="rdate num">${md(i.date)}（${wd(i.date)}）</span>` : ""}<span class="rname">${esc(i.name)}</span>${i.manual && i.status === "planned" ? '<span class="edited" title="金額を変更済み">✎</span>' : ""}${fxTag(i)}</div>
      <div class="sub"><span class="chip ${colKey(c)}">${CAT[c]?.s || ""}</span>${i.method ? `<span class="smet">${esc(i.method)}</span>` : ""}<span class="slbl">${lbl}</span>${i.status === "planned" ? `<span class="fxs">${fxTag(i)}</span>` : ""}${i.memo ? `<span class="smemo">${esc(i.memo.split(" / ")[0])}</span>` : ""}</div>${i.accountId && (i.principal || i.interest) ? `<div class="rbd"><span class="pr">元金 <b class="num">${yen(i.principal || 0)}</b></span><span class="in">利息 <b class="num">${yen((i.interest || 0) + (i.lateFee || 0))}</b>${i.lateFee ? `<small>（延滞 ${yen(i.lateFee)}）</small>` : ""}</span>${i.other ? `<span class="ot">${otherSplit(i, S.accounts[i.accountId], true)}</span>` : ""}${i.balanceBefore != null ? `<span class="bb">残高 ${yen(i.balanceBefore)} → <b class="num">${yen(Math.max(0, i.balanceBefore - (i.principal || 0)))}</b></span>` : ""}</div>` : ""}</div>
      <div class="rright"><div class="amt">${yen(amtOf(i))}</div>${i.status === "planned" ? fxBtn(i) : ""}<span class="rgo" aria-hidden="true">›</span></div>
    </div>`;
  }
  /* この期間のお金の流れ：手取り − 前月延滞分 − 区分ごとの支払（カード・消費者金融・その他）= 残るお金
     前月延滞分は区分に関係なく1行にまとめ、区分の行には入れない（二重に数えない） */
  const FLOW_ROWS = [["late", "前月延滞分"], ...COLS.map(c => [c, COL_L[c]])];
  function flowHTML(st) {
    const live = st.its.filter(i => i.status !== "deferred" && i.status !== "skipped");
    const by = c => live.filter(i => (i.kind === "late" ? "late" : colOf(i)) === c).reduce((s, i) => s + amtOf(i), 0);
    const { inc, cash, rest, real } = moneyOf(st);
    return `<button class="kv kvbtn" data-inc="${st.p}"><span>手取り（${md(st.s)}）${real ? '<span class="pill done">実績</span>' : '<span class="note">標準</span>'}</span><span class="num">${yen(inc)} <span class="edit">✎</span></span></button>
  ${FLOW_ROWS.map(([c, l]) => `<div class="kv${c === "late" ? " kv-late" : ""}"><span>− ${l}</span><span class="num">${yen(by(c))}</span></div>`).join("")}
  <div class="kv total"><span>残るお金</span><span class="num ${rest + cash < 0 ? "t-danger" : "t-ok"}">${yen(rest + cash)}</span></div>
  <div class="kv"><span>− 現金の支出（明細）</span><span class="num">${yen(cash)}</span></div>
  <div class="kv total"><span>手元に残るお金</span><span class="num ${rest < 0 ? "t-danger" : "t-ok"}">${yen(rest)}</span></div>`;
  }

  /* ---------- 借入・返済：完済への道のり（いちばん上の大きな帯） ---------- */
  function goalHTML(g, ol, link) {
    if (!g.start) return `<div class="goal empty-goal"><b>支払い先を登録すると、完済までの道のりがここに出ます</b></div>`;
    const st = (lb, v, sub, cls = "") => `<div class="g-st ${cls}"><span class="lb">${lb}</span><b class="num">${v}</b>${sub ? `<span class="s">${sub}</span>` : ""}</div>`;
    const c = g.cur;
    const n = g.stages.length,
      k = c ? g.stages.indexOf(c) + 1 : n;
    const pct = c ? Math.round(c.rate * 1000) / 10 : 100;
    const R = 34,
      C = 2 * Math.PI * R;
    const ring = `<svg class="g-ring" viewBox="0 0 80 80" role="img" aria-label="${c ? esc(c.a.name) : "すべて"}の返した割合 ${pct}%"><circle cx="40" cy="40" r="${R}" class="g-rt"/><circle cx="40" cy="40" r="${R}" class="g-rf" stroke-dasharray="${((C * pct) / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 40 40)"/><text x="40" y="38" class="g-rp">${pct}%</text><text x="40" y="52" class="g-rl">返した</text></svg>`;
    const light = c ? regPay(c.a) : 0;
    const msg = !c
      ? g.left <= 0
        ? "🎉 すべて完済しました。本当におつかれさまでした！"
        : "返済予定のある支払い先はすべて完済しました。のこりは定額の支払い先です"
      : `${esc(c.a.name)}を完済すると、毎月の返済が <b class="num">${yen(light)}</b> 軽くなります`;
    /* 目標の並び：✓ 終わった／● いま／○ これから／🏁 ゴール */
    const steps = g.stages
      .map((x, i) => {
        const done = x.a.balance === 0,
          now = x === c;
        return `<li class="${done ? "done" : now ? "now" : ""}"><span class="gs-m" aria-hidden="true">${done ? "✓" : i + 1}</span><span class="gs-n">${esc(x.a.name)}</span><span class="gs-w">${done ? "完済！" : x.info ? `${ymLabel(ymOf(x.info.end))}・あと${x.info.months}ヶ月` : ""}</span></li>`;
      })
      .join("");
    const goal = `<li class="goalrow${!c && g.left <= 0 ? " done" : ""}"><span class="gs-m" aria-hidden="true">🏁</span><span class="gs-n">ゴール：すべて完済</span><span class="gs-w">${g.days != null ? `${ymLabel(ymOf(g.last.info.end))}・あと${g.days.toLocaleString("ja-JP")}日` : ""}</span></li>`;
    const gf = !link && S.fold.goal;
    return `<div class="goal${gf ? " gfold" : ""}"${link ? "" : ' data-gfold="1" role="button" tabindex="0"'}>
      ${link ? "" : `<span class="g-fold${gf ? "" : " open"}" aria-hidden="true">${FOLD_IC}</span>`}
      <div class="g-top">
        <div class="g-cd">
          <span class="g-eb">${c ? `いまの目標 ${k}/${n}` : "完済への道のり"}</span>
          <div class="g-ttl">${c ? `${esc(c.a.name)}を完済` : g.left <= 0 ? "すべて完済！" : "定額の支払い先をのこすのみ"}</div>
          ${c ? `<div class="g-when">あと <b class="num">${yen(c.a.balance)}</b>・${c.info.months}ヶ月<span class="nw">（${ymLabel(ymOf(c.info.end))}予定）</span></div>` : ""}
        </div>
        ${ring}
      </div>
      ${c ? `<div class="g-bar"><span class="g-track"><i style="width:${Math.min(100, pct)}%"></i></span><div class="g-bl"><span>返した元金 <b class="num">${yen(c.paid)}</b></span><span>${c.inc ? `借りた合計 <b class="num">${yen(c.total)}</b>（うち途中で増えた ${yen(c.inc)}）` : `はじめの残高 <b class="num">${yen(c.start)}</b>`}</span></div></div>` : ""}
      <div class="g-msg"><span>${msg}</span>${link ? `<button type="button" class="g-link" data-tab="plan">計画を見る ›</button>` : ""}</div>
      <ol class="g-steps">${steps}${goal}</ol>
      <div class="g-stats">
        ${st("のこり（全体）", yen(g.left), `${g.per.filter(x => x.a.balance > 0).length}支払い先・全体の${Math.round(g.rate * 100)}%を返済`)}
        ${st("繰上げで減らせた利息", yen(g.saved), g.saved ? `約${g.savedM}ヶ月早まった` : "", g.saved ? "hi" : "")}
        ${st("毎月の返済", yen(ol.curPay), ol.curInt ? `うち利息 約${yen(ol.curInt)}` : "")}
        ${link ? st("すべて完済まで", g.days != null ? `あと${g.days.toLocaleString("ja-JP")}日` : "—", g.days != null ? ymd(g.last.info.end) + "予定" : "") : ""}
      </div>
      
    </div>`;
  }

  /* ---------- 支払い先：区分ごとの一覧 ---------- */
  function renderBalance() {
    const acc = accList();
    const debt = acc.filter(a => a.balance && a.active !== false);
    const sum = c =>
      debt.filter(a => (c ? a.category === c : a.category !== "personal")).reduce((s, a) => s + (a.balance || 0), 0);
    $("bGroups").innerHTML = [...CAT_SEL, "other"]
      .map(c => {
        /* 残高を持たない支払い先（後払い・定額など）は、残高を入れたものだけ出す */
        const g = acc
          .filter(a => (a.category || "other") === c && (a.balance != null || colKey(c) !== "other"))
          .sort((x, y) => (y.active !== false) - (x.active !== false) || (y.balance || 0) - (x.balance || 0));
        if (!g.length) return "";
        return `<div class="grp" data-foldbox="g-${c}"><div class="grp-h fold-h" data-fold="g-${c}" role="button" tabindex="0"><h2>${CAT[c].l}${c === "personal" ? '<span class="memo-tag">備忘録・総残高外</span>' : ""}</h2><span class="num note">${yen(g.reduce((s, a) => s + (a.balance || 0), 0))}</span></div>
    <div class="acc-grid">${g
      .map(a => {
        const info = payoffInfo(a);
        const pd = a.payDay ? (a.payDay >= 31 ? "末日" : a.payDay + "日") : null;
        const meta = [
          pd || a.method ? `<span>${pd || "—"}${a.method ? `（${esc(a.method)}）` : ""}</span>` : "",
          info
            ? `<span title="あと${info.months}ヶ月">完済 <b>${ymLabel(ymOf(info.end))}</b></span>`
            : S.sched[a.id]?.stalled
              ? `<span class="t-danger">返済額が利息以下</span>`
              : "",
          a.limit ? `<span>極度額 ${man(a.limit)}</span>` : "",
        ]
          .filter(Boolean)
          .join('<i aria-hidden="true">・</i>');
        const pg = progressOf(a);
        const pct = Math.round(pg.rate * 100);
        const left = info ? `あと${info.months}ヶ月` : a.balance === 0 ? "完済！" : "";
        return `<button class="acc ac2 ${a.balance === 0 ? "donecard" : ""}" data-acc="${a.id}">
        <div class="ac-n"><b>${esc(a.name)}</b>${a.active === false ? '<span class="pill def">停止中</span>' : a.balance === 0 ? '<span class="pill done">完済</span>' : ""}</div>
        <div class="ac-b num">${yen(a.balance)}</div>
        <div class="ac-m">${meta}</div>
        ${c === "personal" ? "" : `<div class="ac-p"><span class="ac-bar" role="img" aria-label="返した割合 ${pct}%"><i style="width:${a.balance === 0 ? 100 : pct}%"></i></span><span class="ac-pct num">${a.balance === 0 ? 100 : pct}%</span><span class="ac-left">${left}</span></div>`}</button>`;
      })
      .join("")}</div></div>`;
      })
      .join("");
    applyFold();
  }
  function applyFold() {
    document.querySelectorAll("[data-foldbox]").forEach(b => {
      const k = b.dataset.foldbox;
      b.classList.toggle("folded", !!S.fold[k]);
      const h = b.querySelector(".fold-h");
      h && h.setAttribute("aria-expanded", String(!S.fold[k]));
    });
  }


  /* ---------- 支払い先の画面：履歴・今後の予定・返済計画 ---------- */
  function openSchedule(id) {
    const a = S.accounts[id];
    if (!a) return;
    if (!S.ad || S.ad.id !== id) S.ad = { id };
    openSheet(
      `<div class="ad-top"><h3>${esc(a.name)}</h3><div class="ad-btns"><button class="u-btn sm editbtn" data-editacc="${id}" aria-label="支払い先の情報を編集">情報を編集</button><button class="u-btn icon sm soft xbtn" data-close="1" aria-label="閉じる">×</button></div></div><div id="adBody"></div>`,
      () => renderAcc(),
      true,
    );
  }
  function renderAcc() {
    const box = $("adBody");
    if (!box || !S.ad) return;
    const id = S.ad.id;
    const a = { id, ...S.accounts[id] };
    const debt = hasBal(a) && a.balance > 0;
    const s = debt ? schedule(a) : { rows: [] };
    const r = s.rows;
    const end = r.length && r[r.length - 1].after === 0 ? r[r.length - 1].date : null;
    const paid = allItems()
      .filter(i => i.accountId === id && (i.date >= FIN.MIN_PERIOD + "-01" || i.imported) && (i.status === "paid" || i.status === "skipped")) // 下の「支払った」「うち利息」と同じ範囲（スキップも履歴に出す）
      .sort((x, y) => ((y.paidDate || y.date) < (x.paidDate || x.date) ? -1 : 1));
    /* 今後の予定・返済計画は「計画」にまとめたので、ここは履歴だけ */
    const body = accHistHTML(paid, a);
    /* 2026年1月時点の残高：その月以降でいちばん早い支払の支払前残高（なければ、いまの残高＋支払済の元金） */
    const hist = allItems()
      .filter(i => i.accountId === id && i.balanceBefore != null && i.date >= FIN.MIN_PERIOD + "-01" && (i.status === "paid" || i.status === "deferred"))
      .sort((x, y) => (x.date < y.date ? -1 : 1));
    const b0 = hist.length ? hist[0].balanceBefore : null;
    const dec = b0 != null ? b0 - (a.balance || 0) : null;
    const ints = allItems().filter(i => i.accountId === id && i.status === "paid" && i.date >= FIN.MIN_PERIOD + "-01");
    const intPaid = ints.reduce((t, i) => t + (i.interest || 0) + (i.lateFee || 0), 0);
    const payPaid = ints.reduce((t, i) => t + ((i.paidAmount ?? i.amount) || 0), 0);
    const pg = hasBal(a) ? progressOf(a) : null;
    const pct = pg && pg.total ? Math.round(pg.rate * 100) : null;
    const st = [
      end ? ["完済予定", ymLabel(ymOf(end))] : debt ? ["完済予定", "見込みなし"] : null,
      end ? ["のこり", `${r.length}回`] : null,
      b0 != null ? [`${ymLabel(ymOf(hist[0].date))}の残高`, yen(b0)] : null,
      dec != null ? ["そこから減った", `${dec >= 0 ? "−" : "＋"}${yen(Math.abs(dec))}`] : null,
      ["支払った", yen(payPaid)],
      ["うち利息", yen(intPaid)],
    ].filter(Boolean);
    box.innerHTML = `<div class="adc">
      <div class="adc-side">
        <small>いまの残高</small><b class="adc-now num">${yen(a.balance)}</b>
        ${pct != null ? `<div class="adc-ring" style="--p:${pct}%" role="img" aria-label="返した割合 ${pct}%"><span class="num">${pct}%</span></div>` : ""}
        <dl class="adc-st">${st.map(([k, v]) => `<dt>${k}</dt><dd class="num">${v}</dd>`).join("")}</dl>
        ${isDebt(a) ? `<p class="adc-cond">年利${a.rate}%<br>${typeLabel(a)}</p>` : ""}
      </div>
      <div class="adc-main">${body}</div>
    </div>`;
  }
  /* 履歴：年ごとに折りたためる1件1行（日付｜残高の推移・内訳｜支払額） */
  function accHistHTML(paid, acc) {
    if (!paid.length) return `<div class="empty">支払いの履歴はまだありません</div>`;
    const amt = i => (i.status === "skipped" ? 0 : (i.paidAmount ?? i.amount) || 0);
    const n0 = v => Math.round(v).toLocaleString("ja-JP");
    const rowOf = i => {
      const d = i.paidDate || i.date;
      const sk = i.status === "skipped";
      const after = i.balanceBefore != null ? Math.max(0, i.balanceBefore - (sk ? 0 : i.principal || 0)) : null;
      const md2 = s => (s ? `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}` : "");
      const bd = sk ? `<span class="nw">スキップ</span>` : [i.principal ? `元金 ${n0(i.principal)}` : "", i.interest ? `利息 ${n0(i.interest)}` : "", i.lateFee ? `延滞利息 ${n0(i.lateFee)}` : "", i.other ? `その他 ${n0(i.other)}` : ""].filter(Boolean).map(x => `<span class="nw">${x}</span>`).join("・");
      return `<button type="button" class="adc-r${i.kind === "late" ? " late" : ""}${sk ? " skip" : ""}" data-edit="${i.id}">
        <span class="adc-d num">${i.kind === "late" ? `<i class="adc-late">延</i>${dueOf(i) ? `<small class="adc-due">${md2(dueOf(i))}→</small>` : ""}` : ""}${md2(d)}</span>
        <span class="adc-m num">${i.balanceBefore != null ? `<span>残高 ${n0(i.balanceBefore)} → <b>${n0(after)}</b></span>` : ""}<span>${bd}</span></span>
        <span class="adc-a num">${yen(amt(i))}</span>
      </button>`;
    };
    let h = "",
      yr = null;
    paid.forEach(i => {
      const y = (i.paidDate || i.date).slice(0, 4);
      if (y !== yr) {
        yr = y;
        const ys = paid.filter(x => (x.paidDate || x.date).startsWith(y));
        const fk = `hist:${acc ? acc.id : ""}:${y}`;
        h += `<div class="adc-y" data-f2="${fk}" role="button" tabindex="0" aria-expanded="${!isF(fk)}">${FIC(isF(fk))}<b>${y}年</b><span class="num">${ys.length}件・${yen(ys.reduce((t, x) => t + amt(x), 0))}</span></div>`;
      }
      if (!isF(`hist:${acc ? acc.id : ""}:${yr}`)) h += rowOf(i);
    });
    return `<div class="adc-list">${h}</div>`;
  }

  /* ---------- 設定 ---------- */
  /* 設定の「支払い先」：区分ごとの一覧。押すとその支払い先の設定、⠿で並び替え */
  function accInfo(a) {
    if (a.active === false) return "終了";
    const day = d => (d >= 31 ? "末日" : d + "日");
    const pay = a.payDay ? `毎月${day(a.payDay)}払い` : "";
    if (a.close > 0) return `${day(a.close)}締め・${a.payOff === 2 ? "翌々月" : "翌月"}${day(a.payDay || DEFAULT_ACC_DAY)}払い`;
    return [pay, a.payment ? yen(a.payment) : ""].filter(Boolean).join("・");
  }
  function renderAccSet() {
    const box = $("mAccs");
    if (!box) return;
    const L = accList();
    box.innerHTML = [...CAT_SEL, "other"]
      .map(c => {
        const g = L.filter(a => (a.category || "other") === c);
        if (!g.length) return "";
        return `<div class="setsec">${CAT[c].l}</div><div class="setgrp pacl">${g
          .map(a => `<div class="setrow static pacr${a.active === false ? " off" : ""}" data-sortrow data-ai="${esc(a.id)}">${GRIP("pacc")}<button type="button" class="pacb" data-editacc="${esc(a.id)}"><span class="setl">${esc(a.name)}</span><span class="setv">${esc(accInfo(a))}</span></button></div>`)
          .join("")}</div>`;
      })
      .join("") || `<div class="setgrp"><div class="setrow static"><span class="setl mu">支払い先はありません</span></div></div>`;
  }
  /* 並び替え：画面の上からの順をそのまま order にする（変わった支払い先だけ保存） */
  SORT_DONE.pacc = () => {
    [...document.querySelectorAll("#mAccs [data-ai]")].forEach((r, k) => {
      const id = r.dataset.ai,
        a = S.accounts[id];
      if (a && a.order !== k) {
        S.accounts[id] = { ...a, order: k };
        saveAcc(id);
      }
    });
    render();
    renderAccSet();
  };
  function renderMaster() {
    renderAccSet();
    const ms = S.cfg.methods;
    $("mMethods").innerHTML = ms
      .map(
        (m, i) =>
          `<div class="pmr" data-sortrow data-mi="${i}">${GRIP("paym")}<span class="mi">${i + 1}</span><span class="mn">${esc(m)}</span><button class="u-btn sm txt danger" data-rmm="${i}" aria-label="${esc(m)}を削除">削除</button></div>`,
      )
      .join("");
    if (document.activeElement?.id !== "mIncome") $("mIncome").value = S.cfg.income ?? "";
    if (document.activeElement?.id !== "mPayday") $("mPayday").value = S.cfg.payday ?? DEFAULT_PAYDAY;
    if (!$("mGenMonth").value) {
      const last = Object.keys(S.months).sort().pop();
      $("mGenMonth").value = last ? addMonths(last, 1) : addMonths(ymOf(today()), 1);
    }
  }
  /* ---------- シート（下から出るポップアップ） ---------- */
  /* シートを開いている間は後ろの画面を動かさない（共通部品 U.lock） */
  function openSheet(html, onMount, wide) {
    U.lock(true);
    const host = $("sheetHost");
    host.innerHTML = `<div class="scrim" id="scrim"><div class="sheet ${wide ? "wide" : ""}" role="dialog" aria-modal="true">${html}</div></div>`;
    onMount && onMount();
    const sh = host.querySelector(".sheet");
    sh.setAttribute("tabindex", "-1");
    sh.focus({ preventScroll: true });
  }
  function closeSheet() {
    $("sheetHost").innerHTML = "";
    U.lock(false);
    const back = S.backAcc;
    if (back && S.accounts[back]) {
      S.backAcc = null;
      setTimeout(() => openSchedule(back), 0);
    }
  }

  /* ===================== 操作 ===================== */
  async function restoreSnap(sn) {
    closeSheet();
    for (const [ym, v] of Object.entries(sn.m)) {
      if (v) S.months[ym] = { items: [...v.items] };
      else delete S.months[ym];
    }
    for (const [id, v] of Object.entries(sn.a)) {
      if (v) S.accounts[id] = { ...v };
      else delete S.accounts[id];
    }
    const ids = Object.keys(sn.a).filter(id => isDebt(S.accounts[id]));
    const rg = ids.length ? regenFuture(ids) : [];
    render();
    toast("元に戻しました");
    await Promise.all([
      saveMonths([...new Set([...Object.keys(sn.m), ...rg])]),
      ...Object.entries(sn.a).map(([id, v]) => (v ? saveAcc(id) : deleteAcc(id))),
    ]);
  }

  /* ---------- 金額の入力欄（返済中の支払い先は、リボ支払額・それ以外・利息・元金に分ける） ---------- */
  function moneyInit(it, a) {
    const late = it.kind === "late" ? { late: true, lateFee: it.lateFee ?? null } : {};
    if (!isDebt(a)) {
      const amt = it.status === "paid" ? (it.paidAmount ?? it.amount) : it.amount;
      return { debt: false, amount: late.late && amt != null ? amt - (it.lateFee || 0) : amt, ...late };
    }
    const x = splitOf(it, a);
    const total = it.status === "paid" ? (it.paidAmount ?? it.amount) : it.amount;
    const kind = otherKind(a);
    /* エポス：家賃と当月利用分に分ける（取り込んだ分はメモの「家賃：113,330」から） */
    let rent = it.otherRent,
      use = it.otherUse;
    if (kind === "家賃" && rent == null) {
      rent = Math.min(rentOf(it), x.other || 0);
      use = Math.max(0, (x.other || 0) - rent);
    }
    /* 家計簿の支払い方法をこの支払い先につないでいれば、その支払日に払う分（締めまでに使った額） */
    const kbUse = FIN.kb.cardBill ? FIN.kb.cardBill(a.id, it.date) : null;
    const bbDef = prevBal(it, a);
    return { debt: true, bbDef, toRevo: it.toRevo || 0, revoOk: a.category === "card", balanceBefore: it.bbSet ? (it.balanceBefore ?? bbDef) : bbDef, total, other: x.other, otherKind: kind, otherRent: rent, otherUse: use, interest: x.interest, principal: x.principal, kbUse, ...late };
  }
  /* 支払前残高の初めの値（同じ日なら支払済が先・支払済どうしは払った日の順）：前の支払の「支払前残高 − 元金」＋この支払でリボに回した額。なければいまの残高 */
  function prevBal(it, a) {
    const p = allItems()
      .filter(i => i.accountId === it.accountId && i.id !== it.id && i.balanceBefore != null && i.status === "paid" && (i.date < it.date || (i.date === it.date && (it.status !== "paid" || (i.paidDate || "") < (it.paidDate || "")))))
      .sort((x, y) => (x.date !== y.date ? (x.date < y.date ? 1 : -1) : (x.paidDate || "") < (y.paidDate || "") ? 1 : -1))[0];
    if (p) return Math.max(0, p.balanceBefore - prOf(p, a)) + (it.toRevo || 0);
    return it.balanceBefore ?? (a.balance || 0) + (it.applied ? it.principal || 0 : 0) + (it.toRevo || 0);
  }
  /* 定額（利息なし）の支払を支払済にしたとき：元金＝払った額（延滞利息を除く）、支払前残高は前の支払からつなぐ */
  function flatPaid(n, a) {
    n.principal = Math.max(0, ((n.paidAmount ?? n.amount) || 0) - (n.lateFee || 0));
    n.interest = 0;
    if (n.balanceBefore == null) n.balanceBefore = prevBal(n, a);
    n.applied = true;
  }
  /* 支払前残高を直したら、それがいちばん新しい支払なら支払い先の残高も合わせる（リボを増やして残高が変わったときなど）。合わせたら true */
  function bbSync(n, a) {
    if (!isDebt(a) || n.balanceBefore == null) return false;
    const id = n.accountId,
      its = allItems().filter(i => i.accountId === id && i.id !== n.id);
    if (its.some(i => i.applied && i.date > n.date)) return false;
    if (n.status === "planned" && its.some(i => i.status === "planned" && i.kind !== "late" && i.date < n.date)) return false;
    const cur = S.accounts[id],
      v = Math.max(0, n.balanceBefore - (n.applied ? n.principal || 0 : 0));
    if (!cur || cur.balance === v) return false;
    S.accounts[id] = { ...cur, balance: v };
    return true;
  }
  /* 残高のつながり：支払済の支払を日付の順に、支払前残高＝前の支払の「支払前残高 − 元金」で自動で入れ直す。
     リボに回した額（toRevo）はその支払の支払前残高に足す。手で直した支払前残高（bbSet）と、いちばん初めの支払の支払前残高はそのまま。いまの残高＝最後の支払の「支払前残高 − 元金」。
     入れ直す前の値は bb0 に残す。返す値：{ yms: 保存し直す月, acc: 支払い先の残高を変えたか } */
  function rechain(id) {
    const a = S.accounts[id];
    const out = { yms: [], acc: false };
    if (!hasBal(a)) return out;
    const its = allItems()
      .filter(i => i.accountId === id && i.status === "paid")
      .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : (x.paidDate || "") < (y.paidDate || "") ? -1 : 1));
    let prev = null;
    its.forEach(i => {
      const bb = i.bbSet || prev == null ? i.balanceBefore : prev + (i.toRevo || 0);
      if (bb == null) return;
      if (i.balanceBefore !== bb) {
        const n = { ...i, balanceBefore: bb, applied: true };
        if (n.bb0 === undefined) n.bb0 = i.balanceBefore ?? null;
        delete n._m;
        out.yms.push(putItem(n));
      }
      prev = Math.max(0, bb - prOf(i, a));
    });
    if (prev != null && a.balance !== prev) {
      S.accounts[id] = { ...a, balance: prev };
      out.acc = true;
    }
    return out;
  }
  /* 読み込んだら1回だけ、すべての返済中の支払い先の残高のつながりを入れ直す（前の版のずれも直す） */
  /* 延滞にした請求（deferred の deferredTo）と延滞分（late の origin）のつながりを直す。延滞分は「延滞にする」でしかできないので、必ず対になる
     1. 片方しか指していないものは指し返す
     2. どちらもないものは、同じ支払い先で元の期日（dueDate・名前の日付）が合うものと結ぶ（元の請求が支払済・未払のままなら、延滞にした形に直す）
     3. 元の請求が見つからない延滞分は、元の請求を作る。延滞分がない延滞にした請求は、翌月の延滞分（未払）を作る */
  function relink() {
    const byId = new Map(allItems().map(i => [i.id, i]));
    const ch = new Set(),
      n = { link: 0, conv: 0, mkOrig: 0, mkLate: 0 };
    const put = x => {
      delete x._m;
      byId.set(x.id, x);
      ch.add(putItem(x));
    };
    const okDef = d => byId.get(d.deferredTo)?.kind === "late";
    const okLate = l => byId.get(l.origin)?.status === "deferred";
    const pair = (d, l) => {
      put({ ...byId.get(d.id), status: "deferred", deferredTo: l.id });
      put({ ...byId.get(l.id), origin: d.id, dueDate: byId.get(l.id).dueDate || d.date });
    };
    /* 1 */
    [...byId.values()].forEach(l => {
      if (l.kind !== "late" || !okLate(l)) return;
      const o = byId.get(l.origin);
      if (!okDef(o) || !l.dueDate) (pair(o, l), n.link++);
    });
    [...byId.values()].forEach(d => {
      if (d.status !== "deferred" || !okDef(d)) return;
      const l = byId.get(d.deferredTo);
      if (!okLate(l)) (pair(d, l), n.link++);
    });
    /* 2 */
    const base = s => (s || "").replace(/\s*[（(][^）)]*[）)]\s*$/, "");
    const keyOf = i => i.accountId || base(i.name);
    /* 延滞分の元の期日：dueDate、なければ名前の「(11/27)」（延滞分の日付より前でいちばん近いその日） */
    const dueGuess = l => {
      if (l.dueDate) return l.dueDate;
      const m = (l.name || "").match(/[（(](\d{1,2})\/(\d{1,2})[）)]\s*$/);
      if (!m) return null;
      let y = Number(l.date.slice(0, 4));
      const at = y => `${y}-${pad(Number(m[1]))}-${pad(Number(m[2]))}`;
      if (at(y) >= l.date) y--;
      return at(y);
    };
    const free = () => [...byId.values()].filter(l => l.kind === "late" && !okLate(l));
    [...byId.values()]
      .filter(d => d.status === "deferred" && !okDef(d))
      .sort((x, y) => (x.date < y.date ? -1 : 1))
      .forEach(d => {
        const hit = free()
          .filter(l => keyOf(l) === keyOf(d) && l.date > d.date)
          .map(l => ({ l, k: dueGuess(l) === d.date ? 0 : 1 }))
          .filter(x => !x.k || daysBetween(d.date, x.l.date) <= 62)
          .sort((x, y) => x.k - y.k || (x.l.date < y.l.date ? -1 : 1))[0];
        if (hit) (pair(d, hit.l), n.link++);
      });
    /* 2（つづき）：元の請求が支払済・未払のまま残っているもの（延滞にするを押さずに延滞分を作った・取り込み） */
    free().forEach(l => {
      const due = dueGuess(l);
      if (!due) return;
      const o = [...byId.values()].find(i => i.kind !== "late" && keyOf(i) === keyOf(l) && i.date === due && (i.status === "paid" || i.status === "planned") && !i.deferredTo);
      if (!o) return;
      const x = { ...o };
      ["paidDate", "paidAmount", "applied"].forEach(k => delete x[k]);
      put(x);
      pair(x, l);
      n.conv++;
    });
    /* 3：元の請求を作る */
    free().forEach(l => {
      const a = l.accountId && S.accounts[l.accountId];
      let due = dueGuess(l);
      if (!due) {
        const ym = addMonths(ymOf(l.date), -1);
        const [y, m] = ym.split("-").map(Number);
        due = bizDay(`${ym}-${pad(Math.min((a && a.payDay) || DEFAULT_ACC_DAY, daysIn(y, m)))}`);
      }
      const o = {
        id: uid(),
        name: base(l.name) || (a && a.name) || "支払",
        accountId: l.accountId || null,
        category: l.category,
        kind: "normal",
        amount: Math.max(0, (l.amount || 0) - (l.lateFee || 0)),
        principal: l.principal ?? null,
        interest: l.interest ?? null,
        other: l.other ?? null,
        balanceBefore: l.balanceBefore ?? null,
        date: due,
        method: l.method || "",
        status: "deferred",
        memo: "",
        source: "fix",
      };
      put(o);
      pair(o, l);
      n.mkOrig++;
    });
    /* 3：延滞分を作る（翌月の支払日・未払） */
    [...byId.values()]
      .filter(d => d.status === "deferred" && !okDef(d))
      .forEach(d => {
        const a = d.accountId && S.accounts[d.accountId];
        const nym = addMonths(ymOf(d.date), 1);
        const [y, m] = nym.split("-").map(Number);
        const date = a ? bizDay(`${nym}-${pad(Math.min(a.payDay || DEFAULT_ACC_DAY, daysIn(y, m)))}`) : payday(addMonths(periodOf(d.date), 1));
        const l = {
          id: uid(),
          name: lateName((a && a.name) || d.name, d.date),
          accountId: d.accountId || null,
          category: d.category,
          kind: "late",
          amount: d.amount || 0,
          principal: d.principal ?? null,
          interest: d.interest ?? null,
          other: d.other ?? null,
          balanceBefore: null,
          date,
          method: "振込",
          status: "planned",
          memo: "",
          applied: false,
          source: "fix",
        };
        put(l);
        pair(d, l);
        n.mkLate++;
      });
    return { yms: [...ch], n };
  }
  /* 直した件数の一言 */
  const relinkMsg = n =>
    [n.link && `つないだ ${n.link}件`, n.conv && `元の請求を延滞に直した ${n.conv}件`, n.mkOrig && `元の請求を作った ${n.mkOrig}件`, n.mkLate && `延滞分（未払）を作った ${n.mkLate}件`].filter(Boolean).join("・");
  function chainOnce() {
    if (S.chained || !S.db || !S.loaded.m || !S.loaded.a) return;
    S.chained = true;
    const sn = snapOf(Object.keys(S.months));
    const rl = relink();
    if (rl.yms.length) {
      saveMonths(rl.yms);
      toast(`延滞のつながりを直しました：${relinkMsg(rl.n)}`, sn);
    }
    /* 前の版の延滞分の名前「〇〇（10月分）」を「〇〇(10/10)」（延滞する前の期日）に直す */
    const ren = new Set();
    allItems().forEach(i => {
      const m = i.kind === "late" && /[（(]\d+月分[）)]\s*$/.test(i.name || "") && dueOf(i);
      if (!m) return;
      const n = { ...i, name: lateName(i.name, m) };
      delete n._m;
      ren.add(putItem(n));
    });
    if (ren.size) saveMonths([...ren]);
    chainSave(debtAccs().map(a => a.id));
  }
  const hasChain = id => allItems().some(i => i.accountId === id && i.status === "paid" && i.balanceBefore != null);
  /* 支払を保存したあと：つながりを入れ直し、残高が変わったら今後の予定も作り直す。保存は呼んだ側の月とあわせて */
  async function chainSave(ids, skipYms = []) {
    const yms = new Set(),
      accs = [];
    [...new Set(ids.filter(Boolean))].forEach(id => {
      const r = rechain(id);
      r.yms.forEach(y => yms.add(y));
      if (r.acc) {
        accs.push(id);
        regenFuture([id]).forEach(y => yms.add(y));
      }
    });
    if (yms.size || accs.length) render();
    skipYms.forEach(y => yms.delete(y));
    await Promise.all([yms.size ? saveMonths([...yms]) : null, ...accs.map(saveAcc)]);
  }
  /* 延滞分だけ、延滞手数料の欄と根拠の一行を出す */
  function feeHTML(P, m) {
    if (!m.late) return "";
    return `<div class="field"><label for="${P}-fee">延滞利息<small class="lauto">自動</small><button type="button" class="lautov num" id="${P}-feeauto" hidden></button></label><input type="number" id="${P}-fee" inputmode="numeric" value="${m.lateFee ?? ""}"></div>
  <div class="feenote full" id="${P}-feenote"></div>`;
  }
  /* 支払の編集：区切りの中に並べる形（支払総額・支払前残高 → 元金・利息・当月利用分 → 合計の一行） */
  function moneyFlat(P, m, amtLabel) {
    const f = (k, lab, v, cls = "", ph = "") => `<div class="field${cls ? " " + cls : ""}"><label for="${P}${k}">${lab}</label><input type="number" id="${P}${k}" inputmode="numeric"${ph ? ` placeholder="${ph}"` : ""} value="${v ?? ""}"></div>`;
    if (!m.debt)
      return m.late
        ? `${f("-amt", "延滞している額", m.amount, "af2 totf")}${feeHTML(P, m)}<div class="sumline full sumtot"><span>支払総額</span><b class="num" id="${P}-sum"></b></div><div class="feemsg full" id="${P}-feemsg" hidden></div>`
        : f("-amt", amtLabel || "支払額", m.amount, "af2 totf");
    return `${f("-tot", m.late ? "支払総額（延滞利息こみ）" : "支払総額", m.total, "af2 totf")}
  ${f("-pr", "元金", m.principal)}
  <div class="field"><label for="${P}-in">利息<small class="lauto">自動</small><button type="button" class="lautov num" id="${P}-inauto" hidden></button></label><input type="number" id="${P}-in" inputmode="numeric" value="${m.interest ?? ""}"></div>
  <div class="field"><label for="${P}-bb">支払前残高</label><input type="number" id="${P}-bb" inputmode="numeric" data-def="${m.bbDef ?? ""}" value="${m.balanceBefore ?? ""}"></div>
  ${f("-oth", "当月利用分", (m.otherKind === "家賃" ? m.otherUse : m.other) || "", "", "0")}
  ${m.revoOk || m.toRevo ? `<div class="field"><label for="${P}-rv">リボに回した</label><input type="number" id="${P}-rv" inputmode="numeric" placeholder="0" data-v="${m.toRevo || 0}" value="${m.toRevo || ""}"></div>` : ""}
  ${m.otherKind === "家賃" ? f("-rent", "家賃", m.otherRent || "", "", "0") : ""}
  ${feeHTML(P, m)}
  <div class="afsum full"><span>リボ <b class="num" id="${P}-revo"></b></span><span>支払後の残高 <b class="num" id="${P}-aft"></b></span></div>
  ${m.kbUse ? `<div class="note full kbuse">家計簿の「${esc(m.kbUse.n)}」では ${md(m.kbUse.start)}〜${md(m.kbUse.end)}の分が <b class="num">${yen(m.kbUse.v)}</b>${m.kbUse.open ? "（まだ締め前・いまの時点）" : ""}<button type="button" class="u-btn txt sm" data-kbuse="${P}-oth" data-v="${m.kbUse.v}">入れる</button></div>` : ""}
  <div class="diffbox full" id="${P}-diff" hidden></div>
  <div class="feemsg full" id="${P}-feemsg" hidden></div>`;
  }
  /* ctx: acc / date（利息の基準日）/ bal / onChange / dateEl、延滞分は due（元の期日）/ payDate / payDateEl / feeManual */
  function moneyWire(P, ctx) {
    const debt = !!$(P + "-tot"),
      feeEl = $(P + "-fee");
    fmtWire(P);
    if (!debt && !feeEl) return;
    let feeManual = !!(ctx.feeManual && feeEl && feeEl.value !== "");
    let prManual = false; // 元金を手で直したら、支払総額から自動で合わせるのをやめる
    const fee0 = feeEl && feeEl.value !== "" ? Number(feeEl.value) || 0 : null; // 開いたときの延滞利息（保存してある額）
    const num = k => Number($(P + k)?.value) || 0;
    /* 支払前残高の欄があればその値（利息の計算のもと） */
    const balOf = () => ($(P + "-bb") && $(P + "-bb").value !== "" ? num("-bb") : ctx.bal() || 0);
    /* 延滞利息のもと：延滞にした元の請求の額。なければ支払総額 − 延滞利息（内訳の分け方では変わらない）、どちらもなければ内訳の合計 */
    const base = () => {
      const lb = ctx.lateBase ? ctx.lateBase() : null;
      if (lb) return lb;
      if (!debt) return num("-amt");
      if ($(P + "-tot").value !== "") return Math.max(0, num("-tot") - (feeEl ? num("-fee") : 0));
      return num("-pr") + num("-in") + num("-oth") + num("-rent");
    };
    const sumBd = () => num("-pr") + num("-in") + num("-oth") + num("-rent");
    /* 延滞利息：手で直していなければ、払う日までの日数で計算し直す。変わった分は支払総額にも足して、理由を出す */
    const fee = () => {
      if (!feeEl) return;
      const a = ctx.acc(),
        rate = a?.lateRate,
        due = ctx.due ? ctx.due() : null,
        pdt = (ctx.payDate ? ctx.payDate() : ctx.date()) || today();
      if (!feeManual && rate && due) {
        const before = Number(feeEl.value) || 0,
          v = lateFeeFor(base(), rate, due, pdt);
        feeEl.value = v;
        if (debt && v !== before && $(P + "-tot").value !== "") $(P + "-tot").value = num("-tot") + v - before;
        const msg = $(P + "-feemsg");
        if (msg) {
          const d = fee0 == null ? 0 : v - fee0;
          msg.hidden = !d;
          if (d) msg.innerHTML = `延滞利息を、払う日（${md(pdt)}）までの${daysBetween(due, pdt)}日分で計算し直しました：${yen(fee0)} → <b class="num">${yen(v)}</b>（${d > 0 ? "+" : "−"}${yen(Math.abs(d))}）。支払総額も合わせています`;
        }
      }
      feeEl.dataset.manual = feeManual ? "1" : "";
      $(P + "-feenote").innerHTML = !due
        ? "延滞利息：元の期日がわからないため、カード会社の請求額を入れてください"
        : !rate
          ? `延滞利息：支払い先の設定で「遅延損害金（年率）」を入れると自動計算します`
          : `延滞利息の計算：${md(due)}の期日から${daysBetween(due, pdt)}日 × ${yen(base())} × 年${rate}%${feeManual ? "（手入力中・空にすると自動）" : ""}`;
    };
    /* 支払総額を入れたら、元金を「支払総額 − 利息 − 当月利用分など − 延滞利息」で自動で合わせる */
    const autoPr = () => {
      if (!debt || prManual || $(P + "-tot").value === "") return;
      const v = num("-tot") - num("-in") - num("-oth") - num("-rent") - (feeEl ? num("-fee") : 0);
      if (v >= 0) $(P + "-pr").value = v;
    };
    /* 「自動」の横に自動計算の額（欄の値と違うときだけ） */
    /* 押すと自動計算の額に戻す（手で直したのをやめる） */
    const autoShow = (k, v) => {
      const el = $(P + k + "auto");
      if (!el) return;
      const on = v != null && v !== num(k);
      el.hidden = !on;
      el.textContent = on ? Math.round(v).toLocaleString("ja-JP") : "";
      el.setAttribute("aria-label", on ? `自動計算の ${yen(v)} に戻す` : "");
      el.onclick = () => {
        $(P + k).value = Math.round(v);
        if (k === "-in") delete $(P + "-in").dataset.manual;
        if (k === "-fee") {
          feeManual = false;
          feeEl.dataset.manual = "";
        }
        userPs();
      };
    };
    const autoPaint = () => {
      const a = ctx.acc();
      if (debt) autoShow("-in", a && isDebt(a) ? interestFor(balOf(), a.rate, ctx.date() || today()) : null);
      if (feeEl) {
        const due = ctx.due ? ctx.due() : null;
        autoShow("-fee", a?.lateRate && due ? lateFeeFor(base(), a.lateRate, due, (ctx.payDate ? ctx.payDate() : ctx.date()) || today()) : null);
      }
    };
    /* 内訳の合計と支払総額の差を出し、ボタン1回で合わせられるようにする */
    const ps = () => {
      autoPaint();
      if (debt) {
        $(P + "-revo").textContent = yen(num("-pr") + num("-in"));
        if ($(P + "-aft")) $(P + "-aft").textContent = yen(Math.max(0, balOf() - num("-pr")));
        const box = $(P + "-diff"),
          tot = $(P + "-tot").value === "" ? null : num("-tot"),
          d = tot == null ? 0 : tot - (sumBd() + (feeEl ? num("-fee") : 0));
        box.hidden = !d;
        if (d) {
          const btn = (k, l) => `<button type="button" data-fix="${k}">${l}に入れる</button>`;
          box.innerHTML = `<div class="dmsg">内訳が支払総額より <b class="num">${yen(Math.abs(d))}</b> ${d > 0 ? "足りません" : "多いです"}</div>
            <div class="dbtns">${btn("-in", "利息")}${btn("-pr", "元金")}${btn("-oth", "当月利用分")}${$(P + "-rent") ? btn("-rent", "家賃") : ""}${feeEl ? btn("-fee", "延滞利息") : ""}</div>`;
          box.querySelectorAll("[data-fix]").forEach(
            b =>
              (b.onclick = () => {
                const k = b.dataset.fix,
                  v = num(k) + d;
                if (v < 0) return toast("その欄だけでは合わせられません（マイナスになります）");
                $(P + k).value = v;
                $(P + k).dataset.v = v;
                if (k === "-in") $(P + "-in").dataset.manual = "1";
                if (k === "-pr") prManual = true;
                if (k === "-fee") {
                  feeManual = true; // 手で合わせた延滞利息は、自動計算で上書きしない
                  feeEl.dataset.manual = "1";
                }
                ps();
              }),
          );
        }
      } else $(P + "-sum").innerHTML = yen(base() + (feeEl ? num("-fee") : 0));
      fmtPaint(P);
      ctx.onChange && ctx.onChange();
    };
    const feePs = () => {
      fee();
      ps();
    };
    /* 金額を手で変えたとき：元金を合わせてから計算しなおす */
    const userPs = () => {
      autoPr();
      feePs();
    };
    /* 日付が変わったとき：利息を手で直していなければ計算しなおす */
    const calc = () => {
      const a = ctx.acc();
      if (debt && a && !$(P + "-in").dataset.manual) $(P + "-in").value = interestFor(balOf(), a.rate, ctx.date() || today());
      autoPr();
      feePs();
    };
    if (debt) {
      $(P + "-tot").addEventListener("input", userPs);
      /* 当月利用分・家賃を変えたら、元金はそのままで支払総額を同じだけ動かす */
      ["-oth", "-rent"].forEach(k => {
        const el = $(P + k);
        if (!el) return;
        el.dataset.v = num(k);
        el.addEventListener("input", () => {
          const d = num(k) - (Number(el.dataset.v) || 0);
          el.dataset.v = num(k);
          if ($(P + "-tot").value !== "") $(P + "-tot").value = Math.max(0, num("-tot") + d);
          feePs();
        });
      });
      /* リボに回した：その分だけ当月利用分と支払総額を減らし、支払前残高を増やす（元金・利息はそのまま） */
      const rv = $(P + "-rv");
      rv &&
        rv.addEventListener("input", () => {
          const d = num("-rv") - (Number(rv.dataset.v) || 0),
            bb = $(P + "-bb");
          rv.dataset.v = num("-rv");
          $(P + "-oth").value = Math.max(0, num("-oth") - d) || "";
          $(P + "-oth").dataset.v = num("-oth");
          if ($(P + "-tot").value !== "") $(P + "-tot").value = Math.max(0, num("-tot") - d);
          if (bb) {
            if (bb.value !== "") bb.value = num("-bb") + d;
            if (bb.dataset.def !== "") bb.dataset.def = (Number(bb.dataset.def) || 0) + d;
          }
          feePs();
        });
      /* 支払前残高を変えたら利息を計算し直す（支払済は請求どおりの利息のまま、残高だけ） */
      $(P + "-bb") && $(P + "-bb").addEventListener("input", ctx.keepInt ? feePs : calc);
      $(P + "-pr").addEventListener("input", () => {
        prManual = true;
        feePs();
      });
      $(P + "-in").addEventListener("input", () => {
        $(P + "-in").dataset.manual = "1";
        userPs();
      });
    } else $(P + "-amt").addEventListener("input", feePs);
    if (feeEl)
      feeEl.addEventListener("input", () => {
        feeManual = feeEl.value !== "";
        autoPr();
        ps();
      });
    ctx.dateEl && ctx.dateEl.addEventListener("change", calc);
    ctx.payDateEl && ctx.payDateEl.addEventListener("change", feePs);
    if (debt && $(P + "-in").value === "") calc();
    else feePs();
  }
  /* 金額の欄：入力していないときは「16,000」のように3けた区切りで見せる（欄は数字のまま。電卓もそのまま使える） */
  const FMT_KEYS = ["-tot", "-bb", "-pr", "-in", "-oth", "-rv", "-rent", "-fee", "-amt"];
  function fmtWire(P) {
    FMT_KEYS.forEach(k => {
      const el = $(P + k);
      if (!el || el.parentNode.classList.contains("yfmt")) return;
      const w = document.createElement("span");
      w.className = "yfmt";
      el.replaceWith(w);
      w.appendChild(el);
      const c = getComputedStyle(el);
      [["--yl", c.paddingLeft], ["--yr", c.paddingRight], ["--ya", c.textAlign === "right" || c.textAlign === "end" ? "flex-end" : "flex-start"], ["--yf", c.fontSize], ["--yw", c.fontWeight], ["--yff", c.fontFamily], ["--yb", c.borderLeftWidth]].forEach(([k, v]) => w.style.setProperty(k, v));
      el.addEventListener("input", () => fmtPaint(P));
      el.addEventListener("blur", () => fmtPaint(P));
    });
    fmtPaint(P);
  }
  function fmtPaint(P) {
    FMT_KEYS.forEach(k => {
      const el = $(P + k);
      if (!el || !el.parentNode.classList.contains("yfmt")) return;
      el.parentNode.dataset.v = el.value === "" || isNaN(el.value) ? "" : Number(el.value).toLocaleString("ja-JP");
    });
  }
  /* 保存前の確認：内訳が支払総額と合わなければ、1回目はボタンの文字を変えて止める */
  function moneyOk(P, btn) {
    const box = $(P + "-diff");
    if (!box || box.hidden) return true;
    if (armed(btn, "差分があります。このまま保存")) return true;
    box.scrollIntoView({ block: "center", behavior: "smooth" });
    return false;
  }
  function moneyRead(P) {
    const feeEl = $(P + "-fee"),
      fee = feeEl ? Number(feeEl.value) || 0 : 0,
      fx = feeEl ? { lateFee: fee, lateFeeManual: !!feeEl.dataset.manual } : {};
    if ($(P + "-tot")) {
      const use = Number($(P + "-oth").value) || 0,
        rent = $(P + "-rent") ? Number($(P + "-rent").value) || 0 : 0,
        other = use + rent,
        interest = Number($(P + "-in").value) || 0,
        principal = Number($(P + "-pr").value) || 0,
        tot = numOrNull($(P + "-tot").value);
      
      return { amount: tot ?? principal + interest + other + fee, balanceBefore: $(P + "-bb") ? numOrNull($(P + "-bb").value) : undefined, bbSet: $(P + "-bb") ? $(P + "-bb").value !== "" && Number($(P + "-bb").value) !== Number($(P + "-bb").dataset.def) : undefined, other, ...($(P + "-rent") ? { otherRent: rent, otherUse: use } : {}), ...($(P + "-rv") ? { toRevo: Number($(P + "-rv").value) || 0 } : {}), interest, principal, ...fx };
    }
    return { amount: (numOrNull($(P + "-amt").value) || 0) + fee, ...fx };
  }

  /* ---------- 支払う ---------- */
  function openPay(id) {
    const f = findItem(id);
    if (!f) return;
    const it = f.it;
    const a = it.accountId && S.accounts[it.accountId];
    const debt = a && a.repayType && a.repayType !== "none";
    const ctx = { id, f, it, a, debt };
    openSheet(payHTML(ctx), () => {
      moneyWire("p", {
        acc: () => a,
        date: () => it.date,
        bal: () => it.balanceBefore ?? a.balance,
        due: () => dueOf(it), lateBase: () => lateBaseOf(it),
        payDate: () => $("p-date").value,
        payDateEl: $("p-date"),
        feeManual: !!it.lateFeeManual || ((it.imported || it.status === "paid") && it.lateFee != null),
        onChange: () => payAfter(ctx),
      });
      document.querySelectorAll("[data-copy]").forEach(
        b =>
          (b.onclick = () => {
            const v = b.dataset.copy;
            const done = () => {
              b.textContent = "✓";
              setTimeout(() => (b.textContent = "コピー"), 1200);
            };
            try {
              navigator.clipboard.writeText(v).then(done, () => toast(esc(v)));
            } catch (e) {
              toast(esc(v));
            }
          }),
      );
      if (debt) payAfter(ctx);
      /* 支払い先を変えたときは、その支払い先の返済条件で金額を計算し直して保存する */
      const accMoved = () => ($("u-acc").value || null) !== (it.accountId || null);
      $("p-save").onclick = e => (accMoved() ? saveItemSettings(ctx) : moneyOk("p", e.currentTarget) && paySave(ctx));
      $("p-ok").onclick = e => (accMoved() ? saveItemSettings(ctx) : moneyOk("p", e.currentTarget) && payDone(ctx));
      $("p-defer").onclick = () => openDefer(id);
      if ($("p-fix")) $("p-fix").onclick = e => moneyOk("p", e.currentTarget) && fixSave(ctx);
      $("p-skip").onclick = () => skipItem(id, $("k-memo").value);
      /* 切り替え：data-pp に入っている用事のときだけ出す */
      document.querySelectorAll("#sheetHost [data-ptab]").forEach(
        b =>
          (b.onclick = () => {
            const k = b.dataset.ptab;
            document.querySelectorAll("#sheetHost [data-ptab]").forEach(x => x.setAttribute("aria-selected", String(x === b)));
            document.querySelectorAll("#sheetHost [data-pp]").forEach(e => (e.hidden = !e.dataset.pp.split(" ").includes(k)));
          }),
      );
      $("u-del").onclick = e => armed(e.target, "もう一度押すと削除") && deleteItem(id);
      $("u-acc").addEventListener("change", e => ($("u-catf").hidden = !!S.accounts[e.target.value]));
    }, true);
  }
  /* 「確定」：金額の確認を開き、明細どおりの金額に直して確定する（直した金額は「変更を保存」と同じ扱い） */
  function openFix(id) {
    const f = findItem(id);
    if (!f || f.it.status !== "planned") return;
    const it = f.it;
    const a = it.accountId && S.accounts[it.accountId];
    const debt = isDebt(a);
    const ctx = { id, f, it, a, debt };
    openSheet(
      `<div class="ad-top"><div><h3>${esc(it.name)}${it.kind === "late" ? ' <span class="chip late">⚠ 延滞分</span>' : ""}</h3><div class="note fxnote">予定 ${md(it.date)}（${wd(it.date)}）・${yen(it.amount)}${fxTag(it)}</div></div><button class="u-btn icon sm soft xbtn" data-close="1" aria-label="閉じる">×</button></div>
  <section class="afs"><h4>金額</h4><div class="form af">${moneyFlat("p", moneyInit(it, a), "確定する金額")}</div></section>
  <div class="actions act-fix"><button type="button" class="u-btn" id="x-pay">確定して支払済にする</button><button type="button" class="u-btn pri" id="x-ok">この金額で確定</button></div>`,
      () => {
        moneyWire("p", { acc: () => a, date: () => it.date, bal: () => it.balanceBefore ?? a?.balance, due: () => dueOf(it), lateBase: () => lateBaseOf(it), payDate: () => it.date, feeManual: !!it.lateFeeManual || it.lateFee != null });
        $("x-ok").onclick = e => moneyOk("p", e.currentTarget) && fixSave(ctx);
        $("x-pay").onclick = e => moneyOk("p", e.currentTarget) && payDone(ctx);
      },
      true,
    );
  }
  async function fixSave({ f, it, a, debt }) {
    const mv = moneyRead("p");
    const sn = snapOf([f.ym]);
    const n = {
      ...it,
      amount: mv.amount,
      ...(debt ? { principal: mv.principal, interest: mv.interest, other: mv.other, otherRent: mv.otherRent, otherUse: mv.otherUse, toRevo: mv.toRevo || 0, balanceBefore: mv.balanceBefore ?? it.balanceBefore ?? null, bbSet: !!mv.bbSet } : {}),
      ...lateOf(mv),
      manual: true,
      fixed: true,
    };
    delete n._m;
    const ym = putItem(n);
    const linkYms = syncLinked(n);
    const bc = debt && bbSync(n, a);
    const rg = bc ? regenFuture([it.accountId]) : [];
    closeSheet();
    render();
    linkYms.forEach(y => saveMonth(y));
    toast(`✓ ${esc(it.name)} を ${yen(mv.amount)} で確定しました`, sn);
    await Promise.all([saveMonth(ym), bc ? saveAcc(it.accountId) : null, rg.length ? saveMonths(rg.filter(x => x !== ym)) : null]);
  }
  /* 確定を「仮」に戻す（金額はそのまま） */
  async function unfix(id) {
    const f = findItem(id);
    if (!f) return;
    const sn = snapOf([f.ym]);
    const n = { ...f.it, fixed: false };
    delete n._m;
    const ym = putItem(n);
    closeSheet();
    render();
    toast(`${esc(n.name)} を仮に戻しました`, sn);
    await saveMonth(ym);
  }
  /* 「項目の設定」だけを保存する：金額・日付・支払方法・メモは上の欄のまま。支払い先を変えたときだけ、新しい支払い先の返済条件で金額を計算し直す */
  async function saveItemSettings({ f, it }) {
    const accountId = $("u-acc").value || null;
    const a = accountId && S.accounts[accountId];
    const accChanged = accountId !== (it.accountId || null);
    const n = {
      ...it,
      name: $("u-name").value.trim() || (a ? a.name : it.name),
      accountId,
      category: a ? a.category : $("u-cat").value,
    };
    delete n._m;
    if (n.kind !== "late") {
      delete n.lateFee;
      delete n.lateFeeManual;
    }
    if (accChanged && isDebt(a)) {
      const int = interestFor(a.balance || 0, a.rate, it.date);
      const sv = stepVal(a, ymOf(it.date), a.balance || 0);
      const pr = Math.max(0, Math.min(a.balance || 0, a.repayType === "principal" ? sv : sv - int)); // 残高より多く返さない
      n.principal = pr;
      n.interest = int;
      n.other = a.extra || 0;
      n.amount = pr + int + (a.extra || 0);
      n.balanceBefore = a.balance;
      n.manual = true;
    } else if (accChanged) {
      n.principal = null;
      n.interest = null;
      n.other = null;
      if (a && a.payment) n.amount = a.payment;
    }
    const sn = snapOf([f.ym], [it.accountId, accountId]);
    const ym = putItem(n);
    closeSheet();
    render();
    toast(
      accChanged && isDebt(a)
        ? `${esc(n.name)} の支払い先を変更し、金額を「${esc(a.name)}」の返済条件で計算し直しました`
        : `${esc(n.name)} の設定を保存しました`,
      sn,
    );
    await saveMonth(ym);
  }
  /* 支払うシート：いちばん下の大きいボタンは「支払済にする」だけ。予定の変更・延滞・項目の設定・削除は「その他の操作」にまとめる */
  /* 支払うシート：上の切り替えで「支払う／予定を直す／延滞にする」。金額は支払う・予定を直すで共通 */
  function payHTML({ it, a, debt }) {
    const t = today();
    const tab = (k, l) => `<button type="button" data-ptab="${k}" aria-selected="${k === "pay"}">${l}</button>`;
    return `<div class="ad-top"><div><h3>${esc(it.name)}${fxTag(it)}${it.kind === "late" ? ' <span class="chip late">延滞分</span>' : ""}</h3><div class="note fxnote">${md(it.date)}（${wd(it.date)}）予定${it.method ? "・" + esc(it.method) : ""}${it.status === "planned" && it.fixed ? `<button type="button" class="u-btn txt sm" data-unfix="${it.id}">仮に戻す</button>` : ""}</div></div><button class="u-btn icon sm soft xbtn" data-close="1" aria-label="閉じる">×</button></div>
  <div class="u-seg ptabs" role="tablist">${tab("pay", "支払う")}${tab("plan", "予定を直す")}${tab("late", "延滞にする")}${it.kind === "late" ? "" : tab("skip", "スキップ")}</div>
  <div data-pp="pay plan"><div class="form af">${moneyFlat("p", moneyInit(it, a), "支払額")}</div>${debt ? `<div class="after" id="p-after"></div>` : ""}</div>
  <div data-pp="pay"><div class="form af">
    <div class="field"><label for="p-date">払った日</label><input type="date" id="p-date" value="${t}" max="${t}"></div>
    <div class="field"><label for="p-me">支払方法</label><select id="p-me">${mopt(it.method)}</select></div>
    <div class="field af2"><label for="p-memo">メモ</label><input id="p-memo" value="${esc(it.memo)}"></div>
  </div>${bankHTML(it, a)}</div>
  <div data-pp="plan" hidden><div class="form af">
    <div class="field"><label for="p-plan">予定日</label><input type="date" id="p-plan" value="${esc(it.date)}"></div>
    <div class="field"><label for="u-acc">支払い先</label><select id="u-acc">${opt([["", "（支払い先なし）"], ...accList().map(x => [x.id, x.name])], it.accountId || "")}</select></div>
    <div class="field"><label for="u-name">表示名</label><input id="u-name" value="${esc(it.name)}"></div>
    <div class="field" id="u-catf" ${it.accountId ? "hidden" : ""}><label for="u-cat">区分</label><select id="u-cat">${opt(CAT_SEL.map(c => [c, CAT[c].l]), it.category || "post")}</select></div>
  </div></div>
  <div data-pp="skip" hidden><div class="form af"><div class="field af2"><label for="k-memo">メモ</label><input id="k-memo" value="${esc(it.memo)}"></div></div></div>
  <div class="actions"><div><button type="button" class="u-btn danger" id="u-del" data-pp="pay plan">削除</button></div><div>${it.fixed ? "" : `<button type="button" class="u-btn" id="p-fix" data-pp="pay">確定</button>`}<button type="button" class="u-btn pri" id="p-ok" data-pp="pay">支払済にする</button><button type="button" class="u-btn pri" id="p-save" data-pp="plan" hidden>予定を保存</button><button type="button" class="u-btn pri" id="p-defer" data-pp="late" hidden>延滞にして翌月へ</button><button type="button" class="u-btn pri" id="p-skip" data-pp="skip" hidden>スキップする</button></div></div>`;
  }
  /* 延滞分の振込先（支払い先の設定で登録）。項目ごとにコピーできる */
  function bankHTML(it, a) {
    if (it.kind !== "late" || !a) return "";
    const rows = [
      ["金融機関", a.bankName],
      ["支店", a.bankBranch],
      ["口座番号", a.bankNo, a.bankType],
      ["名義", a.bankHolder],
    ].filter(r => r[1]);
    if (!rows.length)
      return `<div class="bank empty"><span>振込先が未登録です</span><button class="u-btn sm" data-editacc="${esc(it.accountId)}">振込先を登録</button></div>`;
    return `<div class="bank"><div class="bank-h"><b>振込先</b><button class="u-btn sm editbtn" data-editacc="${esc(it.accountId)}" aria-label="振込先を編集">編集</button></div>${rows
      .map(
        ([l, v, pre]) =>
          `<div class="bank-r"><span class="bl">${l}</span><span class="bv">${pre ? `<small>${esc(pre)}</small> ` : ""}<b>${esc(v)}</b></span><button class="u-btn txt sm" data-copy="${esc(v)}">コピー</button></div>`,
      )
      .join("")}${a.bankMemo ? `<div class="note">${esc(a.bankMemo)}</div>` : ""}</div>`;
  }
  /* 支払前・支払後の残高と、完済までの回数の見込み */
  function payAfter({ it, a, debt }) {
    if (!debt) return;
    const pr = Number($("p-pr").value) || 0;
    const before = $("p-bb") && $("p-bb").value !== "" ? Number($("p-bb").value) || 0 : a.balance || 0;
    const after = Math.max(0, before - pr);
    const left = monthsLeftAfter({ id: it.accountId, ...a }, pr, it.id);
    const bal = "";
    $("p-after").innerHTML =
      after <= 0
        ? `${bal}<span class="big2">🎉 この支払で完済です！</span>`
        : `${bal}<span>完済まで <b class="ok">あと${left.months}ヶ月</b>${left.end ? `（${ymLabel(ymOf(left.end))}）` : ""}</span>`;
  }
  /* 支払うシートの「項目」（表示名・区分）。延滞分かどうかは「延滞にする」でだけ決まる。支払い先はそのまま（変えたときは saveItemSettings） */
  function itemSet(it) {
    if (!$("u-name")) return {};
    const a = it.accountId && S.accounts[it.accountId];
    return { name: $("u-name").value.trim() || it.name, category: a ? a.category : $("u-cat").value };
  }
  /* 「変更を保存」：未払のまま、日付・金額・支払方法・メモを変える */
  async function paySave({ f, it, a, debt }) {
    const mv = moneyRead("p");
    const date = $("p-plan").value || it.date;
    const sn = snapOf([f.ym, ymOf(date)]);
    const n = {
      ...it,
      date,
      amount: mv.amount,
      ...(debt ? { principal: mv.principal, interest: mv.interest, other: mv.other, otherRent: mv.otherRent, otherUse: mv.otherUse, toRevo: mv.toRevo || 0, balanceBefore: mv.balanceBefore ?? it.balanceBefore ?? null, bbSet: !!mv.bbSet } : {}),
      ...lateOf(mv),
      method: $("p-me").value,
      memo: $("p-memo").value,
      ...itemSet(it),
      manual: true,
    };
    delete n._m;
    if (ymOf(date) !== ymOf(it.date)) {
      delete n.bm;
      dropItem(it.id);
    }
    const ym = putItem(n);
    const linkYms = syncLinked(n);
    const bc = debt && bbSync(n, a);
    const rg = bc ? regenFuture([it.accountId]) : [];
    closeSheet();
    render();
    linkYms.forEach(y => saveMonth(y));
    toast(`${esc(it.name)} を ${yen(mv.amount)}${date !== it.date ? `・${md(date)}` : ""} に変更しました`, sn);
    await Promise.all([saveMonth(ym), ym !== f.ym ? saveMonth(f.ym) : null, bc ? saveAcc(it.accountId) : null, rg.length ? saveMonths(rg.filter(x => x !== ym && x !== f.ym)) : null]);
  }
  /* 「支払済にする」：返済中の支払い先なら元金の分だけ残高を減らし、今後の予定を作り直す */
  async function payDone({ f, it, a, debt }) {
    const mv = moneyRead("p");
    const pr = debt ? mv.principal : it.principal;
    const sn = snapOf([f.ym, it.kind === "late" && it.origin && findItem(it.origin)?.ym], [it.accountId]);
    const pdIn = $("p-date")?.value || today();
    const nit = {
      ...it,
      status: "paid",
      fixed: true,
      paidDate: pdIn > today() ? today() : pdIn,
      paidAmount: mv.amount,
      balanceBefore: debt ? (mv.balanceBefore ?? it.balanceBefore ?? a.balance) : (it.balanceBefore ?? null),
      bbSet: debt ? !!mv.bbSet : it.bbSet,
      principal: pr,
      interest: debt ? mv.interest : it.interest,
      other: debt ? mv.other : it.other,
      otherRent: debt ? mv.otherRent : it.otherRent,
      otherUse: debt ? mv.otherUse : it.otherUse,
      toRevo: debt ? mv.toRevo || 0 : it.toRevo || 0,
      ...lateOf(mv),
      method: $("p-me") ? $("p-me").value : it.method,
      memo: $("p-memo") ? $("p-memo").value : it.memo,
      ...itemSet(it),
    };
    delete nit._m;
    if (debt) nit.applied = true; // 残高は支払の履歴から自動（rechain）
    if (!debt && isFlat(a)) flatPaid(nit, a);
    const ym = putItem(nit);
    const linkYms = syncLinked(nit); // 延滞分の内訳を元の請求にも入れる
    const ch = chainSave([it.accountId], [ym]);
    closeSheet();
    render();
    linkYms.forEach(y => y !== ym && saveMonth(y));
    const na = S.accounts[it.accountId];
    if (debt && na) {
      const inf = na.balance > 0 ? payoffInfo({ id: it.accountId, ...na }) : null;
      toast(
        na.balance <= 0
          ? `🎉 <b>${esc(na.name)}</b> 完済おめでとうございます！`
          : `✓ ${esc(na.name)} 支払済。残り <b>${yen(na.balance)}</b>、完済まであと <b>${inf?.months ?? "—"}ヶ月</b>`,
        sn,
      );
    } else toast(`✓ ${esc(it.name)} を支払済にしました`, sn);
    await Promise.all([saveMonth(ym), ch]);
  }
  async function unpay(id) {
    const f = findItem(id);
    if (!f) return;
    const it = f.it;
    const sn = snapOf([f.ym], [it.accountId]);
    const nit = { ...it, status: "planned" };
    delete nit.paidDate;
    delete nit.paidAmount;
    delete nit._m;
    let acc = false;
    const a = it.accountId && S.accounts[it.accountId];
    if (it.applied && a && it.principal) {
      S.accounts[it.accountId] = { ...a, balance: (a.balance || 0) + it.principal };
      nit.applied = false;
      acc = true;
    }
    const ym = putItem(nit);
    const rg = acc ? regenFuture([it.accountId]) : [];
    render();
    toast(`${esc(it.name)} を未払に戻しました`, sn);
    await Promise.all([
      chainSave([it.accountId], [ym]),
      saveMonth(ym),
      acc ? saveAcc(it.accountId) : null,
      rg.length ? saveMonths(rg.filter(x => x !== ym)) : null,
    ]);
  }

  /* 延滞分の名前：「支払い先(延滞する前の期日)」。かっこは半角 */
  const lateName = (name, due) => `${name.replace(/\s*[（(][^）)]*[）)]\s*$/, "")}(${md(due)})`;
  /* ---------- 延滞にして翌月へ ---------- */
  function openDefer(id) {
    const f = findItem(id);
    if (!f) return;
    const it = f.it;
    const nextP = addMonths(periodOf(it.date), 1);
    let def = payday(nextP);
    const accD = it.accountId && S.accounts[it.accountId];
    if (accD) {
      const due0 = dueOf(it) || it.date;
      const nym = addMonths(ymOf(due0), 1);
      const [ny, nm] = nym.split("-").map(Number);
      def = bizDay(`${nym}-${pad(Math.min(accD.payDay || DEFAULT_ACC_DAY, daysIn(ny, nm)))}`);
    }
    const label = lateName((it.accountId && S.accounts[it.accountId]?.name) || it.name, dueOf(it) || it.date);
    openSheet(
      `<h3>延滞にして翌月に返済する</h3>
  <div class="note">「${esc(it.name)}」を今回は払わず、翌月の支払に「延滞分」として追加します。</div>
  <div class="form">
    <div class="field"><label for="d-date">翌月の返済日</label><input type="date" id="d-date" value="${def}"></div>
    <div class="field"><label for="d-amt">延滞する金額</label><input type="number" id="d-amt" inputmode="numeric" value="${it.amount != null ? it.amount - (it.lateFee || 0) : ""}"></div>
    <div class="feenote full" id="d-fee"></div>
    <div class="field full"><label for="d-name">表示名</label><input id="d-name" value="${esc(label)}"></div>
    <div class="field full"><label for="d-memo">メモ（カード会社との約束など）</label><input id="d-memo" placeholder="例：10/6電話 10/26支払で約束"></div>
  </div>
  <div class="warnbox">延滞は信用情報に記録されることがあります。払えないとわかった時点でカード会社に連絡し、支払日を約束しておくと安心です。</div>
  <div class="actions"><div></div><div><button class="u-btn txt" data-close="1">キャンセル</button><button class="u-btn pri" id="d-ok">延滞にして翌月へ</button></div></div>`,
      () => {
        const acc = it.accountId && S.accounts[it.accountId];
        const due = dueOf(it) || it.date;
        const feeAt = () => lateFeeFor(numOrNull($("d-amt").value) || 0, acc?.lateRate, due, $("d-date").value);
        const showFee = () =>
          ($("d-fee").innerHTML = acc?.lateRate
            ? `延滞利息の見込み <b>${yen(feeAt())}</b>（${md(due)}の期日から${daysBetween(due, $("d-date").value || due)}日・年${acc.lateRate}%）。翌月の支払額に足しておきます`
            : "支払い先の設定で「遅延損害金（年率）」を入れると、延滞利息を自動で足します");
        $("d-amt").addEventListener("input", showFee);
        $("d-date").addEventListener("change", showFee);
        showFee();
        $("d-ok").onclick = async () => {
          const date = $("d-date").value;
          if (!date) {
            $("d-date").focus();
            return;
          }
          const sn = snapOf([f.ym, ymOf(date)]);
          const lateId = uid();
          const late = {
            id: lateId,
            name: $("d-name").value.trim() || label,
            accountId: it.accountId,
            category: it.category,
            kind: "late",
            ...(() => {
              const amt = numOrNull($("d-amt").value) || 0,
                same = amt === (it.amount || 0) - (it.lateFee || 0),
                fee = feeAt(),
                a = S.accounts[it.accountId];
              const x = isDebt(a)
                ? splitOf(
                    {
                      ...it,
                      status: "planned",
                      amount: amt,
                      lateFee: null,
                      principal: same ? it.principal : null,
                      interest: same ? it.interest : null,
                      other: same ? it.other : null,
                    },
                    a,
                  )
                : { principal: null, interest: null, other: null };
              return {
                amount: amt + fee,
                lateFee: fee || null,
                lateFeeManual: false,
                dueDate: due,
                principal: x.principal,
                interest: x.interest,
                other: x.other,
              };
            })(),
            balanceBefore: null,
            date,
            method: "振込",
            status: "planned",
            memo: $("d-memo").value,
            applied: false,
            origin: it.id,
            source: "app",
          };
          const o = { ...it, status: "deferred", deferredTo: lateId };
          delete o._m;
          const y1 = putItem(o),
            y2 = putItem(late);
          closeSheet();
          render();
          toast(`${esc(it.name)} を延滞にして、${md(date)} の支払に追加しました`, sn);
          await Promise.all([saveMonth(y1), y2 !== y1 ? saveMonth(y2) : null]);
        };
      },
    );
  }
  async function undefer(id) {
    const f = findItem(id);
    if (!f) return;
    const it = f.it;
    const lt = it.deferredTo && findItem(it.deferredTo);
    /* 延滞分をもう払ったときは取り消さない（払った記録が消えるため） */
    if (lt && lt.it.status === "paid") return toast("延滞分は支払済のため、取り消せません");
    const sn = snapOf([f.ym, lt && lt.ym]);
    const o = { ...it, status: "planned" };
    delete o.deferredTo;
    delete o._m;
    let y2 = null;
    if (it.deferredTo) y2 = dropItem(it.deferredTo);
    const y1 = putItem(o);
    render();
    toast(`${esc(it.name)} の延滞を取り消しました`, sn);
    await Promise.all([saveMonth(y1), y2 && y2 !== y1 ? saveMonth(y2) : null]);
  }

  /* ---------- スキップ：今月は払わない（延滞にしない）。残高はそのまま、その月の利息は次に払う月に足す ---------- */
  async function skipItem(id, memo) {
    const f = findItem(id);
    if (!f || f.it.status !== "planned") return;
    const it = f.it;
    const sn = snapOf(Object.keys(S.months)); // 今後の予定も作り直すので、全部の月を控える
    const o = { ...it, status: "skipped", skippedAt: today(), memo: memo ?? it.memo };
    delete o._m;
    const ym = putItem(o);
    const rg = it.accountId ? regenFuture([it.accountId]) : [];
    closeSheet();
    render();
    toast(`${esc(it.name)} をスキップしました`, sn);
    await saveMonths([...new Set([ym, ...rg])]);
  }
  async function unskip(id) {
    const f = findItem(id);
    if (!f) return;
    const it = f.it;
    const sn = snapOf(Object.keys(S.months));
    const o = { ...it, status: "planned" };
    delete o.skippedAt;
    delete o._m;
    const ym = putItem(o);
    const rg = it.accountId ? regenFuture([it.accountId]) : [];
    closeSheet();
    render();
    toast(`${esc(it.name)} のスキップを取り消しました`, sn);
    await saveMonths([...new Set([ym, ...rg])]);
  }

  /* ---------- 削除 ---------- */
  async function deleteItem(id) {
    const f = findItem(id);
    if (!f) return;
    const it = f.it;
    const sn = snapOf([f.ym, it.deferredTo && findItem(it.deferredTo)?.ym], [it.accountId]);
    const ym = dropItem(it.id);
    let acc = false;
    if (it.status === "paid" && it.applied && it.principal) {
      const oa = S.accounts[it.accountId];
      if (oa) {
        S.accounts[it.accountId] = { ...oa, balance: (oa.balance || 0) + it.principal };
        acc = true;
      }
    }
    let ly = null;
    if (it.deferredTo) ly = dropItem(it.deferredTo);
    const rg = acc ? regenFuture([it.accountId]) : [];
    closeSheet();
    render();
    toast(`${esc(it.name)} を削除しました`, sn);
    await Promise.all([
      chainSave([it.accountId], [ym, ly]),
      saveMonth(ym),
      ly && ly !== ym ? saveMonth(ly) : null,
      acc ? saveAcc(it.accountId) : null,
      rg.length ? saveMonths(rg.filter(x => x !== ym && x !== ly)) : null,
    ]);
  }

  /* ---------- 支払の追加・編集 ---------- */
  function editItem(id) {
    const f = id ? findItem(id) : null;
    const [ps] = periodRange(S.period);
    const it = f
      ? f.it
      : {
          id: uid(),
          name: "",
          accountId: null,
          kind: "normal",
          amount: null,
          principal: null,
          interest: null,
          date: ps,
          method: S.cfg.methods[0],
          status: "planned",
          memo: "",
          applied: false,
          source: "app",
        };
    const ctx = { f, it, accChangedTo: null, moneyDirty: false };
    openSheet(editItemHTML(ctx), () => {
      const mountMoney = m => {
        $("e-money").innerHTML = moneyFlat("e", { otherKind: otherKind(S.accounts[$("e-acc")?.value] || S.accounts[it.accountId]), ...m }, "");
        moneyWire("e", {
          acc: () => S.accounts[$("e-acc").value],
          date: () => $("e-date").value,
          bal: () =>
            ctx.accChangedTo
              ? S.accounts[$("e-acc").value]?.balance
              : (it.balanceBefore ??
                (S.accounts[$("e-acc").value]?.balance || 0) + (it.applied ? it.principal || 0 : 0)),
          dateEl: $("e-date"),
          keepInt: it.status === "paid",
          due: () => dueOf(it), lateBase: () => lateBaseOf(it),
          feeManual: !!it.lateFeeManual || ((it.imported || it.status === "paid") && it.lateFee != null),
        });
      };
      mountMoney(moneyInit(it, S.accounts[it.accountId]));
      $("e-money").addEventListener("input", () => (ctx.moneyDirty = true));
      $("e-date").addEventListener("change", () => (ctx.moneyDirty = true));
      /* 支払い先を変えたら、その支払い先の名前・支払方法・金額の入れ方に切り替える */
      $("e-acc").addEventListener("change", e => {
        const a = S.accounts[e.target.value];
        ctx.accChangedTo = e.target.value;
        $("e-catf").hidden = !!a;
        if (a) {
          if (!$("e-name").value) $("e-name").value = a.name;
          if (a.method) $("e-me").value = a.method;
        }
        const cur = moneyRead("e");
        const lt = it.kind === "late" ? { late: true, lateFee: null } : {};
        cur.amount -= cur.lateFee || 0;
        let m;
        if (isDebt(a)) {
          const int = interestFor(a.balance || 0, a.rate, $("e-date").value || today());
          const sv = stepVal(a, ymOf($("e-date").value || today()), a.balance || 0);
          const pr = Math.max(0, Math.min(a.balance || 0, a.repayType === "principal" ? sv : sv - int)); // 残高より多く返さない
          m = {
            debt: true,
            balanceBefore: a.balance || 0,
            total: cur.amount && !$("e-tot") ? cur.amount : pr + int + (a.extra || 0),
            other: a.extra || 0,
            interest: int,
            principal: pr,
            ...lt,
          };
        } else m = { debt: false, amount: cur.amount || a?.payment || null, ...lt };
        mountMoney(m);
        /* 支払い先を変えたら、金額を計算し直したことを黙らずに伝える */
        const an = $("e-accnote");
        if (an) {
          an.hidden = false;
          an.textContent = isDebt(a)
            ? `支払い先を変更しました。金額は「${a.name}」の返済条件で計算し直しています（保存すると反映されます）`
            : "支払い先を変更しました。金額はそのままです（保存すると反映されます）";
        }
      });
      if (f) $("e-del").onclick = e => armed(e.target, "もう一度押すと削除") && deleteItem(it.id);
      $("e-save").onclick = e => moneyOk("e", e.currentTarget) && saveItem(ctx);
    }, true);
  }
  function editItemHTML({ f, it }) {
    const accs = [["", "（支払い先なし）"], ...accList().map(a => [a.id, a.name])];
    const stBar =
      f && it.status === "paid"
        ? `<div class="stbar paid"><span>✓ 支払済 ${it.paidDate ? md(it.paidDate) : ""}・${yen(it.paidAmount ?? it.amount)}</span><button class="u-btn sm" data-unpay="${it.id}">未払に戻す</button></div>`
        : f && it.status === "skipped"
          ? `<div class="stbar skipped"><span>− スキップ${it.skippedAt ? ` ${md(it.skippedAt)}` : ""}</span><button class="u-btn sm" data-unskip="${it.id}">スキップを取り消す</button></div>`
          : f && it.status === "deferred"
          ? `<div class="stbar deferred"><span>${(() => {
              const l = it.deferredTo && findItem(it.deferredTo);
              if (!l) return "→ 延滞にして翌月へ回しました";
              const x = l.it;
              return `→ ${md(x.date)} に延滞分として${x.status === "paid" ? "支払済" : "支払予定"}：${yen(x.amount)}${x.lateFee ? `（延滞利息 ${yen(x.lateFee)}）` : ""}`;
            })()}</span>${findItem(it.deferredTo)?.it.status === "paid" ? "" : `<button class="u-btn sm" data-undefer="${it.id}">延滞を取り消す</button>`}</div>`
          : "";
    const sec = (t, body, cls = "") => `<section class="afs${cls ? " " + cls : ""}"><h4>${t}</h4><div class="form af">${body}</div></section>`;
    return `<div class="ad-top"><h3>${f ? "支払を編集" : "支払を追加"}</h3><button class="u-btn icon sm soft xbtn" data-close="1" aria-label="閉じる">×</button></div>${stBar}
  ${sec(
    "支払",
    `<div class="field"><label for="e-date">支払日</label><input type="date" id="e-date" value="${esc(it.date)}"></div>
    <div class="field"><label for="e-me">支払方法</label><select id="e-me">${mopt(it.method)}</select></div>
    <div class="field"><label for="e-acc">支払い先</label><select id="e-acc">${opt(accs, it.accountId || "")}</select></div>
    <div class="field"><label for="e-name">表示名</label><input id="e-name" value="${esc(it.name)}"></div>
    <div class="field" id="e-catf" ${it.accountId ? "hidden" : ""}><label for="e-cat">区分</label><select id="e-cat">${opt(CAT_SEL.map(c => [c, CAT[c].l]), it.category || "post")}</select></div>
    <div class="full recalc-note" id="e-accnote" hidden></div>`,
  )}
  <section class="afs"><h4>金額</h4><div class="form af" id="e-money"></div></section>
  ${sec(
    "メモ",
    `<div class="field af2"><input id="e-memo" value="${esc(it.memo)}" aria-label="メモ"></div>`,
    "nl",
  )}
  <div class="actions"><div>${f ? '<button class="u-btn danger" id="e-del">この支払を削除</button>' : ""}</div><div><button class="u-btn txt" data-close="1">キャンセル</button><button class="u-btn pri" id="e-save">保存</button></div></div>`;
  }
  /* 保存：支払済の元金が変わったら、残高に反映済みの分を戻してから引き直す */
  /* 延滞の組（元の請求 ⇔ 翌月の延滞分）を連動させる。元の請求＝延滞分 − 延滞利息。返す値は保存し直す月 */
  function syncLinked(n) {
    const yms = [];
    const BD = ["principal", "interest", "other", "otherRent", "otherUse"];
    if (n.status === "deferred" && n.deferredTo) {
      const l = findItem(n.deferredTo);
      if (l && !l.it.applied) {
        const m = { ...l.it };
        BD.forEach(k => (n[k] !== undefined ? (m[k] = n[k]) : null));
        m.amount = (n.amount || 0) + (m.lateFee || 0);
        delete m._m;
        yms.push(putItem(m));
      }
    } else if (n.kind === "late" && n.origin) {
      const o = findItem(n.origin);
      if (o && o.it.status === "deferred") {
        const m = { ...o.it };
        BD.forEach(k => (n[k] !== undefined ? (m[k] = n[k]) : null));
        m.amount = Math.max(0, (n.amount || 0) - (n.lateFee || 0));
        delete m._m;
        yms.push(putItem(m));
      }
    }
    return yms;
  }
  async function saveItem(ctx) {
    const { f, it } = ctx;
    const date = $("e-date").value;
    if (!date) {
      $("e-date").focus();
      return;
    }
    const accountId = $("e-acc").value || null;
    const a = accountId && S.accounts[accountId];
    if (ctx.accChangedTo) ctx.moneyDirty = true;
    const money = () => {
      if (f && !ctx.moneyDirty) return {};
      const mv = moneyRead("e");
      return isDebt(a)
        ? { amount: mv.amount, principal: mv.principal, interest: mv.interest, other: mv.other, otherRent: mv.otherRent, otherUse: mv.otherUse, toRevo: mv.toRevo || 0, balanceBefore: mv.balanceBefore ?? it.balanceBefore ?? null, bbSet: !!mv.bbSet, ...lateOf(mv) }
        : { amount: mv.amount, principal: null, interest: null, other: null, ...lateOf(mv) };
    };
    const n = {
      ...it,
      name: $("e-name").value.trim() || (a ? a.name : "支払"),
      accountId,
      category: a ? a.category : $("e-cat").value,
      date,
      ...money(),
      method: $("e-me").value,
      memo: $("e-memo").value,
      kind: it.kind === "late" ? "late" : "normal",
      manual: it.status === "planned" ? true : it.manual,
    };
    delete n._m;
    if (n.kind !== "late") {
      delete n.lateFee;
      delete n.lateFeeManual;
    }
    if (f && ymOf(date) !== ymOf(it.date)) delete n.bm;
    if (n.status === "paid" && ctx.moneyDirty) n.paidAmount = n.amount;
    const old = f?.ym;
    const sn = snapOf([old, ymOf(date)], [it.accountId, accountId]);
    if (old && old !== ymOf(date)) dropItem(it.id);
    if (n.status === "paid" && isDebt(a)) n.applied = true; // 残高は支払の履歴から自動（rechain）
    if (n.status === "paid" && isFlat(a)) flatPaid(n, a);
    const ym = putItem(n);
    const linkYms = syncLinked(n);
    const bc = n.status === "planned" && ctx.moneyDirty && isDebt(a) && bbSync(n, a);
    const rg = bc ? regenFuture([accountId]) : [];
    S.period = periodOf(date);
    closeSheet();
    FIN.renderAll();
    toast(`${esc(n.name)} を${f ? "保存" : "追加"}しました`, sn);
    const ch = chainSave([it.accountId, accountId], [ym, old]);
    await Promise.all([...linkYms.map(saveMonth), 
      saveMonth(ym),
      old && old !== ym ? saveMonth(old) : null,
      bc ? saveAcc(accountId) : null,
      rg.length ? saveMonths(rg.filter(x => x !== ym && x !== old)) : null,
      ch,
    ]);
  }

  /* ---------- 支払い先の追加・編集 ---------- */
  function editAccount(id) {
    const a = id
      ? S.accounts[id]
      : {
          name: "",
          category: "card",
          limit: null,
          balance: null,
          extra: null,
          rate: 18,
          repayType: "principal",
          principalPay: null,
          payment: null,
          payDay: DEFAULT_ACC_DAY,
          method: S.cfg.methods[0],
          priority: null,
          memo: "",
          active: true,
        };
    openSheet(editAccountHTML(id, a), () => {
      if (id)
        $("a-del").onclick = async e => {
          if (!armed(e.target, "もう一度押すと削除（支払履歴は残ります）")) return;
          const sn = snapOf([], [id]);
          delete S.accounts[id];
          closeSheet();
          render();
          toast(`${esc(a.name)} を削除しました`, sn);
          await guard(() => S.db.collection("accounts").doc(id).delete());
        };
      /* 返済のみのカードは締め日の欄をしまう */
      const catTgl = () => document.querySelectorAll("#sheetHost .acl").forEach(e => (e.hidden = $("a-cat").value === "cardx"));
      $("a-cat").addEventListener("change", catTgl);
      catTgl();
      /* 返済のしかたで使わない金額欄は出さない */
      const typeTgl = () => {
        const t = $("a-type").value,
          pr = t === "principal" || t === "slide";
        $("a-ppf").hidden = !pr;
        $("a-ssf").hidden = $("a-sdf").hidden = t !== "slide";
        $("a-payf").hidden = pr;
        $("a-ratef").hidden = t === "none";
      };
      /* メモは打った分だけ高くなる */
      const memo = $("a-memo"),
        grow = () => ((memo.style.height = ""), memo.scrollHeight > memo.clientHeight && (memo.style.height = memo.scrollHeight + 2 + "px"));
      memo.addEventListener("input", grow);
      grow();
      $("a-type").addEventListener("change", typeTgl);
      typeTgl();
      $("a-save").onclick = () => saveAccount(id, a);
    }, true);
  }
  /* 返済方式（公式の呼び方）。残高スライドは元金定額に刻み（slideStep・slideDown）を持たせたもの */
  const REPAY = [
    ["principal", "元金定額"],
    ["slide", "残高スライド"],
    ["level", "元利定額"],
    ["none", "定額（利息なし）"],
  ];
  const repayOf = a => (a.repayType === "principal" && a.slideStep > 0 && a.slideDown > 0 ? "slide" : a.repayType || "principal");
  const DAY_OPTS = [...Array.from({ length: 30 }, (_, k) => [String(k + 1), k + 1 + "日"]), ["31", "末日"]];
  function editAccountHTML(id, a) {
    const fld = (k, lab, inner, cls = "") => `<div class="field${cls ? " " + cls : ""}"${k ? ` id="${k}f"` : ""}><label${k ? ` for="${k}"` : ""}>${lab}</label>${inner}</div>`;
    const num = (k, v, ph = "", step = "") => `<input type="number" id="${k}" inputmode="${step ? "decimal" : "numeric"}"${step ? ` step="${step}"` : ""}${ph ? ` placeholder="${ph}"` : ""} value="${v ?? ""}">`;
    const sec = (t, body, cls = "") => `<section class="afs${cls ? " " + cls : ""}"><h4>${t}</h4><div class="form af">${body}</div></section>`;
    const lk = FIN.kb.linksOf ? FIN.kb.linksOf(id) : [];
    return `<h3>${id ? esc(a.name) + " の設定" : "支払い先を追加"}</h3>
  ${sec(
    "基本",
    `${fld("a-name", "名前", `<input id="a-name" value="${esc(a.name)}">`)}
    ${fld("a-cat", "区分", `<select id="a-cat">${opt(CAT_SEL.map(c => [c, CAT[c].l]), a.category === "other" ? "post" : a.category)}</select>`)}
    ${fld("a-me", "支払い方法", `<select id="a-me">${mopt(a.method)}</select>`)}
    ${fld("a-bal", "いまの残高", id && hasChain(id) ? num("a-bal", a.balance).replace("<input ", '<input readonly tabindex="-1" data-nocalc="1" ') : num("a-bal", a.balance))}
`,
  )}
  ${sec(
    "締め・支払日",
    `${fld("a-close", "締め日", `<select id="a-close">${opt([["0", "なし"], ...DAY_OPTS], String(a.close || 0))}</select>`, "acl")}
    ${fld("a-off", "支払う月", `<select id="a-off">${opt([["1", "翌月"], ["2", "翌々月"]], String(a.payOff || 1))}</select>`, "acl")}
    ${fld("a-day", "支払日", `<select id="a-day">${opt(DAY_OPTS, String(Math.min(31, a.payDay || DEFAULT_ACC_DAY)))}</select>`)}
    ${lk.length ? fld("", "家計簿でつないだ支払い方法", `<div class="aflk">${lk.map(l => `<span>${esc(l.split(" › ").pop())}</span>`).join("")}</div>`, "full acl") : ""}`,
  )}
  ${sec(
    "返済",
    `${fld("a-type", "返済方式", `<select id="a-type">${opt(REPAY, repayOf(a))}</select>`)}
    ${fld("a-rate", "年利（%）", num("a-rate", a.rate, "", "0.1"))}
    ${fld("a-lrate", "遅延損害金（%）", num("a-lrate", a.lateRate, "14.6", "0.1"))}
    ${fld("a-lim", "極度額", num("a-lim", a.limit, "なし"))}
    ${fld("a-pp", "毎月の元金", num("a-pp", a.principalPay))}
    ${fld("a-ss", "残高が減るごと", num("a-ss", a.slideStep, "50000"))}
    ${fld("a-sd", "元金の減る額", num("a-sd", a.slideDown, "1000"))}
    ${fld("a-pay", "毎月の支払額", num("a-pay", a.payment))}
    ${fld("a-extra", "一緒に引かれる額", num("a-extra", a.extra, "家賃など"))}`,
  )}
  ${sec(
    "延滞時の振込先",
    `${fld("a-bk", "金融機関", `<input id="a-bk" value="${esc(a.bankName || "")}">`)}
    ${fld("a-br", "支店", `<input id="a-br" value="${esc(a.bankBranch || "")}">`)}
    ${fld("a-bn", "口座番号", `<div class="afbn"><select id="a-bt" aria-label="種別">${opt([["普通", "普通"], ["当座", "当座"]], a.bankType || "普通")}</select><input id="a-bn" inputmode="numeric" value="${esc(a.bankNo || "")}"></div>`, "af2")}`,
  )}
  ${sec(
    "メモ",
    `<div class="field af3"><textarea id="a-memo" rows="1" aria-label="メモ">${esc(a.memo)}</textarea></div>
    <label class="cb"><input type="checkbox" id="a-act" ${a.active !== false ? "checked" : ""}>有効</label>`,
    "nl",
  )}
  <div class="actions"><div>${id ? '<button class="u-btn danger" id="a-del">削除</button>' : ""}</div><div><button class="u-btn txt" data-close="1">キャンセル</button><button class="u-btn pri" id="a-save">保存</button></div></div>`;
  }
  /* 保存すると、その支払い先の今後の支払予定を作り直す */
  async function saveAccount(id, a) {
    const name = $("a-name").value.trim();
    if (!name) {
      $("a-name").focus();
      return;
    }
    const d = {
      ...a,
      name,
      category: $("a-cat").value,
      balance: numOrNull($("a-bal").value),
      extra: numOrNull($("a-extra").value),
      rate: numOrNull($("a-rate").value),
      repayType: $("a-type").value === "slide" ? "principal" : $("a-type").value,
      principalPay: numOrNull($("a-pp").value),
      slideStep: $("a-type").value === "slide" ? numOrNull($("a-ss").value) : null,
      slideDown: $("a-type").value === "slide" ? numOrNull($("a-sd").value) : null,
      payment: numOrNull($("a-pay").value),
      payDay: numOrNull($("a-day").value),
      close: $("a-cat").value === "cardx" ? 0 : Number($("a-close").value) || 0, // 返済のみのカードは締めない
      payOff: Number($("a-off").value) === 2 ? 2 : 1,
      method: $("a-me").value,
      limit: numOrNull($("a-lim").value),
      memo: $("a-memo").value,
      lateRate: numOrNull($("a-lrate").value),
      bankName: $("a-bk").value.trim(),
      bankBranch: $("a-br").value.trim(),
      bankType: $("a-bt").value,
      bankNo: $("a-bn").value.trim(),
      active: $("a-act").checked,
    };
    delete d.startBalance;
    delete d.cap; // 前の版の「締め1回の上限」
    /* 元金・刻みを変えたときだけ、いまの残高を「毎月返す元金」の基準にする */
    const slSame = a.slideBal > 0 && d.principalPay === a.principalPay && d.slideStep === a.slideStep && d.slideDown === a.slideDown;
    d.slideBal = d.slideStep > 0 && d.slideDown > 0 ? (slSame ? a.slideBal : d.balance || 0) : null;
    const aid = id || "a" + Date.now().toString(36);
    if (!id) d.order = accList().length;
    S.accounts[aid] = d;
    const ch = regenFuture([aid]);
    closeSheet();
    render();
    await Promise.all([saveAcc(aid), saveMonths(ch)]);
    if (ch.length) toast(`${esc(name)}の今後の支払予定を作り直しました`);
    syncUse();
  }


  /* ---------- 手取り・折りたたみ ---------- */
  function openIncome(p) {
    const cur = S.cfg.incomeBy?.[p];
    openSheet(
      `<h3>${periodLabel(p)}の手取り</h3>
  <div class="note">給料日に実際に入った手取りを入れてください。空欄にすると標準の手取り（${yen(S.cfg.income)}）を使います。</div>
  <div class="form"><div class="field full"><label for="i-amt">手取り</label><input type="number" id="i-amt" inputmode="numeric" value="${cur ?? ""}" placeholder="${S.cfg.income}"></div></div>
  <div class="actions"><div></div><div><button class="u-btn txt" data-close="1">キャンセル</button><button class="u-btn pri" id="i-ok">保存</button></div></div>`,
      () => {
        $("i-ok").onclick = () => {
          const v = numOrNull($("i-amt").value);
          const by = { ...(S.cfg.incomeBy || {}) };
          if (v == null) delete by[p];
          else by[p] = v;
          S.cfg = { ...S.cfg, incomeBy: by };
          closeSheet();
          render();
          saveCfg();
        };
      },
    );
  }
  function toggleFold(k) {
    S.fold[k] = !S.fold[k];
    saveFold();
    applyFold();
  }

  /* ---------- 設定：分析用の書き出し（支払い先・支払い・設定・家計簿の明細を1つのJSONに） ---------- */
  async function exportAll() {
    const kb = typeof items !== "undefined" ? items : [];
    const data = {
      exportedAt: new Date().toISOString(),
      period: FIN.currentPeriod ? FIN.currentPeriod() : null,
      config: S.cfg,
      accounts: S.accounts,
      months: S.months,
      kakeibo: kb,
    };
    const name = "okane-export-" + today().replace(/-/g, "") + ".json";
    const file = new File([JSON.stringify(data, null, 1)], name, { type: "application/json" });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
        return;
      }
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast("書き出しました");
  }

  /* ---------- 設定：支払予定の作り直し・作成、収入と給料日、支払方法 ---------- */
  function regenAll() {
    const before = JSON.parse(JSON.stringify(S.months));
    const ch = regenFuture(null);
    const sn = { m: Object.fromEntries(ch.map(ym => [ym, before[ym] || null])), a: {} };
    render();
    saveMonths(ch).then(ok => ok && toast("今後の支払予定を作り直しました", sn));
  }
  async function genMonth(ym) {
    const have = new Set(
      allItems()
        .filter(i => i.kind !== "late" && bmOf(i) === ym)
        .map(i => i.accountId),
    );
    const [y, m] = ym.split("-").map(Number);
    const last = daysIn(y, m);
    const add = accList()
      .filter(
        a =>
          a.active !== false &&
          a.payDay &&
          !have.has(a.id) &&
          (a.payment || a.principalPay) &&
          (isFlat(a) ? a.balance > 0 : a.repayType === "none" || a.balance > 0 || a.extra > 0),
      )
      .map(a => {
        const date = bizDay(`${ym}-${pad(Math.min(a.payDay, last))}`);
        const debt = hasBal(a) && a.balance > 0;
        if (isDebt(a) && !debt)
          return {
            id: uid(),
            name: a.name,
            accountId: a.id,
            category: a.category,
            kind: "normal",
            amount: a.extra,
            principal: 0,
            interest: 0,
            other: a.extra,
            balanceBefore: 0,
            date,
            method: a.method || "",
            status: "planned",
            memo: "",
            applied: false,
            source: "app",
          };
        // 返済予定表にその月の行があれば、その月の残高・利息・元金を使う（返済額をふやす計画・それまでの返済も入る）
        const row = debt ? schedule(a).rows.find(r => !r.fixed && r.bm === ym) : null;
        const bal = row ? row.before : a.balance;
        const sv = stepVal(a, ym, bal);
        let int = row ? row.interest : debt ? interestFor(bal, isDebt(a) ? a.rate : 0, date) : null;
        let pr = row
          ? row.principal
          : a.repayType === "principal" || isFlat(a)
            ? Math.min(sv, bal)
            : a.repayType === "level"
              ? Math.max(0, Math.min(bal, sv - int))
              : null;
        if (!row && a.repayType === "level") int = Math.min(int, sv); // 返済額が利息より少ないときも、マイナスにしない
        return {
          id: uid(),
          name: a.name,
          accountId: a.id,
          category: a.category,
          kind: "normal",
          amount: debt ? pr + int + (a.extra || 0) : a.payment,
          principal: pr,
          interest: int,
          other: debt ? a.extra || 0 : null,
          balanceBefore: debt ? bal : null,
          date,
          method: a.method || "",
          status: "planned",
          memo: "",
          applied: false,
          source: "app",
        };
      });
    if (!add.length) {
      status(`${ymLabel(ym)}に作成できる支払はありませんでした。`);
      return;
    }
    const ch = new Set();
    add.forEach(x => {
      x.bm = ym;
      ch.add(putItem(x));
    });
    render();
    await saveMonths([...ch]);
    status(`${ymLabel(ym)}の支払予定を${add.length}件作成しました。`);
    $("mGenMonth").value = addMonths(ym, 1);
  }
  function saveIncomeCfg() {
    S.cfg = {
      ...S.cfg,
      income: numOrNull($("mIncome").value) || 0,
      payday: Math.min(28, Math.max(1, numOrNull($("mPayday").value) || DEFAULT_PAYDAY)),
    };
    S.period = periodOf(today());
    FIN.renderAll();
    saveCfg().then(ok => ok && toast("保存しました"));
  }
  /* 引落支払い先の並び替え：⠿を押さえたまま上下に動かす（しくみは共通の u-core.js） */
  SORT_DONE.paym = (box, rows) => {
    const ms = S.cfg.methods;
    const m = rows.map(x => ms[+x.dataset.mi]).filter(x => x != null);
    if (m.length === ms.length && m.some((x, k) => x !== ms[k])) {
      S.cfg = { ...S.cfg, methods: m };
      saveCfg();
    }
    renderMaster();
  };
  function removeMethod(i) {
    S.cfg.methods = S.cfg.methods.filter((_, k) => k !== i);
    render();
    renderMaster();
    saveCfg();
  }
  function addMethod() {
    const v = $("mMethodIn").value.trim();
    if (!v || S.cfg.methods.includes(v)) return;
    S.cfg.methods = [...S.cfg.methods, v];
    $("mMethodIn").value = "";
    render();
    saveCfg();
  }

  /* ===================== イベント ===================== */
  /* ---------- クリック ---------- */
  document.addEventListener("click", e => {
    if (!e.target.closest(".pay, #st-pay")) return; // 家計簿の部品は kb.js が受け持つ
    if ((!S.db || !S.loaded.m || !S.loaded.a) && e.target.closest(ACT_SEL)) {
      e.stopPropagation();
      toast(S.dbFail ? "データに接続できないため、いまは変更できません" : "接続中です。少し待ってからもう一度押してください");
      return;
    }
    const h = e.target.closest(".fold-h");
    if (h && !e.target.closest("button,input,a")) toggleFold(h.dataset.fold);
    if (e.target.id === "scrim") closeSheet(); // シートの外側
    const sf = e.target.closest("[data-sheetfold]");
    if (sf) {
      const box = document.getElementById(sf.dataset.sheetfold);
      if (box) {
        box.hidden = !box.hidden;
        sf.setAttribute("aria-expanded", String(!box.hidden));
      }
      return;
    }
    /* 日付・年の見出しの折りたたみ（中のボタンを押したときは除く） */
    const gf = e.target.closest(".goal[data-gfold]");
    if (gf && !e.target.closest("button:not([data-gfold]),a,input")) {
      S.fold.goal = !S.fold.goal;
      try {
        localStorage.setItem(KFOLD, JSON.stringify(S.fold));
      } catch (_) {}
      render();
      return;
    }
    const fh = e.target.closest("[data-f2]");
    if (fh && !e.target.closest("button:not([data-f2]),a,input")) {
      togF(fh.dataset.f2);
      render();
      if (S.ad && $("adBody")) renderAcc();
      return;
    }
    const t = e.target.closest("button,[data-editacc],[data-acc],.row[data-edit],.trow[data-edit]");
    if (!t) return;
    const d = t.dataset;
    /* ヘッダー・通知・シート */
    if (d.close) closeSheet();
    else if (d.goto) {
      FIN.kb.setTab(d.goto);
      window.scrollTo(0, 0);
    } else if (d.pym !== undefined) {
      const v = d.pym === "0" ? periodOf(today()) : addMonths(S.period, Number(d.pym));
      ui.manualP = true;
      S.period = v < FIN.MIN_PERIOD ? FIN.MIN_PERIOD : v;
      render();
      FIN.kb.render && FIN.kb.render(true);
    } else if (d.f2) {
      togF(d.f2);
      render();
      if (S.ad && $("adBody")) renderAcc();
    } else if (d.gfold) {
      S.fold.goal = !S.fold.goal;
      try {
        localStorage.setItem(KFOLD, JSON.stringify(S.fold));
      } catch (_) {}
      render();
    } else if (d.adplan) {
      closeSheet();
      FIN.kb.setTab("plan");
    } else if (d.tab) {
      /* 支払い管理の中の切り替え（今月の支払い／借入・返済） */
      FIN.kb.setTab(d.tab);
      window.scrollTo(0, 0);
    } else if (d.inc) openIncome(d.inc);
    /* 支払い */
    else if (d.f) {
      S.filter = d.f;
      render();
    } else if (t.id === "cAdd" || d.add) editItem(null);
    else if (d.pay) openPay(d.pay);
    else if (d.fix) openFix(d.fix);
    else if (d.unfix) unfix(d.unfix);
    else if (d.unpay) {
      closeSheet();
      unpay(d.unpay);
    } else if (d.undefer) {
      closeSheet();
      undefer(d.undefer);
    } else if (d.unskip) {
      unskip(d.unskip);
    } else if (d.edit) {
      /* 支払い先の画面の履歴から開いたときは、閉じたら支払い先の画面に戻る */
      S.backAcc = t.closest(".adc-list") && S.ad ? S.ad.id : null;
      const f = findItem(d.edit);
      if (f && f.it.status === "planned") openPay(d.edit);
      else editItem(d.edit);
    } else if (d.edetail) editItem(d.edetail);
    /* 残高と計画・支払い先の画面 */ else if (d.editacc) editAccount(d.editacc);
    else if (d.acc) openSchedule(d.acc);
    else if (t.id === "mAdd" || t.id === "mAccAdd") editAccount(null);
    /* 設定 */ else if (t.id === "mRegen") regenAll();
    else if (t.id === "mExport") exportAll();
    else if (t.id === "mGen") {
      const m = $("mGenMonth").value;
      if (m) genMonth(m);
    } else if (t.id === "mSaveCfg") saveIncomeCfg();
    else if (d.rmm != null) removeMethod(Number(d.rmm));
  });

  /* ---------- キー：折りたたみ・行は Enter / スペースで開く、Esc で閉じる ---------- */
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      if ($("sheetHost").innerHTML) closeSheet();
      return;
    }
    if (!e.target.closest?.(".pay")) return;
    const h = e.target.closest?.(".fold-h");
    if (h && (e.key === "Enter" || e.key === " ") && e.target === h) {
      e.preventDefault();
      toggleFold(h.dataset.fold);
    }
    if (e.key === "Enter" && e.target.dataset?.editacc) editAccount(e.target.dataset.editacc);
    if ((e.key === "Enter" || e.key === " ") && e.target.classList?.contains("row") && e.target.dataset.edit) {
      e.preventDefault();
      e.target.click();
    }
  });

  document.addEventListener("submit", e => {
    if (e.target.id === "mMethodForm") {
      e.preventDefault();
      addMethod();
    }
  });

  /* ===================== 家計簿の利用分を、仮の支払予定の「当月利用分」に入れる =====================
     締め日を決めた支払い先で、家計簿の支払い方法をその支払い先につないでいるとき（kb.js の KS.mlink）。
     請求の月（bm）の「払う月」前の締め日までの1か月分を入れる。確定した予定・支払済・延滞分は変えない。
     エポスのように家賃もいっしょに引かれる支払い先は「家賃＋利用分」 */
  const closeOn = (ym, day) => {
    const [y, m] = ym.split("-").map(Number);
    return `${ym}-${pad(Math.min(day, daysIn(y, m)))}`;
  };
  /* 請求の月 bm に払う分の、使った期間 [はじめ, 締め日] */
  function useRange(a, bm) {
    const off = a.payOff === 2 ? 2 : 1;
    const end = closeOn(addMonths(bm, -off), a.close);
    const s = pd(closeOn(addMonths(bm, -off - 1), a.close));
    s.setDate(s.getDate() + 1);
    return [ds(s), end];
  }
  let useT = 0;
  function syncUse() {
    clearTimeout(useT);
    useT = setTimeout(syncUseNow, 800);
  }
  function syncUseNow() {
    if (!S.db || !S.loaded.m || !S.loaded.a || !FIN.kb.useFor || !FIN.kb.ready()) return; // 家計簿・支払いの両方がクラウドから届いてから
    const touched = new Set();
    accList().forEach(a => {
      if (!(a.close > 0) || !FIN.kb.linksOf(a.id).length) return;
      Object.keys(S.months).forEach(ym =>
        (S.months[ym].items || []).forEach(it => {
          if (it.accountId !== a.id || it.status !== "planned" || it.fixed || it.kind === "late") return;
          const [s, e] = useRange(a, bmOf(it));
          const v = FIN.kb.useFor(a.id, s, e);
          const rentK = otherKind(a) === "家賃";
          const rent = rentK ? (it.otherRent ?? rentOf(it) ?? 0) : 0;
          const no = rent + Math.max(0, v - (it.toRevo || 0)); // リボに回した分は当月利用分から引く
          const use = no - rent;
          if ((it.other || 0) === no && (!rentK || it.otherUse === use)) return;
          it.amount = Math.max(0, (it.amount || 0) - (it.other || 0) + no);
          it.other = no;
          if (rentK) {
            it.otherRent = rent;
            it.otherUse = use;
          }
          touched.add(ym);
        }),
      );
    });
    if (!touched.size) return;
    saveMonths([...touched]);
    render();
  }

  /* ===================== 家計簿から呼ぶ関数 ===================== */
  Object.assign(FIN.pay, {
    render,
    syncUse,
    /* 家計簿の設定で、支払い方法をつなぐ先の候補・締め日のある支払い先 */
    accs: () => accList().filter(a => a.active !== false && a.category !== "cardx").map(a => ({ id: a.id, name: a.name })),
    useAccs: () =>
      accList()
        .filter(a => a.active !== false && a.category !== "cardx" && a.close > 0)
        .map(a => ({ id: a.id, name: a.name, close: a.close, off: a.payOff === 2 ? 2 : 1, pay: a.payDay || DEFAULT_ACC_DAY })),
    editAcc: id => editAccount(id),
    catCol: c => colKey(c),
    accCount: () => accList().filter(a => a.active !== false).length,
    show,
    renderSettings: renderMaster,
    enter,
    cfg: () => S.cfg,
    period: () => S.period,
    /* 上の月度の切り替え（支払い・残高と計画の画面のとき） */
    setPeriod: v => {
      ui.manualP = true;
      S.period = v;
      render();
    },
    months: () => Object.keys(S.months), // 月度の選択肢に入れる月
    /* Notionからの取り込み（pay-import.js）で使う */
    imp: { S, accList, allItems, putItem, saveMonths, saveAcc, chainSave, relink, snapOf, render, uid, CAT, toast },
    /* 計画（plan.js）で使う */
    fold: { isF, togF, FIC },
    plan: { S, accList, schedule, saveCfg, nextStart, interestFor, incomeOf, CAT, toast, putItem, saveMonth, uid, render, isDebt, bizDay },
  });

  /* ===================== 前回のデータの控え =====================
     開いた直後はクラウドにつながるまで時間がかかるので、前回の支払い先・支払・設定を端末に控えておき、まずそれで表示する。
     つながったらクラウドのデータに入れ替える。つながるまでは保存する操作はできない（押すと知らせる） */
  const KCACHE = "okane.paycache";
  let cacheT = 0;
  function saveCache() {
    clearTimeout(cacheT);
    cacheT = setTimeout(() => {
      try {
        localStorage.setItem(KCACHE, JSON.stringify({ a: S.accounts, m: S.months, c: S.cfg }));
      } catch (_) {}
    }, 800);
  }
  function loadCache() {
    try {
      const x = JSON.parse(localStorage.getItem(KCACHE) || "null");
      if (!x || !x.m) return;
      S.accounts = x.a || {};
      S.months = x.m;
      S.cfg = { ...S.cfg, ...(x.c || {}) };
      S.cached = true;
    } catch (_) {}
  }
  /* クラウドのデータがまだ1度も届いていない（控えもない）ときは「読み込み中」 */
  const waiting = () => !S.loaded.m && !S.cached;
  const WAIT = `<div class="pwait" role="status"><span class="pw-dot" aria-hidden="true"></span>読み込み中…</div>`;
  /* つながるまで押せない操作（支払う・確定・追加・編集など） */
  const ACT_SEL = "[data-pay],[data-fix],[data-unfix],[data-edit],[data-add],#mAdd,#mAccAdd,[data-editacc],[data-acc],[data-inc],[data-edetail],[data-adplan]";
  FIN.payCacheClear = () => {
    try {
      localStorage.removeItem(KCACHE);
    } catch (_) {}
  };

  /* ===================== 起動 ===================== */
  S.fold = loadFold();
  loadCache();
  paintSave();
  /* クラウドに接続して、支払い先・支払・設定を読み込む（他の端末の変更もここで届く） */
  (async () => {
    const { db } = await U.store();
    if (!db) {
      S.dbFail = true;
      paintSave();
      status("データに接続できません。電波のよい場所で開き直してください。", true);
      return;
    }
    S.db = db;
    paintSave();
    /* 端末に残っていた古いデータ（fromCache）は表示だけ。クラウドから届くまでは読み込み済みにしない
       （古いデータのまま自動の直し・保存をすると、他の端末の変更を上書きしてしまうため） */
    const same = (k, o) => {
      const j = JSON.stringify(o);
      if (S.last[k] === j) return true;
      S.last[k] = j;
      return false;
    };
    db.collection("accounts").onSnapshot(
      s => {
        const o = {};
        s.docs.forEach(d => (o[d.id] = d.data()));
        const up = !S.loaded.a && !s.fromCache;
        if (same("a", o) && !up) return;
        S.accounts = o;
        if (up) S.loaded.a = true;
        if (!S.loaded.a) return render();
        /* 前の版の区分「その他」は「後払い・チャージ」へ（1回だけ。奨学金などは設定の支払い先で「奨学金・定額」に変える） */
        Object.keys(o).forEach(id => {
          if (o[id].category === "other") {
            o[id] = { ...o[id], category: "post" };
            saveAcc(id);
          }
        });
        saveCache();
        render();
        syncUse();
        chainOnce();
      },
      () => status("支払い先データを読み込めませんでした。", true),
      { meta: true },
    );
    db.collection("months").onSnapshot(
      s => {
        const o = {};
        s.docs.forEach(d => (o[d.id] = { items: [...(d.data().items || [])] }));
        const first = !S.loaded.m && !s.fromCache;
        if (same("m", o) && !first) return;
        S.months = o;
        if (!S.loaded.m && !first) {
          S.cached = true;
          return render();
        }
        S.loaded.m = true;
        S.cached = false;
        saveCache();
        if (first && (S.view === "home" || S.view === "balance")) enter();
        paintSave();
        FIN.renderAll(); // 月度の選択肢に支払いの月も入れる
        syncUse(); // 家計簿の利用分を当月利用分に（変わったときだけ保存）
        chainOnce();
      },
      () => status("支払データを読み込めませんでした。", true),
      { meta: true },
    );
    db.doc("config/master").onSnapshot(s => {
      if (s.exists) {
        const c = s.data();
        const before = FIN.currentPeriod();
        S.cfg = { ...S.cfg, ...c, methods: Array.isArray(c.methods) ? [...c.methods] : S.cfg.methods };
        saveCache();
        FIN.paydayChanged(before);
        FIN.renderAll();
      }
    });
  })();
})();
