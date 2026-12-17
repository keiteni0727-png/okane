/* ===================== 支払い（支払管理だった部分） =====================
  家計簿の画面（kb.js）とは FIN（fin.js）を通してやりとりする。ここで決めた名前は外に出ない */
(() => {
  /* ===================== 定数 ===================== */
  /* 支払い先の区分（大分類）。l＝正式名、s＝一覧の短い名前、col＝「お金の流れ」の列・色（card / loan / other / personal） */
  const CAT = {
    card: { l: "カード（利用中）", s: "カード", col: "card" },
    cardx: { l: "カード（返済のみ）", s: "カード", col: "card" },
    post: { l: "後払い・チャージ", s: "後払い", col: "other" },
    loan: { l: "ローン", s: "ローン", col: "loan" },
    regular: { l: "奨学金・定額", s: "定額", col: "other" },
    personal: { l: "個人", s: "個人", col: "personal" },
  };
  const CAT_SEL = ["card", "cardx", "post", "loan", "regular", "personal"]; // 選ぶ候補・一覧の並び
  const colKey = c => (CAT[c] || CAT.post).col;
  /* 集計・履歴に入れるいちばん前の日（FIN.MIN_PERIOD の月度の初め。） */
  const minDate = () => periodRange(FIN.MIN_PERIOD)[0];
  const DEFAULT_PAYDAY = 25; // 給料日の既定値（設定で変えられる）
  const DEFAULT_ACC_DAY = 27; // 支払い先の支払日の既定値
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
  /* その期間の支払（保存した支払＋見込み） */
  function itemsIn(s, e) {
    return [...allItems().filter(i => i.date >= s && i.date <= e).map(liveOf), ...virtItems(s, e)].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }
  function findItem(id) {
    for (const [ym, doc] of Object.entries(S.months)) {
      const i = (doc.items || []).findIndex(x => x.id === id);
      if (i >= 0) return { ym, i, it: liveOf(doc.items[i]) };
    }
    /* 見込み（v-支払い先-月）：まだ保存していない */
    const m = /^v-(.+)-(\d{4}-\d{2})$/.exec(id || "");
    if (m) {
      const [y, mo] = m[2].split("-").map(Number);
      const it = virtItems(`${m[2]}-01`, `${addMonths(m[2], 1)}-${pad(daysIn(y, mo === 12 ? 1 : mo + 1))}`).find(x => x.id === id);
      if (it) return { ym: ymOf(it.date), i: -1, it };
    }
    return null;
  }
  /* 支払の区分：支払い先の今の区分（支払い先を変えたら支払いも合わせる）。支払い先がなければ支払の区分（知らない区分は後払い・チャージ） */
  const catOf = it => {
    const c = S.accounts[it.accountId]?.category || it.category;
    return CAT[c] ? c : "post";
  };
  /* 家賃（一緒に引かれる額）を分ける支払い先：支払い先に「一緒に引かれる額」があるか、前に家賃を分けた支払がある
     （保存した otherRent か、取り込んだ履歴のメモ「家賃：113,330」）。その支払の「その他」を「家賃＋当月利用分」に分ける */
  const memoRent = m => {
    const mm = String(m || "").match(/家賃[：:]\s*([\d,]+)/);
    return mm ? Number(mm[1].replace(/,/g, "")) : null;
  };
  const rentIn = x => x.otherRent ?? memoRent(x.memo);
  const hasRent = a => !!a && (a.extra > 0 || allItems().some(x => x.accountId === a.id && rentIn(x) != null));
  /* 家賃の額：その支払の額 → 支払い先の「一緒に引かれる額」→ その支払い先でいちばん近い日の支払の額 */
  function rentOf(i) {
    if (rentIn(i) != null) return rentIn(i);
    const a = S.accounts[i.accountId];
    if (a && a.extra > 0) return a.extra;
    const prev = allItems()
      .filter(x => x.accountId === i.accountId && x.id !== i.id && rentIn(x) != null)
      .sort((p, q) => Math.abs(pd(p.date) - pd(i.date)) - Math.abs(pd(q.date) - pd(i.date)))[0];
    return prev ? rentIn(prev) : 0;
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

  /* ---------- 利息と返済予定表 ---------- */
  /* 利息（手数料）：払う日の前の月の締めの期間（締め日がなければ前の月の1日〜末日）の毎日の残高 × 年利 ÷ 365。
     前の支払（prev {date, principal}）がその期間の中なら、その日までは払う前の残高（bal ＋ その元金）で数える
     例：SMBC 11/26 払い＝10/1〜10/31。10/26 に1万円払うまでは 114万円、そのあと 113万円 → 14,502円 */
  /* 利息の数え方（支払い先の intMode）：cycle 前の月の締めの期間（締め日なしは前の月の1日〜末日）の毎日の残高で日割り／
     days 前に払った日の翌日から払う日までの日数で日割り（消費者金融のローンなど）。初めの値はローンが days、ほかは cycle */
  /* month 前の月の1日〜末日の毎日の残高で日割り（翌月1日に残高へ足す。みんなの銀行）。前の支払の日からは払った後の残高、
     その前の日までは払う前の残高（足してあった利息も含む）。借りた日からは借りた分を足す。残高が同じ日ごとに切り捨てて足す
     借入（a.draws）があるときは days・month とも借りた日で区切る */
  const intModeOf = a => (a && a.intMode) || (a && a.category === "loan" ? "days" : "cycle");
  /* 支払日の請求の月：末日払いなどが土日で翌月の初めにずれた日は、前の月の請求として数える */
  const billYm = (d, a) => {
    const ym = ymOf(d),
      pm = addMonths(ym, -1);
    return a && a.payDay && Number(d.slice(8)) <= 3 && bizDay(closeOn(pm, a.payDay)) === d ? pm : ym;
  };
  /* 延滞中の利息：stop＝期日までで止め、遅れた日は延滞利息（遅延損害金）だけにする。both＝ふつうの利息も払う日まで数える */
  const lateIntOf = a => (a && a.lateInt) || "both";
  const segInt = (b, n, rate) => Math.floor((b * n * (rate || 0)) / 100 / 365);
  /* due：延滞した支払の元の期日（あれば、利息はその期日の請求として数える。date は払う日） */
  function interestFor(bal, rate, date, a, prev, due) {
    const mode = intModeOf(a);
    if (mode === "days") {
      if (due && date > due && lateIntOf(a) === "stop") date = due; // 遅れた日はふつうの利息を数えない
      const from = prev ? prev.date : ds(new Date(pd(date).getFullYear(), pd(date).getMonth() - 1, pd(date).getDate()));
      const dr = drawsOf(a)
        .filter(x => x.date > from && x.date <= date)
        .sort((x, y) => (x.date < y.date ? -1 : 1));
      let b = bal - dr.reduce((t, x) => t + (x.amount || 0), 0),
        cur = from,
        sum = 0;
      dr.forEach(x => {
        sum += segInt(b, daysBetween(cur, x.date), rate);
        b += x.amount || 0;
        cur = x.date;
      });
      return sum + segInt(b, daysBetween(cur, date), rate);
    }
    if (mode === "month") {
      const d = pd(date);
      const s = ds(new Date(d.getFullYear(), d.getMonth() - 1, 1)),
        n = daysBetween(s, ds(new Date(d.getFullYear(), d.getMonth(), 0))) + 1;
      const dr = drawsOf(a).filter(x => x.date <= date);
      let sum = 0,
        segB = null,
        segN = 0;
      for (let k = 0; k < n; k++) {
        const t = ds(new Date(d.getFullYear(), d.getMonth() - 1, 1 + k));
        const b = bal - dr.filter(x => x.date > t).reduce((v, x) => v + (x.amount || 0), 0) + (prev && t < prev.date ? (prev.principal || 0) + (prev.interest || 0) : 0);
        if (b !== segB && segN) {
          sum += segInt(segB, segN, rate);
          segN = 0;
        }
        segB = b;
        segN++;
      }
      return sum + (segN ? segInt(segB, segN, rate) : 0);
    }
    if (mode === "m12" || mode === "stmt") return Math.floor(((bal || 0) * (rate || 0)) / 100 / 12) + (a.intAdj || 0); // 月割（stmt は明細の額を入れる支払い先の見込み）。intAdj は明細の手数料との決まった差
    if (mode === "due") {
      /* 前の期日（約定日）から今回の期日までの日割（土日でずれた日では数えない）。
         期日より遅れて払うときは、払う予定だった元金（毎月の支払額 − 手数料）× 遅れた日数の分を足す（エポスの明細と一致） */
      const ym = billYm(due || date, a),
        tDue = closeOn(ym, a.payDay || DEFAULT_ACC_DAY),
        pDue = closeOn(addMonths(ym, -1), a.payDay || DEFAULT_ACC_DAY);
      const base = Math.floor((bal * daysBetween(pDue, tDue) * (rate || 0)) / 100 / 365);
      const late = due && date > due && a.payment && lateIntOf(a) !== "stop" ? daysBetween(due, date) : 0;
      return base + (late ? Math.floor((Math.max(0, a.payment - base) * late * (rate || 0)) / 100 / 365) : 0);
    }
    let s, e;
    if (a && a.close > 0) {
      const c = cycleOf(a, closeOn(addMonths(billYm(due || date, a), -1), a.close));
      [s, e] = [c.start, c.end];
    } else {
      const d = pd(billYm(due || date, a) + "-01");
      [s, e] = [ds(new Date(d.getFullYear(), d.getMonth() - 1, 1)), ds(new Date(d.getFullYear(), d.getMonth(), 0))];
    }
    const days = daysBetween(s, e) + 1;
    /* 前の支払がこの期間より後（延滞分を翌月にまとめて払ったときなど）は、期間の全部の日が払う前の残高 */
    const hi = prev && prev.principal > 0 && prev.date >= s ? Math.min(days, daysBetween(s, prev.date) + 1) : 0;
    return Math.floor(((bal * days + (hi ? prev.principal * hi : 0)) * (rate || 0)) / 100 / 365);
  }
  /* その支払の前の支払（同じ支払い先・日付が前・スキップ以外）。利息の計算に使う。前の月の期間で数えるときは元金のあるものだけ */
  /* 支払済は実際に払った日（paidDate）で数える。同じ日に払った延滞分（kind late）も前の支払にする */
  const payDayOfIt = i => (i.status === "paid" && i.paidDate) || i.date;
  function prevPayOf(accId, date, exceptId) {
    const days = intModeOf(S.accounts[accId]) === "days";
    const p = allItems()
      .filter(i => i.accountId === accId && i.id !== exceptId && i.status !== "skipped" && (days ? (i.amount || i.paidAmount) > 0 : i.principal > 0))
      .map(i => ({ i, d: payDayOfIt(i) }))
      .filter(x => x.d < date || (x.d === date && x.i.kind === "late"))
      .reduce((m, x) => (!m || x.d > m.d ? x : m), null);
    return p ? { date: p.d, principal: p.i.principal || 0, interest: p.i.interest || 0 } : null;
  }
  /* 延滞の元の期日（延滞利息は、この日から払う日までの日数で計算する） */
  const dueOf = it => (!it ? null : it.kind === "late" ? it.dueDate || null : it.date);
  const daysBetween = (a, b) => Math.max(0, Math.round((pd(b) - pd(a)) / 864e5));
  /* 延滞利息（遅延損害金）のもと：principal＝延滞した元金（初めの値）／balance＝残高（借入残高）／total＝支払総額 − 延滞利息 */
  const LATE_BASE = [
    ["principal", "延滞した元金"],
    ["balance", "借入残高"],
    ["total", "支払総額"],
  ];
  const lateBaseOf = a => (a && a.lateBase) || "principal";
  function lateFeeFor(base, rate, due, payDate) {
    if (!base || !rate || !due || !payDate) return 0;
    return Math.floor((((base * rate) / 100) * daysBetween(due, payDate)) / 365);
  }
  const lateOf = mv => ("lateFee" in mv ? { lateFee: mv.lateFee } : {});
  /* 金額の仮・確定：予定（planned）は毎月すべて「仮」から始まり、明細どおりの金額を確かめたら「確定」（fixed） */
  const isKari = i => i.status === "planned" && !i.fixed;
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
    /* 保存してある未払（確定・延滞・繰上げ返済など）は期日に返済として入れる。保存してある支払がない月だけ、
       いまの月度から先を残高・年利・支払い先の設定の条件で計算する（見込み。保存はしない） */
    const from = periodRange(periodOf(today()))[0];
    const mine = allItems().filter(i => i.accountId === a.id && i.id !== opt.skip);
    const ev = mine.filter(i => i.status === "planned");
    /* 支払を保存してある月（支払済・スキップ・延滞の元の月も）は、その支払がその月の返済。繰上げ返済は月の返済に数えない */
    const evBM = new Set(mine.filter(i => !isPrepay(i)).map(bmOf));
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
    /* 前に払った日から数えるときは、次に払う日までの日数にスキップした月も入っているので足さない */
    const noCarry = intModeOf(a) === "days";
    let carry = noCarry ? 0 : skips.filter(i => i.date < from).reduce((t, i) => t + interestFor(bal, rate, i.date, a), 0);
    /* 前の支払（利息の計算で使う）：返済予定表の前の行か、保存してある支払の新しいほう */
    let last = null;
    const lastAt = d => {
      const p = prevPayOf(a.id, d, opt.skip);
      return p && (!last || p.date > last.date) ? p : last;
    };
    const skipBM = new Set(skips.filter(i => i.date >= from).map(bmOf));
    /* 保存してある未払：リボに回した額を足す */
    const applyEv = i => {
      const def = bal + (i.toRevo || 0);
      bal = def;
      if (bal <= 0) return;
      const interest = i.interest ?? interestFor(Math.max(0, bal - (i.toRevo || 0)), rate, i.date, a, lastAt(i.date), i.kind === "late" ? i.dueDate : null);
      let pr = i.principal;
      if (pr == null) {
        if (i.kind === "late") return;
        pr = (i.amount || 0) - (a.extra || 0) - interest;
      }
      pr = Math.max(0, Math.min(bal, pr));
      rows.push({
        id: i.id,
        date: i.date,
        before: bal,
        def,
        interest,
        principal: pr,
        payment: pr + interest,
        lateFee: i.lateFee || 0,
        after: bal - pr,
        fixed: true,
        late: i.kind === "late",
      });
      bal -= pr;
      last = { date: i.date, principal: pr, interest };
    };
    for (let n = 0; n < SCHEDULE_MAX && bal > 0; n++) {
      const d = slot(ym);
      while (e < ev.length && ev[e].date <= d) applyEv(ev[e++]);
      if (bal <= 0) break;
      if (evBM.has(ym)) {
        if (skipBM.has(ym) && !noCarry) carry += interestFor(bal, rate, d, a, lastAt(d));
        ym = addMonths(ym, 1);
        continue;
      }
      const interest = interestFor(bal, rate, d, a, lastAt(d)) + carry;
      carry = 0;
      const sv = stepVal(a, ym, bal);
      let pr = a.repayType === "principal" ? sv : sv - interest;
      /* 計画（plan.js）・「もしも」の上乗せ：その月だけ・その月から毎月、元金に上乗せする（払う日も渡す。計画は月度で数える） */
      if (opt.extra) pr += opt.extra(ym, d) || 0;
      if (pr <= 0) {
        stalled = true;
        break;
      }
      pr = Math.min(pr, bal);
      rows.push({ date: d, bm: ym, before: bal, interest, principal: pr, payment: pr + interest, after: bal - pr });
      bal -= pr;
      last = { date: d, principal: pr, interest };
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
  /* 見込み：支払を保存していない月の予定を、その場で作る（保存しない）。
     返済中の支払い先は返済予定表から。家賃など一緒に引かれる額（完済後も続く）と、定額の支払い先（毎月の支払額）は毎月その額。
     確定・支払う・編集などで保存したときに、その1件だけ本当の支払になる（putItem で virt を外して新しい id にする） */
  function virtItems(s, e) {
    const out = [];
    const from = periodRange(periodOf(today()))[0];
    for (const a of accList().filter(x => x.active !== false)) {
      const debt = hasBal(a);
      const mk = (bm, date, x) => {
        const it = { id: `v-${a.id}-${bm}`, virt: true, name: a.name, accountId: a.id, category: a.category, kind: "normal", date, bm, method: a.method || "", status: "planned", memo: "", ...x };
        if (debt) useFill(a, it);
        out.push(it);
      };
      const done = new Set();
      if (debt)
        (S.sched[a.id] || schedule(a)).rows
          .filter(r => !r.fixed && r.date >= s && r.date <= e)
          .forEach(r => {
            done.add(r.bm);
            mk(r.bm, r.date, { amount: r.payment + (a.extra || 0), principal: r.principal, interest: r.interest, other: a.extra || 0, balanceBefore: r.before });
          });
      const ch = !debt && chargesOf(a).length > 0; // チャージを記録している支払い先は、その月に払うチャージの合計
      const per = debt ? a.extra || 0 : isDebt(a) ? 0 : a.payment || 0;
      if (!(per > 0) && !ch) continue;
      const have = new Set(allItems().filter(i => i.accountId === a.id && !isPrepay(i)).map(bmOf));
      for (let ym = addMonths(ymOf(s), -1); ym <= ymOf(e); ym = addMonths(ym, 1)) {
        const [y, m] = ym.split("-").map(Number);
        const d = bizDay(`${ym}-${pad(Math.min(a.payDay || DEFAULT_ACC_DAY, daysIn(y, m)))}`);
        if (d < s || d > e || d < from || done.has(ym) || have.has(ym)) continue;
        const amt = ch ? chargeSum(a, ym) : per;
        if (!(amt > 0)) continue;
        mk(ym, d, debt ? { amount: amt, principal: 0, interest: 0, other: amt, balanceBefore: 0 } : { amount: amt, principal: null, interest: null, other: null, balanceBefore: null });
      }
    }
    return out;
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
      if (i.status === "skipped") return;
      n++;
      t += amtOf(i); // 払った支払は実際に払った額で数える（予定額と違っても、未払がずれないように）
      if (i.status === "paid") {
        paid += (i.paidAmount ?? i.amount) || 0;
        np++;
      }
      if (i.kind === "late") late += i.amount || 0;
    });
    /* この月度が期日で、延滞して別の月度に払う（払った）支払 */
    const defs = allItems().filter(i => i.kind === "late" && i.dueDate >= s && i.dueDate <= e && !(i.date >= s && i.date <= e));
    def = defs.reduce((t, i) => t + amtOf(i), 0);
    return { p, s, e, its, defs, t, paid, unpaid: t - paid, late, def, n, np };
  }
  function outlookData() {
    const acc = debtAccs().filter(a => a.balance > 0 && a.category !== "personal"); // 個人からの借入は総残高に入れない
    const start = ymOf(nextStart());
    const rows = acc.map(a => {
      const r = S.sched[a.id]?.rows || [];
      return {
        a,
        r,
        end: r.length && r[r.length - 1].after === 0 ? ymOf(r[r.length - 1].date) : null,
        months: monthsOf(r),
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
    const y1 = balAt(addMonths(start, 11));
    const marks = [];
    for (const k of [12, 24, 36, 60]) {
      const ym = addMonths(start, k - 1);
      if (!last || ym <= last.end) marks.push({ k, ym, bal: balAt(ym) });
    }
    const next = rows.filter(x => x.end).sort((x, y) => (x.end < y.end ? -1 : 1));
    return { rows, now, last, y1, marks, next, start };
  }
  /* ---------- 返済の進み具合（やる気が続くように：返した額・残り日数・減らせた利息） ---------- */
  const isPrepay = i => !!i.prepay; // 計画から足した繰上げ返済（印 prepay。月の返済とは別）
  /* 支払い先ごと：管理を始めてから返した元金（残高に反映済みの支払済）と、そのときの残高 */
  /* 取り込んだ履歴（imported）も含める。支払前残高（balanceBefore）が前回の「残高−元金」より増えていたら、
     追加借入・リボの増加として「増えた額」に数える。返した割合＝返した元金 ÷（はじめの残高＋増えた額） */
  function progressOf(a) {
    const its = allItems()
      .filter(i => i.accountId === a.id && i.status === "paid")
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
    // 支払額（支払済なら実際に払った額）の内訳 元金・利息・それ以外。延滞手数料は除く
    // 内訳が入っていればそのまま（合わないときは編集の画面で差を出す。ここでは合わせない）
    const amt = Math.max(0, ((it.status === "paid" ? (it.paidAmount ?? it.amount) : it.amount) || 0) - (it.lateFee || 0));
    let p = it.principal,
      i = it.interest,
      o = it.other;
    if (p != null && i != null) {
      if (o == null) o = Math.max(0, amt - p - i);
    } else {
      // 内訳が入っていない支払（取り込んだ履歴など）：支払い先の毎月のリボ支払額までをリボ、残りをそれ以外として扱う
      const bal = bbOf(it) ?? a.balance ?? 0;
      const ym = bmOf(it);
      i = interestFor(bal, a.rate, it.date, a, prevPayOf(a.id, it.date, it.id), it.kind === "late" ? it.dueDate : null);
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
    if (it.virt) {
      it = { ...it, id: uid() }; // 見込みを保存するときは本当の支払にする
      delete it.virt;
    }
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
    if (!f || f.i < 0) return null; // 見込みは保存していない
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
    [el].forEach(e => {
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
    renderHero();
    if (FIN.kb.settingsOpen && FIN.kb.settingsOpen("pay")) renderMaster();
  }
  /* データが届くまで：数字の欄に「読み込み中」を出す（¥0 や「すべて済み」と見まちがえないように） */
  function renderWait() {
    const ids = { home: ["pyHero", "cList"], balance: ["bGroups"], plan: ["plGoal"] }[S.view] || [];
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
  function toast(html, undo, act) {
    U.toast(html, { html: true, undo: undo ? () => restoreSnap(undo) : null, act });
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
  /* ---------- 支払い：帯の数字・月度 ---------- */
  /* 帯の数字：支払い＝のこり・支払総額・支払済、支払い先＝残高の合計・今月の支払い（計画は出さない） */
  function renderHero() {
    const el = $("pyHero");
    if (!el) return;
    if (S.view === "home") {
      const st = periodStats(S.period);
      el.innerHTML = `<div class="bh-l"><small>のこり（${md(st.s)}〜${md(st.e)}）</small><b class="bh-big num">${yen(st.unpaid)}</b></div><div class="bh-kv"><span><small>支払総額</small><b class="num">${yen(st.t)}</b></span><span><small>支払済</small><b class="num">${yen(st.paid)}</b></span></div>`;
    } else if (S.view === "balance") {
      const total = accList().filter(a => a.active !== false && a.category !== "personal").reduce((t, a) => t + (a.balance || 0), 0);
      el.innerHTML = `<div class="bh-l"><small>残高の合計</small><b class="bh-big num">${yen(total)}</b></div><div class="bh-kv"><span><small>今月の支払い</small><b class="num">${yen(periodStats(periodOf(today())).t)}</b></span></div><button type="button" class="u-btn sm bh-add" id="mAdd">＋ 支払い先</button>`;
    } else el.innerHTML = "";
  }
  /* 月度の切り替え（上の帯の右）。名前を押すといまの月度へ。FIN.MIN_PERIOD（9/25からの月度）より前へは戻れない */
  function renderPyMon() {
    const el = $("pyMon");
    if (!el) return;
    const p = S.period;
    const first = p <= FIN.MIN_PERIOD;
    el.innerHTML = `<button type="button" class="km-b" data-pym="-1" aria-label="前の月度"${first ? " disabled" : ""}>‹</button><button type="button" class="km-c" data-pym="0" aria-label="いまの月度へ">${periodLabel(p).replace(/^\d+年/, "")}の支払い</button><button type="button" class="km-b" data-pym="1" aria-label="次の月度">›</button>`;
  }
  function renderHome() {
    renderPyMon();
    renderCycle();
  }
  /* ---------- 支払い：一覧 ----------
     日付ごとに薄い帯（日付・曜日・今日／あと◯日／◯日すぎ）を出し、その下に支払を並べる。
     スマホ：期日超過／これから／支払済・スキップ（たたむ）の中を日付ごとに。PC：日付順に1件1行、今日の所に線 */
  const DONE_KEY = "pay:done-open"; // 済んだ支払いのまとまり（開いているときだけ入る。最初はたたむ）
  const isDone = i => i.status === "paid" || i.status === "skipped";
  const FILTER_FN = { unpaid: i => i.status === "planned", paid: i => i.status === "paid" };
  const WIDE = matchMedia("(min-width:900px)");
  WIDE.addEventListener("change", () => S.view === "home" && render());
  /* 日付の帯：その日の支払（x の並び）の上に出す。押すとその日をたたむ（たたんだ日は件数を出す。端末に保存） */
  const dayKey = d => "pday:" + d;
  function dayBand(d, xs, t) {
    const n = daysBetween(d < t ? d : t, d < t ? t : d);
    const over = d < t && xs.some(x => !x.def && x.i.status === "planned");
    const rel = d === t ? "今日" : d > t ? `あと${n}日` : over ? `${n}日すぎ` : "";
    const f = isF(dayKey(d));
    return `<div class="pl-day fh${d === t ? " today" : over ? " over" : ""}" data-f2="${dayKey(d)}" role="button" tabindex="0" aria-expanded="${!f}">${FIC(f)}<b class="num">${md(d)}</b><small>${wd(d)}</small>${f ? `<small class="pl-n">${xs.length}件</small>` : ""}${rel ? `<span class="pl-rel">${rel}</span>` : ""}</div>`;
  }
  /* 日付ごとにまとめて帯と行を出す */
  const byDay = (xs, t) => {
    let h = "";
    for (let k = 0; k < xs.length; ) {
      const d = xs[k].d;
      const g = [];
      while (k < xs.length && xs[k].d === d) g.push(xs[k++]);
      h += dayBand(d, g, t) + (isF(dayKey(d)) ? "" : `<div class="pl-rows">${g.map(x => rowHTML(x.i, x.def)).join("")}</div>`);
    }
    return h;
  };
  function renderCycle() {
    const st = periodStats(S.period);
    const t = today();
    const f = FILTER_FN[S.filter];
    const its = st.its.filter(f || Boolean).map(i => ({ i, d: i.date }));
    /* ほかの月度の期日超過と、この先に払う延滞も、いまの月度の一覧に出す（見落とさないように） */
    if (S.filter !== "paid" && S.period === periodOf(t)) {
      const [, pe] = periodRange(periodOf(t));
      allItems()
        .filter(i => i.status === "planned" && i.date >= minDate() && (i.date < st.s || i.date > st.e))
        .map(liveOf)
        .filter(i => i.date < t || (i.kind === "late" && i.date <= pe))
        .forEach(i => its.push({ i, d: i.date }));
    }
    if (S.filter === "all") st.defs.forEach(i => its.push({ i, d: i.dueDate, def: true }));
    its.sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : amtOf(y.i) - amtOf(x.i)));
    $("cFbar").innerHTML = `<div class="fchips">${[["all", "すべて"], ["unpaid", "未払"], ["paid", "支払済"]].map(([v, l]) => `<button type="button" class="u-chip${S.filter === v ? " on" : ""}" aria-pressed="${S.filter === v}" data-f="${v}">${l}</button>`).join("")}</div><button type="button" class="u-btn sm" data-add="1">＋ 支払</button>`;
    let h = "";
    if (!its.length) h = `<div class="empty">${S.filter === "all" ? "この期間の支払はまだありません" : "条件に合う支払はありません"}</div>`;
    else if (WIDE.matches) {
      const inP = t >= st.s && t <= st.e;
      const past = its.filter(x => x.d <= t),
        fut = its.filter(x => x.d > t);
      h = byDay(past, t) + (inP && !past.some(x => x.d === t) ? `<div class="pl-today"><span>今日 ${md(t)}</span></div>` : "") + byDay(fut, t);
    } else {
      const over = its.filter(x => !x.def && x.i.status === "planned" && x.i.date < t),
        next = its.filter(x => x.def || (x.i.status === "planned" && x.i.date >= t)),
        done = its.filter(x => !x.def && isDone(x.i));
      const sum = a => a.reduce((s, x) => s + (x.def ? 0 : amtOf(x.i)), 0).toLocaleString("ja-JP");
      if (over.length) h += `<div class="pl-h ng"><span>期日超過</span><small class="num">${over.length}件・${sum(over)}</small></div>${byDay(over, t)}`;
      if (next.length) h += `<div class="pl-h"><span>これから</span><small class="num">${next.length}件・${sum(next)}</small></div>${byDay(next, t)}`;
      if (done.length) {
        const open = S.filter !== "all" || isF(DONE_KEY);
        h += `<div class="pl-h pl-fold${S.filter !== "all" ? "" : " fh"}"${S.filter !== "all" ? "" : ` data-f2="${DONE_KEY}" role="button" tabindex="0" aria-expanded="${open}"`}>${S.filter !== "all" ? "" : FIC(!open)}<span>支払済・スキップ</span><small class="num">${done.length}件・${sum(done)}</small></div>${open ? byDay(done, t) : ""}`;
      }
    }
    $("cList").innerHTML = h;
  }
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
  /* 延滞の支払の名前：「支払い先(延滞する前の期日)」と出す（保存はしない。名前にかっこがあればそのまま） */
  /* 支払の名前：支払い先があればその名前（繰上げ返済はそう付ける）。延滞は「支払い先(延滞する前の期日)」。保存はしない */
  const nameOf = (i, noDue) => {
    const a = i.accountId && S.accounts[i.accountId];
    const n = a ? a.name + (isPrepay(i) ? " 繰上げ返済" : "") : i.name || "支払";
    return i.kind === "late" && dueOf(i) && !noDue ? `${n}(${md(dueOf(i))})` : n;
  };
  /* 支払の行：行ごと状態の色（左に色の線・薄い色の地）。名前と状態の札（スマホ。PCは状態の列）と小さな説明｜金額とボタン。
     日付は上の帯に出す。def＝期日の月度に出す「翌月へ延滞」の行 */
  function rowHTML(i, def) {
    const t = today(),
      late = i.kind === "late",
      over = !def && i.status === "planned" && i.date < t,
      virt = /^v-/.test(i.id);
    const st = def ? "def" : i.status === "paid" ? "paid" : i.status === "skipped" ? "skip" : over ? "over" : late ? "late" : isKari(i) ? "kari" : "plan";
    const lbl = { def: "翌月へ延滞", paid: "支払済", skip: "スキップ", over: late ? "延滞・期日超過" : "期日超過", late: "延滞", kari: virt ? "見込み" : "仮", plan: "未払" }[st];
    /* 状態の札（スマホは名前の横。PC は状態の列） */
    const tag = `<span class="pr-tag">${lbl}</span>`;
    const sub = [
      def ? `${md(i.date)}に払う` : late && dueOf(i) ? `${md(dueOf(i))}の分` : "",
      def ? "" : i.method && esc(i.method),
      i.status === "paid" && i.paidDate && i.paidDate !== i.date ? `${md(i.paidDate)}に支払` : "",
    ]
      .filter(Boolean)
      .join("・");
    const btn = def || i.status !== "planned" ? "" : isKari(i) && !over ? `<button type="button" class="u-btn sm" data-fix="${i.id}">確定</button>` : quickOk(i) ? `<button type="button" class="u-btn sm${over ? " pri" : ""}" data-qpay="${i.id}">支払った</button>` : `<button type="button" class="u-btn sm${over ? " pri" : ""}" data-pay="${i.id}">支払う</button>`;
    return `<div class="pr st-${st}${virt ? " virt" : ""}" data-edit="${i.id}" role="button" tabindex="0"><span class="pr-m"><span class="pr-nl"><b class="pr-n">${esc(nameOf(i, true))}</b>${tag}</span>${sub ? `<small class="pr-s">${sub}</small>` : ""}</span><span class="pr-st">${lbl}</span><span class="pr-r"><b class="pr-a num">${(amtOf(i) || 0).toLocaleString("ja-JP")}</b>${btn}</span></div>`;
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
    const goal = `<li class="goalrow${!c && g.left <= 0 ? " done" : ""}"><span class="gs-m" aria-hidden="true">🏁</span><span class="gs-n">ゴール：すべて完済</span><span class="gs-w">${g.days != null ? `${ymLabel(ymOf(g.last.info.end))}・あと${g.last.info.months}ヶ月` : ""}</span></li>`;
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
        ${(nx => st("毎月の返済", yen(nx.pay), [nx.ym ? `${+nx.ym.slice(5)}月分` : "", nx.int ? `うち利息 約${yen(nx.int)}` : ""].filter(Boolean).join("・")))(FIN.plan.nextOf())}
        ${link ? st("すべて完済まで", g.days != null ? `あと${g.days.toLocaleString("ja-JP")}日` : "—", g.days != null ? ymd(g.last.info.end) + "予定" : "") : ""}
      </div>
      
    </div>`;
  }

  /* ---------- 支払い先：区分ごとの一覧 ---------- */
  /* 支払い先：紺の券面のカード（いまの残高・横棒・次の支払）。押すと見る画面。
     区分ごとのまとまり（見出しに件数と残高の合計）。PC は横に並べる。スマホはまとまりごとにカードを重ね、
     選んだ1枚（S.wsel）だけをその場で全部出す（ほかは区分・名前・額だけ。押すとその1枚を選ぶ） */
  function renderBalance() {
    const acc = accList();
    const t = today();
    /* 次の支払：まだ払っていない支払（見込みも）のうち、いちばん早いもの */
    const [, ne] = periodRange(addMonths(periodOf(t), 1));
    const nexts = {};
    itemsIn(minDate(), ne)
      .filter(i => i.status === "planned" && i.accountId)
      .forEach(i => (nexts[i.accountId] ||= i));
    if (!S.wsel || !S.accounts[S.wsel]) S.wsel = (Object.values(nexts).sort(byDateAmt)[0] || {}).accountId || acc[0]?.id;
    const tagOf = i => (i.date < t ? (i.kind === "late" ? "延滞" : "期日超過") : i.kind === "late" ? "延滞" : "");
    const nextHTML = a => {
      const i = nexts[a.id];
      if (!i) return "";
      const tag = tagOf(i),
        st = tag || (isKari(i) ? (/^v-/.test(i.id) ? "見込み" : "仮") : "確定");
      const btn = tag ? `<button type="button" class="u-btn sm pri" data-pay="${i.id}">支払った</button>` : isKari(i) ? `<button type="button" class="u-btn sm pri" data-fix="${i.id}">確定</button>` : "";
      return `<div class="wc-nx"><span><small><span class="wc-nl">次の支払い・</span>${md(i.date)} ${st}</small><b class="num">${(amtOf(i) || 0).toLocaleString("ja-JP")}</b></span>${btn}</div>`;
    };
    let k = 0;
    const card = a => {
      const off = a.active === false,
        bal = a.balance || 0,
        done = hasBal(a) && bal === 0,
        nx = nexts[a.id],
        tag = off ? "停止中" : done ? "完済" : nx ? tagOf(nx) : "",
        c = CAT[a.category] ? a.category : "post";
      const day = a.payDay ? (a.payDay >= 31 ? "末日" : a.payDay + "日") : "";
      const side = tag ? `<span class="wc-tag${tag === "完済" ? " ok" : ""}">${tag}</span>` : `<span class="wc-d">${day}</span>`;
      const post = !hasBal(a) && c === "post";
      const pnx = post ? chargesOf(a).map(x => chargeBill(a, x.date)).filter(d => d >= t).sort()[0] : null;
      let lab, val;
      if (post) [lab, val] = [pnx ? `${md(pnx)}に請求` : "チャージなし", pnx ? chargeSum(a, ymOf(pnx)) : null];
      else if (!hasBal(a)) [lab, val] = [a.extra ? "毎月の家賃" : "毎月の支払額", a.extra || a.payment || null];
      else [lab, val] = ["いまの残高", bal];
      const mini = val == null ? "—" : (!hasBal(a) && !post ? "毎月 " : "") + val.toLocaleString("ja-JP");
      const info = hasBal(a) ? payoffInfo(a) : null,
        lim = a.limit || 0;
      let bar = "",
        line = "";
      if (lim) {
        bar = `<span class="wc-bar" role="img" aria-label="極度額の${Math.round((Math.min(bal, lim) / lim) * 100)}%を使用"><i style="width:${Math.min(100, (bal / lim) * 100)}%"></i></span>`;
        line = `<span>あと <b class="num">${Math.max(0, lim - bal).toLocaleString("ja-JP")}</b> 使える</span><span class="wc-lim num">極度額 ${lim.toLocaleString("ja-JP")}</span>`;
      } else if (hasBal(a) && c !== "personal") {
        const pct = done ? 100 : Math.round(progressOf(a).rate * 100);
        bar = `<span class="wc-bar" role="img" aria-label="返した割合 ${pct}%"><i style="width:${pct}%"></i></span>`;
        line = info ? `<span>完済予定 ${ymLabel(ymOf(info.end))}</span>` : S.sched[a.id]?.stalled ? '<span class="ng">返済額が利息以下</span>' : "";
      } else if (a.extra) line = `<span>家賃＋当月利用分</span>`;
      else if (!hasBal(a) && (day || a.method)) line = `<span>${[day, a.method && esc(a.method)].filter(Boolean).join("・")}</span>`;
      const foot = `<div class="wc-f"><span>${info && lim ? `完済予定 ${ymLabel(ymOf(info.end))}` : ""}</span><span>${post ? "チャージを記録 ›" : "取引履歴 ›"}</span></div>`;
      return `<div class="wc${a.id === S.wsel ? " sel" : ""}${off ? " off" : ""}" ${post ? "data-charge" : "data-acc"}="${a.id}" data-wsel="${a.id}" style="--k:${k++ % 4}" role="button" tabindex="0">
        <div class="wc-h"><span class="wc-c">${c === "card" || c === "cardx" ? CAT[c].l : `${payDayOf(a)}払い`}</span><b class="wc-n">${esc(a.name)}</b>${side}<span class="wc-mini num">${mini}</span></div>
        <div class="wc-b"><div class="wc-v"><small>${lab}</small><b class="num">${val == null ? "—" : yen(val)}</b></div>${bar}${line ? `<div class="wc-m">${line}</div>` : ""}${off || done ? "" : nextHTML(a)}${foot}</div></div>`;
    };
    const GRPS = [["カード", ["card", "cardx"]], ["後払い・チャージ", ["post"]], ["ローン", ["loan"]], ["奨学金・定額", ["regular"]], ["個人", ["personal"]]];
    const ord = a => CAT_SEL.indexOf(CAT[a.category] ? a.category : "post");
    $("bGroups").innerHTML = `<div class="wstack">${GRPS.map(([l, cs]) => {
      const g = acc
        .filter(a => cs.includes(CAT[a.category] ? a.category : "post"))
        .sort((x, y) => (y.active !== false) - (x.active !== false) || ord(x) - ord(y) || (y.balance || 0) - (x.balance || 0));
      if (!g.length) return "";
      k = 0;
      const bal = g.filter(a => a.active !== false && hasBal(a)).reduce((t, a) => t + (a.balance || 0), 0);
      return `<div class="wgrp"><h3><span>${l}</span><small class="num">${g.length}件${bal ? `・残高 ${yen(bal)}` : ""}</small></h3><div class="wgrid">${g.map(card).join("")}</div></div>`;
    }).join("")}</div>`;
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
      `<div class="ad-top"><div><small class="ad-cat">${CAT[a.category]?.l || ""}</small><h3>${esc(a.name)}</h3></div><div class="ad-btns"><button class="u-btn sm" data-editacc="${id}" data-fromad="1">編集</button><button class="u-btn icon sm soft xbtn" data-close="1" aria-label="閉じる">×</button></div></div><div id="adBody"></div>`,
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
      .filter(i => i.accountId === id && i.date >= minDate() && (i.status === "paid" || i.status === "skipped")) // 下の「支払った」「うち利息」と同じ範囲（スキップも履歴に出す）
      .sort((x, y) => ((y.paidDate || y.date) < (x.paidDate || x.date) ? -1 : 1));
    /* 今後の予定・返済計画は「計画」にまとめたので、ここは履歴だけ */
    /* 予定：返済予定表の行（保存した未払と見込み）を2027年の末まで */
    const plans = r.filter(x => x.date <= PLAN_END).map(x => ({ ...x, plan: true, id: x.id || `v-${id}-${x.bm}` }));
    const body = accHistHTML(paid, a, plans);
    const ints = allItems().filter(i => i.accountId === id && i.status === "paid" && i.date >= minDate());
    const intPaid = ints.reduce((t, i) => t + (i.interest || 0) + (i.lateFee || 0), 0);
    /* 券面：いまの残高と、極度額があれば使っている割合の横棒・あと使える額。残高を持たない支払い先は毎月の支払額 */
    const lim = a.limit || 0,
      bal = a.balance || 0;
    const face = hasBal(a)
      ? `<small>いまの残高</small><b class="adf-v num">${yen(bal)}</b>${lim ? `<span class="adf-bar" role="img" aria-label="極度額の${Math.round((Math.min(bal, lim) / lim) * 100)}%を使用"><i style="width:${Math.min(100, (bal / lim) * 100)}%"></i></span><span class="adf-lm"><span>あと <b class="num">${yen(Math.max(0, lim - bal))}</b> 使える</span><span class="num">極度額 ${yen(lim)}</span></span>` : ""}`
      : `<small>毎月の支払額</small><b class="adf-v num">${a.payment ? yen(a.payment) : "—"}</b>`;
    const st = [
      end ? ["完済予定", ymLabel(ymOf(end))] : debt ? ["完済予定", "見込みなし"] : null,
      end ? ["のこり", `${monthsOf(r)}回`] : null, // 同じ月の延滞分と通常分は1回
      drawsOf(a).length ? ["借りた", yen(drawsOf(a).filter(x => x.date >= minDate()).reduce((t, x) => t + (x.amount || 0), 0))] : null,
      intPaid ? ["支払済の利息", yen(intPaid)] : null,
    ].filter(Boolean);
    box.innerHTML = `<div class="adc">
      <div class="adc-side">
        <div class="adf">${face}</div>
        ${st.length ? `<dl class="adn">${st.map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join("")}</dl>` : ""}
        <h4 class="adh">契約</h4>
        <dl class="adk">${contractRows(a).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
      </div>
      <div class="adc-main"><h4 class="adh">取引履歴</h4>${body}</div>
    </div>`;
    if ($("r-rva")) $("r-rva").addEventListener("input", rvSum);
    if ($("r-pid"))
      $("r-pid").addEventListener("change", () => {
        S.ad.rsel = $("r-pid").value;
        renderAcc();
      });
  }
  /* 取引履歴：年ごとに折りたためる1件1行（日付｜残高の推移・内訳｜金額）。ローンは借入（a.draws）も並べ、返済・借入のラベルと絞り込み（S.ad.f）を出す */
  const PLAN_END = "2027-12-31";
  function accHistHTML(paid, acc, plans = []) {
    const loan = !!acc && acc.category === "loan",
      card = !!acc && acc.category === "card";
    const f = ((loan || card) && S.ad && S.ad.f) || "all";
    const amt = i => (i.draw || i.rvo ? 0 : i.plan ? i.payment + (acc.extra || 0) : i.status === "skipped" ? 0 : (i.paidAmount ?? i.amount) || 0);
    const n0 = v => Math.round(v).toLocaleString("ja-JP");
    const md2 = s => (s ? `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}` : "");
    const dOf = i => (i.draw || i.rvo ? i.date : i.paidDate || i.date);
    /* カード：リボに回した額は、その支払の日に「リボ」の行で出す（支払の toRevo） */
    const rv = card
      ? allItems()
          .filter(i => i.accountId === acc.id && i.date >= minDate() && i.status !== "skipped" && (i.toRevo || 0) > 0)
          .map(i => {
            const b = i.balanceBefore ?? plans.find(x => x.id === i.id)?.before;
            return { rvo: true, id: `r-${i.id}`, pid: i.id, date: i.paidDate || i.date, amount: i.toRevo, before: b == null ? null : b - i.toRevo };
          })
      : [];
    const dr = loan ? drawsOf(acc).map(x => ({ ...x, draw: true })) : rv;
    const side = loan ? "draw" : "rvo";
    const list = [...(f === side ? [] : [...plans, ...paid]), ...(f === "pay" ? [] : dr)].sort((x, y) => (dOf(y) < dOf(x) ? -1 : dOf(y) > dOf(x) ? 1 : x.draw || x.rvo ? 1 : -1));
    const tl = k => (k === "plan" ? `<i class="tx-l pln">予定</i>` : k === "rvo" ? `<i class="tx-l drw">リボ</i>` : `<i class="tx-l ${k === "draw" ? "drw" : "rep"}">${k === "draw" ? "借入" : "返済"}</i>`);
    const planRow = x => `<button type="button" class="adc-r plan" data-edit="${esc(x.id)}">
        ${tl("plan")}<span class="adc-d num">${x.late ? `<i class="adc-late">延</i>` : ""}${md2(x.date)}</span>
        <span class="adc-m num"><span>残高 ${n0(x.before)} → <b>${n0(x.after)}</b></span><span>${[x.principal ? `元金 ${n0(x.principal)}` : "", x.interest ? `利息 ${n0(x.interest)}` : ""].filter(Boolean).map(v => `<span class="nw">${v}</span>`).join("・")}</span></span>
        <span class="adc-a num">${yen(amt(x))}</span>
      </button>`;
    const head = loan
      ? `<div class="tx-bar"><div class="u-seg" role="group" aria-label="絞り込み">${[["all", "すべて"], ["pay", "返済"], ["draw", "借入"]].map(([k, l]) => `<button type="button" data-txf="${k}" aria-pressed="${f === k}">${l}</button>`).join("")}</div><button type="button" class="u-btn sm" data-drawadd="1">＋ 借入</button></div>${S.ad && S.ad.form === "new" ? drawForm(null) : ""}`
      : card
        ? `<div class="tx-bar"><div class="u-seg" role="group" aria-label="絞り込み">${[["all", "すべて"], ["pay", "返済"], ["rvo", "リボ"]].map(([k, l]) => `<button type="button" data-txf="${k}" aria-pressed="${f === k}">${l}</button>`).join("")}</div><button type="button" class="u-btn sm" data-rvadd="1">＋ リボ</button></div>${S.ad && S.ad.form === "rnew" ? revoForm(acc, null, plans) : ""}`
        : "";
    if (!list.length) return `${head}<div class="empty">${f === "draw" ? "借入の記録はまだありません" : f === "rvo" ? "リボに回した記録はまだありません" : "支払いの履歴はまだありません"}</div>`;
    const rvoRow = x => {
      if (S.ad && S.ad.form === x.id) return revoForm(acc, x.pid, plans);
      return `<button type="button" class="adc-r draw" data-rvedit="${esc(x.id)}">
        ${tl("rvo")}<span class="adc-d num">${md2(x.date)}</span>
        <span class="adc-m num">${x.before != null ? `<span>残高 ${n0(x.before)} → <b>${n0(x.before + x.amount)}</b></span>` : ""}</span>
        <span class="adc-a num">＋${yen(x.amount)}</span>
      </button>`;
    };
    const drawRow = x => {
      if (S.ad && S.ad.form === x.id) return drawForm(x);
      const b = drawBal(acc, x);
      return `<button type="button" class="adc-r draw" data-dedit="${esc(x.id)}">
        ${tl("draw")}<span class="adc-d num">${md2(x.date)}</span>
        <span class="adc-m num">${b != null ? `<span>残高 ${n0(b)} → <b>${n0(b + (x.amount || 0))}</b></span>` : ""}${x.memo ? `<span>${esc(x.memo)}</span>` : ""}</span>
        <span class="adc-a num">＋${yen(x.amount)}</span>
      </button>`;
    };
    const rowOf = i => {
      if (i.rvo) return rvoRow(i);
      if (i.draw) return drawRow(i);
      if (i.plan) return planRow(i);
      const d = i.paidDate || i.date;
      const sk = i.status === "skipped";
      const after = i.balanceBefore != null ? Math.max(0, i.balanceBefore - (sk ? 0 : i.principal || 0)) : null;
      const bd = sk ? `<span class="nw">スキップ</span>` : [i.principal ? `元金 ${n0(i.principal)}` : "", i.interest ? `利息 ${n0(i.interest)}` : "", i.lateFee ? `延滞利息 ${n0(i.lateFee)}` : "", i.other ? `その他 ${n0(i.other)}` : ""].filter(Boolean).map(x => `<span class="nw">${x}</span>`).join("・");
      return `<button type="button" class="adc-r${i.kind === "late" ? " late" : ""}${sk ? " skip" : ""}" data-edit="${i.id}">
        ${tl("pay")}<span class="adc-d num">${i.kind === "late" ? `<i class="adc-late">延</i>${dueOf(i) ? `<small class="adc-due">${md2(dueOf(i))}→</small>` : ""}` : ""}${md2(d)}</span>
        <span class="adc-m num">${i.balanceBefore != null ? `<span>残高 ${n0(i.balanceBefore)} → <b>${n0(after)}</b></span>` : ""}<span>${bd}</span></span>
        <span class="adc-a num">${yen(amt(i))}</span>
      </button>`;
    };
    let h = "",
      yr = null;
    list.forEach(i => {
      const y = dOf(i).slice(0, 4);
      if (y !== yr) {
        yr = y;
        const ys = list.filter(x => dOf(x).startsWith(y));
        const np = ys.filter(x => !x.draw && !x.rvo && !x.plan),
          nd = ys.filter(x => x.draw || x.rvo),
          nl = ys.filter(x => x.plan);
        const fk = `hist:${acc ? acc.id : ""}:${y}`;
        const sum = [nl.length ? `予定 ${nl.length}件・${yen(nl.reduce((t, x) => t + amt(x), 0))}` : "", np.length ? `返済 ${np.length}件・${yen(np.reduce((t, x) => t + amt(x), 0))}` : "", nd.length ? `${loan ? "借入" : "リボ"} ${nd.length}件・${yen(nd.reduce((t, x) => t + (x.amount || 0), 0))}` : ""].filter(Boolean).join("／");
        h += `<div class="adc-y" data-f2="${fk}" role="button" tabindex="0" aria-expanded="${!isF(fk)}">${FIC(isF(fk))}<b>${y}年</b><span class="num">${sum}</span></div>`;
      }
      if (!isF(`hist:${acc ? acc.id : ""}:${yr}`)) h += rowOf(i);
    });
    return `${head}<div class="adc-list">${h}</div>`;
  }
  /* 借入の入力欄（x なしは新しく記録。あれば直す・削除） */
  const drawForm = x => `<div class="tx-form"><input type="date" id="d-date" value="${x ? x.date : today()}" max="${today()}" aria-label="借りた日"><input type="number" id="d-amt" inputmode="numeric" placeholder="借りた金額" aria-label="借りた金額" value="${x ? x.amount : ""}"><div class="tx-fb">${x ? `<button type="button" class="u-btn sm danger" data-ddel="${esc(x.id)}">削除</button>` : ""}<button type="button" class="u-btn sm txt" data-dcancel="1">やめる</button><button type="button" class="u-btn sm pri" data-dsave="${x ? esc(x.id) : "new"}">${x ? "保存" : "記録"}</button></div></div>`;
  /* リボに回す欄（取引履歴の中）：pid の支払の締めの期間に使った明細ごとに当月／リボ、金額で回す額。pid なしは支払を選ぶ */
  function revoForm(acc, pid, plans) {
    let sel = pid || (S.ad && S.ad.rsel);
    let opts = "";
    if (!pid) {
      const saved = allItems().filter(i => i.accountId === acc.id && i.date >= minDate() && i.status !== "skipped");
      const virt = plans.filter(x => !saved.some(i => i.id === x.id)).map(x => ({ id: x.id, date: x.date, status: "planned" }));
      const l = [...saved, ...virt].sort((x, y) => (x.date < y.date ? 1 : -1));
      if (!sel || !l.some(i => i.id === sel)) sel = (l.filter(i => i.status === "planned").pop() || l[0] || {}).id;
      opts = `<select id="r-pid" aria-label="どの支払で回すか">${l.map(i => `<option value="${esc(i.id)}"${i.id === sel ? " selected" : ""}>${md(i.paidDate || i.date)}の支払${i.status === "paid" ? "（支払済）" : ""}</option>`).join("")}</select>`;
    }
    const f = sel && findItem(sel);
    const r = f ? revoInfo(f.it, acc) : null;
    const v = r ? (r.k ? r.k.list : []).reduce((t, x) => t + (r.ids.has(x.id) ? x.amount : 0), 0) + (r.amt || 0) : 0;
    return `<div class="tx-form rvf">${opts}${r ? revoBox("r", r) : `<div class="empty">支払がありません</div>`}<div class="tx-fb"><span class="rvt">リボに回す <b class="num" id="r-rvsum">${yen(v)}</b></span><button type="button" class="u-btn sm txt" data-dcancel="1">やめる</button>${r ? `<button type="button" class="u-btn sm pri" data-rvsave="${esc(sel)}">保存</button>` : ""}</div></div>`;
  }
  const rvPick = () => {
    const box = $("r-rvbox");
    if (!box) return null;
    const ids = [...box.querySelectorAll('[data-rvon="1"][aria-pressed="true"]')].map(b => b.dataset.rvid);
    const amt = Math.max(0, Math.round(Number($("r-rva").value) || 0));
    const v = [...box.querySelectorAll('[data-rvon="1"][aria-pressed="true"]')].reduce((t, b) => t + Number(b.dataset.amt), 0) + amt;
    return { ids, amt, v };
  };
  const rvSum = () => {
    const p = rvPick();
    if (p && $("r-rvsum")) $("r-rvsum").textContent = yen(p.v);
  };
  /* リボに回す額を支払に保存する。仮の支払は変わった分だけ当月利用分と支払総額を動かす（確定・支払済は払った額のまま）。残高はつなぎ直す */
  async function saveRevo(pid) {
    const p = rvPick(),
      f = findItem(pid);
    if (!p || !f) return;
    const raw = f.i >= 0 ? S.months[f.ym].items[f.i] : f.it;
    const it = f.it; // 仮の支払は家計簿の当月利用分が入った写し
    const id = it.accountId;
    const sn = snapOf([f.ym, ...allItems().filter(i => i.accountId === id).map(i => i._m)], [id]);
    const n = { ...raw, revoIds: p.ids, revoAmt: p.amt, toRevo: p.v };
    delete n._m;
    if (it.status === "planned" && !it.fixed) {
      const d = p.v - (it.toRevo || 0),
        oth = it.other || 0,
        no = Math.max(0, oth - d),
        dd = oth - no;
      Object.assign(n, { other: no, amount: Math.max(0, (it.amount || 0) - dd) });
      if (it.otherUse != null) n.otherUse = Math.max(0, it.otherUse - dd);
    }
    const ym = putItem(n);
    S.ad.form = false;
    const r = rechain(id);
    render();
    if (S.ad && $("adBody")) renderAcc();
    toast(`${md(it.paidDate || it.date)}の支払で ${yen(p.v)} をリボに回しました`, sn);
    await Promise.all([saveMonths([...new Set([ym, ...r.yms])]), r.acc ? saveAcc(id) : null]);
  }
  /* 借りる前の残高：前の支払の「支払前残高 − 元金」＋その後この借入までに借りた額（前の支払がなければ、最初の支払の支払前残高から引いて出す） */
  function drawBal(acc, x) {
    const sd = drawsOf(acc)
      .slice()
      .sort((p, q) => (p.date < q.date ? -1 : p.date > q.date ? 1 : 0));
    const k = sd.findIndex(d => d.id === x.id);
    const paid = allItems().filter(i => i.accountId === acc.id && i.status === "paid" && i.balanceBefore != null);
    const p = paid.filter(i => i.date < x.date).pop();
    const sum = fn => sd.reduce((t, d, j) => t + (fn(d, j) ? d.amount || 0 : 0), 0);
    if (p) return Math.max(0, p.balanceBefore - prOf(p, acc)) + sum((d, j) => j < k && d.date > p.date);
    const f = paid[0];
    if (f) return f.balanceBefore - sum((d, j) => j >= k && d.date <= f.date);
    return (acc.balance || 0) - sum((d, j) => j >= k);
  }
  /* 借入を記録・削除する：残高のつながりを入れ直して保存し、「元に戻す」を出す */
  async function saveDraws(id, next, msg) {
    const a0 = S.accounts[id];
    const sn = snapOf(
      allItems()
        .filter(i => i.accountId === id)
        .map(i => i._m),
      [id],
    );
    const sum = l => l.reduce((t, x) => t + (x.amount || 0), 0);
    const chained = hasChain(id);
    S.accounts[id] = { ...a0, draws: next };
    if (!chained) S.accounts[id].balance = (a0.balance || 0) + sum(next) - sum(drawsOf(a0)); // 支払の履歴がないときは残高に直接足す
    const r = rechain(id);
    render();
    if (S.ad && $("adBody")) renderAcc();
    toast(msg, sn);
    await Promise.all([saveAcc(id), saveMonths([...new Set(r.yms)])]);
  }

  /* ---------- 設定 ---------- */
  /* 設定の「支払い先」：区分ごとの一覧。押すとその支払い先の画面（そこから編集）、⠿で並び替え */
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
          .map(a => `<div class="setrow static pacr${a.active === false ? " off" : ""}" data-sortrow data-ai="${esc(a.id)}">${GRIP("pacc")}<button type="button" class="pacb" data-acc="${esc(a.id)}"><span class="setl">${esc(a.name)}</span><span class="setv">${esc(accInfo(a))}</span></button></div>`)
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
  }
  /* ---------- シート（下から出るポップアップ） ---------- */
  /* シートを開いている間は後ろの画面を動かさない（共通部品 U.lock） */
  function openSheet(html, onMount, wide) {
    U.lock(true);
    const host = $("sheetHost");
    host.innerHTML = `<div class="scrim" id="scrim"><div class="sheet ${wide ? "wide" : ""}" role="dialog" aria-modal="true">${html}</div></div>`;
    delete host.dataset.dirty;
    S.closeArm = 0;
    /* 打った・選んだら「変えた」（閉じる前に確かめる） */
    const sh0 = host.querySelector(".sheet");
    ["input", "change"].forEach(ev => sh0.addEventListener(ev, () => (host.dataset.dirty = "1")));
    onMount && onMount();
    const sh = host.querySelector(".sheet");
    sh.setAttribute("tabindex", "-1");
    sh.focus({ preventScroll: true });
  }
  /* 押して閉じる（×・やめる・外側・Esc）：変えたところがあれば1回目は知らせて止める（4秒のうちにもう一度で閉じる） */
  function askClose() {
    const host = $("sheetHost");
    if (host.dataset.dirty && !(S.closeArm > Date.now())) {
      S.closeArm = Date.now() + 4000;
      toast("変えたところは保存されません。もう一度押すと閉じます");
      return;
    }
    closeSheet();
  }
  function closeSheet() {
    delete $("sheetHost").dataset.dirty;
    S.closeArm = 0;
    $("sheetHost").innerHTML = "";
    U.lock(false);
    const back = S.backAcc;
    if (back && S.accounts[back]) {
      S.backAcc = null;
      setTimeout(() => openSchedule(back), 0);
    }
  }

  /* ===================== 操作 ===================== */
  async function restoreSnap(sn, msg = "元に戻しました") {
    closeSheet();
    for (const [ym, v] of Object.entries(sn.m)) {
      if (v) S.months[ym] = { items: [...v.items] };
      else delete S.months[ym];
    }
    for (const [id, v] of Object.entries(sn.a)) {
      if (v) S.accounts[id] = { ...v };
      else delete S.accounts[id];
    }
    render();
    if (msg) toast(msg);
    return Promise.all([
      saveMonths(Object.keys(sn.m)),
      ...Object.entries(sn.a).map(([id, v]) => (v ? saveAcc(id) : deleteAcc(id))),
    ]);
  }

  /* ---------- 金額の入力欄（返済中の支払い先は、リボ支払額・それ以外・利息・元金に分ける） ---------- */
  function moneyInit(it, a) {
    const late = { paid: it.status === "paid", ...(it.kind === "late" ? { late: true, lateFee: it.lateFee ?? null } : {}) };
    if (!isDebt(a)) {
      const amt = it.status === "paid" ? (it.paidAmount ?? it.amount) : it.amount;
      return { debt: false, amount: late.late && amt != null ? amt - (it.lateFee || 0) : amt, ...late };
    }
    const x = splitOf(it, a);
    const total = it.status === "paid" ? (it.paidAmount ?? it.amount) : it.amount;
    const rentK = hasRent(a);
    /* 家賃と当月利用分に分ける */
    let rent = it.otherRent,
      use = it.otherUse;
    if (rentK && rent == null) {
      rent = Math.min(rentOf(it), x.other || 0);
      use = Math.max(0, (x.other || 0) - rent);
    }
    /* 家計簿の支払い方法をこの支払い先につないでいれば、その支払日に払う分（締めまでに使った額） */
    return { debt: true, toRevo: it.toRevo || 0, revoOk: a.category === "card", useK: a.category === "card", revoK: a.category === "card" || a.category === "cardx", balanceBefore: bbOf(it), total, other: x.other, rentK, otherRent: rent, otherUse: use, interest: x.interest, principal: x.principal, ...late };
  }
  /* リボに回す額の決め方：締めの期間に使った明細（家計簿）のうちリボにしたもの（revoIds）＋金額で回す額（revoAmt）。
     どちらも持たない前の支払は、保存してある toRevo を金額で回した額とみなす */
  const kbList = (a, it) => {
    const id = it.accountId;
    if (!(a.close > 0) || !FIN.kb.useList || !FIN.kb.linksOf || !FIN.kb.linksOf(id).length) return null;
    const [s, e] = useRange(a, bmOf(it));
    return { s, e, list: FIN.kb.useList(id, s, e) };
  };
  function revoOf(it, list) {
    if (it.revoIds == null && it.revoAmt == null) return it.toRevo || 0;
    const ids = new Set(it.revoIds || []);
    return (list || []).reduce((t, x) => t + (ids.has(x.id) ? x.amount : 0), 0) + (it.revoAmt || 0);
  }
  function revoInfo(it, a) {
    if (a.category !== "card") return null;
    const k = kbList(a, it),
      ids = new Set(it.revoIds || []),
      list = k ? k.list : [],
      sel = list.reduce((t, x) => t + (ids.has(x.id) ? x.amount : 0), 0);
    return { k, ids, amt: it.revoAmt ?? Math.max(0, (it.toRevo || 0) - sel) };
  }
  /* 支払前残高の決め方（ここだけ）
     支払済：前の支払済の「支払前残高 − 元金」＋リボに回した額（rechain が入れ直す）。なければ、いまの残高（＋この支払の元金）
     未払・見込み：返済予定表（schedule）のその支払の行の支払前残高（前の未払の元金も引いてある）
     手で直すことはしない（残高がずれたら、借入・元金・リボに回した額など原因の方を直す） */
  function chainPrev(it) {
    return allItems()
      .filter(i => i.accountId === it.accountId && i.id !== it.id && i.balanceBefore != null && i.status === "paid" && (i.date < it.date || (i.date === it.date && (it.status !== "paid" || (i.paidDate || "") < (it.paidDate || "")))))
      .sort((x, y) => (x.date !== y.date ? (x.date < y.date ? 1 : -1) : (x.paidDate || "") < (y.paidDate || "") ? 1 : -1))[0];
  }
  function chainBB(it, a) {
    const p = chainPrev(it);
    if (p) return Math.max(0, p.balanceBefore - prOf(p, a)) + (it.toRevo || 0) + drawIn(a, p.date, it.date);
    return (a.balance || 0) + (it.status === "paid" ? it.principal || 0 : 0) + (it.toRevo || 0);
  }
  /* 手で直さなかったときの支払前残高 */
  function bbDefault(it, a) {
    if (it.status === "paid") return chainPrev(it) || it.balanceBefore == null ? chainBB(it, a) : it.balanceBefore; // いちばん初めの支払は入っている額のまま
    if (it.virt) return it.balanceBefore;
    const r = (S.sched[it.accountId]?.rows || []).find(x => x.id === it.id);
    return r ? r.def : chainBB(it, a);
  }
  function bbOf(it) {
    const a = S.accounts[it.accountId];
    if (!hasBal(a)) return it.balanceBefore ?? null;
    if (it.status === "paid" && it.balanceBefore != null) return it.balanceBefore;
    return bbDefault(it, a);
  }
  /* 定額（利息なし）の支払を支払済にしたとき：元金＝払った額（延滞利息を除く）、支払前残高は前の支払からつなぐ */
  function flatPaid(n, a) {
    n.principal = Math.max(0, ((n.paidAmount ?? n.amount) || 0) - (n.lateFee || 0));
    n.interest = 0;
    if (n.balanceBefore == null) n.balanceBefore = chainBB(n, a);
  }
  /* 残高のつながり：支払済の支払を日付の順に、支払前残高＝前の支払の「支払前残高 − 元金」で自動で入れ直す。
     リボに回した額（toRevo）と、前の支払の後に借りた額（a.draws）はその支払の支払前残高に足す。いちばん初めの支払の支払前残高だけそのまま。いまの残高＝最後の支払の「支払前残高 − 元金」。
     返す値：{ yms: 保存し直す月, acc: 支払い先の残高を変えたか } */
  function rechain(id) {
    const a = S.accounts[id];
    const out = { yms: [], acc: false };
    if (!hasBal(a)) return out;
    const its = allItems()
      .filter(i => i.accountId === id && i.status === "paid")
      .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : (x.paidDate || "") < (y.paidDate || "") ? -1 : 1));
    let prev = null,
      pDate = null;
    its.forEach(i => {
      const bb = prev == null ? i.balanceBefore : prev + (i.toRevo || 0) + drawIn(a, pDate, i.date);
      if (bb == null) return;
      if (i.balanceBefore !== bb || i.bbSet) {
        const n = { ...i, balanceBefore: bb };
        delete n._m;
        delete n.bbSet; // 前の版の「手で直した」印は使わない
        out.yms.push(putItem(n));
      }
      prev = Math.max(0, bb - prOf(i, a));
      pDate = i.date;
    });
    if (prev != null) prev += drawIn(a, pDate, "9999-12-31"); // 最後の支払の後に借りた分
    if (prev != null && a.balance !== prev) {
      S.accounts[id] = { ...a, balance: prev };
      out.acc = true;
    }
    return out;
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
      }
    });
    if (yms.size || accs.length) render();
    skipYms.forEach(y => yms.delete(y));
    await Promise.all([yms.size ? saveMonths([...yms]) : null, ...accs.map(saveAcc)]);
  }
  /* 延滞分だけ、延滞手数料の欄と根拠の一行を出す */
  /* 支払の金額：式の形で縦に並べる（元金 ＋ 利息 … ＝ 支払総額／支払前 ＋ リボに回した − 元金 ＝ 支払後）。欄の id は moneyWire・moneyRead と共通 */
  function moneyFlat(P, m, amtLabel) {
    const inp = (k, v, ph = "", ex = "") => `<input type="number" class="vnum" id="${P}${k}" inputmode="numeric"${ph ? ` placeholder="${ph}"` : ""}${ex} value="${v ?? ""}">`;
    const auto = k => `<small class="lauto">自動</small><button type="button" class="lautov num" id="${P}${k}auto" hidden></button>`;
    /* 1行：記号・見出し（自動・小さな注記）・欄または計算の結果 */
    const row = (op, lab, body, o = {}) => `<div class="vr${op === "＝" ? " tot" : ""}${o.cls ? " " + o.cls : ""}"${o.hide ? " hidden" : ""}><span class="vop">${op}</span><label class="vlb"${o.k ? ` for="${P}${o.k}"` : ""}><span>${lab}${o.auto ? auto(o.k) : ""}</span>${o.sub || ""}</label>${body}</div>`;
    const res = (id, cls = "") => `<b class="vres num${cls ? " " + cls : ""}" id="${P}${id}"></b>`;
    const eq = (t, rows, ex = "") => `<div class="eq"><h5>${t}</h5><div class="vq">${rows.join("")}</div>${ex}</div>`;
    const fee = m.late ? row("＋", "延滞利息", inp("-fee", m.lateFee), { k: "-fee", auto: true, sub: `<small class="feenote" id="${P}-feenote"></small>` }) : "";
    if (!m.debt)
      return `<div class="eqs">${
        m.late
          ? eq("払う額の内訳", [row("", "延滞している額", inp("-amt", m.amount), { k: "-amt" }), fee, row("＝", "支払総額", res("-sum"))])
          : eq(m.paid ? "払った額" : "払う額", [row("", amtLabel || "支払額", inp("-amt", m.amount), { k: "-amt" })])
      }</div>`;
    const use = (m.rentK ? m.otherUse : m.other) || "";
    const pay = eq(
      m.paid ? "払った額の内訳" : "払う額の内訳",
      [
        row("", "元金", inp("-pr", m.principal), { k: "-pr" }),
        row("＋", "利息", inp("-in", m.interest), { k: "-in", auto: true }),
        row("＋", "当月利用分", inp("-oth", use, "0"), { k: "-oth", cls: "vuse", hide: !(m.useK || m.rentK || m.other) }),
        m.rentK ? row("＋", "家賃", inp("-rent", m.otherRent || "", "0"), { k: "-rent" }) : "",
        fee,
        row("＝", "支払総額", inp("-tot", m.total), { k: "-tot" }),
      ],
      `<div class="diffbox" id="${P}-diff" hidden></div>`,
    );
    /* 残高の動きは1行：支払前（＋ リボに回した）− 元金 ＝ 支払後 */
    const bv = (op, lab, id, ex = "") => `${op ? `<i>${op}</i>` : ""}<span><small>${lab}</small><b class="num" id="${P}${id}"${ex}></b></span>`;
    const bal = `<div class="eq ebal"><h5>${m.revoK ? "残高の動き（リボ）" : "残高の動き"}</h5><div class="ebl">${bv("", "支払前", "-bb", ` data-v="${m.balanceBefore == null ? "" : m.balanceBefore - (m.toRevo || 0)}"`)}${m.revoOk || m.toRevo ? bv("＋", "リボに回した", "-rv", ` data-v="${m.toRevo || 0}"`) : ""}${bv("−", "元金", "-prv")}${bv("＝", "支払後", "-aft")}</div></div>`; // 支払前はリボに回す前の額（保存する支払前残高はリボに回した額を足したもの）
    return `<div class="eqs">${pay}${bal}</div>`;
  }
  /* リボに回す欄の中身（取引履歴の revoForm）：締めの期間に使った明細ごとに当月／リボ、金額で回す額 */
  function revoBox(P, r) {
    const rows = (r.k ? r.k.list : [])
      .map(x => {
        const on = r.ids.has(x.id);
        return `<div class="rvr"><span class="rvd num">${md(x.date)}</span><span class="rvm">${esc(x.memo)}</span><b class="rva num">${yen(x.amount)}</b><div class="u-seg rvs" role="group" aria-label="${esc(x.memo)}">${[["0", "当月"], ["1", "リボ"]].map(([v, l]) => `<button type="button" data-rvid="${esc(x.id)}" data-rvon="${v}" data-amt="${x.amount}" aria-pressed="${(v === "1") === on}">${l}</button>`).join("")}</div></div>`;
      })
      .join("");
    return `<div class="rvbox" id="${P}-rvbox">${r.k ? `<h5 class="num">${md(r.k.s)}〜${md(r.k.e)}に使った分</h5>` : ""}${rows ? `<div class="rvl">${rows}</div>` : ""}<label class="rvr rvx"><span class="rvm">金額で回す</span><input type="number" id="${P}-rva" inputmode="numeric" placeholder="0" value="${r.amt || ""}"></label></div>`;
  }
  /* ctx: acc / date（利息の基準日）/ bal / onChange / dateEl、延滞分は due（元の期日）/ payDate / payDateEl */
  /* 金額の欄は勝手に書き換えない。開いたときに空の利息・延滞利息だけ自動計算の額を入れる。
     そのあとは「自動」の横に自動計算の額を出し（押すとその額にする）、内訳と支払総額が合わなければ差を出してボタンで合わせる */
  function moneyWire(P, ctx) {
    const debt = !!$(P + "-tot"),
      feeEl = $(P + "-fee");
    fmtWire(P);
    if (!debt && !feeEl) return;
    const num = k => Number($(P + k)?.value) || 0;
    /* 支払前残高の欄（リボに回す前）＋リボに回した額。欄が空なら支払前残高の初めの値（利息の計算のもと） */
    const rvOf = () => Number($(P + "-rv")?.dataset.v) || 0;
    const balOf = () => ($(P + "-bb") && $(P + "-bb").dataset.v !== "" ? Number($(P + "-bb").dataset.v) + rvOf() : ctx.bal() || 0);
    /* 延滞利息のもと：支払い先の lateBase（延滞した元金・借入残高・支払総額 − 延滞利息）。残高を持たない支払は延滞している額 */
    const base = () => {
      if (!debt) return num("-amt");
      const k = lateBaseOf(ctx.acc());
      if (k === "principal") return num("-pr");
      if (k === "balance") return balOf();
      if ($(P + "-tot").value !== "") return Math.max(0, num("-tot") - (feeEl ? num("-fee") : 0));
      return sumBd();
    };
    const baseLab = () => (debt ? (LATE_BASE.find(x => x[0] === lateBaseOf(ctx.acc())) || [])[1] : "延滞している額");
    const sumBd = () => num("-pr") + num("-in") + num("-oth") + num("-rent");
    const payDt = () => (ctx.payDate ? ctx.payDate() : ctx.date()) || today();
    /* 利息の基準日：延滞した支払と、前回の支払日から日割りする支払い先（days）は実際に払う日。ほかは予定日（請求の月） */
    const autoIn = () => {
      const a = ctx.acc();
      const d = ctx.date() || today(),
        due = ctx.due ? ctx.due() : null; // 延滞した支払だけ元の期日がある
      if (!(debt && a && isDebt(a) && intAuto(a))) return null;
      const at = due || (intModeOf(a) === "days" && ctx.actual && ctx.actual()) ? payDt() : d;
      return interestFor(Math.max(0, balOf() - rvOf()), a.rate, at, a, prevPayOf(a.id, at, ctx.id && ctx.id()), due);
    };
    const autoFee = () => {
      const a = ctx.acc(),
        due = ctx.due ? ctx.due() : null;
      return feeEl && a?.lateRate && due ? lateFeeFor(base(), a.lateRate, due, payDt()) : null;
    };
    /* 延滞利息の根拠の一行（欄は変えない） */
    const feeNote = () => {
      if (!feeEl) return;
      const rate = ctx.acc()?.lateRate,
        due = ctx.due ? ctx.due() : null;
      $(P + "-feenote").innerHTML = !due
        ? "元の期日がわからないため請求額を入れる"
        : !rate
          ? "支払い先の設定で遅延損害金の年率を入れると自動"
          : `${baseLab()} ${yen(base())} × 年${rate}% × ${daysBetween(due, payDt())}日（${md(due)}の翌日から）`;
    };
    /* 「自動」の横に自動計算の額（欄の値と違うときだけ）。押すとその額にする */
    const autoShow = (k, v) => {
      const el = $(P + k + "auto");
      if (!el) return;
      const on = v != null && v !== num(k);
      el.hidden = !on;
      el.textContent = on ? Math.round(v).toLocaleString("ja-JP") : "";
      el.setAttribute("aria-label", on ? `自動計算の ${yen(v)} にする` : "");
      el.onclick = () => {
        $(P + k).value = Math.round(v);
        ps();
      };
    };
    /* 内訳の合計と支払総額の差を出し、ボタン1回で合わせられるようにする */
    const ps = () => {
      autoShow("-in", autoIn());
      autoShow("-fee", autoFee());
      feeNote();
      if (debt) {
        $(P + "-prv").textContent = yen(num("-pr"));
        if ($(P + "-bb")) $(P + "-bb").textContent = $(P + "-bb").dataset.v === "" ? "—" : yen(Number($(P + "-bb").dataset.v));
        if ($(P + "-rv")) $(P + "-rv").textContent = yen(rvOf());
        if ($(P + "-aft")) $(P + "-aft").textContent = yen(Math.max(0, balOf() - num("-pr")));
        const box = $(P + "-diff"),
          tot = $(P + "-tot").value === "" ? null : num("-tot"),
          d = tot == null ? 0 : tot - (sumBd() + (feeEl ? num("-fee") : 0));
        box.hidden = !d;
        if (d) {
          const btn = (k, l) => `<button type="button" data-dfix="${k}">${l}に入れる</button>`;
          box.innerHTML = `<div class="dmsg">内訳が支払総額より <b class="num">${yen(Math.abs(d))}</b> ${d > 0 ? "足りません" : "多いです"}</div>
            <div class="dbtns">${btn("-tot", "支払総額")}${btn("-pr", "元金")}${btn("-in", "利息")}${$(P + "-oth").closest(".vr").hidden ? "" : btn("-oth", "当月利用分")}${$(P + "-rent") ? btn("-rent", "家賃") : ""}${feeEl ? btn("-fee", "延滞利息") : ""}</div>`;
          box.querySelectorAll("[data-dfix]").forEach(
            b =>
              (b.onclick = e => {
                e.stopPropagation(); // 支払の一覧の「確定」（data-fix）と取り違えない
                const k = b.dataset.dfix,
                  v = k === "-tot" ? num(k) - d : num(k) + d;
                if (v < 0) return toast("その欄だけでは合わせられません（マイナスになります）");
                $(P + k).value = v;
                ps();
              }),
          );
        }
      } else $(P + "-sum").innerHTML = yen(base() + (feeEl ? num("-fee") : 0));
      fmtPaint(P);
      ctx.onChange && ctx.onChange();
    };
    /* 開いたとき：空の利息・延滞利息だけ自動計算の額を入れる */
    if (debt && $(P + "-in").value === "" && autoIn() != null) $(P + "-in").value = autoIn();
    if (feeEl && feeEl.value === "" && autoFee() != null) feeEl.value = autoFee();
    ["-tot", "-pr", "-in", "-oth", "-rent", "-amt", "-fee"].forEach(k => $(P + k) && $(P + k).addEventListener("input", ps));
    ctx.dateEl && ctx.dateEl.addEventListener("change", ps);
    ctx.payDateEl && ctx.payDateEl.addEventListener("change", ps);
    ps();
  }
  /* 金額の欄：入力していないときは「16,000」のように3けた区切りで見せる（欄は数字のまま。電卓もそのまま使える） */
  const FMT_KEYS = ["-tot", "-pr", "-in", "-oth", "-rent", "-fee", "-amt"];
  /* 金額の欄にカンマ区切りを重ねて出す（支払のシートと支払い先の設定） */
  const fmtKeys = P => (P === "a" ? ["-bal", "-lim", "-pp", "-ss", "-sd", "-pay", "-extra", "-cfee"] : P === "c" ? ["-amt", "-fee"] : FMT_KEYS);
  function fmtWire(P) {
    fmtKeys(P).forEach(k => {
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
    fmtKeys(P).forEach(k => {
      const el = $(P + k);
      if (!el || !el.parentNode.classList.contains("yfmt")) return;
      el.parentNode.dataset.v = el.value === "" || isNaN(el.value) ? "" : Number(el.value).toLocaleString("ja-JP");
    });
  }
  /* 保存前の確認：内訳が支払総額と合わなければ、1回目はボタンの文字を変えて止める */
  /* 保存前の確認：内訳が支払総額と合わなければ止めて、差の欄に「差があるまま保存」を出す（go：そのまま保存する処理） */
  function moneyOk(P, go) {
    const box = $(P + "-diff");
    if (!box || box.hidden) return true;
    if (!box.querySelector("[data-dforce]")) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "u-btn sm pri danger dforce";
      b.dataset.dforce = "1";
      b.textContent = "差があるまま保存";
      b.onclick = e => {
        e.stopPropagation();
        go();
      };
      box.appendChild(b);
    }
    box.scrollIntoView({ block: "center", behavior: "smooth" });
    toast("内訳と支払総額が合っていません。合わせるか「差があるまま保存」を押してください");
    return false;
  }
  function moneyRead(P) {
    const feeEl = $(P + "-fee"),
      fee = feeEl ? Number(feeEl.value) || 0 : 0,
      fx = feeEl ? { lateFee: fee } : {};
    if ($(P + "-tot")) {
      const use = Number($(P + "-oth").value) || 0,
        rent = $(P + "-rent") ? Number($(P + "-rent").value) || 0 : 0,
        other = use + rent,
        interest = Number($(P + "-in").value) || 0,
        principal = Number($(P + "-pr").value) || 0,
        tot = numOrNull($(P + "-tot").value),
        rv = Number($(P + "-rv")?.dataset.v) || 0;
      
      return { amount: tot ?? principal + interest + other + fee, balanceBefore: $(P + "-bb") ? ($(P + "-bb").dataset.v === "" ? null : Number($(P + "-bb").dataset.v) + rv) : undefined, other, ...($(P + "-rent") ? { otherRent: rent, otherUse: use } : {}), ...($(P + "-rv") ? { toRevo: rv } : {}), interest, principal, ...fx };
    }
    return { amount: (numOrNull($(P + "-amt").value) || 0) + fee, ...fx };
  }

  /* ---------- 支払う ---------- */
  /* 延滞分の振込先（支払い先の設定で登録）。項目ごとにコピーできる */
  function bankHTML(it, a) {
    if (it.kind !== "late" || !a) return "";
    const v = [a.bankName, a.bankBranch, [a.bankType, a.bankNo].filter(Boolean).join(" "), a.bankHolder, a.bankMemo].filter(Boolean).map(esc);
    return `<div class="bank${v.length ? "" : " empty"}"><b>振込先</b><span class="bv">${v.length ? v.join("　") : "未登録"}</span><button class="u-btn sm txt" data-editacc="${esc(it.accountId)}">${v.length ? "編集" : "登録"}</button></div>`;
  }
  /* 支払後の残高と、完済までの回数の見込み（返済中の支払い先） */
  function payAfter(it) {
    const el = $("e-after"),
      a = S.accounts[$("e-acc").value];
    if (!el) return;
    el.hidden = !isDebt(a) || it.status === "paid";
    if (el.hidden || !$("e-pr")) return;
    const pr = Number($("e-pr").value) || 0;
    const before = $("e-bb") && $("e-bb").dataset.v !== "" ? Number($("e-bb").dataset.v) + (Number($("e-rv")?.dataset.v) || 0) : a.balance || 0;
    const left = monthsLeftAfter({ id: a.id || $("e-acc").value, ...a }, pr, it.id);
    el.innerHTML = before - pr <= 0 ? `<span class="big2">🎉 この支払で完済です！</span>` : `<span>完済まで <b class="ok">あと${left.months}ヶ月</b>${left.end ? `（${ymLabel(ymOf(left.end))}）` : ""}</span>`;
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
    if (it.status === "paid" && hasBal(a) && it.principal) {
      S.accounts[it.accountId] = { ...a, balance: (a.balance || 0) + it.principal };
      acc = true;
    }
    const ym = putItem(nit);
    render();
    toast(`${esc(nameOf(it))} を未払に戻しました`, sn);
    await Promise.all([
      chainSave([it.accountId], [ym]),
      saveMonth(ym),
      acc ? saveAcc(it.accountId) : null,
    ]);
  }

  /* ---------- 延滞：支払を払う予定の日へ移し、延滞の印（kind late）と元の期日（dueDate）・元の月（bm）を付けるだけ ---------- */
  /* 払う予定の日の初め：元の期日の翌月の支払日 */
  function lateDef(it) {
    const due = dueOf(it) || it.date,
      a = it.accountId && S.accounts[it.accountId];
    const nym = addMonths(ymOf(due), 1);
    const [y, m] = nym.split("-").map(Number);
    return a ? bizDay(`${nym}-${pad(Math.min(a.payDay || DEFAULT_ACC_DAY, daysIn(y, m)))}`) : payday(addMonths(periodOf(due), 1));
  }
  async function deferItem(id, date, memo) {
    const f = findItem(id);
    if (!f || !date) return void ($("d-date") && $("d-date").focus());
    const it = f.it;
    const sn = snapOf([f.ym, ymOf(date)]);
    const n = { ...it, kind: "late", dueDate: dueOf(it) || it.date, bm: bmOf(it), date, memo: memo ?? it.memo };
    delete n._m;
    dropItem(it.id);
    const ym = putItem(n);
    closeSheet();
    render();
    toast(`${esc(nameOf(it))} を延滞にして、${md(date)} に払う予定にしました`, sn);
    await saveMonths([...new Set([f.ym, ym])]);
  }
  /* 延滞を取り消す：元の期日に戻す（延滞利息も消す） */
  async function undefer(id) {
    const f = findItem(id);
    if (!f || f.it.kind !== "late") return;
    const it = f.it;
    if (it.status === "paid") return toast("支払済のため、取り消せません");
    const date = it.dueDate || it.date;
    const sn = snapOf([f.ym, ymOf(date)]);
    const n = { ...it, kind: "normal", date, amount: Math.max(0, (it.amount || 0) - (it.lateFee || 0)) };
    ["_m", "dueDate", "lateFee"].forEach(k => delete n[k]);
    dropItem(it.id);
    const ym = putItem(n);
    render();
    toast(`${esc(nameOf(it))} の延滞を取り消しました`, sn);
    await saveMonths([...new Set([f.ym, ym])]);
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
    closeSheet();
    render();
    toast(`${esc(nameOf(it))} をスキップしました`, sn);
    await saveMonth(ym);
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
    closeSheet();
    render();
    toast(`${esc(nameOf(it))} のスキップを取り消しました`, sn);
    await saveMonth(ym);
  }

  /* ---------- 削除 ---------- */
  async function deleteItem(id) {
    const f = findItem(id);
    if (!f) return;
    const it = f.it;
    const sn = snapOf([f.ym], [it.accountId]);
    const ym = dropItem(it.id);
    let acc = false;
    if (it.status === "paid" && hasBal(S.accounts[it.accountId]) && it.principal) {
      const oa = S.accounts[it.accountId];
      if (oa) {
        S.accounts[it.accountId] = { ...oa, balance: (oa.balance || 0) + it.principal };
        acc = true;
      }
    }
    closeSheet();
    render();
    toast(`${esc(nameOf(it))} を削除しました`, sn);
    await Promise.all([
      chainSave([it.accountId], [ym]),
      saveMonth(ym),
      acc ? saveAcc(it.accountId) : null,
    ]);
  }

  /* ---------- 支払の追加・編集 ---------- */
  /* 支払のシート（1つだけ）：予定日・支払方法・支払い先・表示名・金額・メモをまとめて直す。
     未払なら上で仮／確定を切り替え、下で「支払済にする」。払えないときは「延滞にする」「スキップ」。opt.fix：確定を選んだ状態で開く */
  function editItem(id, opt = {}) {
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
        };
    const plan = !!f && it.status === "planned";
    const ctx = { f, it, plan, fixed: plan ? !!it.fixed || !!opt.fix : !!it.fixed, accChangedTo: null, moneyDirty: false };
    openSheet(editItemHTML(ctx), () => {
      const mountMoney = m => {
        $("e-money").innerHTML = moneyFlat("e", { rentK: hasRent(S.accounts[$("e-acc")?.value] || S.accounts[it.accountId]), ...m }, "") + `<div class="after" id="e-after" hidden></div>`;
        moneyWire("e", {
          id: () => it.id,
          acc: () => (S.accounts[$("e-acc").value] ? { id: $("e-acc").value, ...S.accounts[$("e-acc").value] } : null),
          date: () => $("e-date").value,
          bal: () =>
            ctx.accChangedTo
              ? S.accounts[$("e-acc").value]?.balance
              : (it.balanceBefore ?? (S.accounts[$("e-acc").value]?.balance || 0) + (it.status === "paid" ? it.principal || 0 : 0)),
          dateEl: $("e-date"),
          due: () => (it.kind === "late" ? dueOf(it) : null), // 延滞した支払だけ（予定日を動かしても延滞にはしない）
          payDate: () => ($("e-pdate") && $("e-pdate").value) || it.date,
          /* 払う日で利息を数えるとき：支払済・「支払う」から開いた・期日を過ぎた未払 */
          actual: () => it.status === "paid" || !!opt.pay || (it.status === "planned" && it.date < today()),
          payDateEl: $("e-pdate"),
          onChange: () => payAfter(it),
        });
      };
      mountMoney(moneyInit(it, S.accounts[it.accountId]));
      payAfter(it);
      $("e-money").closest(".sheet").dataset.calcside = "1"; // PCの電卓はシートの右横に
      /* 上の大きな数字＝支払総額（式の欄が変わるたびに） */
      const big = () => {
        const v = $("e-tot") ? Number($("e-tot").value) || 0 : $("e-sum") ? Number($("e-sum").textContent.replace(/[^\d]/g, "")) || 0 : Number($("e-amt")?.value) || 0;
        $("e-big").textContent = yen(v);
      };
      big();
      ["input", "change", "click"].forEach(ev => $("e-money").addEventListener(ev, () => setTimeout(big)));
      $("e-money").addEventListener("input", () => (ctx.moneyDirty = true));
      $("e-money").addEventListener("click", e => e.target.closest("button") && (ctx.moneyDirty = true)); // 「自動」の額・「◯◯に入れる」も変えたことにする
      $("e-date").addEventListener("change", () => (ctx.moneyDirty = true));
      /* 支払済は予定日を出さず、払った日に合わせる（延滞の元の期日は dueDate に残る） */
      if (it.status === "paid" && $("e-pdate"))
        $("e-pdate").addEventListener("change", () => {
          if (!$("e-pdate").value) return;
          $("e-date").value = $("e-pdate").value;
          $("e-date").dispatchEvent(new Event("change"));
        });
      /* 仮／確定 */
      document.querySelectorAll("#sheetHost [data-efx]").forEach(
        b =>
          (b.onclick = () => {
            ctx.fixed = b.dataset.efx === "1";
            document.querySelectorAll("#sheetHost [data-efx]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
          }),
      );
      /* 支払い先を変えたら、その支払い先の名前・支払方法・金額の入れ方に切り替える */
      $("e-acc").addEventListener("change", e => {
        const a = S.accounts[e.target.value];
        ctx.accChangedTo = e.target.value;
        $("e-catf").hidden = $("e-namef").hidden = !!a;
        if (a && a.method) $("e-me").value = a.method;
        const cur = moneyRead("e");
        const lt = it.kind === "late" ? { late: true, lateFee: null } : {};
        cur.amount -= cur.lateFee || 0;
        let m;
        if (isDebt(a)) {
          /* 元金・利息・支払前残高は、その支払い先の返済予定表のその月（なければ次）の行 */
          const ym = ymOf($("e-date").value || today());
          const r = (S.sched[a.id] || schedule(a)).rows.find(x => !x.fixed && x.bm >= ym) || { principal: 0, interest: 0, before: a.balance || 0 };
          m = { debt: true, balanceBefore: r.before, total: cur.amount && !$("e-tot") ? cur.amount : r.principal + r.interest + (a.extra || 0), other: a.extra || 0, interest: r.interest, principal: r.principal, ...lt };
        } else m = { debt: false, amount: cur.amount || a?.payment || null, ...lt };
        mountMoney(m);
        payAfter(it);
        $("e-big").textContent = yen(Number($("e-tot")?.value || $("e-amt")?.value) || 0);
        const an = $("e-accnote");
        an.hidden = false;
        an.textContent = isDebt(a) ? `金額を「${a.name}」の返済条件で計算し直しました（保存すると反映）` : "支払い先を変えました（金額はそのまま）";
      });
      if ($("e-del")) $("e-del").onclick = e => armed(e.target, "もう一度押すと削除") && deleteItem(it.id);
      $("e-save").onclick = () => moneyOk("e", () => saveItem(ctx)) && saveItem(ctx);
      if ($("e-pay")) $("e-pay").onclick = () => moneyOk("e", () => payItem(ctx)) && payItem(ctx);
      if ($("e-defer")) $("e-defer").onclick = () => deferItem(it.id, $("e-ddate").value, $("e-memo").value);
      if ($("e-skip")) $("e-skip").onclick = e => armed(e.target, "もう一度押すとスキップ") && skipItem(it.id, $("e-memo").value);
    }, true);
  }
  function editItemHTML({ f, it, plan, fixed }) {
    const accs = [["", "（支払い先なし）"], ...accList().map(a => [a.id, a.name])];
    const a = it.accountId && S.accounts[it.accountId];
    const lateBar = f && it.kind === "late" && !it.virt ? `<div class="stbar deferred"><span>! 延滞（${it.dueDate ? `${md(it.dueDate)}の期日 → ` : ""}${md(it.paidDate || it.date)}）</span>${it.status === "paid" ? "" : `<button class="u-btn sm" data-undefer="${it.id}">延滞を取り消す</button>`}</div>` : "";
    const stBar =
      f && it.status === "paid"
        ? `<div class="stbar paid"><span>✓ 支払済 ${it.paidDate ? md(it.paidDate) : ""}・${yen(it.paidAmount ?? it.amount)}</span><button class="u-btn sm" data-unpay="${it.id}">未払に戻す</button></div>${lateBar}`
        : f && it.status === "skipped"
          ? `<div class="stbar skipped"><span>− スキップ${it.skippedAt ? ` ${md(it.skippedAt)}` : ""}</span><button class="u-btn sm" data-unskip="${it.id}">スキップを取り消す</button></div>`
          : lateBar;
    const fx = plan ? `<div class="u-seg efx" role="group" aria-label="金額">${[["0", "仮"], ["1", "確定"]].map(([v, l]) => `<button type="button" data-efx="${v}" aria-pressed="${(v === "1") === fixed}">${l}</button>`).join("")}</div>` : "";
    const t = today();
    const overdue = plan && it.date < t; // 期日を過ぎた未払は「払えないとき」を開いておく
    const cat = CAT[catOf(it)] || CAT.post;
    const sub = f ? `${cat.s}・${periodLabel(periodOf(it.date)).replace(/^\d+年/, "")}の支払い` : "";
    /* 札：日付・振込・引落・支払い先・メモ（押すとその場で選ぶ・打つ）。未払は「払えないとき」も */
    const pill = (lab, body, o = "") => `<label class="epill"${o}>${lab ? `<small>${lab}</small>` : ""}${body}</label>`;
    const pdate = plan || it.status === "paid" ? pill(plan ? "支払済にする日" : "払った日", `<input type="date" class="pin" id="e-pdate" value="${esc(it.paidDate || t)}" max="${t}">`) : "";
    return `<div class="eh"><div class="eh-t"><button class="u-btn icon sm eh-x" data-close="1" aria-label="閉じる"><span class="p">×</span><span class="m">‹</span></button><div class="eh-nm"><b>${f ? esc(nameOf(it)) || "支払" : "支払を追加"}</b>${sub ? `<small>${sub}</small>` : ""}</div>${fx}</div><div class="eh-v"><small>支払総額</small><b class="num" id="e-big"></b></div></div>${stBar}
  <div id="e-money"></div>
  <div class="epills">
    ${pill("予定日", `<input type="date" class="pin" id="e-date" value="${esc(it.date)}">`, it.status === "paid" ? " hidden" : "")}
    ${pdate}
    ${pill("", `<select class="pin" id="e-me" aria-label="振込・引落">${mopt(it.method)}</select>`)}
    ${pill("", `<select class="pin" id="e-acc" aria-label="支払い先">${opt(accs, it.accountId || "")}</select>`)}
    ${pill("", `<input class="pin" id="e-name" placeholder="名前" aria-label="名前" value="${esc(it.accountId ? "" : it.name)}">`, ` id="e-namef"${it.accountId ? " hidden" : ""}`)}
    ${pill("", `<select class="pin" id="e-cat" aria-label="区分">${opt(CAT_SEL.map(c => [c, CAT[c].l]), it.category || "post")}</select>`, ` id="e-catf"${it.accountId ? " hidden" : ""}`)}
    ${pill("", `<input class="pin" id="e-memo" placeholder="メモ" aria-label="メモ" value="${esc(it.memo)}">`, ' data-grow="1"')}
    ${plan ? `<button type="button" class="epill ecant" data-sheetfold="e-cant" aria-expanded="${overdue}">払えないとき<span aria-hidden="true">›</span></button>` : ""}
  </div>
  <div class="recalc-note" id="e-accnote" hidden></div>
  ${plan ? bankHTML(it, a) : ""}
  ${plan ? `<div class="ebox" id="e-cant"${overdue ? "" : " hidden"}><label for="e-ddate">払う予定の日</label><input type="date" id="e-ddate" value="${lateDef(it)}"><button type="button" class="u-btn sm" id="e-defer">延滞にする</button>${it.kind === "late" ? "" : `<button type="button" class="u-btn sm" id="e-skip">スキップ</button>`}</div>` : ""}
  <div class="actions"><div>${f && !it.virt ? `<button class="u-btn txt danger" id="e-del">削除</button>` : '<button class="u-btn txt" data-close="1">やめる</button>'}</div><div><button class="u-btn${plan ? "" : " pri"}" id="e-save">保存</button>${plan ? '<button class="u-btn pri" id="e-pay">支払済にする</button>' : ""}</div></div>`;
  }
  /* シートの中身から支払を作る（保存・支払済にするで共通） */
  function collect(ctx, all) {
    const { f, it } = ctx;
    const date = $("e-date").value;
    const accountId = $("e-acc").value || null;
    const a = accountId && S.accounts[accountId];
    if (ctx.accChangedTo) ctx.moneyDirty = true;
    const money = () => {
      if (f && !ctx.moneyDirty && !all) return {};
      const mv = moneyRead("e");
      return isDebt(a)
        ? { amount: mv.amount, principal: mv.principal, interest: mv.interest, other: mv.other, otherRent: mv.otherRent, otherUse: mv.otherUse, toRevo: mv.toRevo ?? it.toRevo ?? 0, balanceBefore: mv.balanceBefore ?? it.balanceBefore ?? null, ...lateOf(mv) }
        : { amount: mv.amount, principal: null, interest: null, other: null, ...lateOf(mv) };
    };
    const n = {
      ...it,
      name: a ? a.name : $("e-name").value.trim() || "支払",
      accountId,
      category: a ? a.category : $("e-cat").value,
      date,
      ...money(),
      method: $("e-me").value,
      memo: $("e-memo").value,
      kind: it.kind === "late" ? "late" : "normal",
    };
    if (ctx.plan) n.fixed = ctx.fixed;
    if (!all && n.status !== "paid") n.balanceBefore = null; // 未払の支払前残高は返済予定表から
    delete n.bbSet;
    const pd = $("e-pdate")?.value;
    if (n.status === "paid" && pd) n.paidDate = pd > today() ? today() : pd;
    delete n._m;
    if (n.kind !== "late") delete n.lateFee;
    if (f && ymOf(date) !== ymOf(it.date) && n.kind !== "late") delete n.bm; // 延滞は元の月のまま
    return { n, a, accountId };
  }
  /* 保存 */
  async function saveItem(ctx) {
    const { f, it } = ctx;
    if (!$("e-date").value) return void $("e-date").focus();
    const { n, a, accountId } = collect(ctx);
    if (n.status === "paid" && ctx.moneyDirty) n.paidAmount = n.amount;
    const old = f && f.i >= 0 ? f.ym : null;
    const sn = snapOf([old, ymOf(n.date)], [it.accountId, accountId]);
    if (old && old !== ymOf(n.date)) dropItem(it.id);
    if (n.status === "paid" && isFlat(a)) flatPaid(n, a);
    const ym = putItem(n);
    S.period = periodOf(n.date);
    closeSheet();
    FIN.renderAll();
    toast(`${esc(nameOf(n))} を${f ? "保存" : "追加"}しました`, sn);
    await Promise.all([saveMonth(ym), old && old !== ym ? saveMonth(old) : null, chainSave([it.accountId, accountId], [ym, old])]);
  }
  /* 支払済にする：残高は支払の履歴から自動（rechain） */
  async function payItem(ctx) {
    const { f, it } = ctx;
    if (!$("e-date").value) return void $("e-date").focus();
    const { n, a, accountId } = collect(ctx, true);
    const pd = $("e-pdate")?.value || today();
    Object.assign(n, { status: "paid", fixed: true, paidDate: pd > today() ? today() : pd, paidAmount: n.amount });
    if (isDebt(a) && n.balanceBefore == null) n.balanceBefore = it.balanceBefore ?? a.balance;
    if (isFlat(a)) flatPaid(n, a);
    const old = f && f.i >= 0 ? f.ym : null;
    const sn = snapOf([old, ymOf(n.date)], [it.accountId, accountId]);
    if (old && old !== ymOf(n.date)) dropItem(it.id);
    const ym = putItem(n);
    const ch = chainSave([it.accountId, accountId], [ym, old]);
    closeSheet();
    render();
    const na = S.accounts[accountId];
    /* まだ期日超過の支払が残っていれば、次のものをすぐ開けるボタンを付ける（期日の早い順） */
    const nx = allItems().find(i => i.status === "planned" && i.date < today() && i.date >= minDate() && i.id !== n.id);
    const act = nx ? { label: "次の期日超過 ›", fn: () => editItem(nx.id) } : null;
    if (isDebt(a) && na) {
      const inf = na.balance > 0 ? payoffInfo({ id: accountId, ...na }) : null;
      toast(na.balance <= 0 ? `🎉 <b>${esc(na.name)}</b> 完済おめでとうございます！` : `✓ ${esc(na.name)} 支払済。残り <b>${yen(na.balance)}</b>、完済まであと <b>${inf?.months ?? "—"}ヶ月</b>`, sn, act);
    } else toast(`✓ ${esc(nameOf(n))} を支払済にしました`, sn, act);
    await Promise.all([saveMonth(ym), old && old !== ym ? saveMonth(old) : null, ch]);
  }

  /* 1回で支払済にできる支払：確定していて期日が来た（今日まで）・延滞ではない。
     前回の支払日から日割りする支払い先は、利息が払う日で変わるので期日の当日だけ */
  function quickOk(i) {
    if (i.status !== "planned" || !i.fixed || i.kind === "late" || i.virt || i.date > today()) return false;
    const a = i.accountId && S.accounts[i.accountId];
    return !(isDebt(a) && intModeOf(a) === "days" && i.date !== today());
  }
  /* 一覧の「支払った」：確定した額のまま今日払ったことにする（画面は開かない）。知らせから「直す」「元に戻す」 */
  async function quickPay(id) {
    const f = findItem(id);
    if (!f || !quickOk(f.it)) return f && editItem(id, { pay: true });
    const it = f.it,
      a = it.accountId && S.accounts[it.accountId];
    const n = { ...it, status: "paid", fixed: true, paidDate: today(), paidAmount: it.amount };
    delete n._m;
    if (isDebt(a) && n.balanceBefore == null) n.balanceBefore = bbOf(it) ?? a.balance;
    if (isFlat(a)) flatPaid(n, a);
    const sn = snapOf([f.ym, ymOf(n.date)], [it.accountId]);
    const ym = putItem(n);
    const ch = chainSave([it.accountId], [ym]);
    render();
    const na = it.accountId && S.accounts[it.accountId];
    const left = isDebt(a) && na ? (na.balance <= 0 ? "・完済しました 🎉" : `・残り ${yen(na.balance)}`) : "";
    toast(`✓ ${esc(nameOf(n))} ${yen(n.paidAmount)} を支払済にしました${left}`, sn, { label: "直す", fn: () => editItem(n.id) });
    await Promise.all([saveMonth(ym), ch]);
  }

  /* ---------- 支払い先の追加・編集 ---------- */
  /* チャージの記録（後払い・チャージの支払い先）：日付・金額・手数料を足す。請求ごとにまとめて出す。すぐ保存する */
  function openCharges(id) {
    const a = S.accounts[id];
    if (!a) return;
    const paint = () => {
      const list = chargesOf(a)
        .slice()
        .sort((x, y) => (x.date < y.date ? 1 : -1));
      const by = {};
      list.forEach(c => (by[chargeBill(a, c.date)] = by[chargeBill(a, c.date)] || []).push(c));
      $("chList").innerHTML = Object.keys(by).length
        ? Object.keys(by)
            .sort()
            .reverse()
            .map(
              d => `<div class="chg"><div class="chg-h"><span>${md(d)}（${wd(d)}）に請求</span><b class="num">${yen(by[d].reduce((t, c) => t + (c.amount || 0) + (c.fee || 0), 0))}</b></div>${by[d]
                .map(c => `<div class="chr"><span class="chr-d">${md(c.date)}</span><span class="chr-a num">${yen(c.amount)}${c.fee ? `<small>手数料 ${yen(c.fee)}</small>` : ""}</span><button type="button" class="u-btn sm txt danger" data-chdel="${esc(c.id)}">削除</button></div>`)
                .join("")}</div>`,
            )
            .join("")
        : `<p class="mu">まだチャージはありません</p>`;
    };
    /* 保存して「元に戻す」を出す（戻すとシートは閉じる） */
    const save = async (next, msg) => {
      const sn = snapOf([], [id]);
      S.accounts[id] = { ...S.accounts[id], charges: next };
      Object.assign(a, S.accounts[id]);
      paint();
      render();
      toast(msg, sn);
      await saveAcc(id);
    };
    openSheet(
      `<div class="ad-top"><h3>${esc(a.name)} のチャージ</h3><button class="u-btn icon sm soft xbtn" data-close="1" aria-label="閉じる">×</button></div>
  <div class="form af">
    <div class="field"><label for="c-date">チャージした日</label><input type="date" id="c-date" value="${today()}" max="${today()}"></div>
    <div class="field"><label for="c-amt">金額</label><input type="number" id="c-amt" inputmode="numeric"></div>
    <div class="field"><label for="c-fee">手数料</label><input type="number" id="c-fee" inputmode="numeric" value="${a.chargeFee ?? ""}" placeholder="0"></div>
    <div class="field ebtns"><button type="button" class="u-btn pri" id="c-add">追加</button></div>
  </div>
  <div id="chList"></div>
  <div class="actions"><div></div><div><button class="u-btn txt" data-editacc="${id}">支払い先の設定</button></div></div>`,
      () => {
        fmtWire("c");
        paint();
        $("c-add").onclick = () => {
          const amt = Math.round(Number($("c-amt").value) || 0),
            date = $("c-date").value;
          if (!(amt > 0) || !date) return toast("日付と金額を入れてください");
          const c = { id: uid(), date, amount: amt, fee: Math.round(Number($("c-fee").value) || 0) };
          $("c-amt").value = "";
          fmtPaint("c");
          save([...chargesOf(a), c], `${md(date)}のチャージ ${yen(amt)} を記録しました（${md(chargeBill(a, date))}に請求）`);
        };
        $("chList").addEventListener("click", e => {
          const b = e.target.closest("[data-chdel]");
          if (!b || !armed(b, "もう一度押すと削除")) return;
          save(chargesOf(a).filter(c => c.id !== b.dataset.chdel), "チャージを削除しました");
        });
      },
    );
  }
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
      fmtWire("a");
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
      const catOf = () => ($("a-cat") ? $("a-cat").value : a.category);
      const catTgl = () => {
        document.querySelectorAll("#sheetHost .acl").forEach(e => (e.hidden = catOf() === "cardx"));
        document.querySelectorAll("#sheetHost .apost").forEach(e => (e.hidden = catOf() !== "post")); // チャージの手数料は後払い・チャージだけ
      };
      if ($("a-cat")) $("a-cat").addEventListener("change", catTgl);
      catTgl();
      /* 返済のしかたで使わない金額欄は出さない */
      const typeTgl = () => {
        const t = $("a-type") ? $("a-type").value : repayOf(a),
          pr = t === "principal" || t === "slide";
        $("a-ppf").hidden = !pr;
        $("a-payf").hidden = pr;
        if (!$("a-type")) return;
        $("a-ssf").hidden = $("a-sdf").hidden = t !== "slide";
        $("a-ratef").hidden = $("a-imf").hidden = t === "none";
      };
      /* メモは打った分だけ高くなる */
      const memo = $("a-memo"),
        grow = () => ((memo.style.height = ""), memo.scrollHeight > memo.clientHeight && (memo.style.height = memo.scrollHeight + 2 + "px"));
      memo.addEventListener("input", grow);
      grow();
      if ($("a-type")) $("a-type").addEventListener("change", typeTgl);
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
  const INT_MODES = [
    ["cycle", "前月の締め期間で日割り"],
    ["due", "前回の期日から日割り"],
    ["days", "前回の支払日から日割り"],
    ["month", "前月の1日〜末日で日割り（元加）"],
    ["m12", "月割（年利÷12）"],
    ["stmt", "明細の額を入れる"],
  ];
  const LATE_INT = [
    ["both", "払う日まで数える"],
    ["stop", "期日で止める"],
  ];
  const intAuto = a => intModeOf(a) !== "stmt"; // 明細と1円まで合う式だけ自動の額を出す
  const repayOf = a => (a.repayType === "principal" && a.slideStep > 0 && a.slideDown > 0 ? "slide" : a.repayType || "principal");
  const DAY_OPTS = [...Array.from({ length: 30 }, (_, k) => [String(k + 1), k + 1 + "日"]), ["31", "末日"]];
  /* 契約（締め日・支払日・返済方式・年利・利息の計算・遅延損害金）：決まったものなので見るだけ。変えるときは取り込みファイルで */
  const pctOf = v => `${v % 1 ? v : Number(v).toFixed(1)}%`;
  const closeOf = a => (a.category !== "cardx" && a.close ? (a.close >= 31 ? "末日" : a.close + "日") : "");
  const payDayOf = a => `${closeOf(a) ? (a.payOff === 2 ? "翌々月" : "翌月") : "毎月"}${a.payDay || DEFAULT_ACC_DAY}日`;
  function contractRows(a) {
    const t = repayOf(a);
    const amt = t === "principal" || t === "slide" ? a.principalPay : a.payment;
    return [
      closeOf(a) ? ["締め日", closeOf(a)] : null,
      ["支払日", payDayOf(a) + (a.method ? `（${esc(a.method)}）` : "")],
      ["返済方式", (REPAY.find(r => r[0] === t) || [])[1] + (amt && t !== "none" ? `（毎月 ${yen(amt)}）` : "")],
      t === "slide" ? ["残高スライド", `残高 ${yen(a.slideStep)} 減るごとに元金 ${yen(a.slideDown)} 減る`] : null,
      t !== "none" && a.rate != null ? ["年利", pctOf(a.rate)] : null,
      t !== "none" ? ["利息の計算", (INT_MODES.find(m => m[0] === intModeOf(a)) || [])[1] + (a.intAdj ? `（${a.intAdj > 0 ? "＋" : "−"}${yen(Math.abs(a.intAdj))}）` : "")] : null,
      a.lateRate ? ["遅延損害金", "年" + pctOf(a.lateRate)] : null,
      a.lateRate ? ["遅延損害金のもと", (LATE_BASE.find(x => x[0] === lateBaseOf(a)) || [])[1]] : null,
      a.lateRate && t !== "none" ? ["延滞した日の利息", (LATE_INT.find(x => x[0] === lateIntOf(a)) || [])[1]] : null,
    ].filter(Boolean);
  }
  /* 編集の画面の上に契約を札で1行 */
  function contractChips(a) {
    const t = repayOf(a);
    return [closeOf(a) ? closeOf(a) + "締め" : "", payDayOf(a) + "払い", (REPAY.find(r => r[0] === t) || [])[1], t !== "none" && a.rate != null ? "年利" + pctOf(a.rate) : "", a.lateRate ? "遅延損害金" + pctOf(a.lateRate) : ""].filter(Boolean);
  }
  /* 支払い先の編集：ラベル左・値右の一覧。契約の欄は追加のときだけ */
  function editAccountHTML(id, a) {
    const row = (k, lab, inner, cls = "") => `<label class="alr${cls ? " " + cls : ""}"${k ? ` id="${k}f"` : ""}><span>${lab}</span>${inner}</label>`;
    const num = (k, v, ph = "", step = "") => `<input type="number" id="${k}" inputmode="${step ? "decimal" : "numeric"}"${step ? ` step="${step}"` : ""}${ph ? ` placeholder="${ph}"` : ""} value="${v ?? ""}">`;
    const grp = (t, body) => `${t ? `<h4 class="alh">${t}</h4>` : ""}<div class="alg">${body}</div>`;
    /* 契約の欄：追加のときはそのまま、編集のときは「契約を直す」でひらく */
    const contract = `${row("a-cat", "区分", `<select id="a-cat">${opt(CAT_SEL.map(c => [c, CAT[c].l]), a.category)}</select>`)}
    ${row("a-close", "締め日", `<select id="a-close">${opt([["0", "なし"], ...DAY_OPTS], String(a.close || 0))}</select>`, "acl")}
    ${row("a-off", "支払う月", `<select id="a-off">${opt([["1", "翌月"], ["2", "翌々月"]], String(a.payOff || 1))}</select>`, "acl")}
    ${row("a-day", "支払日", `<select id="a-day">${opt(DAY_OPTS, String(Math.min(31, a.payDay || DEFAULT_ACC_DAY)))}</select>`)}
    ${row("a-type", "返済方式", `<select id="a-type">${opt(REPAY, repayOf(a))}</select>`)}
    ${row("a-ss", "残高が減るごと", num("a-ss", a.slideStep, "50000"))}
    ${row("a-sd", "元金の減る額", num("a-sd", a.slideDown, "1000"))}
    ${row("a-rate", "年利（%）", num("a-rate", a.rate, "", "0.1"))}
    ${row("a-im", "利息の計算", `<select id="a-im">${opt(INT_MODES, intModeOf(a))}</select>`)}
    ${row("a-lrate", "遅延損害金（%）", num("a-lrate", a.lateRate, "14.6", "0.1"))}
    ${row("a-lbase", "遅延損害金のもと", `<select id="a-lbase">${opt(LATE_BASE, lateBaseOf(a))}</select>`)}
    ${row("a-lint", "延滞した日の利息", `<select id="a-lint">${opt(LATE_INT, lateIntOf(a))}</select>`)}`;
    const head = id
      ? `<div class="ad-top"><div><small class="ad-cat">${esc(a.name)}</small><h3>編集</h3></div><button class="u-btn icon sm soft xbtn" data-close="1" aria-label="閉じる">×</button></div>
  <div class="actp">${contractChips(a).map(c => `<span>${c}</span>`).join("")}<button type="button" class="u-btn sm txt" data-sheetfold="a-ctr" aria-expanded="false">契約を直す</button></div>
  <div id="a-ctr" hidden>${grp("契約", contract)}</div>`
      : `<div class="ad-top"><h3>支払い先を追加</h3><button class="u-btn icon sm soft xbtn" data-close="1" aria-label="閉じる">×</button></div>
  ${grp("契約", contract)}`;
    return `${head}
  ${grp(
    "",
    `${row("a-name", "名前", `<input id="a-name" value="${esc(a.name)}">`)}
    ${row("a-me", "振込・引落", `<select id="a-me">${mopt(a.method)}</select>`)}`,
  )}
  ${grp(
    "金額",
    `${id && hasChain(id) ? "" : row("a-bal", "いまの残高", num("a-bal", a.balance))}
    ${row("a-pp", "毎月の元金", num("a-pp", a.principalPay))}
    ${row("a-pay", "毎月の支払額", num("a-pay", a.payment))}
    ${row("a-lim", "極度額", num("a-lim", a.limit, "なし"))}
    ${a.extra ? row("a-extra", "一緒に引かれる額", num("a-extra", a.extra)) : ""}
    ${row("a-cfee", "チャージの手数料", num("a-cfee", a.chargeFee, "1回あたり"), "apost")}`,
  )}
  ${grp(
    "延滞時の振込先",
    `${row("a-bk", "金融機関", `<input id="a-bk" value="${esc(a.bankName || "")}">`)}
    ${row("a-br", "支店", `<input id="a-br" value="${esc(a.bankBranch || "")}">`)}
    <div class="alr"><span>口座</span><select id="a-bt" aria-label="種別">${opt([["普通", "普通"], ["当座", "当座"]], a.bankType || "普通")}</select><input id="a-bn" inputmode="numeric" aria-label="口座番号" placeholder="口座番号" value="${esc(a.bankNo || "")}"></div>`,
  )}
  ${grp(
    "",
    `${row("a-memo", "メモ", `<textarea id="a-memo" rows="1">${esc(a.memo)}</textarea>`)}
    ${row("a-act", "有効", `<input type="checkbox" id="a-act" role="switch" ${a.active !== false ? "checked" : ""}>`)}`,
  )}
  <div class="actions"><div>${id ? '<button class="u-btn danger" id="a-del">削除</button>' : ""}</div><div><button class="u-btn txt" data-close="1">やめる</button><button class="u-btn pri" id="a-save">保存</button></div></div>`;
  }
  /* 保存すると、その支払い先の今後の支払予定を作り直す */
  async function saveAccount(id, a) {
    const name = $("a-name").value.trim();
    if (!name) {
      $("a-name").focus();
      return;
    }
    const v = (k, f, def) => ($(k) ? f($(k).value) : def); // 契約の欄は追加のときだけある
    const type = v("a-type", x => x, repayOf(a)),
      cat = v("a-cat", x => x, a.category);
    const d = {
      ...a,
      name,
      category: cat,
      balance: v("a-bal", numOrNull, a.balance),
      extra: v("a-extra", numOrNull, a.extra ?? null),
      rate: v("a-rate", numOrNull, a.rate),
      intMode: v("a-im", x => x, a.intMode),
      repayType: type === "slide" ? "principal" : type,
      principalPay: numOrNull($("a-pp").value),
      slideStep: type === "slide" ? v("a-ss", numOrNull, a.slideStep) : null,
      slideDown: type === "slide" ? v("a-sd", numOrNull, a.slideDown) : null,
      payment: numOrNull($("a-pay").value),
      payDay: v("a-day", numOrNull, a.payDay),
      close: cat === "cardx" ? 0 : v("a-close", x => Number(x) || 0, a.close || 0), // 返済のみのカードは締めない
      payOff: v("a-off", x => (Number(x) === 2 ? 2 : 1), a.payOff || 1),
      chargeFee: cat === "post" ? numOrNull($("a-cfee").value) : null,
      method: $("a-me").value,
      limit: numOrNull($("a-lim").value),
      memo: $("a-memo").value,
      lateRate: v("a-lrate", numOrNull, a.lateRate),
      lateBase: v("a-lbase", x => x, lateBaseOf(a)),
      lateInt: v("a-lint", x => x, lateIntOf(a)),
      bankName: $("a-bk").value.trim(),
      bankBranch: $("a-br").value.trim(),
      bankType: $("a-bt").value,
      bankNo: $("a-bn").value.trim(),
      active: $("a-act").checked,
    };
    delete d.startBalance;
    /* 元金・刻みを変えたときだけ、いまの残高を「毎月返す元金」の基準にする */
    const slSame = a.slideBal > 0 && d.principalPay === a.principalPay && d.slideStep === a.slideStep && d.slideDown === a.slideDown;
    d.slideBal = d.slideStep > 0 && d.slideDown > 0 ? (slSame ? a.slideBal : d.balance || 0) : null;
    const aid = id || "a" + Date.now().toString(36);
    if (!id) d.order = accList().length;
    S.accounts[aid] = d;
    closeSheet();
    render();
    await saveAcc(aid);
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
      kakeiboMaster: typeof MASTER !== "undefined" ? MASTER : null, // 分類・支払い方法
      kakeiboSettings: typeof KS !== "undefined" ? KS : null, // 中分類・つなぎ先・固定費
    };
    const name = "okane-backup-" + today().replace(/-/g, "") + ".json";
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

  /* 書き出したファイルから支払い（支払い先・支払・振込・引落の方法）を戻す。家計簿は変えない。「元に戻す」で読み込む前に戻せる */
  async function importPay(file) {
    let d;
    try {
      d = JSON.parse(await file.text());
    } catch (e) {
      d = null;
    }
    if (d && d.kind === "okane-accounts") return importAcc(d);
    if (!d || typeof d.accounts !== "object" || typeof d.months !== "object") {
      toast("このファイルは読み込めません");
      return;
    }
    const before = snapOf([...Object.keys(S.months), ...Object.keys(d.months)], [...Object.keys(S.accounts), ...Object.keys(d.accounts)]);
    const sn = { m: {}, a: {} };
    Object.keys(before.m).forEach(ym => (sn.m[ym] = d.months[ym] && Array.isArray(d.months[ym].items) ? { items: d.months[ym].items } : null));
    Object.keys(before.a).forEach(id => (sn.a[id] = d.accounts[id] || null));
    if (d.config && Array.isArray(d.config.methods)) {
      S.cfg = { ...S.cfg, methods: d.config.methods };
      saveCfg();
    }
    await restoreSnap(sn, null);
    toast("バックアップから戻しました", before);
  }

  /* 支払い先ごとの正しい値のファイル（kind: "okane-accounts"）を取り込む：
     { kind, from: "2026-09-25", accounts: { id: { 上書きする設定（draws など） } }, items: [{ accountId, date, status, amount, principal, interest, … }] }
     その支払い先の from 以降に保存してある支払を、ファイルの支払に置き換える。設定はファイルにある項目だけ変える。残高はつなぎ直す。「元に戻す」あり */
  function importAcc(d) {
    const from = [d.from || "", minDate()].sort().pop(); // 9/25より前は取り込まない
    const ids = Object.keys(d.accounts || {}).filter(id => S.accounts[id]);
    const only = !Array.isArray(d.items); // items のないファイルは支払い先の設定（契約）だけを上書きする
    const its = (only ? [] : d.items).filter(i => ids.includes(i.accountId) && i.date >= from);
    if (!ids.length) return toast("このファイルの支払い先が見つかりません");
    const rows = ids
      .map(id => {
        const n = its.filter(i => i.accountId === id).length,
          old = allItems().filter(i => i.accountId === id && i.date >= from).length,
          nd = drawsOf(d.accounts[id]).length;
        return `<li><b>${esc(S.accounts[id].name)}</b><span class="num">${only ? "設定だけ" : `支払 ${old}件 → ${n}件`}${nd ? `・借入 ${nd}件` : ""}</span></li>`;
      })
      .join("");
    openSheet(
      `<div class="ad-top"><h3>支払い先ごとに取り込む</h3><button class="u-btn icon sm soft xbtn" data-close="1" aria-label="閉じる">×</button></div>
  <p class="imp-p">${only ? "支払い先の設定を、ファイルの内容に置き換えます" : `${md(from)}（${from.slice(0, 4)}年）より後の支払を、ファイルの内容に置き換えます`}</p>
  <ul class="imp-l">${rows}</ul>
  <div class="actions"><div></div><div><button class="u-btn txt" data-close="1">やめる</button><button class="u-btn pri" id="impGo">取り込む</button></div></div>`,
      () => {
        $("impGo").onclick = async () => {
          const touched = allItems()
            .filter(i => ids.includes(i.accountId))
            .map(i => i._m);
          const sn = snapOf([...touched, ...its.map(i => ymOf(i.date))], ids);
          ids.forEach(id => {
            if (!only)
              allItems()
                .filter(i => i.accountId === id && i.date >= from)
                .forEach(i => dropItem(i.id));
            const a = (S.accounts[id] = { ...S.accounts[id], ...d.accounts[id] });
            its
              .filter(i => i.accountId === id)
              .forEach(i => {
                const n = { kind: "normal", name: a.name, method: a.method || "", category: a.category, ...i, id: uid() };
                if (n.status === "paid" && !n.paidDate) n.paidDate = n.date;
                putItem(n);
              });
            rechain(id);
          });
          closeSheet();
          render();
          toast(`${ids.map(id => esc(S.accounts[id].name)).join("・")} を取り込みました`, sn);
          await Promise.all([saveMonths(Object.keys(sn.m)), ...ids.map(saveAcc)]);
        };
      },
    );
  }

  /* ---------- 設定：収入と給料日、支払方法 ---------- */
  function saveIncomeCfg() {
    const pdIn = numOrNull($("mPayday").value);
    if (pdIn != null && (pdIn < 1 || pdIn > 28)) toast("給料日は1〜28日で入れてください（29日以降は28日にしました）");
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
    if (!e.target.closest(".pay, #st-pay, #pyMon")) return; // 家計簿の部品は kb.js が受け持つ
    if ((!S.db || !S.loaded.m || !S.loaded.a) && e.target.closest(ACT_SEL)) {
      e.stopPropagation();
      toast(S.dbFail ? "データに接続できないため、いまは変更できません" : "接続中です。少し待ってからもう一度押してください");
      return;
    }
    const h = e.target.closest(".fold-h");
    if (h && !e.target.closest("button,input,a")) toggleFold(h.dataset.fold);
    if (e.target.id === "scrim") return askClose(); // シートの外側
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
    /* スマホの支払い先：重なったカードを押すと、そのカードを前に出す */
    const wsel = e.target.closest(".wc:not(.sel)");
    if (wsel && !WIDE.matches && !e.target.closest("button")) {
      S.wsel = wsel.dataset.wsel;
      renderBalance();
      /* 開いたカードが画面の外に出ていたら、見えるところまで動かす */
      const sel = document.querySelector(".wc.sel");
      if (sel) {
        const r = sel.getBoundingClientRect(),
          dock = document.querySelector(".tabbar")?.getBoundingClientRect().top || innerHeight;
        if (r.bottom > dock - 8 || r.top < 60) sel.scrollIntoView({ behavior: "smooth", block: r.height > dock - 80 ? "start" : "center" });
      }
      return;
    }
    const t = e.target.closest("button,[data-editacc],[data-acc],[data-charge],.pr[data-edit],.trow[data-edit]");
    if (!t) return;
    const d = t.dataset;
    /* ヘッダー・通知・シート */
    if (d.close) askClose();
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
    else if (d.pay) editItem(d.pay, { pay: true });
    else if (d.qpay) quickPay(d.qpay);
    else if (d.fix) editItem(d.fix, { fix: true });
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
      editItem(d.edit);
    } else if (d.edetail) editItem(d.edetail);
    /* 支払い先の画面の取引履歴：絞り込み・借入の記録 */ else if (d.txf && S.ad) {
      S.ad.f = d.txf;
      renderAcc();
    } else if (d.drawadd && S.ad) {
      S.ad.form = S.ad.form === "new" ? false : "new";
      renderAcc();
    } else if (d.rvadd && S.ad) {
      S.ad.form = S.ad.form === "rnew" ? false : "rnew";
      S.ad.rsel = null;
      renderAcc();
    } else if (d.rvedit && S.ad) {
      S.ad.form = d.rvedit;
      renderAcc();
    } else if (d.rvid && t.closest(".rvf")) {
      t.closest(".rvf").querySelectorAll(`[data-rvid="${CSS.escape(d.rvid)}"]`).forEach(x => x.setAttribute("aria-pressed", String(x === t)));
      rvSum();
    } else if (d.rvsave && S.ad) {
      saveRevo(d.rvsave);
    } else if (d.dedit && S.ad) {
      S.ad.form = d.dedit;
      renderAcc();
    } else if (d.dcancel && S.ad) {
      S.ad.form = false;
      renderAcc();
    } else if (d.dsave && S.ad) {
      const id = S.ad.id,
        amt = Math.round(Number($("d-amt").value) || 0),
        date = $("d-date").value;
      if (!(amt > 0) || !date) return toast("日付と金額を入れてください");
      S.ad.form = false;
      const l = drawsOf(S.accounts[id]);
      if (d.dsave === "new") saveDraws(id, [...l, { id: uid(), date, amount: amt }], `${md(date)}の借入 ${yen(amt)} を記録しました`);
      else saveDraws(id, l.map(x => (x.id === d.dsave ? { ...x, date, amount: amt } : x)), "借入を直しました");
    } else if (d.ddel && S.ad) {
      if (!armed(t, "もう一度押すと削除")) return;
      const id = S.ad.id;
      S.ad.form = false;
      saveDraws(id, drawsOf(S.accounts[id]).filter(x => x.id !== d.ddel), "借入を削除しました");
    }
    /* 残高と計画・支払い先の画面 */ else if (d.editacc) {
      if (d.fromad) S.backAcc = d.editacc; // 支払い先の画面から開いた編集は、閉じるとその画面に戻る
      editAccount(d.editacc);
    }
    else if (d.charge) openCharges(d.charge);
    else if (d.acc) openSchedule(d.acc);
    else if (t.id === "mAdd" || t.id === "mAccAdd") editAccount(null);
    else if (t.id === "mExport") exportAll();
    else if (t.id === "mImport" || t.id === "mImportA") $("mImportF").click();
    else if (t.id === "mSaveCfg") saveIncomeCfg();
    else if (d.rmm != null) removeMethod(Number(d.rmm));
  });
  document.addEventListener("change", e => {
    if (e.target.id !== "mImportF" || !e.target.files[0]) return;
    importPay(e.target.files[0]);
    e.target.value = "";
  });

  /* ---------- キー：折りたたみ・行は Enter / スペースで開く、Esc で閉じる ---------- */
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      if ($("sheetHost").innerHTML) askClose();
      return;
    }
    if (!e.target.closest?.(".pay")) return;
    const h = e.target.closest?.(".fold-h");
    if (h && (e.key === "Enter" || e.key === " ") && e.target === h) {
      e.preventDefault();
      toggleFold(h.dataset.fold);
    }
    if (e.key === "Enter" && e.target.dataset?.editacc) editAccount(e.target.dataset.editacc);
    if ((e.key === "Enter" || e.key === " ") && e.target.matches?.(".pr,.wc") && (e.target.dataset.edit || e.target.dataset.acc || e.target.dataset.charge)) {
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
     家賃もいっしょに引かれる支払い先（hasRent）は「家賃＋利用分」 */
  const closeOn = (ym, day) => {
    const [y, m] = ym.split("-").map(Number);
    return `${ym}-${pad(Math.min(day, daysIn(y, m)))}`;
  };
  /* カードの締めの区切りはここだけで決める（家計簿のつなぎ先の当月利用分も FIN.pay.cycleOf を使う）
     date を含む締めの区切り {start, end（締め日）, pay（その分を払う日）} */
  function cycleOf(a, date) {
    const ym = ymOf(date);
    let end = closeOn(ym, a.close);
    if (date > end) end = closeOn(addMonths(ym, 1), a.close);
    const s = pd(closeOn(addMonths(ymOf(end), -1), a.close));
    s.setDate(s.getDate() + 1);
    return { start: ds(s), end, pay: closeOn(addMonths(ymOf(end), a.payOff === 2 ? 2 : 1), a.payDay || DEFAULT_ACC_DAY) };
  }
  /* 請求の月 bm に払う分の、使った期間 [はじめ, 締め日] */
  function useRange(a, bm) {
    const c = cycleOf(a, closeOn(addMonths(bm, a.payOff === 2 ? -2 : -1), a.close));
    return [c.start, c.end];
  }
  /* ---------- チャージ（後払い・チャージの支払い先。a.charges [{id, date, amount, fee}]） ----------
     締め（締め日がなければ月末）までのチャージ額＋手数料を合計して、支払う月の支払日に請求する（見込み・仮の予定の額） */
  const chargesOf = a => (a && Array.isArray(a.charges) ? a.charges : []);
  /* ---------- 借入（ローンの支払い先。a.draws [{id, date, amount, memo}]） ----------
     借りた分は残高に足す：支払前残高＝前の支払の「支払前残高 − 元金」＋その間に借りた額（rechain・chainBB）。利息は借りた日で区切る（interestFor）
     その支払の日までに借りた分（from より後・to まで）を足す */
  const drawsOf = a => (a && Array.isArray(a.draws) ? a.draws : []);
  const drawIn = (a, from, to) => drawsOf(a).reduce((t, x) => t + ((!from || x.date > from) && x.date <= to ? x.amount || 0 : 0), 0);
  const chargeAcc = a => ({ ...a, close: a.close > 0 ? a.close : 31 });
  function chargeSum(a, bm) {
    const [s, e] = useRange(chargeAcc(a), bm);
    return chargesOf(a)
      .filter(c => c.date >= s && c.date <= e)
      .reduce((t, c) => t + (c.amount || 0) + (c.fee || 0), 0);
  }
  const chargeBill = (a, date) => cycleOf(chargeAcc(a), date).pay; // そのチャージを払う日
  /* 仮の予定（見込みも）の当月利用分を、つないだ家計簿の締めまでの利用分にする。変えたら true */
  function useFill(a, it) {
    const id = it.accountId || a.id;
    if (!(a.close > 0) || !FIN.kb.useFor || !FIN.kb.linksOf || !FIN.kb.linksOf(id).length) return false;
    if (it.status !== "planned" || it.fixed || it.kind === "late") return false;
    const [s, e] = useRange(a, bmOf(it));
    const v = FIN.kb.useFor(id, s, e);
    const rv = revoOf(it, FIN.kb.useList ? FIN.kb.useList(id, s, e) : []);
    const rentK = hasRent(a);
    const rent = rentK ? rentOf(it) : 0;
    const no = rent + Math.max(0, v - rv); // リボに回した分は当月利用分から引く
    const use = no - rent;
    if ((it.other || 0) === no && (it.toRevo || 0) === rv && (!rentK || it.otherUse === use)) return false;
    it.toRevo = rv;
    it.amount = Math.max(0, (it.amount || 0) - (it.other || 0) + no);
    it.other = no;
    if (rentK) {
      it.otherRent = rent;
      it.otherUse = use;
    }
    return true;
  }
  /* 仮の予定に家計簿の利用分を入れた写し（保存はしない。確定・支払う・保存したときにその額で保存される） */
  function liveOf(it) {
    const a = it.accountId && S.accounts[it.accountId];
    if (!a || it.status !== "planned" || it.fixed || it.kind === "late") return it;
    const c = { ...it };
    useFill(a, c);
    if (!hasBal(a) && chargesOf(a).length) c.amount = chargeSum(a, bmOf(c)); // チャージの合計
    return c;
  }
  /* 家計簿が変わったとき：表示を描き直すだけ（保存しない） */
  let useT = 0;
  function syncUse() {
    clearTimeout(useT);
    useT = setTimeout(syncUseNow, 800);
  }
  function syncUseNow() {
    if (S.loaded.m) render();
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
    cycleOf: (id, date) => (S.accounts[id] ? cycleOf(S.accounts[id], date) : null),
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
    /* 計画（plan.js）で使う */
    fold: { isF, togF, FIC },
    plan: { S, accList, schedule, saveCfg, nextStart, interestFor, incomeOf, CAT, toast, putItem, saveMonth, uid, render, isDebt, hasBal, bizDay, allItems, prOf },
  });

  /* ===================== 読み込み中 =====================
     開いた直後は、端末に残っているクラウドの控え（fromCache）でまず表示する（S.cached）。
     クラウドから届くまでは保存する操作はできない（押すと知らせる） */
  /* クラウドのデータも端末の控えもまだ届いていないときは「読み込み中」 */
  const waiting = () => !S.loaded.m && !S.cached;
  const WAIT = `<div class="pwait" role="status"><span class="pw-dot" aria-hidden="true"></span>読み込み中…</div>`;
  /* つながるまで押せない操作（支払う・確定・追加・編集など） */
  const ACT_SEL = "[data-pay],[data-qpay],[data-fix],[data-edit],[data-add],#mAdd,#mAccAdd,[data-editacc],[data-acc],[data-inc],[data-edetail],[data-adplan]";

  /* ===================== 起動 ===================== */
  S.fold = loadFold();
  try {
  } catch (_) {}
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
        render();
        syncUse();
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
        if (first && (S.view === "home" || S.view === "balance")) enter();
        paintSave();
        FIN.renderAll(); // 月度の選択肢に支払いの月も入れる
        syncUse(); // 家計簿の利用分を当月利用分に（変わったときだけ保存）
      },
      () => status("支払データを読み込めませんでした。", true),
      { meta: true },
    );
    db.doc("config/master").onSnapshot(s => {
      if (s.exists) {
        const c = s.data();
        const before = FIN.currentPeriod();
        S.cfg = { ...S.cfg, ...c, methods: Array.isArray(c.methods) ? [...c.methods] : S.cfg.methods };
        FIN.paydayChanged(before);
        FIN.renderAll();
      }
    });
  })();
})();
