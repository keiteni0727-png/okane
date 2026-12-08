/* ===================== 操作 ===================== */
/* ---------- 「2回押す」方式（confirm() が使えないため。1回目は文字を変えて待ち、true を返す） ---------- */
function arm(key, btn, label) {
  if (view.armed === key) {
    view.armed = null;
    return false;
  }
  view.armed = key;
  btn.textContent = label;
  btn.classList.add("armed");
  return true;
}

/* 手入力の初期値：マスタの先頭の分類・支払い方法 */
function blank() {
  return { date: today(), amount: 0, category: CATS[0], method: METHODS[0], memo: "" };
}
/* ---------- 明細の削除 ---------- */
function deleteItem(id) {
  snap();
  items = items.filter(i => i.id !== id);
  save();
  toast("削除しました", true);
  render();
}
function undoLast() {
  const b = lsGet(KB, null);
  if (!b) return;
  items = b;
  lsDel(KB);
  save();
  render();
  toast("元に戻しました");
}

/* ---------- 選んだ明細の一括変更（分類・支払い方法・日付・メモを1項目ずつ）・削除 ---------- */
function applySel() {
  const f = ledger.bf,
    el = $("sbv");
  if (!f || !el || !ledger.sel.size) return;
  const v = f === "memo" ? el.value.trim() : el.value;
  if (f !== "memo" && !v) return toast(BF_LABEL[f] + "を選んでください");
  snap();
  let k = 0;
  items = items.map(i => {
    if (!ledger.sel.has(i.id)) return i;
    k++;
    const x = { ...i };
    if (f === "cs") {
      const [c, sb] = csSplit(v);
      x.category = c;
      if (sb) x.sub = sb;
      else delete x.sub;
    } else if (f === "method") {
      const [m, ms] = csSplit(v);
      x.method = m;
      if (ms) x.msub = ms;
      else delete x.msub;
    } else x[f] = v;
    return x;
  });
  save();
  ledger.bf = "";
  const lab = f === "cs" ? catLabel(...csSplit(v)) : f === "method" ? metLabel(...csSplit(v)) : f === "date" ? md(v) : v;
  toast(f === "memo" && !v ? `${k}件のメモを消しました` : `${k}件の${BF_LABEL[f]}を「${lab}」に変更しました`, true);
  render();
}
function deleteSel() {
  snap();
  const n = ledger.sel.size;
  items = items.filter(i => !ledger.sel.has(i.id));
  ledger.sel.clear();
  save();
  toast(n + "件を削除しました", true);
  render();
}
function showInList(k, sub) {
  const cat = graph.by === "category";
  ledger.filter = { q: "", c: cat ? k : "", s: (cat && sub) || "", m: cat ? "" : k, ms: (!cat && sub) || "" };
  ledger.filter.q = "";
  ledger.sel.clear();
  setTab("list");
  render();
  window.scrollTo(0, $("lhead").getBoundingClientRect().top + window.scrollY - 60);
}

/* ---------- マスタ ---------- */
/* undo を渡すと（移して削除したとき）、知らせに「元に戻す」を付ける */
function mRenameApply(kind, old, nn, undo) {
  const f = kind === "cats" ? "category" : "method",
    L = MASTER[kind],
    idx = L.findIndex(x => x.n === old),
    ex = L.findIndex(x => x.n === nn);
  if (idx < 0) return;
  const k = items.filter(i => i[f] === old).length;
  items = items.map(i => (i[f] === old ? { ...i, [f]: nn } : i));
  if (ex >= 0) L.splice(idx, 1);
  else L[idx].n = nn;
  if (typeof kbRenameRef === "function") kbRenameRef(kind, old, nn); // 固定費の分類・支払い方法も付け替える（kb2.js）
  if (kind === "cats" && ledger.filter.c === old) ledger.filter.c = nn;
  if (kind === "mets" && ledger.filter.m === old) ledger.filter.m = nn;
  if (graph.sel === old) graph.sel = nn;
  if (entry.open && entry.d[f] === old) entry.d[f] = nn;
  applyMaster();
  saveMasterLocal();
  save();
  const msg = ex >= 0 ? `「${old}」を「${nn}」に統合しました（明細 ${k}件）` : `「${old}」を「${nn}」に変更しました（明細 ${k}件）`;
  if (undo) U.toast(msg, { undo });
  else setM(msg);
  render();
}
function mRename(i, nn) {
  const L = MASTER[setting.kind],
    old = L[i] && L[i].n;
  nn = String(nn || "").trim();
  if (!old) return;
  if (!nn) {
    setM("名前を空にはできません", 1);
    renderMaster();
    return;
  }
  if (nn === old) return;
  if (L.some(x => x.n === nn)) {
    setting.merge = { kind: setting.kind, old, nn };
    renderMaster();
    showMsg("mconf"); // 統合の確認は一覧の下に出るので、見えるところまで動かす
    return;
  }
  mRenameApply(setting.kind, old, nn);
}
/* 分類・支払い方法の並び替え：⠿を押さえたまま上下に動かす（しくみは共通の u-core.js、エンタメ管理と同じ動き） */
SORT_DONE.kbm = (box, rows) => {
  const L = MASTER[setting.kind];
  const nl = rows.map(x => L[+x.dataset.mi]).filter(Boolean);
  if (nl.length === L.length && nl.some((x, k) => x !== L[k])) {
    L.splice(0, L.length, ...nl);
    applyMaster();
    saveMaster();
  }
  render();
};
function mDelete(i, btn) {
  const L = MASTER[setting.kind],
    x = L[i];
  if (!x) return;
  const u = mUse(setting.kind, x.n);
  if (u.c) {
    /* 使われているときは、移す先を選んでから消す（明細を移す先に付け替える＝統合） */
    if (L.length <= 1) return setM("最後の1件は削除できません", 1);
    setting.merge = { kind: setting.kind, old: x.n, nn: (L.find(y => y.n !== x.n && (y.n === "その他" || y.n === FIN.CASH)) || L.find(y => y.n !== x.n)).n, del: true };
    render();
    $("mconf").scrollIntoView({ block: "nearest", behavior: "smooth" });
    return;
  }
  if (L.length <= 1) {
    setM("最後の1件は削除できません", 1);
    return;
  }
  if (arm("m" + setting.kind + i, btn, "もう一度押すと削除")) return;
  const undo = kbKeep();
  L.splice(i, 1);
  applyMaster();
  saveMaster();
  U.toast(`「${x.n}」を削除しました`, { undo });
  render();
}
function mAdd() {
  const n = $("maddn").value.trim(),
    e = $("madde").value.trim();
  if (!n) {
    setM("名前を入力してください", 1);
    return;
  }
  if (CATS.includes(n) || METHODS.includes(n)) {
    setM(`「${n}」は既にあります`, 1);
    return;
  }
  MASTER[setting.kind].push({ n, e: e || "🏷️", h: n in CH ? CH[n] : hashHue(n) });
  applyMaster();
  saveMaster();
  $("maddn").value = "";
  $("madde").value = "";
  setM(`「${n}」を追加しました`);
  render();
}

/* ===================== イベント ===================== */
/* ---------- クリック：画面ごとの処理に振り分ける。各処理は、受け持ったら true を返す ---------- */
function paintTheme() {
  markCurrent("[data-theme]", "theme", U.theme());
}
document.addEventListener("u-theme", paintTheme);
document.addEventListener("click", e => {
  if (e.target.closest(".pay, #st-pay, #ie")) return; // 支払いの部品は pay.js、明細の入力欄は kb-entry.js が受け持つ
  if (clickListCheck(e)) return;
  const t = e.target.closest("button,[data-edit],[data-rcedit],[data-day],[data-memo],[data-gm],[data-g],[data-gsub],.pvr") || e.target;
  /* 画面全体（body）へのクリックは無視する（body の data-tab を画面の切り替えと取り違えないように） */
  if (t === document.body || t === document.documentElement) return;
  const d = t.dataset || {};
  [clickHeader, clickLedger, clickSelection, clickGraph, clickSetPage, clickMaster].some(
    f => f(t, d),
  );
});
/* 明細一覧：丸いチェック・選択中に行をタップしたときは、選択だけ切り替える */
function clickListCheck(e) {
  if (!e.target.closest("#list")) return false;
  const ck = e.target.closest("[data-ck]");
  if (ck) {
    const id = ck.dataset.ck;
    ck.checked ? ledger.sel.add(id) : ledger.sel.delete(id);
    closeEntry(false);
    render();
    return true;
  }
  const rc = e.target.closest("[data-rcedit]");
  if (rc && (ledger.sel.size || ledger.selMode)) {
    /* 選択中にレシートのまとめの行：分けた明細をまとめて選ぶ・外す */
    const g = items.filter(i => i.rid === rc.dataset.rcedit),
      all = g.every(i => ledger.sel.has(i.id));
    g.forEach(i => (all ? ledger.sel.delete(i.id) : ledger.sel.add(i.id)));
    render();
    return true;
  }
  const row = e.target.closest("[data-edit]");
  if (row && (ledger.sel.size || ledger.selMode)) {
    const id = row.dataset.edit;
    ledger.sel.has(id) ? ledger.sel.delete(id) : ledger.sel.add(id);
    render();
    return true;
  }
  return false;
}
/* ヘッダー・下部メニュー・設定の開閉・通知 */
function clickHeader(t, d) {
  if (t.id === "hback") {
    /* 戻る：ホームから開いたページなら、ブラウザの履歴で戻る（スマホの「戻る」と同じ動き） */
    if (history.state && history.state.d > 0) history.back();
    else setTab("dash");
  } else if (d.theme) {
    U.setTheme(d.theme);
  } else if (d.setedit === "master" || d.setedit === "paym") {
    setting.edit[d.setedit] = !setting.edit[d.setedit];
    setting.merge = null;
    view.armed = null;
    if (d.setedit === "master") renderMaster();
    else {
      $("mMethods").classList.toggle("editing", setting.edit.paym);
      paintSetEdit("paym", setting.edit.paym);
    }
  } else if (d.logout) {
    U.store().then(s => {
      if (!s.logout) return toast("この環境ではログアウトできません");
      s.logout();
    });
  } else if (d.tab) {
    setTab(d.tab);
    window.scrollTo(0, 0);
  } else if (t.id === "mprev" || t.id === "mnext") {
    setBarMonth(shiftM(barMonth(), t.id === "mprev" ? -1 : 1));
  } else if (t.id === "mcur") {
    setBarMonth(thisPeriod());
  } else if (t.id === "hTheme") {
    /* 表示の切り替えは共通部品（u-ui.js）が行う */
  } else if (t.id === "sbgear" || t.id === "tbgear") {
    if ($("rulepanel").hidden) openRules();
    else closePanels();
  } else if (t.id === "rclose" || t.id === "rbk") {
    closePanels();
  } else if (t.id === "syncnow") {
    U.sync.retry();
  } else return false;
  return true;
}
/* 明細：絞り込みの解除・その場の編集・削除・メモ候補 */
function clickLedger(t, d) {
  if (d.kbm) {
    view.month = d.kbm === "now" ? thisPeriod() : shiftM(view.month, d.kbm === "prev" ? -1 : 1);
    if (view.month > thisPeriod()) view.month = thisPeriod();
    if (view.month < FIN.KB_MIN) view.month = FIN.KB_MIN;
    render();
  } else if (d.gby || d.gper) {
    if (d.gby) {
      graph.by = d.gby;
      graph.sel = "";
      $("gby").value = d.gby;
    } else {
      graph.per = d.gper;
      $("gper").value = d.gper;
    }
    renderGraph();
  } else if (d.gtab) {
    graph.tab = d.gtab;
    renderGraphCtl();
  } else if (d.selmode) {
    /* 「選択」：まとめて変更・削除するときだけ丸を出す */
    ledger.selMode = !(ledger.selMode || ledger.sel.size);
    if (!ledger.selMode) ledger.sel.clear();
    closeEntry(false); // 入力欄を開いたまま選択を始めない
    render();
  } else if (d.dadd) {
    /* 開いている日の＋をもう一度押したら閉じる */
    if (entry.open && entry.mode === "add" && entry.d.date === d.dadd) closeEntry();
    else openEntry(d.dadd);
  } else if (d.nobuy) {
    /* 何も買わなかった日の印（押すたびに付ける・外す） */
    const l = new Set(KS.nobuy || []);
    l.has(d.nobuy) ? l.delete(d.nobuy) : l.add(d.nobuy);
    KS.nobuy = [...l].sort();
    saveKS();
    render();
  } else if (d.gap) {
    gapOpen.add(d.gap); // まとめた記録のない日を開く（開いたままにする）
    render();
  } else if (d.dfold) {
    if (ledger.sel.size) {
      const ids = ledger.shown.filter(i => i.date === d.dfold),
        all = ids.every(i => ledger.sel.has(i.id));
      ids.forEach(i => (all ? ledger.sel.delete(i.id) : ledger.sel.add(i.id)));
    } else if (t.hasAttribute("aria-expanded")) {
      dayFold.has(d.dfold) ? dayFold.delete(d.dfold) : dayFold.add(d.dfold);
      saveDayFold();
    } else return true;
    render();
  } else if (ledger.sel.size && d.day) {
    const ids = ledger.shown.filter(i => i.date === d.day),
      all = ids.every(i => ledger.sel.has(i.id));
    ids.forEach(i => (all ? ledger.sel.delete(i.id) : ledger.sel.add(i.id)));
    render();
  } else if (d.edit) {
    openEntry(null, d.edit);
  } else if (d.rcedit) {
    openEntry(null, null, d.rcedit);
  } else return false;
  return true;
}
/* 選んだ明細の操作（下のバー：分類・支払い方法・日付・メモの変更と削除） */
function clickSelection(t, d) {
  if (t.id === "selend") {
    ledger.sel.clear();
    ledger.selMode = false;
    render();
  } else if (d.bf) {
    ledger.bf = ledger.bf === d.bf ? "" : d.bf; // 同じボタンをもう一度押したら閉じる
    view.armed = null;
    updateSel();
    const el = $("sbv");
    if (el && (el.type === "text" || el.type === "date") && !U.TOUCH) el.focus();
  } else if (t.id === "sbok") {
    applySel();
  } else if (t.id === "sbno" || d.sbno || t.id === "sbbk") {
    ledger.bf = "";
    updateSel();
  } else if (t.id === "qdel") {
    ledger.bf = "";
    paintSelEd();
    if (!arm("qdel", t, "もう一度押すと" + ledger.sel.size + "件を削除")) deleteSel();
  } else return false;
  return true;
}
/* グラフ：棒・項目を選ぶ、明細画面で見る */
function clickGraph(t, d) {
  if (d.gm) {
    graph.m = graph.m === d.gm ? "" : d.gm;
    renderGraph();
  } else if (d.gview !== undefined) {
    showInList(d.gview);
  } else if (d.gsub !== undefined) {
    showInList(graph.sel, d.gsub); // 中分類の内訳の行：その中分類の明細
  } else if (d.g !== undefined) {
    graph.sel = d.g;
    graph.m = "";
    renderGraph();
  } else return false;
  return true;
}
/* 設定：項目の切り替え */
function clickSetPage(t, d) {
  if (!d.stab) return false;
  setting.tab = d.stab;
  setting.merge = null;
  setting.colorOf = -1;
  setting.edit = { master: false, paym: false };
  renderSettings();
  $("stBody").scrollTop = 0;
  return true;
}
/* 設定：マスタ */
function clickMaster(t, d) {
  if (d.mcol !== undefined) {
    setting.colorOf = setting.colorOf === +d.mcol ? -1 : +d.mcol;
    renderMaster();
  } else if (d.mpal !== undefined) {
    const x = MASTER[setting.kind][setting.colorOf];
    if (!x) return true;
    x.h = +d.mpal;
    delete x.s;
    setting.colorOf = -1;
    saveMaster();
    render();
    toast(`「${x.n}」のラベルの色を変えました`);
  } else if (d.mk) {
    setting.kind = d.mk;
    setting.merge = null;
    setM("");
    renderMaster();
  } else if (d.mdel !== undefined) {
    mDelete(+d.mdel, t);
  } else if (d.mcok) {
    const c = setting.merge;
    setting.merge = null;
    if (c) mRenameApply(c.kind, c.old, c.nn, kbKeep());
  } else if (d.mcno) {
    setting.merge = null;
    render();
  } else if (t.id === "maddb") {
    mAdd();
  } else return false;
  return true;
}

/* ---------- 選択・入力欄の変更 ---------- */
document.addEventListener("change", e => {
  if (e.target.closest(".pay, #st-pay")) return;
  const t = e.target,
    d = t.dataset || {},
    v = t.value;
  if (t.id === "mcto") {
    if (setting.merge) setting.merge.nn = v;
  } else if (t.id === "month") {
    setBarMonth(v);
  } else if (t.id === "gby") {
    graph.by = v;
    graph.sel = "";
    renderGraph();
  } else if (t.id === "gper") {
    graph.per = v;
    renderGraph();
  } else if (t.id === "gsel") {
    graph.sel = v;
    renderGraph();
  } else if (d.mn !== undefined) {
    mRename(+d.mn, v);
  } else if (d.me !== undefined) {
    const x = MASTER[setting.kind][+d.me];
    if (x) {
      x.e = v.trim() || "🏷️";
      saveMaster();
      render();
    }
  }
});

/* ---------- 文字の入力 ---------- */
document.addEventListener("input", e => {
  if (e.target.closest(".pay, #st-pay")) return;
  const t = e.target,
    d = t.dataset || {};
  if (t.id === "fq") {
    ledger.filter.q = t.value;
    render();
  }
});

/* 選んだ明細の変更の画面は Esc で閉じる（共通の一覧 U.pick が開いているときはそちらが先） */
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || !ledger.bf || document.documentElement.classList.contains("pkopen")) return;
  ledger.bf = "";
  updateSel();
});
/* ---------- Enter：マスタの名前・アイコンは確定 ---------- */
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
  if (e.target.closest && e.target.closest(".pay, #st-pay")) return;
  const t = e.target,
    d = t.dataset || {};
  if (d.mn !== undefined || d.me !== undefined) {
    e.preventDefault();
    t.blur();
  } else if (t.id === "maddn") {
    e.preventDefault();
    mAdd();
  } else if (t.id === "sbv" && t.type === "text") {
    e.preventDefault();
    applySel();
  }
});

/* ---------- トップへ戻る：1画面ぶん下に進んだら出す ---------- */
(() => {
  const b = $("toTop");
  let raf = 0;
  const upd = () => {
    raf = 0;
    const show = scrollY > innerHeight * 0.9;
    b.classList.toggle("hide", !show);
    b.tabIndex = show ? 0 : -1;
    b.setAttribute("aria-hidden", String(!show));
  };
  addEventListener(
    "scroll",
    () => {
      if (!raf) raf = requestAnimationFrame(upd);
    },
    { passive: true },
  );
  b.addEventListener("click", () =>
    scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }),
  );
  upd();
})();

/* ===================== 支払いから呼ぶ関数 ===================== */
Object.assign(FIN.kb, {
  render,
  setTab,
  settingsOpen,
  /* その月度に現金で払った額（支払いの「残るお金」から引く） */
  cashIn: p => sumOf(items.filter(i => i.method === FIN.CASH && inPeriod(i.date, p))),
  /* 支払い先（締め日あり）の、その支払日に払う当月利用分 */
  /* 支払い先につないだ支払い方法で、期間内に使った額・つないでいる支払い方法の名前 */
  ready: () => live || !!window.kbNoCloud,
  useFor: (acc, s, e) => sumOf(items.filter(i => i.date >= s && i.date <= e && linkOf(i) === acc)),
  linksOf: acc => linksOf(acc),
  /* その期間に使った明細（支払の編集で、明細ごとに当月払い／リボを選ぶ） */
  useList: (acc, s, e) =>
    items
      .filter(i => i.date >= s && i.date <= e && linkOf(i) === acc)
      .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))
      .map(i => ({ id: i.id, date: i.date, amount: i.amount, memo: i.memo || catLabel(i.category, i.sub) })),
});

/* ===================== 起動 ===================== */
/* 端末内の控えから開く（クラウドに接続する前の表示に使う） */
{
  const m = lsGet(KMS, null);
  MASTER = m ? normMaster(m) : null;
}
if (!MASTER) MASTER = { cats: CATS.map(mkE), mets: METHODS.map(mkE) };
KS = normKS(lsGet(KKS, null)); // 家計簿の設定（固定費など。kb2.js）
applyMaster();
try {
} catch (_) {}
{
  view.tab = "list"; // 開いたときはいつも家計簿の明細
}
paintTheme();
history.replaceState({ t: view.tab, d: 0 }, "");
/* スマホ・ブラウザの「戻る」：前に開いていたページへ */
addEventListener("popstate", e => setTab((e.state && e.state.t) || "list", true));
setTab(view.tab, true);
load();
items.forEach(learn);
render();
if (restored) setMsg("バックアップから" + restored + "件を復元しました。");
initSync();
