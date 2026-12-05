/* ===================== 家計簿の設定・入力・集計（新しい画面） =====================
  設定：分類（大分類・小分類）・支払い方法と種類・毎月決まって出るお金・書き出し（歯車から開く）
  入力：1件の明細（品名から小分類を自動で選ぶ・お店・数と単価・メモ）
  集計：分類別・お店別・支払い方法別。いまの月度は前の月度の「同じ日まで」と比べる
  データは kb.js の items（明細）・MASTER（大分類と支払い方法の名前・並び・予算）・KS（小分類・印・種類・決まって出るお金）。
  画面の枠・下からの画面（シート）・知らせは life-view.js のものを使う */

/* ===================== たたき台（はじめての移行で入れる） ===================== */
/* [大分類, 印, 前の名前, [[小分類, 品名に含まれる言葉…]]] */
const KB_DRAFT = [
  ["食費", "食", [], [
    ["主食", "米,ごはん,ご飯,パン,食パン,麺,うどん,そば,蕎麦,パスタ,スパゲ,ラーメン,もち,餅,シリアル,オートミール,焼きそば"],
    ["肉・魚・卵", "肉,鶏,豚,牛,ひき肉,ハム,ベーコン,ソーセージ,ウインナー,魚,鮭,さけ,サバ,さば,まぐろ,刺身,えび,いか,たこ,卵,たまご,玉子,ツナ,しらす,ちくわ,かまぼこ"],
    ["野菜・果物", "野菜,キャベツ,レタス,玉ねぎ,たまねぎ,にんじん,人参,じゃがいも,大根,ねぎ,もやし,トマト,きゅうり,なす,ピーマン,白菜,ほうれん,小松菜,ブロッコリー,きのこ,しめじ,えのき,しいたけ,椎茸,バナナ,りんご,みかん,いちご,果物,フルーツ,サラダ"],
    ["乳製品・豆腐など", "牛乳,ミルク,ヨーグルト,チーズ,バター,豆腐,納豆,豆乳,油揚げ,厚揚げ"],
    ["調味料・油", "醤油,しょうゆ,味噌,みそ,塩,砂糖,酢,油,オイル,マヨ,ケチャップ,ソース,ドレッシング,だし,スパイス,胡椒,こしょう,みりん,料理酒,つゆ,ポン酢,カレールー"],
    ["惣菜・冷凍食品", "惣菜,弁当,冷凍,おにぎり,唐揚げ,からあげ,コロッケ,餃子,ぎょうざ,サンドイッチ,寿司,カップ麺,カップラーメン,カップ焼きそば,レトルト"],
    ["お菓子・飲み物", "菓子,チョコ,ポテト,スナック,クッキー,アイス,ガム,飴,グミ,ジュース,お茶,緑茶,麦茶,コーヒー,水,炭酸,コーラ,ビール,酒,飲料,ドリンク"],
  ]],
  ["外食", "外", [], [
    ["お店で食べる", "定食,レストラン,ランチ,ディナー,焼肉,居酒屋,ラーメン屋,牛丼,寿司屋,ファミレス"],
    ["コンビニ・テイクアウト", "コンビニ,セブン,ローソン,ファミマ,ファミリーマート,テイクアウト,持ち帰り,マック,マクドナルド,ウーバー,出前,デリバリー"],
    ["カフェ", "カフェ,スタバ,スターバックス,ドトール,タリーズ,コメダ,喫茶"],
  ]],
  ["日用品", "日", [], [
    ["洗剤・掃除", "洗剤,柔軟剤,漂白,スポンジ,掃除,ゴミ袋,ごみ袋,クリーナー,除菌"],
    ["紙類", "ティッシュ,トイレット,キッチンペーパー,ペーパー"],
    ["体のケア", "シャンプー,リンス,コンディショナー,ボディ,石鹸,せっけん,歯ブラシ,歯磨き,ハミガキ,綿棒,マスク,生理,カミソリ,ハンドソープ"],
    ["台所用品", "ラップ,アルミ,ホイル,保存袋,ジップ,食器,フライパン"],
    ["その他", ""],
  ]],
  ["住まい", "住", [], [
    ["家賃", "家賃,管理費,共益費"],
    ["家具・家電", "家具,家電,ニトリ,イケア,ikea,電球,カーテン"],
  ]],
  ["光熱費", "光", [], [
    ["電気", "電気"],
    ["ガス", "ガス"],
    ["水道", "水道"],
  ]],
  ["通信費", "通", [], [
    ["携帯", "携帯,スマホ,ドコモ,docomo,ahamo,au,povo,ソフトバンク,ワイモバイル,linemo,楽天モバイル,uq"],
    ["ネット", "ネット,光回線,wifi,wi-fi,プロバイダ"],
  ]],
  ["サブスク", "サ", [], [
    ["動画・音楽", "netflix,ネトフリ,プライム,hulu,u-next,disney,ディズニー,spotify,apple music,youtube,abema,dazn,動画,音楽"],
    ["アプリ", "アプリ,icloud,google one,chatgpt,claude"],
    ["その他", ""],
  ]],
  ["交通費", "交", [], [
    ["電車・バス", "電車,バス,suica,pasmo,icoca,定期,jr,地下鉄,新幹線"],
    ["タクシー", "タクシー"],
    ["車", "ガソリン,駐車,高速,車検"],
  ]],
  ["美容・衣服", "美", ["美容/衣服"], [
    ["服・靴", "服,シャツ,パンツ,ズボン,靴,スニーカー,ユニクロ,しまむら,靴下,下着,コート"],
    ["美容院", "美容院,カット,ヘア"],
    ["化粧品", "化粧,コスメ,ファンデ,リップ,化粧水,乳液,日焼け止め"],
  ]],
  ["医療費", "医", [], [
    ["病院", "病院,クリニック,医院,歯科,診察"],
    ["薬", "薬,湿布,目薬,サプリ"],
  ]],
  ["娯楽・交際", "娯", ["娯楽"], [
    ["趣味", "本,漫画,マンガ,ゲーム,dvd"],
    ["遊び・旅行", "映画,カラオケ,旅行,ホテル,チケット,ライブ"],
    ["プレゼント・付き合い", "プレゼント,ギフト,飲み会,お祝い,香典"],
  ]],
  ["その他", "他", [], []],
];
/* 印の色（明るい背景・濃い文字／ダーク表示の背景・文字）。分類ごとに番号で選ぶ */
const KB_PAL = [
  ["#DDEFE7", "#14503D", "#173528", "#8FE0BE"],
  ["#FCE9D9", "#A3410A", "#3A2717", "#F6BB82"],
  ["#E3ECF7", "#2D5A8A", "#1B2A3D", "#A9C8EE"],
  ["#F0E6DA", "#6B4A2B", "#33281D", "#E0C6A6"],
  ["#FBF1CC", "#6E5100", "#352C10", "#EBD27A"],
  ["#EDE5F5", "#5B3E8A", "#2B2238", "#CDB6EE"],
  ["#F7E1EA", "#8A2E55", "#3A1F2A", "#F0B3CC"],
  ["#E0F0F2", "#1D6670", "#17312F", "#95D8DE"],
  ["#F8E3DF", "#9A3B2C", "#3A221E", "#F2B2A6"],
  ["#E6EEE0", "#3F6B2A", "#222F1B", "#B5D9A0"],
  ["#E8E6F7", "#43408A", "#24233A", "#BDB9F0"],
  ["#EAE6DD", "#3A4048", "#2A2E33", "#C9CDD2"],
];
/* 支払い方法の名前から種類を推測する（移行・追加のとき。あとで変えられる） */
const KIND_GUESS = [
  ["後払い", /バンドル|後払い|ペイディ|paidy|atone/i],
  ["スマホ決済", /d払い|paypay|ペイペイ|楽天ペイ|au ?pay|メルペイ|line ?pay|電子マネー|ペイ$/i],
  ["チャージ式", /suica|pasmo|icoca|nanaco|waon|edy|チャージ|プリペ/i],
  ["デビット", /デビット/],
  ["口座", /口座|振込|振替|引き落とし|銀行/],
  ["現金", /現金/],
  ["カード", /カード|クレカ|クレジット|エポス|セゾン|ライフ|visa|jcb|楽天|イオン|三井住友|アメックス|ビュー/i],
];
const guessKind = n => {
  const g = KIND_GUESS.find(([k, re]) => re.test(n) && KS.kinds.includes(k));
  return g ? g[0] : "";
};

/* ===================== 小さな関数 ===================== */
const subsOf = c => (KS && KS.subs[c]) || [];
const metKind = n => (KS && KS.mkind[n]) || "";
const kuniq = a => [...new Set(a.filter(Boolean))];
function lookOf(c) {
  const l = (KS && KS.look[c]) || {};
  const di = KB_DRAFT.findIndex(d => d[0] === c);
  const ch = [...String(c).replace(/[\u{1F000}-\u{1FFFF}☀-➿️]/gu, "").trim()][0] || "・";
  return { k: l.k || (di >= 0 ? KB_DRAFT[di][1] : ch), c: Number.isInteger(l.c) ? l.c % KB_PAL.length : di >= 0 ? di : hashHue(c) % KB_PAL.length };
}
function markHTML(c, sm) {
  const l = lookOf(c),
    p = KB_PAL[l.c];
  return `<span class="kmk${sm ? " sm" : ""}" style="--a:${p[0]};--b:${p[1]};--c:${p[2]};--d:${p[3]}" aria-hidden="true">${esc(l.k)}</span>`;
}
const kPeriodRange = p => {
  const [s, e] = FIN.periodRange(p);
  return `${md(s)}〜${md(e)}`;
};
/* 差の文字と色：増えたらオレンジ、減ったら緑 */
const kdiff = (d, short) => {
  const v = short ? Math.abs(d).toLocaleString("ja-JP") : yen(Math.abs(d));
  return d > 0 ? `<span class="kd kup">+${v}</span>` : d < 0 ? `<span class="kd kdn">−${v}</span>` : `<span class="kd keq">±0</span>`;
};
const SV = (d, w = 20) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const KI = {
  back: SV('<path d="M15 5l-7 7 7 7"/>', 24),
  chev: `<span class="kchev">${SV('<path d="M9 5l7 7-7 7"/>', 18)}</span>`,
  cat: SV('<path d="M4 6h16M4 12h10M4 18h6"/>'),
  card: SV('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>'),
  cal: SV('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>'),
  dl: SV('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  more: SV('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>'),
  warn: SV('<path d="M12 3l10 18H2zM12 10v5M12 18v.5"/>'),
  ok: SV('<path d="M5 12l5 5 9-10"/>', 16),
  yen: SV('<path d="M6 4l6 8 6-8M12 12v8M7 13h10M7 17h10"/>'),
};
const khead = (title, back, right = "") => `<header class="lh kh"><button type="button" class="kback" data-tab="${back}" aria-label="戻る">${KI.back}</button><div class="lh-t"><h1>${title}</h1></div>${right}</header>`;
const kitemsIn = p => items.filter(i => inPeriod(i.date, p));

/* ===================== 品名から小分類を選ぶ ===================== */
let KB_KW = null; // {大分類: [[言葉, 小分類]]}（長い言葉から先に比べる）
function kwIndex() {
  if (KB_KW) return KB_KW;
  KB_KW = {};
  KB_DRAFT.forEach(([n, , alias, subs]) => {
    const list = [];
    subs.forEach(([s, kws]) => kws.split(",").filter(Boolean).forEach(k => list.push([normName(k), s])));
    list.sort((a, b) => b[0].length - a[0].length);
    [n, ...alias].forEach(x => (KB_KW[x] = list));
  });
  return KB_KW;
}
/* 品名・お店の言葉から（その大分類にある小分類だけ） */
function dictSub(text, cat) {
  const list = kwIndex()[cat];
  if (!list) return "";
  const t = normName(text),
    have = subsOf(cat);
  const hit = list.find(([k, s]) => k && t.includes(k) && have.includes(s));
  return hit ? hit[1] : "";
}
/* 品名を先に見て、なければお店の名前で */
const dictSub2 = (memo, shop, cat) => dictSub(memo || "", cat) || dictSub(shop || "", cat);
/* 前に同じ品名を入れたときの分類 → なければ言葉から。{cat, sub, why} */
function guessCatSub(memo, shop, cat) {
  const n = normName(memo);
  if (n) {
    const prev = items
      .filter(i => i.sub && normName(i.memo) === n && CATS.includes(i.category) && subsOf(i.category).includes(i.sub))
      .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    if (prev) return { cat: prev.category, sub: prev.sub, why: "前に同じ品名をそう分けたため" };
  }
  const s = dictSub2(memo, shop, cat);
  return s ? { cat, sub: s, why: "品名の言葉から" } : null;
}

/* ===================== はじめての移行 =====================
  ・たたき台の大分類を足し、前の名前（娯楽・美容/衣服）はたたき台の名前に合わせる。並びもたたき台の順に
  ・小分類・印を入れる。支払い方法の種類は名前から推測。今までの明細は品名から小分類を振る */
function catRenameCore(old, nn) {
  const L = MASTER.cats,
    idx = L.findIndex(x => x.n === old),
    ex = L.findIndex(x => x.n === nn);
  if (idx < 0 || old === nn) return 0;
  let k = 0;
  items = items.map(i => (i.category === old ? (k++, { ...i, category: nn }) : i));
  rules = rules.map(r => {
    const x = JSON.parse(JSON.stringify(r));
    if (x.cat === old) x.cat = nn;
    if (x.from === old) x.from = nn;
    if (x.to === old) x.to = nn;
    if (x.set && x.set.category === old) x.set.category = nn;
    return x;
  });
  if (ex >= 0) {
    if (!L[ex].b && L[idx].b) L[ex].b = L[idx].b;
    L.splice(idx, 1);
    KS.subs[nn] = kuniq([...subsOf(nn), ...subsOf(old)]);
    if (!KS.look[nn] && KS.look[old]) KS.look[nn] = KS.look[old];
  } else {
    L[idx].n = nn;
    if (KS.subs[old]) KS.subs[nn] = KS.subs[old];
    if (KS.look[old]) KS.look[nn] = KS.look[old];
  }
  delete KS.subs[old];
  delete KS.look[old];
  KS.fixed.forEach(f => f.cat === old && (f.cat = nn));
  if (ledger.filter.c === old) ledger.filter.c = nn;
  if (graph.sel === old) graph.sel = nn;
  if (entry.open && entry.d.category === old) entry.d.category = nn;
  applyMaster();
  return k;
}
function kbMigrate() {
  if (!KS || KS.v >= 1) return false;
  KB_DRAFT.forEach(([n, , alias]) => {
    if (CATS.includes(n)) return;
    const a = alias.find(x => CATS.includes(x));
    if (a) catRenameCore(a, n);
    else MASTER.cats.push(mkE(n));
  });
  /* 並び：たたき台の順 → ほかの大分類 → その他 */
  const order = KB_DRAFT.map(d => d[0]);
  const draft = order.filter(n => n !== "その他").map(n => MASTER.cats.find(x => x.n === n));
  const rest = MASTER.cats.filter(x => !order.includes(x.n));
  MASTER.cats = [...draft, ...rest, MASTER.cats.find(x => x.n === "その他")].filter(Boolean);
  applyMaster();
  KB_DRAFT.forEach(([n, k, , subs], i) => {
    if (!KS.subs[n]) KS.subs[n] = subs.map(s => s[0]);
    if (!KS.look[n]) KS.look[n] = { k, c: i };
  });
  CATS.forEach(c => KS.subs[c] || (KS.subs[c] = []));
  METHODS.forEach(m => {
    if (!KS.mkind[m]) {
      const g = guessKind(m);
      if (g) KS.mkind[m] = g;
    }
  });
  items = items.map(i => {
    if (i.sub || !subsOf(i.category).length) return i;
    const s = dictSub2(i.memo, i.shop, i.category);
    return s ? { ...i, sub: s } : i;
  });
  KS.v = 1;
  kbSaveAll();
  return true;
}
/* 明細・マスタ・ルール・家計簿の設定をまとめて保存（送るのは変わったところだけ） */
function kbSaveAll() {
  saveMasterLocal();
  saveRulesLocal();
  saveKSLocal();
  save();
}

/* ===================== 毎月決まって出るお金 =====================
  {id, n:名前, a:金額（毎回変わるものは最初の額）, cat, sub, day:毎月何日（31=末日）, met, vary:毎回変わる, memo, last:入れ終わった月 YYYY-MM, until:この月で終わり}
  その日になると明細に入る（明細の ID は "fx-<id>-<月>" にして、2台で同時に入れても1件になるように）。
  毎回変わるものは前回の額で「仮」（kari）として入り、直すまでお知らせを出す */
function fixedDate(m, day) {
  const [y, mm] = m.split("-").map(Number);
  const last = new Date(y, mm, 0).getDate();
  return `${m}-${String(Math.min(day, last)).padStart(2, "0")}`;
}
const fxItems = f => items.filter(i => i.fx === f.id).sort((a, b) => (a.date < b.date ? 1 : -1));
const fxAmount = f => (f.vary ? (fxItems(f)[0] || { amount: f.a }).amount : f.a);
const fxEnded = f => !!f.until && f.until < today().slice(0, 7);
function fxNext(f) {
  const m = f.last ? shiftM(f.last, 1) : today().slice(0, 7);
  if (f.until && m > f.until) return null;
  return fixedDate(m, f.day);
}
function fixedRun() {
  if (!KS || !KS.v) return false;
  const td = today(),
    cur = td.slice(0, 7);
  let n = 0;
  KS.fixed.forEach(f => {
    let m = f.last ? shiftM(f.last, 1) : cur;
    while (m <= cur && (!f.until || m <= f.until)) {
      const date = fixedDate(m, f.day);
      if (date > td) break;
      const id = `fx-${f.id}-${m}`;
      if (!items.some(i => i.id === id)) {
        const it = { id, date, amount: fxAmount(f), category: f.cat, method: f.met, memo: f.n, fx: f.id };
        if (f.sub) it.sub = f.sub;
        if (f.vary) it.kari = true;
        items.push(it);
        learn(it);
      }
      f.last = m;
      n++;
      m = shiftM(m, 1);
    }
  });
  if (n) {
    saveKSLocal();
    save();
  }
  return n > 0;
}
/* 新しく登録したとき：今月度にもう過ぎた日の分も入れるか（past）で、どこから入れるかを決める */
function fixedStart(f, past) {
  const td = today(),
    cur = td.slice(0, 7),
    prev = shiftM(cur, -1),
    ps = FIN.periodRange(thisPeriod())[0];
  if (past) f.last = fixedDate(prev, f.day) >= ps ? shiftM(cur, -2) : prev;
  else f.last = fixedDate(cur, f.day) <= td ? cur : prev;
}
const kariItems = () => items.filter(i => i.kari).sort((a, b) => (a.date < b.date ? -1 : 1));
function kbAfterSync() {
  const a = kbMigrate(),
    b = fixedRun();
  if (a || b) render();
}

/* ===================== 画面の状態 ===================== */
const KB2_PAGES = { kset: renderKset, kcat: renderKcat, kmet: renderKmet, kfix: renderKfix, kexp: renderKexp, ksum: renderKsum };
const k2 = {
  menu: null, // 開いている ⋯ のメニュー
  edit: null, // その場で名前を入れている欄 {t, c?, s?, n?}
  open: new Set(), // 分類の画面で開いている大分類
  metAdd: null, // 支払い方法を追加する欄 {n, kind}
  armed: null, // 2回押すと消す
  p: null, // 集計の月度
  sum: "cat", // 集計の切り替え cat / shop / met
  sopen: new Set(), // 集計で開いている行
  shopSort: "amt",
  exp: { secs: { cats: true, kinds: true, mets: true, fixed: true, items: true }, per: "all", pm: "", fmt: "json" },
};
function kb2Render(t) {
  const f = KB2_PAGES[t];
  if (!f || !KS) return;
  f();
}
const kRe = () => kb2Render(view.tab);
const menuKey = (...a) => a.join("\u0001");

/* ===================== 設定のトップ ===================== */
function renderKset() {
  const nSub = CATS.reduce((s, c) => s + subsOf(c).length, 0);
  const fx = KS.fixed.filter(f => !fxEnded(f));
  const kari = kariItems().length;
  const nb = MASTER.cats.filter(x => x.b > 0).length;
  const row = (tab, ic, t, s, extra = "", g) =>
    `<button type="button" class="krow" data-tab="${tab}"><span class="kic${g ? " g" : ""}">${ic}</span><span class="kt"><b>${t}</b><small>${s}</small></span>${extra}${KI.chev}</button>`;
  $("v-kset").innerHTML = `<div class="kwrap">${khead("家計簿の設定", "money")}
  <h2 class="ksec">家計簿のしくみ</h2>
  <div class="kcard">${row("kcat", KI.cat, "分類（大分類・小分類）", `${CATS.length}の大分類・${nSub}の小分類`)}${row("kmet", KI.card, "支払い方法と種類", `${METHODS.length}の支払い方法・${KS.kinds.length}の種類`)}${row(
    "kfix",
    KI.cal,
    "毎月決まって出るお金",
    fx.length ? `${fx.length}件・月 ${yen(fx.reduce((s, f) => s + fxAmount(f), 0))}` : "まだありません",
    kari ? `<span class="kbadge">仮 ${kari}件</span>` : "",
  )}</div>
  <h2 class="ksec">月度と予算</h2>
  <div class="kcard"><button type="button" class="krow" data-lsettings="inc"><span class="kt"><b>月度の始まり（給料日）</b><small>今の月度 ${kPeriodRange(thisPeriod())}</small></span><span class="kval num">${FIN.paydayNum()}日</span>${KI.chev}</button>${row("budget", KI.yen, "大分類ごとの予算", nb ? `買った額で数える・${nb}つに設定ずみ` : "買った額で数える・まだ決めていません")}</div>
  <h2 class="ksec">データ</h2>
  <div class="kcard">${row("kexp", KI.dl, "書き出し", "分類・種類・支払い方法・固定費・明細を1つのファイルに", "", 1)}${row("rules", KI.more, "そのほかの設定", "自動分類ルール・収入・支払いの設定など", "", 1)}</div>
  <p class="knote">締め日・支払日・利息・口座の残高は、次の「支払い・返済」の段階で、書き出したファイルを元に決めます。</p></div>`;
}

/* ===================== 分類（大分類・小分類） ===================== */
function renderKcat() {
  if (!k2.open.size && CATS.length) k2.open.add(CATS[0]);
  const p = thisPeriod();
  const cnt = {};
  kitemsIn(p).forEach(i => {
    const k = menuKey(i.category, i.sub || "");
    cnt[k] = (cnt[k] || 0) + 1;
  });
  const blocks = CATS.map(c => {
    const x = MASTER.cats.find(m => m.n === c) || {},
      subs = subsOf(c),
      open = k2.open.has(c),
      mk = menuKey("c", c);
    const head = `<div class="kcb-h">${GRIP("kcat")}<button type="button" class="kcb-t" data-kopen="${esc(c)}" aria-expanded="${open}">${markHTML(c)}<span><b>${esc(c)}</b><small>${subs.length ? `小分類 ${subs.length}` : "小分類なし"}${x.b ? `・予算 ${yen(x.b)}` : ""}</small></span></button><button type="button" class="kdot" data-kmenu="c" data-kc="${esc(c)}" aria-label="${esc(c)}のメニュー" aria-expanded="${k2.menu === mk}">⋯</button></div>`;
    const menu =
      k2.menu === mk
        ? `<div class="kmenu"><button type="button" data-kcedit="${esc(c)}">名前・印・予算を変える</button><button type="button" class="bad" data-kcdel="${esc(c)}">消す</button></div>`
        : "";
    let body = "";
    if (open) {
      const rows = subs
        .map(s => {
          const sk = menuKey("s", c, s);
          if (k2.edit && k2.edit.t === "sub" && k2.edit.c === c && k2.edit.s === s) return editRowHTML(s, "小分類の名前");
          const n = cnt[menuKey(c, s)] || 0;
          return (
            `<div class="ksr" data-sortrow data-ks="${esc(s)}">${GRIP("ksub")}<span class="ksr-n">${esc(s)}</span><small>今月度 ${n}件</small><button type="button" class="kdot" data-kmenu="s" data-kc="${esc(c)}" data-ks="${esc(s)}" aria-label="${esc(s)}のメニュー" aria-expanded="${k2.menu === sk}">⋯</button></div>` +
            (k2.menu === sk
              ? `<div class="kmenu sub"><button type="button" data-ksren="1" data-kc="${esc(c)}" data-ks="${esc(s)}">名前を変える</button><button type="button" data-ksmove="1" data-kc="${esc(c)}" data-ks="${esc(s)}">別の大分類へ移す</button><button type="button" class="bad" data-ksdel="1" data-kc="${esc(c)}" data-ks="${esc(s)}">消す</button></div>`
              : "")
          );
        })
        .join("");
      const adding = k2.edit && k2.edit.t === "addsub" && k2.edit.c === c;
      body = `<div class="ksubs" data-kc="${esc(c)}">${rows}</div>${adding ? editRowHTML("", "新しい小分類の名前") : `<button type="button" class="kadd" data-ksadd="${esc(c)}">＋ ${esc(c)}に小分類を追加</button>`}`;
    }
    return `<div class="kcb${open ? " open" : ""}" data-sortrow data-kc="${esc(c)}">${head}${menu}${body}</div>`;
  }).join("");
  $("v-kcat").innerHTML = `<div class="kwrap">${khead("分類", "kset")}
  <p class="khint">大分類をタップで開く／閉じる。⠿ を押さえたまま上下に動かすと並べ替え。⋯ から名前を変える・別の大分類へ移す・消す。</p>
  <div class="kcats">${blocks}</div>
  <button type="button" class="kaddbig" data-kcnew="1">＋ 大分類を追加</button></div>`;
  focusEdit();
}
function editRowHTML(v, label) {
  return `<div class="kedit"><input type="text" id="k-edit" value="${esc(v)}" aria-label="${label}" placeholder="${label}" enterkeyhint="done" autocomplete="off"><button type="button" class="lbtn sm pri" data-keditok="1">保存</button><button type="button" class="lbtn sm" data-keditno="1">やめる</button></div>`;
}
function focusEdit() {
  const el = $("k-edit");
  if (el && document.activeElement !== el) {
    el.focus();
    el.select();
  }
}
SORT_DONE.kcat = (box, rows) => {
  const order = rows.map(r => r.dataset.kc);
  const nl = order.map(n => MASTER.cats.find(x => x.n === n)).filter(Boolean);
  if (nl.length === MASTER.cats.length) {
    MASTER.cats = nl;
    applyMaster();
    saveMaster();
  }
  render();
};
SORT_DONE.ksub = (box, rows) => {
  const c = box.dataset.kc;
  const nl = rows.map(r => r.dataset.ks);
  if (c && nl.length === subsOf(c).length) {
    KS.subs[c] = nl;
    saveKS();
  }
  render();
};
/* 名前の確定（その場の欄） */
function editCommit() {
  const e = k2.edit,
    el = $("k-edit");
  if (!e || !el) return;
  const v = el.value.trim();
  if (!v) return ltoast("名前を入れてください");
  if (e.t === "addsub") {
    if (subsOf(e.c).includes(v)) return ltoast(`「${v}」はもうあります`);
    KS.subs[e.c] = [...subsOf(e.c), v];
    k2.edit = null;
    saveKS();
    ltoast(`「${e.c}」に「${v}」を追加しました`);
  } else if (e.t === "sub") {
    if (v !== e.s) subRename(e.c, e.s, v);
    k2.edit = null;
  } else if (e.t === "met") {
    if (v !== e.n) metRename(e.n, v);
    k2.edit = null;
  } else if (e.t === "addkind") {
    if (KS.kinds.includes(v)) return ltoast(`「${v}」はもうあります`);
    KS.kinds.push(v);
    k2.edit = null;
    saveKS();
  } else if (e.t === "kind") {
    if (v !== e.n) kindRename(e.n, v);
    k2.edit = null;
  }
  render();
}
function subRename(c, old, nn) {
  const ex = subsOf(c).includes(nn);
  let k = 0;
  items = items.map(i => (i.category === c && i.sub === old ? (k++, { ...i, sub: nn }) : i));
  KS.subs[c] = ex ? subsOf(c).filter(s => s !== old) : subsOf(c).map(s => (s === old ? nn : s));
  KS.fixed.forEach(f => f.cat === c && f.sub === old && (f.sub = nn));
  saveKSLocal();
  save();
  ltoast(ex ? `「${old}」を「${nn}」にまとめました（明細 ${k}件）` : `「${old}」を「${nn}」に変えました（明細 ${k}件）`);
}
/* 小分類の明細を別の分類へ移す（toSub が空なら小分類なし） */
function subReassign(c, s, toC, toS) {
  let k = 0;
  items = items.map(i => {
    if (i.category !== c || i.sub !== s) return i;
    k++;
    const x = { ...i, category: toC };
    if (toS) x.sub = toS;
    else delete x.sub;
    return x;
  });
  KS.fixed.forEach(f => {
    if (f.cat === c && f.sub === s) {
      f.cat = toC;
      f.sub = toS || "";
    }
  });
  return k;
}
/* 大分類の印・名前・予算のシート（追加も同じ） */
function catEditOpen(c) {
  const x = c ? MASTER.cats.find(m => m.n === c) : null;
  const l = c ? lookOf(c) : { k: "", c: CATS.length % KB_PAL.length };
  openSheet({ k: "kcatedit", orig: c || null, f: { n: c || "", k: c ? l.k : "", c: l.c, b: x && x.b ? x.b : "" } });
}
function catEditHTML() {
  const s = lv.sheet,
    f = s.f;
  const sw = KB_PAL.map(
    (p, i) => `<button type="button" class="ksw${f.c === i ? " on" : ""}" data-kcol="${i}" style="--a:${p[0]};--c:${p[2]}" aria-label="色 ${i + 1}" aria-pressed="${f.c === i}"></button>`,
  ).join("");
  const p = KB_PAL[f.c];
  const prev = `<span class="kmk big" style="--a:${p[0]};--b:${p[1]};--c:${p[2]};--d:${p[3]}" aria-hidden="true">${esc(f.k || [...f.n][0] || "・")}</span>`;
  return {
    t: s.orig ? `「${s.orig}」を変える` : "大分類を追加",
    b: `<div class="kprev">${prev}<label class="lfld" style="flex:1">名前<input type="text" data-kff="n" value="${esc(f.n)}" placeholder="例：ペット" data-focus></label></div>
    <label class="lfld">印（1文字）<input type="text" data-kff="k" value="${esc(f.k)}" maxlength="2" placeholder="空なら名前の1文字目"></label>
    <div class="lfld">色<div class="ksws">${sw}</div></div>
    <label class="lfld">予算（月度・買った額）<input type="number" inputmode="numeric" data-nocalc data-kff="b" value="${esc(f.b)}" placeholder="なし"></label>`,
    f: `<button type="button" class="lbtn pri big" data-kcsave="1">${s.orig ? "保存する" : "追加する"}</button>`,
  };
}
function catEditSave() {
  const s = lv.sheet,
    f = s.f,
    n = String(f.n || "").trim();
  if (!n) return ltoast("名前を入れてください");
  if (n !== s.orig && (CATS.includes(n) || METHODS.includes(n))) return ltoast(`「${n}」はもうあります`);
  let c = s.orig;
  if (!c) {
    MASTER.cats.push(mkE(n));
    KS.subs[n] = [];
    c = n;
    k2.open.add(n);
  } else if (n !== c) {
    const k = catRenameCore(c, n);
    if (k2.open.delete(c)) k2.open.add(n);
    ltoast(`「${c}」を「${n}」に変えました（明細 ${k}件）`);
    c = n;
  }
  const m = MASTER.cats.find(x => x.n === c);
  const b = Math.round(Number(f.b) || 0);
  if (b > 0) m.b = b;
  else delete m.b;
  const k = [...String(f.k || "").trim()][0];
  KS.look[c] = { c: f.c };
  if (k) KS.look[c].k = k;
  applyMaster();
  closeSheet();
  kbSaveAll();
  render();
}
/* 大分類を消す：明細・小分類を別の大分類へ移してから */
function catDelHTML() {
  const s = lv.sheet,
    c = s.c,
    n = items.filter(i => i.category === c).length,
    subs = subsOf(c);
  const others = CATS.filter(x => x !== c);
  const nfx = KS.fixed.filter(f => f.cat === c).length;
  return {
    t: `「${c}」を消す`,
    b: `<p class="lp">${n ? `この大分類の明細が <b>${n}件</b>${subs.length ? `、小分類が ${subs.length}つ` : ""}あります。消す前に移す先を選んでください。` : subs.length ? `明細はありません。小分類が ${subs.length}つあります。` : "明細も小分類もありません。"}</p>
    ${
      n || subs.length || nfx
        ? `<label class="lfld">移す先の大分類<select data-native data-kto>${others.map(x => `<option${x === s.to ? " selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
    ${
      subs.length
        ? `<div class="kopts" role="radiogroup" aria-label="小分類の扱い"><label class="kopt"><input type="radio" name="kkeep" data-kkeep="1"${s.keep ? " checked" : ""}><span><b>小分類ごと移す</b><small>${esc(subs.join("・"))} を移す先の小分類にする</small></span></label><label class="kopt"><input type="radio" name="kkeep" data-kkeep="0"${s.keep ? "" : " checked"}><span><b>移す先では小分類なしにする</b><small>小分類はなくなります</small></span></label></div>`
        : ""
    }`
        : ""
    }
    <p class="lp lfoot">決まって出るお金・自動分類ルールでこの大分類を使っている分も、移す先に付け替えます。予算はなくなります。</p>`,
    f: `<div class="lrow2"><button type="button" class="lbtn" data-lclose>やめる</button><button type="button" class="lbtn kdanger" data-kcdelok="1">${n ? `${n}件を移して消す` : "消す"}</button></div>`,
  };
}
function catDelete() {
  const s = lv.sheet,
    c = s.c,
    to = s.to;
  if (CATS.length <= 1) return ltoast("最後の1つは消せません");
  if (!CATS.includes(to) || to === c) return ltoast("移す先を選んでください");
  const undo = lifeSnapKS();
  const subs = subsOf(c);
  let k = 0;
  items = items.map(i => {
    if (i.category !== c) return i;
    k++;
    const x = { ...i, category: to };
    if (!s.keep || !x.sub) delete x.sub;
    return x;
  });
  if (s.keep) KS.subs[to] = kuniq([...subsOf(to), ...subs]);
  KS.fixed.forEach(f => {
    if (f.cat === c) {
      f.cat = to;
      if (!s.keep) f.sub = "";
    }
  });
  rules = rules.map(r => {
    const x = JSON.parse(JSON.stringify(r));
    if (x.cat === c) x.cat = to;
    if (x.from === c) x.from = to;
    if (x.to === c) x.to = to;
    if (x.set && x.set.category === c) x.set.category = to;
    return x;
  });
  MASTER.cats = MASTER.cats.filter(x => x.n !== c);
  delete KS.subs[c];
  delete KS.look[c];
  k2.open.delete(c);
  k2.menu = null;
  if (ledger.filter.c === c) ledger.filter.c = "";
  applyMaster();
  closeSheet();
  kbSaveAll();
  render();
  ltoast(`「${c}」を消しました（明細 ${k}件を「${to}」へ）`, undo);
}
/* 小分類を消す：明細の移す先を選んでから */
function subDelHTML() {
  const s = lv.sheet,
    { c, sub } = s;
  const n = items.filter(i => i.category === c && i.sub === sub).length,
    np = kitemsIn(thisPeriod()).filter(i => i.category === c && i.sub === sub).length;
  const opt = (cc, ss, label, rec) => {
    const v = menuKey(cc, ss);
    return `<label class="kopt${s.to === v ? " on" : ""}"><input type="radio" name="kto" data-kto2="${esc(v)}"${s.to === v ? " checked" : ""}><span><b>${label}</b></span>${rec ? `<em class="krec">おすすめ</em>` : ""}</label>`;
  };
  const same = [opt(c, "", `${esc(c)}（小分類なし）`, 1), ...subsOf(c).filter(x => x !== sub).map(x => opt(c, x, `${esc(c)} ＞ ${esc(x)}`))].join("");
  const otherOpts = CATS.filter(x => x !== c)
    .flatMap(cc => [menuKey(cc, ""), ...subsOf(cc).map(x => menuKey(cc, x))])
    .map(v => {
      const [cc, ss] = v.split("\u0001");
      return `<option value="${esc(v)}"${s.to === v ? " selected" : ""}>${esc(cc)}${ss ? ` ＞ ${esc(ss)}` : "（小分類なし）"}</option>`;
    })
    .join("");
  return {
    t: `「${sub}」を消す`,
    b: `<p class="lp">${n ? `この小分類の明細が <b>${n}件</b>（今月度 ${np}件）あります。消す前に、明細をどこへ移すか選んでください。` : "この小分類の明細はありません。"}</p>
    <div class="klbl">移す先</div><div class="kopts">${same}</div>
    <label class="lfld">別の大分類から選ぶ<select data-native data-kto3><option value="">選ばない</option>${otherOpts}</select></label>
    <p class="lp lfoot">決まって出るお金でこの小分類を使っている分も、移す先に付け替えます。</p>`,
    f: `<div class="lrow2"><button type="button" class="lbtn" data-lclose>やめる</button><button type="button" class="lbtn kdanger" data-ksdelok="1">${n ? `${n}件を移して消す` : "消す"}</button></div>`,
  };
}
function subDelete() {
  const s = lv.sheet,
    [toC, toS] = String(s.to || "").split("\u0001");
  if (!CATS.includes(toC)) return ltoast("移す先を選んでください");
  const undo = lifeSnapKS();
  const k = subReassign(s.c, s.sub, toC, toS || "");
  KS.subs[s.c] = subsOf(s.c).filter(x => x !== s.sub);
  k2.menu = null;
  closeSheet();
  kbSaveAll();
  render();
  ltoast(`「${s.sub}」を消しました${k ? `（明細 ${k}件を移しました）` : ""}`, undo);
}
function subMoveHTML() {
  const s = lv.sheet;
  const opts = CATS.filter(x => x !== s.c)
    .map(cc => `<label class="kopt${s.to === cc ? " on" : ""}"><input type="radio" name="kmv" data-kmv="${esc(cc)}"${s.to === cc ? " checked" : ""}>${markHTML(cc, 1)}<span><b>${esc(cc)}</b></span></label>`)
    .join("");
  const n = items.filter(i => i.category === s.c && i.sub === s.sub).length;
  return {
    t: `「${s.sub}」を別の大分類へ`,
    b: `<p class="lp">「${esc(s.c)}」の小分類「${esc(s.sub)}」を、明細（${n}件）ごと移します。</p><div class="kopts">${opts}</div>`,
    f: `<button type="button" class="lbtn pri big" data-ksmoveok="1">移す</button>`,
  };
}
function subMove() {
  const s = lv.sheet;
  if (!CATS.includes(s.to)) return ltoast("移す先を選んでください");
  const undo = lifeSnapKS();
  const k = subReassign(s.c, s.sub, s.to, s.sub);
  KS.subs[s.c] = subsOf(s.c).filter(x => x !== s.sub);
  KS.subs[s.to] = kuniq([...subsOf(s.to), s.sub]);
  k2.menu = null;
  k2.open.add(s.to);
  closeSheet();
  kbSaveAll();
  render();
  ltoast(`「${s.sub}」を「${s.to}」へ移しました（明細 ${k}件）`, undo);
}
/* 取り消し用：明細・マスタ・ルール・家計簿の設定を控える */
function lifeSnapKS() {
  const s = { it: cj(items), ms: cj(MASTER), ru: cj(rules), ks: cj(KS) };
  return () => {
    items = JSON.parse(s.it);
    MASTER = normMaster(JSON.parse(s.ms));
    rules = JSON.parse(s.ru);
    KS = normKS(JSON.parse(s.ks));
    applyMaster();
    kbSaveAll();
    render();
  };
}

/* ===================== 支払い方法と種類 ===================== */
function renderKmet() {
  const p = thisPeriod();
  const cnt = {};
  kitemsIn(p).forEach(i => (cnt[i.method] = (cnt[i.method] || 0) + 1));
  const rows = METHODS.map(n => {
    const mk = menuKey("m", n),
      kd = metKind(n);
    if (k2.edit && k2.edit.t === "met" && k2.edit.n === n) return editRowHTML(n, "支払い方法の名前");
    const menu =
      k2.menu === mk
        ? `<div class="kmenu"><span class="klbl kfull">種類</span>${KS.kinds.map(k => `<button type="button" class="kc sm" data-kmk="${esc(k)}" data-kn="${esc(n)}" aria-pressed="${kd === k}">${esc(k)}</button>`).join("")}<span class="kbr"></span><button type="button" data-kmren="${esc(n)}">名前を変える</button><button type="button" class="bad" data-kmdel="${esc(n)}">消す</button></div>`
        : "";
    return (
      `<div class="ksr km" data-sortrow data-kn="${esc(n)}">${GRIP("kmet")}<span class="ksr-n"><b>${esc(n)}</b><small>今月度 ${cnt[n] || 0}件</small></span>${kd ? `<span class="kchip">${esc(kd)}</span>` : `<span class="kchip wn">種類なし</span>`}<button type="button" class="kdot" data-kmenu="m" data-kn="${esc(n)}" aria-label="${esc(n)}のメニュー" aria-expanded="${k2.menu === mk}">⋯</button></div>` + menu
    );
  }).join("");
  const a = k2.metAdd;
  const add = a
    ? `<div class="kcard kform kon"><b>支払い方法を追加</b><label class="lfld">名前<input type="text" id="k-metn" value="${esc(a.n)}" placeholder="例：楽天カード" autocomplete="off"></label><div class="klbl">種類</div><div class="kchips" role="group" aria-label="種類">${KS.kinds
        .map(k => `<button type="button" class="kc" data-kmak="${esc(k)}" aria-pressed="${a.kind === k}">${esc(k)}</button>`)
        .join("")}</div><div class="lrow2"><button type="button" class="lbtn" data-kmano="1">やめる</button><button type="button" class="lbtn pri" data-kmaok="1">追加する</button></div></div>`
    : `<button type="button" class="kaddbig" data-kmadd="1">＋ 支払い方法を追加</button>`;
  const kc = {};
  METHODS.forEach(n => metKind(n) && (kc[metKind(n)] = (kc[metKind(n)] || 0) + 1));
  const kinds = KS.kinds
    .map(k => {
      const mk = menuKey("k", k);
      if (k2.edit && k2.edit.t === "kind" && k2.edit.n === k) return editRowHTML(k, "種類の名前");
      return (
        `<div class="ksr" data-sortrow data-kk="${esc(k)}">${GRIP("kkind")}<span class="ksr-n">${esc(k)}</span><small>${kc[k] || 0}つ</small><button type="button" class="kdot" data-kmenu="k" data-kk="${esc(k)}" aria-label="${esc(k)}のメニュー" aria-expanded="${k2.menu === mk}">⋯</button></div>` +
        (k2.menu === mk
          ? `<div class="kmenu sub"><button type="button" data-kkren="${esc(k)}">名前を変える</button><button type="button" class="bad" data-kkdel="${esc(k)}">${k2.armed === "kk" + k ? "もう一度押すと消す" : "消す"}</button></div>`
          : "")
      );
    })
    .join("");
  const addKind = k2.edit && k2.edit.t === "addkind" ? editRowHTML("", "新しい種類の名前") : `<button type="button" class="kadd" data-kkadd="1">＋ 種類を追加</button>`;
  $("v-kmet").innerHTML = `<div class="kwrap">${khead("支払い方法と種類", "kset")}
  <h2 class="ksec">支払い方法 <small>並び順＝入力するときの並び</small></h2>
  <div class="kcard kmets">${rows}</div>${add}
  <h2 class="ksec">種類 <small>⠿ で並べ替え・⋯ で名前を変える／消す</small></h2>
  <div class="kcard"><div class="kkinds">${kinds}</div>${addKind}</div>
  <p class="knote">「d払いはdカードから払われる」のようなつながりや、締め日・支払日は、次の「支払い・返済」の段階で設定します。</p></div>`;
  focusEdit();
}
SORT_DONE.kmet = (box, rows) => {
  const nl = rows.map(r => MASTER.mets.find(x => x.n === r.dataset.kn)).filter(Boolean);
  if (nl.length === MASTER.mets.length) {
    MASTER.mets = nl;
    applyMaster();
    saveMaster();
  }
  render();
};
SORT_DONE.kkind = (box, rows) => {
  const nl = rows.map(r => r.dataset.kk);
  if (nl.length === KS.kinds.length) {
    KS.kinds = nl;
    saveKS();
  }
  render();
};
function metRenameCore(old, nn) {
  const L = MASTER.mets,
    idx = L.findIndex(x => x.n === old),
    ex = L.findIndex(x => x.n === nn);
  if (idx < 0) return 0;
  let k = 0;
  items = items.map(i => (i.method === old ? (k++, { ...i, method: nn }) : i));
  rules = rules.map(r => {
    const x = JSON.parse(JSON.stringify(r));
    if (x.met === old) x.met = nn;
    if (x.set && x.set.method === old) x.set.method = nn;
    return x;
  });
  if (ex >= 0) L.splice(idx, 1);
  else L[idx].n = nn;
  if (KS.mkind[old] && !KS.mkind[nn]) KS.mkind[nn] = KS.mkind[old];
  delete KS.mkind[old];
  KS.fixed.forEach(f => f.met === old && (f.met = nn));
  if (ledger.filter.m === old) ledger.filter.m = nn;
  if (entry.open && entry.d.method === old) entry.d.method = nn;
  applyMaster();
  return k;
}
function metRename(old, nn) {
  if (CATS.includes(nn)) return ltoast(`「${nn}」は分類の名前にあります`);
  const ex = METHODS.includes(nn);
  const k = metRenameCore(old, nn);
  kbSaveAll();
  ltoast(ex ? `「${old}」を「${nn}」にまとめました（明細 ${k}件）` : `「${old}」を「${nn}」に変えました（明細 ${k}件）`);
}
function metDelHTML() {
  const s = lv.sheet,
    n = items.filter(i => i.method === s.n).length,
    nfx = KS.fixed.filter(f => f.met === s.n).length;
  return {
    t: `「${s.n}」を消す`,
    b: n || nfx
      ? `<p class="lp">この支払い方法の明細が <b>${n}件</b>${nfx ? `、決まって出るお金が ${nfx}件` : ""}あります。消す前に移す先を選んでください。</p><label class="lfld">移す先<select data-native data-kto>${METHODS.filter(x => x !== s.n)
          .map(x => `<option${x === s.to ? " selected" : ""}>${esc(x)}</option>`)
          .join("")}</select></label><p class="lp lfoot">カードの締め日などの設定はなくなります。</p>`
      : `<p class="lp">この支払い方法の明細はありません。消してよいですか？</p>`,
    f: `<div class="lrow2"><button type="button" class="lbtn" data-lclose>やめる</button><button type="button" class="lbtn kdanger" data-kmdelok="1">${n ? `${n}件を移して消す` : "消す"}</button></div>`,
  };
}
function metDelete() {
  const s = lv.sheet;
  if (METHODS.length <= 1) return ltoast("最後の1つは消せません");
  const undo = lifeSnapKS();
  const used = items.some(i => i.method === s.n) || KS.fixed.some(f => f.met === s.n);
  let k = 0;
  if (used) {
    if (!METHODS.includes(s.to) || s.to === s.n) return ltoast("移す先を選んでください");
    k = metRenameCore(s.n, s.to);
  } else {
    MASTER.mets = MASTER.mets.filter(x => x.n !== s.n);
    delete KS.mkind[s.n];
    applyMaster();
  }
  k2.menu = null;
  closeSheet();
  kbSaveAll();
  render();
  ltoast(`「${s.n}」を消しました${k ? `（明細 ${k}件を「${s.to}」へ）` : ""}`, undo);
}
function metAddSave() {
  const a = k2.metAdd,
    n = ($("k-metn") ? $("k-metn").value : a.n).trim();
  if (!n) return ltoast("名前を入れてください");
  if (CATS.includes(n) || METHODS.includes(n)) return ltoast(`「${n}」はもうあります`);
  MASTER.mets.push(mkE(n));
  if (a.kind) KS.mkind[n] = a.kind;
  k2.metAdd = null;
  applyMaster();
  kbSaveAll();
  render();
  ltoast(`「${n}」を追加しました`);
}
function kindRename(old, nn) {
  const ex = KS.kinds.includes(nn);
  KS.kinds = ex ? KS.kinds.filter(k => k !== old) : KS.kinds.map(k => (k === old ? nn : k));
  Object.keys(KS.mkind).forEach(m => KS.mkind[m] === old && (KS.mkind[m] = nn));
  saveKS();
  ltoast(ex ? `「${old}」を「${nn}」にまとめました` : `「${old}」を「${nn}」に変えました`);
}
function kindDelHTML() {
  const s = lv.sheet;
  const used = METHODS.filter(m => metKind(m) === s.n);
  return {
    t: `種類「${s.n}」を消す`,
    b: `<p class="lp">${esc(used.join("・"))} がこの種類です。付け替える先を選んでください。</p><label class="lfld">付け替える先<select data-native data-kto><option value="">種類なし</option>${KS.kinds
      .filter(k => k !== s.n)
      .map(k => `<option${k === s.to ? " selected" : ""}>${esc(k)}</option>`)
      .join("")}</select></label>`,
    f: `<div class="lrow2"><button type="button" class="lbtn" data-lclose>やめる</button><button type="button" class="lbtn kdanger" data-kkdelok="1">付け替えて消す</button></div>`,
  };
}
function kindDelete(k, to) {
  KS.kinds = KS.kinds.filter(x => x !== k);
  Object.keys(KS.mkind).forEach(m => {
    if (KS.mkind[m] !== k) return;
    if (to) KS.mkind[m] = to;
    else delete KS.mkind[m];
  });
  k2.menu = null;
  k2.armed = null;
  saveKS();
  render();
  ltoast(`種類「${k}」を消しました`);
}

/* ===================== 毎月決まって出るお金 ===================== */
function renderKfix() {
  const p = thisPeriod(),
    [ps, pe] = FIN.periodRange(p),
    td = today();
  const kari = kariItems();
  const done = [],
    soon = [],
    later = [],
    ended = [];
  KS.fixed.forEach(f => {
    const inP = fxItems(f).filter(i => i.date >= ps && i.date <= pe);
    inP.forEach(i => done.push({ f, i, d: i.date }));
    if (fxEnded(f)) return ended.push({ f, d: f.until });
    const nx = fxNext(f);
    if (!nx) return ended.push({ f, d: f.until });
    if (nx <= pe) soon.push({ f, d: nx });
    else later.push({ f, d: nx });
  });
  const by = (a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
  const row = (x, kind) => {
    const f = x.f,
      i = x.i,
      isK = i && i.kari;
    const sub = [f.cat + (f.sub ? "＞" + f.sub : ""), f.met, f.vary ? "毎回変わる" : ""].filter(Boolean).join("・");
    const amt = i ? i.amount : fxAmount(f);
    const st =
      kind === "done"
        ? isK
          ? `<small class="kw">仮 前回の額</small>`
          : `<small>${md(i.date)} 入った</small>`
        : kind === "end"
          ? `<small>${f.until ? `${+f.until.slice(5)}月で終わり` : "終わり"}</small>`
          : `<small>${md(x.d)} に入る</small>`;
    return `<button type="button" class="kfx${isK ? " kari" : ""}${kind === "end" ? " end" : ""}" data-kfx="${esc(f.id)}"><span class="kfx-d"><b>${f.day === 31 ? "末" : f.day}</b>日</span><span class="kt"><b>${esc(f.n)}</b><small>${esc(sub)}</small></span><span class="kfx-a num">${yen(amt)}${st}</span></button>`;
  };
  const list = (title, arr, kind) => (arr.length ? `<h2 class="ksec">${title}</h2><div class="kcard">${arr.sort(by).map(x => row(x, kind)).join("")}</div>` : "");
  const act = KS.fixed.filter(f => !fxEnded(f));
  const tot = act.reduce((s, f) => s + fxAmount(f), 0),
    got = done.reduce((s, x) => s + x.i.amount, 0),
    rest = soon.reduce((s, x) => s + fxAmount(x.f), 0);
  const banner = kari.length
    ? `<div class="kbanner">${KI.warn}<span><b>仮のまま ${kari.length}件</b><br>${esc(kuniq(kari.map(i => i.memo)).join("・"))}は前回の額で入っています。届いた額に直してください。</span></div>`
    : "";
  $("v-kfix").innerHTML = `<div class="kwrap">${khead("毎月決まって出るお金", "kset", `<button type="button" class="lbtn sm pri" data-kfxnew="1">＋ 追加</button>`)}
  ${banner}
  ${
    KS.fixed.length
      ? `<div class="kcard ktri"><div><small>月の合計</small><b class="num">${yen(tot)}</b></div><div><small>今月度 入った</small><b class="num">${yen(got)}</b></div><div><small>これから</small><b class="num">${yen(rest)}</b></div></div>`
      : `<section class="lc"><p class="lp">家賃・携帯・サブスクのように毎月出るお金を登録すると、その日に明細へ自動で入ります。電気・ガスのように毎回変わるものは、前回の額で「仮」として入ります。</p><button type="button" class="lbtn pri" data-kfxnew="1">＋ 最初の1件を登録する</button></section>`
  }
  ${list("これから入る", soon, "soon")}${list(`今月度もう入った（${md(ps)}〜）`, done, "done")}${list("次の月度から", later, "later")}${list("終わったもの", ended, "end")}
  ${KS.fixed.length ? `<p class="khint">額が決まっているものは、その日に明細へ自動で入ります。毎回変わるものは前回の額で「仮」として入り、直すまでホームにお知らせが出ます。</p>` : ""}</div>`;
}
const DAY_OPTS = v => Array.from({ length: 31 }, (_, k) => k + 1).map(d => `<option value="${d}"${d === v ? " selected" : ""}>${d === 31 ? "末日" : d + "日"}</option>`).join("");
function fixOpen(id) {
  const f = id ? KS.fixed.find(x => x.id === id) : null;
  const cat = CATS[0];
  openSheet({
    k: "kfixed",
    id: f ? f.id : null,
    past: true,
    f: f ? { ...f } : { n: "", a: "", vary: false, cat, sub: "", day: Number(today().slice(8)), met: lastMethod(), memo: "" },
  });
}
function fixHTML() {
  const s = lv.sheet,
    f = s.f,
    orig = s.id ? KS.fixed.find(x => x.id === s.id) : null;
  const kari = orig ? fxItems(orig).filter(i => i.kari) : [];
  const kb = kari
    .map(
      i => `<div class="kkari"><b>${md(i.date)} に仮で入った分</b><div class="kkari-r"><s class="num">${yen(i.amount)}</s><span aria-hidden="true">→</span><input type="number" inputmode="numeric" data-nocalc id="kk-${esc(i.id)}" placeholder="届いた額" aria-label="${md(i.date)}の届いた額"><button type="button" class="lbtn sm kwbtn" data-kkfix="${esc(i.id)}">直す</button></div><button type="button" class="llink" data-kkok="${esc(i.id)}">この額で合っている</button></div>`,
    )
    .join("");
  const subs = subsOf(f.cat);
  return {
    t: s.id ? "決まって出るお金を直す" : "決まって出るお金を登録",
    b: `<label class="lfld">名前<input type="text" data-kff="n" value="${esc(f.n)}" placeholder="例：家賃・携帯・電気"${s.id ? "" : " data-focus"}></label>
    <div class="lfld">金額<div class="lseg sm" role="radiogroup" aria-label="金額の決まり方"><button type="button" role="radio" data-kvary="0" aria-checked="${!f.vary}" ${!f.vary ? 'aria-current="page"' : ""}>毎月同じ額</button><button type="button" role="radio" data-kvary="1" aria-checked="${!!f.vary}" ${f.vary ? 'aria-current="page"' : ""}>毎回変わる</button></div>
    <input type="number" inputmode="numeric" data-nocalc data-kff="a" value="${esc(f.a)}" placeholder="${f.vary ? "前回（いちばん最近）の額" : "毎月の額"}" aria-label="金額">
    <span class="kfs">${f.vary ? "その日に前回の額で「仮」として入ります。届いたら直します。" : "その日に、この額で明細に入ります。"}</span></div>
    ${kb}
    <div class="lfld2"><label class="lfld">大分類<select data-native data-kff="cat">${CATS.map(c => `<option${c === f.cat ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
    <label class="lfld">小分類<select data-native data-kff="sub"><option value="">なし</option>${subs.map(x => `<option${x === f.sub ? " selected" : ""}>${esc(x)}</option>`).join("")}</select></label></div>
    <div class="lfld2"><label class="lfld">毎月<select data-native data-kff="day">${DAY_OPTS(Number(f.day))}</select></label><span></span></div>
    <div class="lfld">支払い方法<div class="kchips" role="group" aria-label="支払い方法">${METHODS.map(m => `<button type="button" class="kc" data-kfmet="${esc(m)}" aria-pressed="${f.met === m}">${esc(m)}</button>`).join("")}</div></div>
    <label class="lfld">メモ<input type="text" data-kff="memo" value="${esc(f.memo)}" placeholder="例：契約番号の下4けた"></label>
    ${!s.id ? `<label class="kck0"><input type="checkbox" data-kpast${s.past ? " checked" : ""}>今月度にもう過ぎた日の分も入れる</label>` : ""}
    ${
      s.id
        ? `<div class="kfoot"><button type="button" class="llink" data-kfxend="1">${orig && orig.until ? (fxEnded(orig) ? "再開する" : `${+orig.until.slice(5)}月で終わり（取り消す）`) : "今月で終わりにする"}</button><button type="button" class="llink bad" data-kfxdel="1">${lv.armed === "fxdel" ? "もう一度押すと消す" : "消す"}</button></div><p class="lp lfoot">「終わりにする」は来月から入らなくなるだけで、今までの明細は残ります。消しても今までの明細は残ります。</p>`
        : ""
    }`,
    f: `<button type="button" class="lbtn pri big" data-kfxsave="1">${s.id ? "保存する" : "登録する"}</button>`,
  };
}
function fixedSave() {
  const s = lv.sheet,
    f = s.f;
  const n = String(f.n || "").trim(),
    a = Math.round(Number(f.a) || 0);
  if (!n) return ltoast("名前を入れてください");
  if (!(a > 0)) return ltoast("金額を入れてください");
  if (!CATS.includes(f.cat)) return ltoast("大分類を選んでください");
  if (!METHODS.includes(f.met)) return ltoast("支払い方法を選んでください");
  const r = { n, a, vary: !!f.vary, cat: f.cat, sub: subsOf(f.cat).includes(f.sub) ? f.sub : "", day: Math.min(31, Math.max(1, Number(f.day) || 1)), met: f.met, memo: String(f.memo || "").trim() };
  if (s.id) {
    const o = KS.fixed.find(x => x.id === s.id);
    Object.assign(o, r);
  } else {
    const x = { id: uid(), ...r };
    fixedStart(x, s.past);
    KS.fixed.push(x);
  }
  closeSheet();
  saveKS();
  fixedRun();
  render();
  ltoast(s.id ? `「${n}」を保存しました` : `「${n}」を登録しました`);
}
/* 仮の額を直す（v が null なら、いまの額で合っている） */
function kariFix(id, v) {
  const i = items.find(x => x.id === id);
  if (!i) return;
  const undo = lifeSnapKS();
  items = items.map(x => {
    if (x.id !== id) return x;
    const y = { ...x };
    if (v != null) y.amount = v;
    delete y.kari;
    return y;
  });
  save();
  lifeRender();
  if (lv.sheet) renderSheet();
  ltoast(`${i.memo} を ${yen(v != null ? v : i.amount)} にしました`, undo);
}

/* ===================== 書き出し ===================== */
function expPeriods() {
  return [...new Set(items.map(i => FIN.periodOf(i.date)))].sort().reverse();
}
function expItems() {
  const e = k2.exp;
  if (e.per === "cur") return kitemsIn(thisPeriod());
  if (e.per === "pick") return kitemsIn(e.pm || thisPeriod());
  return items.slice();
}
function renderKexp() {
  const e = k2.exp,
    nSub = CATS.reduce((s, c) => s + subsOf(c).length, 0);
  const ck = (k, t, n) => `<label class="kck"><input type="checkbox" data-kexs="${k}"${e.secs[k] ? " checked" : ""}>${t}<small>${n}</small></label>`;
  const ps = expPeriods();
  if (!e.pm) e.pm = ps[0] || thisPeriod();
  const n = expItems().length;
  const fname = `okane-kakeibo-${today()}.${e.fmt}`;
  $("v-kexp").innerHTML = `<div class="kwrap">${khead("書き出し", "kset")}
  <p class="khint">家計簿の設定と明細を1つのファイルにまとめます。支払い・返済の設計は、このファイルを元に進めます。</p>
  <h2 class="ksec">入れるもの</h2>
  <div class="kcard">${ck("cats", "分類（大・小）", `${CATS.length}・${nSub}`)}${ck("kinds", "支払い方法の種類", KS.kinds.length)}${ck("mets", "支払い方法", METHODS.length)}${ck("fixed", "毎月決まって出るお金", KS.fixed.length)}${ck("items", "明細", `${n.toLocaleString("ja-JP")}件`)}</div>
  <h2 class="ksec">明細の期間</h2>
  <div class="lseg k3" role="radiogroup" aria-label="明細の期間">${[
    ["all", "全部"],
    ["cur", "今の月度"],
    ["pick", "月度を選ぶ"],
  ]
    .map(([k, t]) => `<button type="button" role="radio" data-kexper="${k}" aria-checked="${e.per === k}"${e.per === k ? ' aria-current="page"' : ""}>${t}</button>`)
    .join("")}</div>
  ${e.per === "pick" ? `<label class="lfld kpick">月度<select data-native data-kexpm>${ps.map(p => `<option value="${p}"${p === e.pm ? " selected" : ""}>${FIN.periodLabel(p)}（${kPeriodRange(p)}）</option>`).join("")}</select></label>` : ""}
  <h2 class="ksec">形式</h2>
  <div class="kcard">
    <label class="kck top"><input type="radio" name="kfmt" data-kexf="json"${e.fmt === "json" ? " checked" : ""}><span><b>JSON</b>（おすすめ）<small>全部入り。設計にそのまま使える</small></span></label>
    <label class="kck top"><input type="radio" name="kfmt" data-kexf="csv"${e.fmt === "csv" ? " checked" : ""}><span><b>CSV</b><small>明細だけを表にする。表計算ソフトで開く用</small></span></label>
  </div>
  <div class="kfile"><span>${fname}</span></div>
  <button type="button" class="lbtn pri big" data-kexgo="1">${KI.dl}ファイルに書き出す</button></div>`;
}
function expData() {
  const e = k2.exp,
    out = { app: "おかね手帳", kind: "家計簿の書き出し", v: 1, at: new Date().toISOString(), payday: FIN.paydayNum(), period: { now: thisPeriod(), range: FIN.periodRange(thisPeriod()) } };
  if (e.secs.cats) out.categories = MASTER.cats.map(x => ({ name: x.n, mark: lookOf(x.n).k, color: lookOf(x.n).c, budget: x.b || null, subs: subsOf(x.n) }));
  if (e.secs.kinds) out.kinds = KS.kinds.slice();
  if (e.secs.mets) out.methods = MASTER.mets.map(x => ({ name: x.n, kind: metKind(x.n) || null, card: x.card || null }));
  if (e.secs.fixed) out.fixed = KS.fixed.map(f => ({ ...f }));
  if (e.secs.items) {
    out.itemsPeriod = e.per === "all" ? "all" : e.per === "cur" ? thisPeriod() : e.pm;
    out.items = expItems()
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
      .map(i => {
        const o = { id: i.id, date: i.date, period: FIN.periodOf(i.date), amount: i.amount, category: i.category, sub: i.sub || "", method: i.method, kind: metKind(i.method) || "", name: i.memo || "", shop: i.shop || "" };
        if (i.qty) Object.assign(o, { qty: i.qty, unit: i.unit || "", unitPrice: Math.round((i.amount / i.qty) * 100) / 100 });
        if (i.note) o.note = i.note;
        if (i.fx) o.fixed = i.fx;
        if (i.kari) o.kari = true;
        if (i.rid) o.receipt = i.rid;
        if (i.use) o.use = i.use;
        return o;
      });
  }
  return out;
}
function expCSV() {
  const q = v => {
    const s = String(v == null ? "" : v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["日付", "月度", "金額", "大分類", "小分類", "支払い方法", "種類", "品名", "お店", "数", "単位", "単価", "メモ", "仮", "決まって出るお金"];
  const rows = expItems()
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map(i => [i.date, FIN.periodOf(i.date), i.amount, i.category, i.sub || "", i.method, metKind(i.method), i.memo || "", i.shop || "", i.qty || "", i.qty ? i.unit || "" : "", i.qty ? Math.round(i.amount / i.qty) : "", i.note || "", i.kari ? "仮" : "", i.fx ? (KS.fixed.find(f => f.id === i.fx) || {}).n || "" : ""]);
  return "﻿" + [head, ...rows].map(r => r.map(q).join(",")).join("\r\n");
}
function expGo() {
  const e = k2.exp;
  if (!Object.values(e.secs).some(Boolean)) return ltoast("入れるものを選んでください");
  const text = e.fmt === "csv" ? expCSV() : JSON.stringify(expData(), null, 1);
  const blob = new Blob([text], { type: e.fmt === "csv" ? "text/csv" : "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `okane-kakeibo-${today()}.${e.fmt}`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
  ltoast("書き出しました");
}

/* ===================== 集計 ===================== */
function renderKsum() {
  const p = k2.p || thisPeriod(),
    cur = kitemsIn(p),
    prev = prevItems(p);
  const tot = sumOf(cur),
    ptot = sumOf(prev);
  const canNext = p < thisPeriod();
  const tabs = [
    ["cat", "分類"],
    ["shop", "お店"],
    ["met", "支払い方法"],
  ]
    .map(([k, t]) => `<button type="button" data-ksum="${k}"${k2.sum === k ? ' aria-current="page"' : ""}>${t}</button>`)
    .join("");
  const body = k2.sum === "shop" ? sumShopHTML(cur, prev) : k2.sum === "met" ? sumMetHTML(cur, prev) : sumCatHTML(p, cur, prev);
  $("v-ksum").innerHTML = `<div class="kwrap">${khead("集計", "money", `<button type="button" class="lh-gear" data-tab="kset" aria-label="家計簿の設定">${GEAR}</button>`)}
  <div class="kper"><button type="button" data-kper="-1" aria-label="前の月度">‹</button><div><b>${FIN.periodLabel(p)}</b><small>${kPeriodRange(p)}${p === thisPeriod() ? `・今日 ${md(today())}` : ""}</small></div><button type="button" data-kper="1" aria-label="次の月度"${canNext ? "" : " disabled"}>›</button></div>
  <div class="kcard ktot"><div class="ktot-l"><small>使った額</small><b class="num">${yen(tot)}</b></div><div class="ktot-r"><small>${cmpLabel(p)} ${yen(ptot)}</small>${kdiff(tot - ptot)}</div></div>
  <div class="lseg k3" role="tablist" aria-label="集計の切り替え">${tabs}</div>
  ${body}</div>`;
}
const kbar = (v, mx, lt) => `<span class="kbar${lt ? " lt" : ""}"><i style="width:${mx > 0 ? Math.max(1, Math.min(100, (v / mx) * 100)).toFixed(1) : 0}%"></i></span>`;
function groupSum(arr, key) {
  const m = new Map();
  arr.forEach(i => {
    const k = key(i);
    m.set(k, (m.get(k) || 0) + i.amount);
  });
  return m;
}
function sumCatHTML(p, cur, prev) {
  const cs = groupSum(cur, i => i.category),
    pc = groupSum(prev, i => i.category);
  const rows = [...cs.entries()].sort((a, b) => b[1] - a[1]);
  if (!rows.length) return `<section class="lc"><p class="lp mu">この月度の明細はまだありません</p></section>`;
  const mx = rows[0][1];
  const g = budgetData(p);
  const html = rows
    .map(([c, v]) => {
      const open = k2.sopen.has("c" + c),
        x = MASTER.cats.find(m => m.n === c),
        kari = cur.some(i => i.category === c && i.kari);
      let sub = "";
      if (open) {
        const ci = cur.filter(i => i.category === c),
          pi = prev.filter(i => i.category === c);
        const ss = groupSum(ci, i => i.sub || ""),
          ps = groupSum(pi, i => i.sub || "");
        const sr = [...ss.entries()].sort((a, b) => (a[0] === "" ? 1 : b[0] === "" ? -1 : b[1] - a[1]));
        const smx = Math.max(...sr.map(r => r[1]), 1);
        sub = `<div class="ksubl">${sr
          .map(
            ([s, sv]) =>
              `<button type="button" class="ksubr" data-kitems="c" data-kc="${esc(c)}" data-ks="${esc(s)}" data-knone="${s ? "" : "1"}"><span class="kn">${s ? esc(s) : "小分類なし"}</span>${kbar(sv, smx, 1)}<span class="kv num">${yen(sv)}</span>${kdiff(sv - (ps.get(s) || 0), 1)}</button>`,
          )
          .join("")}</div>`;
        if (x && x.b) {
          const r = g.rows && g.rows.find(rr => rr.c === c);
          const used = r ? r.v : v;
          sub = `<div class="kbud">予算 ${yen(x.b)} の ${Math.round((used / x.b) * 100)}%・${used <= x.b ? `あと ${yen(x.b - used)}` : `${yen(used - x.b)} 超えています`}</div>` + sub;
        }
      }
      return `<button type="button" class="ksumr${open ? " open" : ""}" data-kso="c${esc(c)}" aria-expanded="${open}"><span class="ksumr-t">${markHTML(c, 1)}<span>${esc(c)}</span>${kari ? `<span class="kchip wn">仮あり</span>` : ""}<b class="num">${yen(v)}</b></span><span class="ksumr-u">${kbar(v, mx)}${kdiff(v - (pc.get(c) || 0))}</span></button>${sub}`;
    })
    .join("");
  const unused = CATS.filter(c => !cs.has(c));
  return `<div class="kcard ksum">${html}</div><p class="khint">大分類をタップで小分類を開く。小分類をタップでその明細へ。${unused.length ? `<br>この月度まだ使っていない：${esc(unused.join("・"))}` : ""}</p>`;
}
/* お店：名前のゆれ（全角半角・カタカナひらがな）はまとめる。表示は一番よく使った書き方 */
function shopGroups(arr) {
  const m = new Map();
  arr.forEach(i => {
    const k = i.shop ? normName(i.shop) : "";
    if (!m.has(k)) m.set(k, { k, v: 0, n: 0, names: {}, cats: {}, ids: [] });
    const g = m.get(k);
    g.v += i.amount;
    g.n++;
    if (i.shop) g.names[i.shop] = (g.names[i.shop] || 0) + 1;
    g.cats[i.category] = (g.cats[i.category] || 0) + i.amount;
  });
  m.forEach(g => (g.name = Object.entries(g.names).sort((a, b) => b[1] - a[1])[0]?.[0] || ""));
  return m;
}
const catChips = cats =>
  `<span class="kcc">${Object.entries(cats)
    .sort((a, b) => b[1] - a[1])
    .map(([c, v]) => {
      const p = KB_PAL[lookOf(c).c];
      return `<span class="kcchip" style="--a:${p[0]};--b:${p[1]};--c:${p[2]};--d:${p[3]}">${esc(c)} ${yen(v)}</span>`;
    })
    .join("")}</span>`;
function sumShopHTML(cur, prev) {
  const cg = shopGroups(cur),
    pg = shopGroups(prev);
  const none = cg.get(""),
    pnone = pg.get("");
  const rows = [...cg.values()].filter(g => g.k).sort((a, b) => (k2.shopSort === "cnt" ? b.n - a.n || b.v - a.v : b.v - a.v));
  const mx = Math.max(...rows.map(g => (k2.shopSort === "cnt" ? g.n : g.v)), 1);
  const html = rows
    .map(g => {
      const open = k2.sopen.has("s" + g.k);
      const pv = (pg.get(g.k) || { v: 0 }).v;
      return `<button type="button" class="ksumr${open ? " open" : ""}" data-kso="s${esc(g.k)}" aria-expanded="${open}"><span class="ksumr-t"><span>${esc(g.name)}</span><b class="num">${yen(g.v)}</b></span><span class="ksumr-u">${kbar(k2.shopSort === "cnt" ? g.n : g.v, mx)}${kdiff(g.v - pv)}</span><span class="ksmall">${g.n}回・1回あたり ${yen(Math.round(g.v / g.n))}</span></button>${
        open ? `<div class="kopen">${catChips(g.cats)}<button type="button" class="llink" data-kitems="s" data-kshop="${esc(g.k)}">明細を見る ›</button></div>` : ""
      }`;
    })
    .join("");
  const nshop = rows.length,
    nvisit = rows.reduce((s, g) => s + g.n, 0);
  return `<div class="kbar2"><span class="ksmall">${nshop}つのお店・${nvisit}回</span><span class="kchips"><button type="button" class="kc sm" data-kshsort="amt" aria-pressed="${k2.shopSort === "amt"}">金額順</button><button type="button" class="kc sm" data-kshsort="cnt" aria-pressed="${k2.shopSort === "cnt"}">回数順</button></span></div>
  ${rows.length ? `<div class="kcard ksum">${html}</div>` : `<section class="lc"><p class="lp mu">お店が入った明細はまだありません。レシートの貼り付けや入力で「お店」を入れると、ここにまとまります。</p></section>`}
  ${none ? `<div class="kcard ksum"><button type="button" class="ksumr" data-kitems="s" data-kshop=""><span class="ksumr-t"><span class="kmid">お店の入っていない明細</span><b class="num">${yen(none.v)}</b></span><span class="ksmall">決まって出るお金・手で入れた分など・${cmpLabel(k2.p || thisPeriod())}より ${kdiff(none.v - (pnone ? pnone.v : 0))}</span></button></div>` : ""}
  <p class="khint">お店をタップで、分類の内訳と明細へ。名前のゆれ（全角・半角、カタカナ・ひらがな）はまとめて数えます。</p>`;
}
function sumMetHTML(cur, prev) {
  const ms = groupSum(cur, i => i.method),
    pm = groupSum(prev, i => i.method);
  if (!ms.size) return `<section class="lc"><p class="lp mu">この月度の明細はまだありません</p></section>`;
  const mx = Math.max(...ms.values(), 1);
  const kinds = [...KS.kinds, ""];
  const html = kinds
    .map(k => {
      const list = [...ms.entries()].filter(([n]) => (metKind(n) || "") === k || (k === "" && !KS.kinds.includes(metKind(n)) && metKind(n))).sort((a, b) => b[1] - a[1]);
      if (!list.length) return "";
      const sub = list.reduce((s, x) => s + x[1], 0);
      return (
        `<div class="kgrp"><span>${k ? esc(k) : "種類なし"}</span><b class="num">${yen(sub)}</b></div>` +
        list
          .map(([n, v]) => {
            const open = k2.sopen.has("m" + n),
              kari = cur.some(i => i.method === n && i.kari);
            const cats = {};
            if (open) cur.filter(i => i.method === n).forEach(i => (cats[i.category] = (cats[i.category] || 0) + i.amount));
            return `<button type="button" class="ksumr${open ? " open" : ""}" data-kso="m${esc(n)}" aria-expanded="${open}"><span class="ksumr-t"><span>${esc(n)}</span>${kari ? `<span class="kchip wn">仮あり</span>` : ""}<b class="num">${yen(v)}</b></span><span class="ksumr-u">${kbar(v, mx)}${kdiff(v - (pm.get(n) || 0))}</span></button>${
              open ? `<div class="kopen">${catChips(cats)}<button type="button" class="llink" data-kitems="m" data-kn="${esc(n)}">明細を見る ›</button></div>` : ""
            }`;
          })
          .join("")
      );
    })
    .join("");
  return `<div class="kcard ksum">${html}</div><p class="khint">ここは「買った日」で数えた額です。カードごとの請求額・引き落とし日は「支払い・返済」の段階で出します。</p>`;
}
/* 明細の一覧（集計から開く） */
function kitemsHTML() {
  const s = lv.sheet,
    p = s.p;
  const list = kitemsIn(p)
    .filter(s.match)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const rows = list
    .map(i => {
      const sub = [i.shop, i.method, i.sub || i.category].filter(Boolean).join("・");
      return `<button type="button" class="lrc" data-kedit="${esc(i.id)}"><span><b>${esc(i.memo || i.category)}${i.kari ? `<em class="ltag">仮</em>` : ""}</b><small>${md(i.date)}（${lwd(i.date)}）・${esc(sub)}</small></span><span class="num">${yen(i.amount)}</span></button>`;
    })
    .join("");
  return { t: `${esc(s.title)}（${FIN.periodLabel(p)}）`, b: `<div class="ldsum"><span>${list.length}件</span><b class="num">${yen(sumOf(list))}</b></div><div>${rows || `<p class="lp mu">明細はありません</p>`}</div>` };
}

/* ===================== 1件の明細を入れる・直す ===================== */
const UNITS = ["個", "本", "袋", "パック", "枚", "箱", "缶", "g", "kg", "ml", "L", "回"];
function entryOpen(id, back, date) {
  if (id) {
    const i = items.find(x => x.id === id);
    if (!i) return;
    openSheet({
      k: "kentry",
      id,
      back,
      catT: true,
      subT: true,
      d: { date: i.date, amount: i.amount, memo: i.memo || "", qty: i.qty || "", unit: i.unit || "個", price: i.qty ? Math.round((i.amount / i.qty) * 100) / 100 : "", category: i.category, sub: i.sub || "", method: i.method, shop: i.shop || "", note: i.note || "" },
    });
  } else {
    openSheet({ k: "kentry", id: null, back, catT: false, subT: false, d: { date: date || lday(), amount: "", memo: "", qty: "", unit: "個", price: "", category: catOrder()[0], sub: "", method: lastMethod(), shop: "", note: "" } });
  }
}
function recentShops() {
  const seen = new Set(),
    out = [];
  [...items]
    .filter(i => i.shop)
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .some(i => {
      const k = normName(i.shop);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(i.shop);
      }
      return out.length >= 6;
    });
  return out;
}
function entryHTML2() {
  const s = lv.sheet,
    x = s.d,
    ed = !!s.id;
  const subs = subsOf(x.category);
  const units = kuniq([...UNITS, x.unit]);
  const orig = ed ? items.find(i => i.id === s.id) : null;
  return {
    t: ed ? "明細を直す" : "明細を入れる",
    b: `<div class="kamt"><span>払った額</span><input type="number" inputmode="numeric" data-nocalc id="kf-amount" data-kfe="amount" value="${esc(x.amount)}" placeholder="0" aria-label="払った額"${ed ? "" : " data-focus"}></div>
    ${orig && orig.kari ? `<p class="kwhy kw">${KI.warn}<span>前回の額で仮に入っています。届いた額にして保存すると「仮」が外れます。</span></p>` : ""}
    <label class="lfld">品名<input type="text" data-kfe="memo" value="${esc(x.memo)}" placeholder="例：ポテトチップス" autocomplete="off"></label>
    ${s.why ? `<p class="kwhy">${KI.ok}<span>品名から「${esc(x.category)}${x.sub ? "＞" + esc(x.sub) : ""}」を選びました（${esc(s.why)}）。違えば下で変えられます。</span></p>` : ""}
    <div class="lfld">数と単価<div class="kqty"><input type="number" inputmode="decimal" id="kf-qty" data-kfe="qty" value="${esc(x.qty)}" placeholder="数" aria-label="数"><select data-native data-kfe="unit" aria-label="単位">${units.map(u => `<option${u === x.unit ? " selected" : ""}>${esc(u)}</option>`).join("")}</select><span aria-hidden="true">×</span><input type="number" inputmode="decimal" id="kf-price" data-kfe="price" value="${esc(x.price)}" placeholder="単価" aria-label="単価"></div><span class="kfs">入れると払った額を計算します。空でもかまいません。</span></div>
    <div class="lfld">大分類<div class="kchips" role="group" aria-label="大分類">${catOrder()
      .map(c => `<button type="button" class="kc" data-kfc="${esc(c)}" aria-pressed="${x.category === c}">${esc(c)}</button>`)
      .join("")}</div></div>
    ${subs.length ? `<div class="lfld">小分類（選ばなくてもよい）<div class="kchips" role="group" aria-label="小分類">${subs.map(c => `<button type="button" class="kc" data-kfs="${esc(c)}" aria-pressed="${x.sub === c}">${esc(c)}</button>`).join("")}</div></div>` : ""}
    <div class="lfld">支払い方法<div class="kchips" role="group" aria-label="支払い方法">${METHODS.map(m => `<button type="button" class="kc" data-kfm="${esc(m)}" aria-pressed="${x.method === m}">${esc(m)}</button>`).join("")}</div></div>
    <div class="lfld">お店<input type="text" data-kfe="shop" value="${esc(x.shop)}" placeholder="なくてもよい" autocomplete="off" list="k-shops"><datalist id="k-shops">${recentShops()
      .map(n => `<option value="${esc(n)}"></option>`)
      .join("")}</datalist><div class="kchips">${recentShops()
      .slice(0, 4)
      .map(n => `<button type="button" class="kc sm g" data-kfshop="${esc(n)}">${esc(n)}</button>`)
      .join("")}</div></div>
    <div class="lfld2"><label class="lfld">日付<input type="date" data-kfe="date" value="${esc(x.date)}" max="${today()}"></label><label class="lfld">メモ<input type="text" data-kfe="note" value="${esc(x.note)}" placeholder="なくてもよい" autocomplete="off"></label></div>
    ${ed ? `<button type="button" class="llink bad kdel" data-kfdel="1">${lv.armed === "kfdel" ? "もう一度押すと消す" : "この明細を消す"}</button>` : ""}`,
    f: ed
      ? `<button type="button" class="lbtn pri big" data-kfsave="1">保存</button>`
      : `<div class="lrow2"><button type="button" class="lbtn" data-kfsave="more">もう1件（同じお店）</button><button type="button" class="lbtn pri" data-kfsave="1">保存</button></div>`,
  };
}
function entryGuess() {
  const s = lv.sheet,
    x = s.d;
  if (s.subT) return;
  const g = guessCatSub(x.memo, x.shop, x.category);
  if (!g) return;
  if (g.cat !== x.category && s.catT) {
    if (!subsOf(x.category).length) return;
    const s2 = dictSub2(x.memo, x.shop, x.category);
    if (!s2) return;
    x.sub = s2;
    s.why = "品名の言葉から";
    return;
  }
  x.category = g.cat;
  x.sub = g.sub;
  s.why = g.why;
}
function kfSave(more) {
  const s = lv.sheet,
    x = s.d;
  const amt = Math.round(Number(x.amount) || 0);
  if (!(amt > 0)) return ltoast("払った額を入れてください");
  if (!x.date) return ltoast("日付を入れてください");
  if (!CATS.includes(x.category)) return ltoast("大分類を選んでください");
  const undo = lifeSnapKS();
  const base = s.id ? { ...items.find(i => i.id === s.id) } : { id: uid() };
  const it = Object.assign(base, { date: x.date, amount: amt, category: x.category, method: x.method, memo: String(x.memo || "").trim() || x.category });
  const set = (k, v) => (v ? (it[k] = v) : delete it[k]);
  set("sub", subsOf(x.category).includes(x.sub) ? x.sub : "");
  set("shop", String(x.shop || "").trim());
  set("note", String(x.note || "").trim());
  const q = Number(x.qty);
  if (q > 0) {
    it.qty = Math.round(q * 100) / 100;
    it.unit = x.unit || "個";
  } else {
    delete it.qty;
    delete it.unit;
  }
  delete it.kari;
  if (s.id) items = items.map(i => (i.id === s.id ? it : i));
  else items.push(it);
  learn(it);
  save();
  ltoast(`${it.memo} ${yen(amt)} を${s.id ? "保存" : "入れ"}ました${typeof budgetToast === "function" ? budgetToast([it]) : ""}`, undo);
  if (more) {
    s.d = { ...x, amount: "", memo: "", qty: "", price: "", sub: "", note: "" };
    s.subT = false;
    s.why = "";
    render();
    renderSheet();
    const f = $("kf-amount");
    if (f) f.focus();
    return;
  }
  const back = s.back;
  closeSheet();
  render();
  if (back) openSheet(back);
}

/* ===================== シートの登録（life-view.js の renderSheet が使う） ===================== */
Object.assign(LSHEETS, {
  kcatedit: catEditHTML,
  kcatdel: catDelHTML,
  ksubdel: subDelHTML,
  ksubmove: subMoveHTML,
  kmetdel: metDelHTML,
  kkinddel: kindDelHTML,
  kfixed: fixHTML,
  kitems: kitemsHTML,
  kentry: entryHTML2,
});

/* ===================== 操作 ===================== */
document.addEventListener("click", e => {
  const root = e.target.closest("#life, #lsheet");
  if (!root) return;
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  const S = lv.sheet;
  /* ---- 分類 ---- */
  if (d.kopen !== undefined) {
    k2.open.has(d.kopen) ? k2.open.delete(d.kopen) : k2.open.add(d.kopen);
    k2.menu = null;
    return kRe();
  }
  if (d.kmenu) {
    const key = d.kmenu === "c" ? menuKey("c", d.kc) : d.kmenu === "s" ? menuKey("s", d.kc, d.ks) : d.kmenu === "m" ? menuKey("m", d.kn) : menuKey("k", d.kk);
    k2.menu = k2.menu === key ? null : key;
    k2.edit = null;
    k2.armed = null;
    return kRe();
  }
  if (d.kcedit) return catEditOpen(d.kcedit);
  if (d.kcnew) return catEditOpen(null);
  if (d.kcol) {
    S.f.c = Number(d.kcol);
    return renderSheet();
  }
  if (d.kcsave) return catEditSave();
  if (d.kcdel) {
    if (CATS.length <= 1) return ltoast("最後の1つは消せません");
    return openSheet({ k: "kcatdel", c: d.kcdel, to: CATS.find(x => x !== d.kcdel && x === "その他") || CATS.find(x => x !== d.kcdel), keep: true });
  }
  if (d.kcdelok) return catDelete();
  if (d.ksadd) {
    k2.edit = { t: "addsub", c: d.ksadd };
    k2.menu = null;
    return kRe();
  }
  if (d.ksren) {
    k2.edit = { t: "sub", c: d.kc, s: d.ks };
    k2.menu = null;
    return kRe();
  }
  if (d.ksmove) return openSheet({ k: "ksubmove", c: d.kc, sub: d.ks, to: CATS.find(x => x !== d.kc) });
  if (d.ksmoveok) return subMove();
  if (d.ksdel) return openSheet({ k: "ksubdel", c: d.kc, sub: d.ks, to: menuKey(d.kc, "") });
  if (d.ksdelok) return subDelete();
  if (d.keditok) return editCommit();
  if (d.keditno) {
    k2.edit = null;
    return kRe();
  }
  /* ---- 支払い方法・種類 ---- */
  if (d.kmk) {
    if (KS.mkind[d.kn] === d.kmk) delete KS.mkind[d.kn];
    else KS.mkind[d.kn] = d.kmk;
    saveKS();
    return kRe();
  }
  if (d.kmren) {
    k2.edit = { t: "met", n: d.kmren };
    k2.menu = null;
    return kRe();
  }
  if (d.kmdel) {
    if (METHODS.length <= 1) return ltoast("最後の1つは消せません");
    return openSheet({ k: "kmetdel", n: d.kmdel, to: METHODS.find(x => x !== d.kmdel && x === FIN.CASH) || METHODS.find(x => x !== d.kmdel) });
  }
  if (d.kmdelok) return metDelete();
  if (d.kmadd) {
    k2.metAdd = { n: "", kind: KS.kinds[0] || "" };
    kRe();
    const el = $("k-metn");
    if (el) el.focus();
    return;
  }
  if (d.kmak) {
    k2.metAdd.n = $("k-metn") ? $("k-metn").value : k2.metAdd.n;
    k2.metAdd.kind = k2.metAdd.kind === d.kmak ? "" : d.kmak;
    return kRe();
  }
  if (d.kmano) {
    k2.metAdd = null;
    return kRe();
  }
  if (d.kmaok) return metAddSave();
  if (d.kkadd) {
    k2.edit = { t: "addkind" };
    return kRe();
  }
  if (d.kkren) {
    k2.edit = { t: "kind", n: d.kkren };
    k2.menu = null;
    return kRe();
  }
  if (d.kkdel) {
    const k = d.kkdel;
    if (METHODS.some(m => metKind(m) === k)) return openSheet({ k: "kkinddel", n: k, to: KS.kinds.find(x => x !== k) || "" });
    if (k2.armed !== "kk" + k) {
      k2.armed = "kk" + k;
      return kRe();
    }
    return kindDelete(k, "");
  }
  if (d.kkdelok) {
    const n = S.n,
      to = S.to;
    closeSheet();
    return kindDelete(n, to);
  }
  /* ---- 決まって出るお金 ---- */
  if (d.kfxnew) return fixOpen(null);
  if (d.kfx) return fixOpen(d.kfx);
  if (d.kvary !== undefined) {
    S.f.vary = d.kvary === "1";
    return renderSheet();
  }
  if (d.kfmet) {
    S.f.met = d.kfmet;
    return renderSheet();
  }
  if (d.kfxsave) return fixedSave();
  if (d.kfxend) {
    const o = KS.fixed.find(x => x.id === S.id);
    if (!o) return;
    if (o.until) {
      delete o.until;
      ltoast(`「${o.n}」をまた入るようにしました`);
    } else {
      o.until = today().slice(0, 7);
      ltoast(`「${o.n}」は今月で終わりにしました（来月から入りません）`);
    }
    saveKS();
    fixedRun();
    closeSheet();
    return render();
  }
  if (d.kfxdel) {
    if (lv.armed !== "fxdel") {
      lv.armed = "fxdel";
      return renderSheet();
    }
    const undo = lifeSnapKS();
    const o = KS.fixed.find(x => x.id === S.id);
    KS.fixed = KS.fixed.filter(x => x.id !== S.id);
    saveKS();
    closeSheet();
    render();
    return ltoast(`「${o ? o.n : ""}」を消しました（今までの明細は残ります）`, undo);
  }
  if (d.kkfix) {
    const el = $("kk-" + d.kkfix),
      v = Math.round(Number(el && el.value) || 0);
    if (!(v > 0)) return ltoast("届いた額を入れてください");
    return kariFix(d.kkfix, v);
  }
  if (d.kkok) return kariFix(d.kkok, null);
  /* ---- 書き出し ---- */
  if (d.kexper) {
    k2.exp.per = d.kexper;
    return kRe();
  }
  if (d.kexgo) return expGo();
  /* ---- 集計 ---- */
  if (d.kper) {
    const p = shiftM(k2.p || thisPeriod(), Number(d.kper));
    if (p > thisPeriod()) return;
    k2.p = p === thisPeriod() ? null : p;
    k2.sopen.clear();
    return kRe();
  }
  if (d.ksum) {
    k2.sum = d.ksum;
    return kRe();
  }
  if (d.kso) {
    k2.sopen.has(d.kso) ? k2.sopen.delete(d.kso) : k2.sopen.add(d.kso);
    return kRe();
  }
  if (d.kshsort) {
    k2.shopSort = d.kshsort;
    return kRe();
  }
  if (d.kitems) {
    const p = k2.p || thisPeriod();
    let match, title;
    if (d.kitems === "c") {
      const c = d.kc,
        sb = d.ks;
      match = i => i.category === c && (i.sub || "") === sb;
      title = `${c}＞${sb || "小分類なし"}`;
    } else if (d.kitems === "s") {
      const k = d.kshop;
      match = i => (i.shop ? normName(i.shop) : "") === k;
      title = k ? (items.find(i => i.shop && normName(i.shop) === k) || {}).shop || k : "お店なし";
    } else {
      const n = d.kn;
      match = i => i.method === n;
      title = n;
    }
    return openSheet({ k: "kitems", p, match, title });
  }
  /* ---- 入力 ---- */
  if (d.kedit) return entryOpen(d.kedit, S && S.k === "kitems" ? S : null);
  if (d.kentry !== undefined) return entryOpen(null, null, d.kentry || null);
  if (d.kfc) {
    S.d.category = d.kfc;
    if (!subsOf(d.kfc).includes(S.d.sub)) S.d.sub = "";
    S.catT = true;
    S.subT = false;
    S.why = "";
    entryGuess();
    return renderSheet();
  }
  if (d.kfs) {
    S.d.sub = S.d.sub === d.kfs ? "" : d.kfs;
    S.subT = true;
    S.why = "";
    return renderSheet();
  }
  if (d.kfm) {
    S.d.method = d.kfm;
    return renderSheet();
  }
  if (d.kfshop) {
    S.d.shop = d.kfshop;
    if (!S.subT) entryGuess();
    return renderSheet();
  }
  if (d.kfsave) return kfSave(d.kfsave === "more");
  if (d.kfdel) {
    if (lv.armed !== "kfdel") {
      lv.armed = "kfdel";
      return renderSheet();
    }
    const undo = lifeSnapKS();
    const it = items.find(i => i.id === S.id);
    items = items.filter(i => i.id !== S.id);
    save();
    const back = S.back;
    closeSheet();
    render();
    if (back) openSheet(back);
    return ltoast(`${it ? it.memo : "明細"} を消しました`, undo);
  }
});
/* 入力欄の書きかえ（描き直さずに中身だけ覚える。計算が要る所だけその欄を書きかえる） */
document.addEventListener("input", e => {
  const t = e.target,
    S = lv.sheet;
  if (!S || !t.closest("#lsheet")) return;
  const d = t.dataset;
  if (d.kff !== undefined) {
    S.f[d.kff] = t.value;
    if (d.kff === "n" || d.kff === "k") {
      const pv = $("lsheet").querySelector(".kmk.big");
      if (pv) pv.textContent = [...String(S.f.k || "").trim()][0] || [...String(S.f.n || "")][0] || "・";
    }
    return;
  }
  if (d.kfe !== undefined) {
    const x = S.d;
    x[d.kfe] = t.value;
    const q = Number(x.qty),
      pr = Number(x.price);
    if ((d.kfe === "qty" || d.kfe === "price") && q > 0 && pr > 0) {
      x.amount = Math.round(q * pr);
      $("kf-amount").value = x.amount;
    } else if (d.kfe === "amount" && q > 0 && Number(x.amount) > 0) {
      x.price = Math.round((Number(x.amount) / q) * 100) / 100;
      $("kf-price").value = x.price;
    }
  }
});
document.addEventListener("change", e => {
  const t = e.target,
    S = lv.sheet,
    d = t.dataset || {};
  if (t.closest && t.closest("#lsheet") && S) {
    if (d.kff === "cat") {
      S.f.cat = t.value;
      if (!subsOf(t.value).includes(S.f.sub)) S.f.sub = "";
      return renderSheet();
    }
    if (d.kff === "sub" || d.kff === "day") return (S.f[d.kff] = d.kff === "day" ? Number(t.value) : t.value);
    if (d.kpast !== undefined) return (S.past = t.checked);
    if (d.kto !== undefined) return (S.to = t.value);
    if (d.kkeep !== undefined) return (S.keep = d.kkeep === "1");
    if (d.kto2 !== undefined) {
      S.to = d.kto2;
      return renderSheet();
    }
    if (d.kto3 !== undefined) {
      if (t.value) S.to = t.value;
      return renderSheet();
    }
    if (d.kmv !== undefined) {
      S.to = d.kmv;
      return renderSheet();
    }
    if (d.kfe === "memo" || d.kfe === "shop") {
      S.d[d.kfe] = t.value;
      const before = S.d.category + "|" + S.d.sub;
      entryGuess();
      if (before !== S.d.category + "|" + S.d.sub) renderSheet();
      return;
    }
    if (d.kfe === "unit") return (S.d.unit = t.value);
  }
  if (t.closest && t.closest("#v-kexp")) {
    if (d.kexs) k2.exp.secs[d.kexs] = t.checked;
    if (d.kexf) k2.exp.fmt = d.kexf;
    if (d.kexpm !== undefined) k2.exp.pm = t.value;
    return kRe();
  }
});
document.addEventListener("keydown", e => {
  if (e.target.id === "k-edit") {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      editCommit();
    } else if (e.key === "Escape") {
      k2.edit = null;
      kRe();
    }
  } else if (e.target.id === "k-metn" && e.key === "Enter" && !e.isComposing) {
    e.preventDefault();
    metAddSave();
  }
});

/* クラウドに接続できなかったとき（kb.js の initSync）は、ここで移行・自動入力する */
if (window.kbNoCloud) kbAfterSync();
