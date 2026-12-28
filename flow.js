/* ===================== お金の流れ：手取り − 支払い − 生活費 ＝ 残る =====================
  「この月の給料で払い切れるか」「あといくら使えるか」を決める計算はここだけ。支払い・計画・家計簿の帯はすべてこの数字を使う
  ・支払は「お金が出ていく月度」に入れる（cashP）：支払済は払った日、期日を過ぎた未払はいまの月度、ほかは予定日
  ・生活費は口座・現金からすぐ出ていく分だけ。あとで請求が来る支払い方法（クレカなど。FIN.kb.isLater）で払った分は、請求（支払い）で数えるので入れない
    予定（cfg.plan.living）と、実際に使った額＋この月度にこれから入る固定費の、多いほう（終わった月度は使った額）
  ・口座・現金（cfg.cash {p, amt, at, paid, spent}）：入れたときの支払済・使った額を控え、そのあと増えた分を引いて「いま」を出す。月度が変わったら使わない */
(() => {
  const P = () => FIN.pay.plan;
  const esc = U.esc;
  const yen = v => (v < 0 ? "-¥" : "¥") + Math.abs(Math.round(v)).toLocaleString("ja-JP");
  const md = s => `${Number(s.slice(5, 7))}/${Number(s.slice(8))}`;
  const kb = (k, p) => (FIN.kb[k] ? FIN.kb[k](p) : 0);

  /* その支払のお金が出ていく月度（スキップは null） */
  function cashP(i) {
    if (i.status === "skipped") return null;
    const k = FIN.periodOf((i.status === "paid" && i.paidDate) || i.date),
      cur = FIN.currentPeriod();
    return i.status === "planned" && k < cur ? cur : k;
  }
  /* 延滞分か：延滞にした支払と、前の月度の期日のまま残っている（あとで払った）支払。ほかはその月度の分 */
  const isLate = (i, p) => i.kind === "late" || i.date < FIN.periodRange(p)[0];
  /* 月度 from〜to の流れ {月度: 流れ}。支払は一度に集めてから月度に分ける */
  function range(from, to) {
    const { S, itemsIn, amtOf, incomeOf, minDate } = P();
    const cur = FIN.currentPeriod();
    const by = {};
    const end = [FIN.periodRange(to)[1], FIN.periodRange(cur)[1]].sort().pop();
    itemsIn(minDate(), end).forEach(i => {
      const k = cashP(i);
      if (k) (by[k] ||= []).push(i);
    });
    /* 予定日が範囲より後でも、もう払った支払は払った月度に入れる */
    P().allItems().forEach(i => i.status === "paid" && i.date > end && (by[cashP(i)] ||= []).push(i));
    const plan = S.cfg.plan || {},
      out = {};
    for (let p = from; p <= to; p = FIN.addMonths(p, 1)) {
      const its = by[p] || [],
        sum = l => l.reduce((t, i) => t + (amtOf(i) || 0), 0);
      const pay = sum(its),
        paid = sum(its.filter(i => i.status === "paid")),
        unpaid = pay - paid;
      const income = incomeOf(p) || 0,
        spent = p <= cur ? kb("spentNow", p) : 0,
        ahead = p >= cur ? kb("fixedAhead", p) : 0,
        plv = plan.living || 0;
      const living = p < cur ? spent : Math.max(plv, spent + ahead);
      const f = { p, income, pay, paid, unpaid, spent, ahead, living, planLiving: plv, after: income - pay, left: income - pay - living, now: p === cur, past: p < cur, its };
      const c = S.cfg.cash;
      f.cash = f.now && c && c.p === p ? c.amt - (paid - (c.paid || 0)) - (spent - (c.spent || 0)) : null;
      f.cashAt = f.cash == null ? null : c.at;
      /* 未払を払う元のお金：口座・現金を入れていればその額、なければ手取り − 払った額 − 使った額 */
      f.base = f.cash ?? income - paid - spent;
      f.known = income > 0 || f.cash != null;
      if (f.now) {
        const days = FIN.periodDays(p) - FIN.dayIndex(FIN.today(), p);
        const free = f.base - unpaid - ahead; // 払うものを全部払ったあとに使える額
        f.days = days;
        f.free = plv ? Math.min(free, plv - spent - ahead) : free;
        f.perDay = f.free > 0 ? Math.floor(f.free / days) : 0;
      }
      out[p] = f;
    }
    return out;
  }
  const of = p => range(p, p)[p];
  /* 未払を日付順に払っていったときの残り {日付: その日まで払った残り}。足りなくなる最初の日は short */
  function running(f) {
    const m = {};
    if (!f.known || f.past) return { m, short: null };
    let b = f.base,
      short = null;
    f.its
      .filter(i => i.status === "planned")
      .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))
      .forEach(i => {
        b -= P().amtOf(i) || 0;
        m[i.date] = b;
      });
    for (const d of Object.keys(m).sort())
      if (m[d] < 0) {
        short = { date: d, amt: -m[d] };
        break;
      }
    return { m, short };
  }

  /* ---------- 支払いの画面の箱（この月のお金） ---------- */
  const WIDE = matchMedia("(min-width:900px)");
  /* PCは全部（見出しを押すとたたむ）。スマホは最初は「最後に残る」と「1日に使える」だけで、押すと全部開く */
  function cardHTML(p) {
    const f = of(p),
      { short } = running(f),
      F = FIN.pay.fold,
      key = WIDE.matches ? "flow" : "flow-open",
      shut = F.isF(key) === WIDE.matches;
    const need = f.now ? Math.max(0, f.unpaid - f.base) : Math.max(0, -f.after);
    const st = !f.known ? "" : f.past ? "" : need ? `<span class="fl-st ng">${yen(need)} 足りない</span>` : `<span class="fl-st">払い切れる</span>`;
    const head = `<div class="fl-h fh" data-f2="${key}" role="button" tabindex="0" aria-expanded="${!shut}">${F.FIC(shut)}<b>この月のお金</b>${st}</div>`;
    const row = (op, lab, v, o = {}) => `<div class="fl-r${o.cls ? " " + o.cls : ""}"><span class="fl-op">${op}</span><span class="fl-l">${lab}${o.sub ? `<small>${o.sub}</small>` : ""}</span>${o.ed ? `<button type="button" class="fl-ed num" ${o.ed}>${v}</button>` : `<b class="num">${v}</b>`}</div>`;
    const ng = v => (v < 0 ? " ng" : "");
    const warn = short ? `<div class="fl-warn">${md(short.date)} の支払で ${yen(short.amt)} 足りなくなります</div>` : "";
    if (shut) {
      if (WIDE.matches) return head;
      const cell = (lab, v, bad) => `<div><small>${lab}</small><b class="num${bad ? " ng" : ""}">${yen(v)}</b></div>`;
      const cells = (f.income ? cell(f.past ? "残った" : "最後に残る", f.left, f.left < 0) : "") + (f.now && f.known ? cell("1日に使える", f.perDay, f.free < 0) : "");
      return head + (cells ? `<div class="fl-mini" data-f2="${key}">${cells}</div>` : row("", "手取り", "入れる", { ed: `data-inc="${p}"` })) + warn;
    }
    let h = head;
    h += row("", "手取り", f.income ? yen(f.income) : "入れる", { ed: `data-inc="${p}"` });
    h += row("−", "支払い", yen(f.pay), { sub: f.paid && f.unpaid ? `未払 ${yen(f.unpaid)}` : "" });
    if (f.income) h += row("＝", "支払ったあと", yen(f.after), { cls: "sum" + ng(f.after) });
    h += f.past
      ? row("−", "使った生活費", yen(f.living), { sub: "カード以外" })
      : row("−", "生活費", f.living ? yen(f.living) : "入れる", { ed: `data-fled="living"`, sub: ["カード以外", f.now && f.spent ? `使った ${yen(f.spent)}` : ""].filter(Boolean).join("・") });
    if (f.income) h += row("＝", f.past ? "残った" : "最後に残る", yen(f.left), { cls: "sum last" + ng(f.left) });
    if (f.now) {
      const all = (f.cash ?? 0) - f.unpaid;
      h += `<div class="fl-now">${row("", "口座・現金", f.cash == null ? "入れる" : yen(f.cash), { ed: `data-fled="cash"`, sub: f.cash == null ? "" : `${md(f.cashAt)}に入力` })}${f.cash == null ? "" : row("−", "未払", yen(f.unpaid)) + row("＝", "全部払うと", yen(all), { cls: "sum" + ng(all) })}${f.known ? `<div class="fl-day"><span>1日に使える<small>給料日まであと${f.days}日</small></span><b class="num${f.free < 0 ? " ng" : ""}">${yen(f.perDay)}</b></div>` : ""}</div>`;
    }
    if (short) h += warn;
    else if (!f.past && f.income && f.planLiving && f.left >= 1000) h += `<button type="button" class="u-btn sm fl-go" data-fled="boost">残りを返済に回す ›</button>`;
    return h;
  }

  /* ---------- 入れる画面（生活費・口座と現金） ---------- */
  function edit(k) {
    const { S, openSheet, closeSheet, render, saveCfg } = P();
    if (k === "boost") return FIN.plan.open("boost");
    const cash = k === "cash",
      f = of(FIN.currentPeriod());
    const v = cash ? f.cash : (S.cfg.plan || {}).living;
    openSheet(
      `<div class="ad-top"><h3>${cash ? "いまの口座・現金" : "毎月の生活費（カード以外）"}</h3><button class="u-btn icon sm soft xbtn" data-close="1" aria-label="閉じる">×</button></div>
  <div class="form"><div class="field full"><label for="fl-v">${cash ? "支払いと生活に使えるお金の合計" : "口座・現金から出す額"}</label><input type="number" id="fl-v" inputmode="numeric" value="${v || (cash && v === 0) ? Math.round(v) : ""}"></div></div>
  <div class="actions"><div></div><div><button class="u-btn txt" data-close="1">やめる</button><button class="u-btn pri" id="fl-ok">保存</button></div></div>`,
      () => {
        document.getElementById("fl-ok").onclick = () => {
          const t = document.getElementById("fl-v").value,
            n = t === "" ? null : Math.round(Number(t));
          const cfg = { ...S.cfg };
          if (cash) {
            if (n == null) delete cfg.cash;
            else cfg.cash = { p: f.p, amt: n, at: FIN.today(), paid: f.paid, spent: f.spent };
          } else cfg.plan = { ...(cfg.plan || {}), living: Math.max(0, n || 0) };
          S.cfg = cfg;
          closeSheet();
          render();
          FIN.kb.render && FIN.kb.render(true);
          saveCfg();
        };
      },
    );
  }

  /* ---------- 計画の「収支」：いまの月度から12か月。add(月度)＝計画で上乗せする返済 ---------- */
  function yearHTML(add) {
    const cur = FIN.currentPeriod(),
      fs = Object.values(range(cur, FIN.addMonths(cur, 11)));
    const n0 = v => Math.round(v).toLocaleString("ja-JP");
    let cum = 0;
    const rows = fs.map(f => {
      const ex = add(f.p),
        left = f.left - ex;
      cum += left;
      return { f, pay: f.pay + ex, left: f.income ? left : null, cum: f.income ? cum : null };
    });
    const bad = rows.filter(r => r.left != null && r.left < 0);
    const cell = v => v == null ? '<td class="num">—</td>' : `<td class="num${v < 0 ? " ng" : ""}">${n0(v)}</td>`;
    return `<div class="panel fy"><div class="panel-h"><h2>これから1年の収支</h2><span class="note">カードの利用分は入力した分だけ</span></div>
    ${!fs[0].income ? `<div class="fy-no"><button type="button" class="u-btn pri" data-inc="${cur}">手取りを入れる</button></div>` : bad.length ? `<div class="fl-warn">${bad.length > 3 ? `1年のうち ${bad.length}か月` : bad.map(r => `${Number(r.f.p.slice(5))}月分`).join("・")} が足りません</div>` : ""}
    <table class="fy-t"><thead><tr><th>月</th><th>手取り</th><th>支払い</th><th>生活費</th><th>残る</th><th class="fy-c">積み上げ</th></tr></thead><tbody>${rows
      .map(r => `<tr data-goym="${esc(r.f.p)}" role="button" tabindex="0"${r.left != null && r.left < 0 ? ' class="bad"' : ""}><th>${Number(r.f.p.slice(5))}月分</th>${cell(r.f.income)}${cell(r.pay)}${cell(r.f.living)}${cell(r.left).replace('class="num', 'class="fy-l num')}${cell(r.cum).replace('class="num', 'class="fy-c num')}</tr>`)
      .join("")}</tbody></table></div>`;
  }
  FIN.flow = { cashP, isLate, range, of, running, cardHTML, edit, yearHTML };
})();
