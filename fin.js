/* ===================== 家計簿と支払いの橋渡し =====================
  ・月度（給料日から次の給料日の前日まで）の計算を、明細・グラフ・支払いで共通に使う
    月度の値（キー）は始まる月（"2026-10" ＝ 10月の給料日から11月の給料日の前日まで）。
    画面に出す名前は終わる月で表す（"2026-10" ＝ 2026年11月度。11/25〜12/24 なら12月度）
  ・給料日は支払いの設定（config/master の payday）。土日なら直前の平日
  ・家計簿（kb.js）と支払い（pay.js）は、それぞれ FIN.kb / FIN.pay に呼び出せる関数を置く */
const FIN = {
  CASH: "現金",
  MIN_PERIOD: "2026-09", // 支払いの月度の切り替えでさかのぼれるいちばん前（9/25〜）
  KB_MIN: "2026-09", // 家計簿の月度でさかのぼれるいちばん前（9/25〜の10月分の生活費）
  paydayNum: () => 25, // 給料日（支払いの設定が読めたら pay.js が差し替える）
  period: null, // 表示中の月度 "YYYY-MM"
  kb: {},
  pay: {},
};
(() => {
  const pad = n => String(n).padStart(2, "0");
  const ds = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const pd = s => {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d || 1);
  };
  const addMonths = (ym, n) => {
    const [y, m] = ym.split("-").map(Number);
    const d = new Date(y, m - 1 + n, 1);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1);
  };
  /* その月の給料日（土日なら直前の平日） */
  FIN.paydayOf = ym => {
    const [y, m] = ym.split("-").map(Number);
    const d = new Date(y, m - 1, Math.min(FIN.paydayNum(), new Date(y, m, 0).getDate()));
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    return ds(d);
  };
  /* 日付の月度。明細の件数ぶん呼ぶので、給料日ごとに覚えておく */
  const memo = new Map();
  FIN.periodOf = date => {
    const k = FIN.paydayNum() + "|" + date;
    let p = memo.get(k);
    if (p === undefined) {
      const ym = date.slice(0, 7);
      p = date >= FIN.paydayOf(ym) ? ym : addMonths(ym, -1);
      if (memo.size > 20000) memo.clear();
      memo.set(k, p);
    }
    return p;
  };
  FIN.inPeriod = (date, p) => FIN.periodOf(date) === p;
  /* 月度の最初の日と最後の日 [YYYY-MM-DD, YYYY-MM-DD] */
  FIN.periodRange = p => {
    const s = FIN.paydayOf(p);
    const e = pd(FIN.paydayOf(addMonths(p, 1)));
    e.setDate(e.getDate() - 1);
    return [s, ds(e)];
  };
  FIN.periodDays = p => {
    const [s, e] = FIN.periodRange(p);
    return Math.round((pd(e) - pd(s)) / 864e5) + 1;
  };
  /* 月度の何日目か（0から） */
  FIN.dayIndex = (date, p) => Math.round((pd(date) - pd(FIN.periodRange(p)[0])) / 864e5);
  FIN.dateAt = (p, k) => {
    const d = pd(FIN.periodRange(p)[0]);
    d.setDate(d.getDate() + k);
    return ds(d);
  };
  /* 月度の名前。期間は同じ（給料日から次の給料日の前日）で、用途で呼び方を変える
     家計簿は終わる月の「生活費」："2026-11"（11/25〜12/24）→ 2026年12月分（見出しは「12月分の生活費」）
     支払いは始まる月の「支払い」："2026-11"（11/25〜12/24）→ 2026年11月分（見出しは「11月分の支払い」） */
  FIN.periodLabel = p => {
    const [y, m] = addMonths(p, 1).split("-");
    return y + "年" + Number(m) + "月分";
  };
  FIN.payPeriodLabel = p => {
    const [y, m] = p.split("-");
    return y + "年" + Number(m) + "月分";
  };
  FIN.periodNum = p => Number(addMonths(p, 1).slice(5)); // 月度の名前の月の数字
  FIN.today = () => ds(new Date());
  FIN.currentPeriod = () => FIN.periodOf(FIN.today());
  FIN.addMonths = addMonths;
  FIN.monthsBetween = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
  FIN.pad = pad;
  FIN.ds = ds;
  FIN.pd = pd;
  FIN.period = FIN.currentPeriod(); // 家計簿・グラフの月度
  FIN.payPeriod = null; // 支払い・残高と計画の月度（家計簿とは別。null はまだ決めていない）

  /* 給料日が変わったら、いまの月度を見ていた場合はいまの月度に合わせ直す */
  FIN.paydayChanged = before => {
    if (FIN.period === before) FIN.period = FIN.currentPeriod();
    if (FIN.payPeriod === before) FIN.payPeriod = null;
  };
  /* 両方の画面を描き直す */
  FIN.renderAll = () => {
    FIN.kb.render && FIN.kb.render(true);
    FIN.pay.render && FIN.pay.render();
  };
})();
