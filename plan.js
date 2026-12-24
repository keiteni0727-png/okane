/* ===================== 計画：収支・早く返す・見通し・月ごと =====================
  支払い ＞ 計画。上の帯に すべて完済・利息の合計（早く返す・補填を入れていれば早まる月数）
  ・収支：いまの月度から12か月の 手取り − 支払い − 生活費（flow.js）と、毎月の返済が軽くなる月
  ・早く返す：毎月いくら上乗せするかと順番（利息が高い順・残高が少ない順）だけ決めると、支払い先への割り当てを自動で計算する（boostOf）
  ・見通し：完済までの目標・残高の減り方・支払い先ごとの完済
  ・月ごと：月を選んで残るお金を見る、支払い先を押して補填（その月だけ／その月から毎月）
  保存は設定（config/master の plan {extras 補填, living 生活費, boost 早く返す}）なので、PCとスマホで同じ
  計算は支払いの返済予定表（pay.js の schedule）と同じ。上乗せの分だけ、その月の元金を増やす
  ・月は支払いの月度（給料日〜次の給料日の前日。キーは始まる月、名前は「11月分」）。支払がどの月度に入るかは FIN.flow.cashP
  ・残るお金は flow.js と同じ計算（家賃・定額・カードの当月利用分・個人への返済もすべて入れる）から、計画の上乗せ分を引いたもの */
(() => {
  const $ = id => document.getElementById(id);
  const esc = U.esc;
  const yen = v => (v == null || isNaN(v) ? "—" : (v < 0 ? "-¥" : "¥") + Math.abs(Math.round(v)).toLocaleString("ja-JP"));
  const man = v => (Math.abs(v) >= 10000 ? (Math.round(v / 1000) / 10).toLocaleString("ja-JP") + "万" : yen(v));
  const ymLabel = ym => `${ym.slice(0, 4)}年${Number(ym.slice(5))}月`;
  const ymShort = ym => `${Number(ym.slice(5))}月分`; // 月度の短い名前（支払いと同じく始まる月）
  const md = s => `${Number(s.slice(5, 7))}/${Number(s.slice(8))}`;
  /* 見通しのグラフの期間：12・36・60か月か、完済まで（all） */
  const RNG = [["12", "1年"], ["36", "3年"], ["60", "5年"], ["all", "完済まで"]];
  const st = { amt: 0, acc: null, ym: null, rng: "36" };

  const monthsBetween = FIN.monthsBetween;
  const P = () => FIN.pay.plan;
  const cfgPlan = () => {
    const c = P().S.cfg;
    return { extras: [], living: 0, ...(c.plan || {}) };
  };
  /* 補填：その支払い先・その月の上乗せ額（毎月の分も足す） */
  const extraFn = (extras, id) => ym =>
    extras.filter(x => x.acc === id && (x.every ? ym >= x.ym : ym === x.ym)).reduce((t, x) => t + (x.amt || 0), 0);

  /* ---------- 計算 ----------
     project(計画 {extras, boost})：支払い先ごとの月の返済。計画なし（null）は、いまの条件のまま。同じ計画は1回だけ計算する（支払いが変わったら reset） */
  const memo = new Map();
  const reset = () => memo.clear();
  function project(plan) {
    const extras = (plan && plan.extras) || [],
      boost = (plan && plan.boost && plan.boost.amt > 0 && plan.boost) || null;
    const k = JSON.stringify([extras, boost]);
    if (!memo.has(k)) memo.set(k, projectBy(extras, boost ? boostOf(extras, boost) : {}));
    return memo.get(k);
  }
  /* 早く返す：毎月の上乗せ amt を、順番（by: rate 利息が高い順・bal 残高が少ない順）の先頭から当てる。roll：完済した支払い先の返済額も次に回す。
     次の月度から。利息のある支払い先だけ。完済の月が変わると回せる額も変わるので、落ち着くまで計算し直す。返す値 {支払い先: {月度: 上乗せ}} */
  function boostOf(extras, b) {
    const base = projectBy(extras, {}),
      p = P(),
      start = FIN.addMonths(FIN.currentPeriod(), 1);
    const ord = base.cols
      .filter(c => p.isDebt(c.a) && (c.a.balance || 0) > 0)
      .sort((x, y) => (b.by === "bal" ? x.a.balance - y.a.balance || (y.a.rate || 0) - (x.a.rate || 0) : (y.a.rate || 0) - (x.a.rate || 0) || x.a.balance - y.a.balance));
    if (!ord.length) return {};
    /* その支払い先のふつうの返済額（完済した後は、完済の前の月の額） */
    const reg = (c, m) => {
      if (c.by[m] && m !== c.endP) return c.by[m].pay;
      const ks = Object.keys(c.by).sort().filter(x => x !== c.endP);
      return c.by[ks[ks.length - 1]]?.pay || 0;
    };
    const lastM = FIN.addMonths(base.months[base.months.length - 1] || start, 12);
    let res = {},
      ends = {},
      sig = "";
    ord.forEach(c => (ends[c.a.id] = c.endP));
    for (let n = 0; n < 6; n++) {
      const pool = {};
      for (let m = start; m <= lastM; m = FIN.addMonths(m, 1)) pool[m] = b.amt + (b.roll === false ? 0 : ord.reduce((t, c) => t + (ends[c.a.id] && m > ends[c.a.id] ? reg(c, m) : 0), 0));
      res = {};
      const nx = {};
      for (const c of ord) {
        const give = { ...pool };
        const q = projectBy(extras, { [c.a.id]: give }, [c.a.id]).cols[0];
        const end = q && q.endP;
        nx[c.a.id] = end;
        res[c.a.id] = {};
        for (const m in pool) {
          if (end && m > end) continue;
          res[c.a.id][m] = pool[m];
          pool[m] = end === m ? Math.max(0, reg(c, m) + pool[m] - q.by[m].pay) : 0; // 完済の月に余った分は次へ
        }
      }
      ends = nx;
      const s2 = JSON.stringify(nx);
      if (s2 === sig) break;
      sig = s2;
    }
    return res;
  }
  /* 月度 m の上乗せの合計（計画あり − いまの条件のまま） */
  const totOf = (pj, m) => pj.cols.reduce((t, c) => t + (c.by[m]?.pay || 0), 0);
  const addOf = m => totOf(project(cfgPlan()), m) - totOf(project(null), m);
  function projectBy(extras, boosts, only) {
    const p = P();
    const cur = FIN.currentPeriod();
    /* 払う日の月度。期日を過ぎた未払はいまの月度に入れる */
    const pOf = d => {
      const k = FIN.periodOf(d);
      return k < cur ? cur : k;
    };
    /* いまの月度にもう払った支払と、支払予定に足した繰上げ返済（上乗せの分はもう予定に入っているので引く） */
    const paid = {},
      pre = {};
    p.allItems()
      .filter(i => i.prepay && i.accountId)
      .forEach(i => {
        const k = FIN.flow.cashP(i);
        if (k) (pre[i.accountId] ||= {})[k] = (pre[i.accountId]?.[k] || 0) + (i.principal || 0);
      });
    const exOf = id => k => Math.max(0, extraFn(extras, id)(k) + (boosts[id]?.[k] || 0) - (pre[id]?.[k] || 0));
    p.allItems()
      .filter(i => i.status === "paid" && i.accountId && FIN.flow.cashP(i) === cur)
      .forEach(i => (paid[i.accountId] = paid[i.accountId] || []).push(i));
    const accs = p
      .accList()
      .filter(a => a.active !== false && (!only || only.includes(a.id)) && a.category !== "personal" && ((a.balance || 0) > 0 || (p.hasBal(a) && paid[a.id])));
    const cols = accs.map(a => {
      const by = {};
      const add = (k, pay, pr, int, before, after) => {
        const o = (by[k] = by[k] || { pay: 0, pr: 0, int: 0, before });
        o.pay += pay;
        o.pr += pr;
        o.int += int;
        o.after = after;
      };
      if (p.hasBal(a)) {
        (paid[a.id] || []).forEach(i => {
          const pr = p.prOf(i, a),
            int = (i.interest || 0) + (i.lateFee || 0);
          add(cur, pr + int, pr, int, i.balanceBefore ?? null, a.balance || 0);
        });
        const ex = exOf(a.id);
        const s = p.schedule(a, { extra: (ym, d) => ex(pOf(d)) });
        s.rows.forEach(r => add(pOf(r.date), r.payment, r.principal, r.interest, r.before, r.after));
        const last = s.rows[s.rows.length - 1];
        const lp = (paid[a.id] || []).slice(-1)[0];
        const endD = last ? (last.after === 0 ? last.date : null) : (a.balance || 0) <= 0 && lp ? lp.date : null;
        return { a, by, endD, end: endD && endD.slice(0, 7), endP: endD && pOf(endD), int: s.rows.reduce((t, r) => t + r.interest, 0), stalled: s.stalled };
      }
      /* 返済方式のない支払い先で残高があるもの：残高がなくなるまで毎月同じ額 */
      let bal = a.balance || 0,
        ym = cur,
        endD = null;
      for (let n = 0; n < 600 && bal > 0; n++, ym = FIN.addMonths(ym, 1)) {
        const [y, m] = ym.split("-").map(Number);
        const d = p.bizDay(`${ym}-${String(Math.min(a.payDay || 27, new Date(y, m, 0).getDate())).padStart(2, "0")}`);
        if (d < FIN.periodRange(cur)[0]) continue;
        const k = pOf(d);
        const pay = Math.min(bal, (a.payment || 0) + exOf(a.id)(k));
        if (pay <= 0) break;
        add(k, pay, pay, 0, bal, bal - pay);
        bal -= pay;
        endD = d;
      }
      return { a, by, endD: bal <= 0 ? endD : null, end: bal <= 0 && endD ? endD.slice(0, 7) : null, endP: bal <= 0 && endD ? pOf(endD) : null, int: 0 };
    });
    /* 早く完済する支払い先から左に並べる */
    cols.sort((x, y) => ((x.endP || "9999") < (y.endP || "9999") ? -1 : (x.endP || "9999") > (y.endP || "9999") ? 1 : 0));
    const months = [...new Set(cols.flatMap(c => Object.keys(c.by)))].sort();
    const lastC = cols.reduce((m, c) => (c.endP && (!m || c.endP > m.endP) ? c : m), null);
    /* 実際に上乗せした額：完済の月は残高までなので、前の月のふつうの返済額との差まで */
    const exAt = (id, m) => {
      const c = cols.find(c => c.a.id === id && c.by[m]);
      const ex = c ? exOf(id)(m) : 0;
      if (!ex || m !== c.endP) return ex;
      const pm = FIN.addMonths(m, -1);
      return Math.max(0, Math.min(ex, c.by[m].pay - (c.by[pm] ? c.by[pm].pay - exOf(id)(pm) : 0)));
    };
    return { cols, months, exAt, last: lastC ? lastC.end : null, lastP: lastC ? lastC.endP : null, int: cols.reduce((t, c) => t + c.int, 0), stalled: cols.filter(c => c.stalled) };
  }
  /* 見せる月度ぶんのお金の流れ（flow.js）。left は計画の上乗せも引いた残り */
  let fl = {};
  const loadFlow = ms => (fl = ms.length ? FIN.flow.range(ms[0], ms[ms.length - 1]) : {});
  const leftOf = m => (fl[m] ? fl[m].left - addOf(m) : 0);

  /* ---------- 描画：帯に結果、下は切り替えで1つずつ ---------- */
  const COL = { card: "var(--c-card)", loan: "var(--c-loan)", other: "var(--c-other)", personal: "var(--c-personal)" };
  const TABS = [["flow", "収支"], ["boost", "早く返す"], ["sum", "見通し"]];
  function render() {
    const el = $("planBox");
    if (!el) return;
    const plan = cfgPlan();
    const base = project(null),
      now = project(plan);
    const has = plan.extras.length > 0 || !!(plan.boost && plan.boost.amt > 0);
    const early = base.lastP && now.lastP ? monthsBetween(now.lastP, base.lastP) : 0;
    const debts = now.cols;
    if (!st.acc || !debts.find(c => c.a.id === st.acc)) st.acc = (debts.slice().sort((x, y) => (y.a.rate || 0) - (x.a.rate || 0))[0] || {}).a?.id || null;
    if (P().S.view === "plan") $("pyHero").innerHTML = debts.length ? `<div class="bh-l"><small>すべて完済${now.lastP ? `（あと${monthsBetween(FIN.currentPeriod(), now.lastP)}ヶ月）` : ""}</small><b class="bh-big">${now.last ? ymLabel(now.last) : "見込みなし"}</b></div><div class="bh-kv"><span><small>利息の合計</small><b class="num">${yen(now.int)}</b></span>${early > 0 ? `<span><small>早まる</small><b class="num">${early}ヶ月</b></span>` : ""}</div>` : "";
    const tab = st.ptab || "flow";
    loadFlow(now.months);
    const body = {
      flow: () => `<div class="pv-two">${FIN.flow.yearHTML(addOf)}<div class="panel pv-drop"><div class="panel-h"><h2>毎月の返済が軽くなる月</h2></div>${dropHTML(now)}</div></div>`,
      boost: () => boostHTML(base, now, plan),
      sum: () => `${P().goalHTML(P().goalData(now))}<div class="pv-two"><div class="panel pv-chart"><div class="panel-h"><h2>借金の残高の減り方</h2><span class="note">${has ? '<i class="lg base"></i>いまのまま <i class="lg now"></i>計画' : ""}</span></div><div class="pv-rng">${RNG.map(([k, l]) => `<button type="button" class="u-chip${st.rng === k ? " on" : ""}" aria-pressed="${st.rng === k}" data-pvrng="${k}">${l}</button>`).join("")}</div>${chartSVG(base, now, has)}</div><div class="panel pv-tl"><div class="panel-h"><h2>支払い先ごとの完済</h2><span class="note">早い順</span></div>${timelineHTML(base, now, has)}</div></div>`,
    }[tab];
    el.innerHTML = `<nav class="pv-tabs" aria-label="計画の画面">${TABS.map(([k, l]) => `<button type="button" data-pvtab="${k}" aria-current="${tab === k ? "page" : "false"}">${l}</button>`).join("")}</nav>
    ${now.stalled.length ? `<div class="warnbox">${now.stalled.map(c => esc(c.a.name)).join("・")} は返済額が利息以下のため、残高が減りません。</div>` : ""}
    ${body()}`;
  }
  /* ---------- 早く返す：毎月の上乗せと順番だけ決める ---------- */
  function boostHTML(base, now, plan) {
    const b = { amt: 0, by: "rate", roll: true, ...(plan.boost || {}) };
    const debts = now.cols.filter(c => P().isDebt(c.a) && c.a.balance > 0);
    if (!debts.length) return `<div class="panel"><div class="empty">利息のある支払い先はありません</div></div>`;
    /* 上乗せできる額：次の月度から1年で、上乗せの前に残るお金がいちばん少ない月（手取りと生活費を入れたとき） */
    const cur = FIN.currentPeriod(),
      base0 = project({ extras: plan.extras });
    const yr = Object.values(FIN.flow.range(FIN.addMonths(cur, 1), FIN.addMonths(cur, 12)));
    const ok = yr[0].income > 0 && plan.living > 0;
    const room = ok ? Math.max(0, Math.floor(Math.min(...yr.map(f => f.left - (totOf(base0, f.p) - totOf(base, f.p)))) / 1000) * 1000) : null;
    const q = [...new Set([5000, 10000, 20000, 30000, ...(room > 0 ? [room] : [])])].sort((x, y) => x - y);
    const both = b.amt > 0 || plan.extras.length > 0;
    const early = base.lastP && now.lastP ? monthsBetween(now.lastP, base.lastP) : 0;
    const dEnd = pj => pj.cols.filter(c => P().isDebt(c.a) && c.endP).map(c => c.endP).sort().pop(); // 利息のある借金がなくなる月
    const e0 = dEnd(base),
      e1 = dEnd(now);
    const rows = debts
      .slice()
      .sort((x, y) => ((x.endP || "9999") < (y.endP || "9999") ? -1 : (x.endP || "9999") > (y.endP || "9999") ? 1 : 0))
      .map((c, k) => {
        const o = base.cols.find(x => x.a.id === c.a.id),
          e = c.endP && o?.endP ? monthsBetween(c.endP, o.endP) : 0;
        return `<div class="bo-r"><span class="bo-k num">${k + 1}</span><span class="bo-n"><b>${esc(c.a.name)}</b><small>${c.a.rate ? `年${c.a.rate}%・` : ""}残高 ${yen(c.a.balance)}</small></span><span class="bo-e"><b>${c.end ? ymLabel(c.end) : "—"}</b>${e > 0 ? `<small>${e}ヶ月早い</small>` : ""}</span></div>`;
      })
      .join("");
    /* 次の月度に上乗せする支払い先 */
    const nx = FIN.addMonths(cur, 1),
      go = both ? debts.map(c => [c, now.exAt(c.a.id, nx)]).filter(([, v]) => v > 0) : [];
    return `<div class="pv-two"><div class="panel bo">
      <div class="panel-h"><h2>毎月いくら上乗せする？</h2>${room != null ? `<span class="note">毎月の余り ${yen(room)}</span>` : ""}</div>
      <div class="bo-b">
        <label class="bo-in"><span>¥</span><input type="number" inputmode="numeric" data-nocalc id="boAmt" class="num" value="${b.amt || ""}" placeholder="0" aria-label="毎月の上乗せ"></label>
        <div class="fchips bo-q">${q.map(n => `<button type="button" class="u-chip${b.amt === n ? " on" : ""}" aria-pressed="${b.amt === n}" data-boq="${n}">${n === room ? "余り全部 " : ""}${n >= 10000 ? man(n) : n.toLocaleString("ja-JP")}</button>`).join("")}</div>
        <div class="u-seg" role="group" aria-label="返す順番">${[["rate", "利息が高い順"], ["bal", "残高が少ない順"]].map(([k, l]) => `<button type="button" data-boby="${k}" aria-pressed="${b.by === k}">${l}</button>`).join("")}</div>
        <label class="bo-ck"><input type="checkbox" id="boRoll"${b.roll === false ? "" : " checked"}> 完済した分の返済額も次に回す</label>
        ${room == null ? `<button type="button" class="u-btn sm" data-goto="home">手取りと生活費を入れると余りが出ます ›</button>` : ""}
        ${both && room != null && b.amt > room ? `<div class="fl-warn">毎月の余り（${yen(room)}）より多いです</div>` : ""}
        ${both ? `<div class="bo-eff">${e0 && e1 && e1 < e0 ? `<span><b>${monthsBetween(e1, e0)}ヶ月</b>借金が早く終わる</span>` : ""}${early > 0 ? `<span><b>${early}ヶ月</b>すべて早く</span>` : ""}<span><b>${yen(Math.max(0, base.int - now.int))}</b>利息が減る</span></div>` : ""}
        ${go.length ? `<div class="bo-go">${go.map(([c, v]) => `<div><span>${ymShort(nx)}は <b>${esc(c.a.name)}</b> に</span><b class="num">+${yen(v)}</b></div>`).join("")}</div>` : ""}
        ${b.amt > 0 ? `<button type="button" class="u-btn txt" data-boq="0">上乗せをやめる</button>` : ""}
      </div>${onceHTML(now, plan, debts)}</div>
      <div class="panel"><div class="panel-h"><h2>完済する順</h2></div>${rows}</div></div>`;
  }
  /* 早く返すの中の「この月だけ足す」：月・支払い先・額。足した分は下に並べる（支払いの一覧に入れる・消す） */
  function onceHTML(now, plan, debts) {
    const ms = now.months.slice(0, 24);
    if (!ms.includes(st.ym)) st.ym = ms[1] || ms[0];
    const opt = (l, cur) => l.map(([v, t]) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(t)}</option>`).join("");
    const cur = FIN.currentPeriod();
    return `<div class="bo-b bo-one"><h3>この月だけ足す</h3>
        <div class="bo-of"><select id="plYm" aria-label="月">${opt(ms.map(m => [m, ymShort(m)]), st.ym)}</select><select id="plAcc" aria-label="支払い先">${opt(debts.map(c => [c.a.id, c.a.name]), st.acc)}</select><input type="number" id="plAmt" class="num" inputmode="numeric" placeholder="額" aria-label="足す額" value="${st.amt || ""}"><button type="button" class="u-btn" data-plsave="1">＋ 足す</button></div>
        ${plan.extras
          .slice()
          .sort((x, y) => (x.ym < y.ym ? -1 : 1))
          .map(x => `<div class="bo-x"><span>${ymShort(x.ym)}${x.every ? "から毎月" : ""}・${esc(P().S.accounts[x.acc]?.name || "支払い先")}</span><b class="num">+${yen(x.amt)}</b>${x.every || x.ym < cur ? "" : `<button type="button" class="u-btn sm" data-pladd="${esc(x.id)}">支払いに入れる</button>`}<button type="button" class="u-btn sm txt danger" data-pldel="${esc(x.id)}">削除</button></div>`)
          .join("")}
      </div>`;
  }
  /* 次の月度（いまの月度の次）の返済と利息。目標の「毎月の返済」も同じ数字を使う */
  function nextOf(pj = project(cfgPlan())) {
    const nx = FIN.addMonths(FIN.currentPeriod(), 1);
    const ym = pj.months.includes(nx) ? nx : pj.months.find(m => m > FIN.currentPeriod()) || pj.months[0];
    return {
      ym,
      pay: ym ? pj.cols.reduce((t, c) => t + (c.by[ym]?.pay || 0), 0) : 0,
      int: ym ? pj.cols.reduce((t, c) => t + (c.by[ym]?.int || 0), 0) : 0,
    };
  }
  /* 残高のグラフ：合計の残高（補填なし＝点線・補填あり＝線）と、支払い先の完済の印 */
  function chartSVG(base, now, has) {
    const sum = pj => {
      const m = {};
      pj.months.forEach(ym => (m[ym] = pj.cols.reduce((t, c) => {
        /* 支払のない月（延滞・スキップ）は、その前の支払の後の残高のまま */
        const k = Object.keys(c.by).sort().filter(x => x <= ym).pop();
        return t + (k ? c.by[k].after : c.a.balance);
      }, 0)));
      return m;
    };
    const endAll = [base.lastP, now.lastP].filter(Boolean).sort().pop();
    const lim = st.rng === "all" ? null : FIN.addMonths(FIN.currentPeriod(), Number(st.rng));
    const months = (base.months.length >= now.months.length ? base.months : now.months).filter(ym => (!endAll || ym <= FIN.addMonths(endAll, 1)) && (!lim || ym <= lim));
    if (months.length < 2) return `<div class="empty">返済中の支払い先はありません</div>`;
    const sb = sum(base),
      sn = sum(now);
    /* スマホは横幅を詰めて描く（縮めて表示すると目盛りの文字が小さくなりすぎるため） */
    const W = innerWidth < 640 ? 360 : 640, H = 220, L = 56, R = 12, T = 12, B = 26;
    const max = Math.max(...Object.values(sb), ...Object.values(sn), 1);
    const x = i => L + ((W - L - R) * i) / (months.length - 1);
    const y = v => T + (H - T - B) * (1 - v / max);
    const path = m => months.map((ym, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(m[ym] ?? 0).toFixed(1)}`).join("");
    const ticks = [0, 0.5, 1].map(f => max * f);
    /* 目盛り：2年までは3か月ごと（1月は年）、それより長いときは年だけ */
    const short = months.length <= 25;
    const yrs = months.map((ym, i) => [ym, i]).filter(([ym], i) => ym.endsWith("-01") || (short && /-(04|07|10)$/.test(ym)) || (i === 0 && months.findIndex(m => m.endsWith("-01")) > 4));
    const tl = ym => (ym.endsWith("-01") || !short ? ym.slice(0, 4) : `${Number(ym.slice(5))}月`);
    const ends = now.cols.filter(c => c.endP).map(c => [c, months.indexOf(c.endP)]).filter(([, i]) => i >= 0);
    return `<svg class="pv-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="借金の残高の減り方">
      ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="g"/><text x="${L - 6}" y="${y(v) + 4}" class="ty">${man(v)}</text>`).join("")}
      ${yrs.map(([ym, i]) => `<line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${H - B}" class="g v"/>${x(i) + 32 > W ? "" : `<text x="${x(i) + 3}" y="${H - 8}" class="tx">${tl(ym)}</text>`}`).join("")}
      <path d="${path(sn)}L${x(months.length - 1)},${y(0)}L${x(0)},${y(0)}Z" class="ar"/>
      ${has ? `<path d="${path(sb)}" class="ln base"/>` : ""}
      <path d="${path(sn)}" class="ln now"/>
      ${ends.map(([c, i]) => `<circle cx="${x(i)}" cy="${y(sn[months[i]] ?? 0)}" r="4" class="dot"/><title>${esc(c.a.name)} 完済 ${ymLabel(c.end)}</title>`).join("")}
    </svg>`;
  }
  /* 支払い先ごとの完済：いまから完済までの帯。補填で縮んだ分はうすく出す */
  function timelineHTML(base, now, has) {
    const cols = now.cols;
    if (!cols.length) return `<div class="empty">返済中の支払い先はありません</div>`;
    const start = FIN.currentPeriod();
    const lastB = base.lastP || now.lastP;
    const span = Math.max(1, monthsBetween(start, lastB));
    return `<div class="pv-tlw">${cols
      .map(c => {
        const b = base.cols.find(x => x.a.id === c.a.id);
        const n1 = c.endP ? monthsBetween(start, c.endP) : span,
          n0 = b && b.endP ? monthsBetween(start, b.endP) : span;
        const e = has ? n0 - n1 : 0;
        return `<div class="pv-tr"><span class="pv-tn">${esc(c.a.name)}</span><span class="pv-tb"><i class="b0" style="width:${(n0 / span) * 100}%"></i><i class="b1" style="width:${(n1 / span) * 100}%;--ac:${COL[FIN.pay.catCol(c.a.category)] || COL.other}"></i></span><span class="pv-te">${c.end ? `${c.end.slice(0, 4)}/${Number(c.end.slice(5))}` : "—"}${e > 0 ? `<em>−${e}ヶ月</em>` : ""}</span></div>`;
      })
      .join("")}</div>`;
  }
  /* 毎月の返済が軽くなる月：支払い先を完済した次の月から、毎月の返済がいくら減るか */
  function dropHTML(now) {
    const ms = now.months;
    if (!ms.length) return `<div class="empty">—</div>`;
    const tot = ym => now.cols.reduce((t, c) => t + (c.by[ym]?.pay || 0), 0);
    const rows = [];
    now.cols
      .filter(c => c.endP)
      .sort((a, b) => (a.endP < b.endP ? -1 : 1))
      .forEach(c => {
        const nx = FIN.addMonths(c.endP, 1);
        if (!ms.includes(nx)) return;
        const reg = c.by[FIN.addMonths(c.endP, -1)]?.pay || c.by[c.endP].pay;
        rows.push({ ym: nx, name: c.a.name, pay: tot(nx), drop: reg });
      });
    const lf = m => (fl[m]?.income ? `<span class="pv-dleft${leftOf(m) < 0 ? " ng" : ""}">残る ${yen(leftOf(m))}</span>` : "");
    const first = tot(ms[0]); // 月ごとの表と同じく、今月から数える
    return `<div class="pv-dl">
      <div class="pv-dr now"><span class="pv-dm">いま</span><span class="pv-dp">毎月 <b class="num">${yen(first)}</b></span>${lf(ms[0])}</div>
      ${rows.map(r => `<div class="pv-dr"><span class="pv-dm">${FIN.payPeriodLabel(r.ym)}</span><span class="pv-dp">毎月 <b class="num">${yen(r.pay)}</b> <em>−${man(r.drop)}</em><small>${esc(r.name)}が完済</small></span>${lf(r.ym)}</div>`).join("")}
    </div>`;
  }
  /* 計画の一部（extras・boost）を書きかえて保存 */
  async function savePlan(x) {
    const p = P();
    p.S.cfg = { ...p.S.cfg, plan: { ...cfgPlan(), ...x } };
    render();
    await p.saveCfg();
  }
  /* この月だけ足す分を実際の支払にする（その月の支払い先の支払日に、元金だけの「繰上げ返済」を足し、計画からは外す） */
  async function addToSchedule(x) {
    const p = P();
    const { acc: id, ym, amt } = x;
    const a = p.S.accounts[id];
    if (!a) return;
    /* その月度の中の、その支払い先の支払日（土日・祝日は次の平日） */
    const [ps, pe] = FIN.periodRange(ym);
    const date =
      [ym, FIN.addMonths(ym, 1)]
        .map(m => {
          const [y, mo] = m.split("-").map(Number);
          return p.bizDay(`${m}-${String(Math.min(a.payDay || 27, new Date(y, mo, 0).getDate())).padStart(2, "0")}`);
        })
        .find(d => d >= ps && d <= pe) || ps;
    const it = {
      id: p.uid(),
      name: `${a.name} 繰上げ返済`,
      accountId: id,
      category: a.category,
      kind: "normal",
      amount: amt,
      principal: amt,
      interest: 0,
      date,
      method: a.method || "振込",
      status: "planned",
      prepay: true,
      memo: "",
    };
    const sm = p.putItem(it);
    p.toast(`${esc(a.name)}の繰上げ返済 ${yen(amt)} を ${FIN.payPeriodLabel(ym)}の支払いに入れました`);
    await Promise.all([p.saveMonth(sm), savePlan({ extras: cfgPlan().extras.filter(e => e.id !== x.id) })]);
    p.render();
  }

  const setBoost = x => savePlan({ boost: { amt: 0, by: "rate", roll: true, ...(cfgPlan().boost || {}), ...x } });
  document.addEventListener("click", e => {
    const rg = e.target.closest("[data-pvrng]");
    if (rg) {
      st.rng = rg.dataset.pvrng;
      render();
      return;
    }
    const pt = e.target.closest("[data-pvtab]");
    if (pt) {
      st.ptab = pt.dataset.pvtab;
      render();
      return;
    }
    /* 収支の表の月：その月の支払いの一覧へ */
    const go = e.target.closest("[data-goym]");
    if (go) {
      FIN.pay.setPeriod(go.dataset.goym);
      FIN.kb.setTab("home");
      return;
    }
    const bo = e.target.closest("[data-boq],[data-boby]");
    if (bo) return void setBoost(bo.dataset.boq ? { amt: Number(bo.dataset.boq) } : { by: bo.dataset.boby });
    const t = e.target.closest("[data-plsave],[data-pldel],[data-pladd]");
    if (!t) return;
    const d = t.dataset,
      { extras } = cfgPlan();
    if (d.plsave) {
      const [ym, acc, amt] = [$("plYm").value, $("plAcc").value, Math.round(Number($("plAmt").value) || 0)];
      if (!(amt > 0)) return void $("plAmt").focus();
      Object.assign(st, { ym, acc, amt: 0 });
      savePlan({ extras: [...extras.filter(x => !(x.acc === acc && x.ym === ym)), { id: "x" + Date.now().toString(36), acc, ym, amt }] });
    } else if (d.pladd) addToSchedule(extras.find(x => x.id === d.pladd));
    else if (d.pldel) savePlan({ extras: extras.filter(x => x.id !== d.pldel) });
  });
  document.addEventListener("change", e => {
    if (e.target.id === "plYm") st.ym = e.target.value;
    else if (e.target.id === "plAcc") st.acc = e.target.value;
    else if (e.target.id === "plAmt") st.amt = Number(e.target.value) || 0;
    else if (e.target.id === "boAmt") setBoost({ amt: Math.max(0, Math.round(Number(e.target.value) || 0)) });
    else if (e.target.id === "boRoll") setBoost({ roll: e.target.checked });
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target.matches && e.target.matches("tr[data-goym]")) e.target.click();
  });
  /* 計画をその切り替えで開く */
  const open = tab => {
    st.ptab = tab;
    FIN.kb.setTab("plan");
  };
  FIN.plan = { render, project, nextOf, reset, open };
})();
