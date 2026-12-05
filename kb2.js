/* ===================== 家計簿の設定に足したもの =====================
  ・分類は大分類と中分類の2段（マネーフォワードの分け方を土台に）。大分類は MASTER.cats（名前・並び・予算）、中分類は KS.subs[大分類]（並び順）
    明細は category（大分類）と sub（中分類。なしも可）
  ・毎月決まって出るお金：家賃・携帯などを登録すると、その日に明細へ自動で入る。毎回変わるもの（電気・ガス）は前回の額で「仮」として入り、届いたら直す
  ・家計簿の書き出し：分類・支払い方法・毎月決まって出るお金・明細を1つのファイル（JSON / CSV）に
  ・移行：前の分類（食費・外食・コンビニ・スーパーなど）を大分類・中分類に移す（1回だけ。KS.v = 2）
  画面は設定（歯車）の中。データは kb.js の KS（家計簿の設定。マスタとは別の文書）と items（明細）。
  KS の印（look）・種類（kinds, mkind）は前の版の名残で、今は使わない */

/* ===================== 大分類と中分類のたたき台 ===================== */
/* [大分類, アイコン, [中分類…]] */
const KB_TREE = [
  ["食費", "🍚", ["食料品", "外食", "カフェ", "配達", "おやつ・飲み物", "その他食費"]],
  ["日用品", "🧴", ["日用品", "ドラッグストア", "タバコ", "その他日用品"]],
  ["交際費", "🍻", ["飲み会", "プレゼント", "冠婚葬祭", "その他交際費"]],
  ["趣味・娯楽", "🎮", ["映画・音楽・ゲーム", "本", "旅行", "スポーツ", "その他趣味・娯楽"]],
  ["衣服・美容", "👕", ["衣服", "美容院", "化粧品", "クリーニング", "その他衣服・美容"]],
  ["健康・医療", "💊", ["病院", "薬", "フィットネス", "その他健康・医療"]],
  ["交通費", "🚃", ["電車", "バス", "タクシー", "その他交通費"]],
  ["住宅", "🏠", ["家賃", "その他住宅"]],
  ["水道・光熱費", "💡", ["電気代", "ガス代", "水道代"]],
  ["通信費", "📱", ["携帯電話", "インターネット", "サブスク", "宅配便"]],
  ["教養・教育", "📚", ["書籍", "習いごと", "その他教養・教育"]],
  ["保険", "🛡️", ["生命保険", "医療保険"]],
  ["税・社会保障", "🏛️", ["住民税", "年金", "健康保険"]],
  ["特別な支出", "🎁", ["家具・家電", "その他特別な支出"]],
  ["その他", "…", ["雑費"]],
];
/* 中分類をメモから当てる言葉（移行のときに使う） */
const KB_KW = {
  外食: "定食,ランチ,ディナー,レストラン,ラーメン,牛丼,焼肉,寿司,ファミレス,弁当,おにぎり,マック,マクドナルド,ケンタッキー,モス,すき家,吉野家,松屋,サイゼ,ガスト",
  カフェ: "カフェ,スタバ,スターバックス,ドトール,タリーズ,コメダ,喫茶,珈琲",
  配達: "ウーバー,uber,出前,デリバリー,wolt,menu",
  "おやつ・飲み物": "お菓子,菓子,チョコ,ポテチ,アイス,ジュース,スナック,グミ,クッキー,ビール,酒,ドリンク,コーラ",
  タバコ: "タバコ,たばこ,煙草,アイコス,iqos,ploom,プルーム",
  ドラッグストア: "ドラッグ,マツキヨ,マツモトキヨシ,ウエルシア,スギ薬局,ツルハ,サンドラッグ,ココカラ",
  飲み会: "飲み会,居酒屋,飲み代",
  プレゼント: "プレゼント,ギフト,お祝い",
  冠婚葬祭: "結婚,ご祝儀,香典,葬",
  "映画・音楽・ゲーム": "映画,ゲーム,音楽,カラオケ,ライブ,dvd",
  本: "漫画,マンガ,書籍,雑誌",
  旅行: "旅行,ホテル,旅館",
  スポーツ: "スポーツ,ゴルフ,ボウリング",
  衣服: "服,シャツ,パンツ,ズボン,靴,ユニクロ,しまむら,下着,コート",
  美容院: "美容院,カット,ヘア,床屋,理髪",
  化粧品: "化粧,コスメ,ファンデ,リップ",
  クリーニング: "クリーニング",
  病院: "病院,クリニック,医院,歯科,診察",
  薬: "薬,目薬,湿布,サプリ",
  フィットネス: "ジム,フィットネス",
  電車: "電車,jr,地下鉄,suica,pasmo,icoca,新幹線,定期",
  バス: "バス",
  タクシー: "タクシー",
  家賃: "家賃,管理費,共益費",
  電気代: "電気",
  ガス代: "ガス",
  水道代: "水道",
  携帯電話: "携帯,スマホ,ドコモ,docomo,ahamo,povo,ソフトバンク,ワイモバイル,楽天モバイル,linemo",
  インターネット: "ネット,光回線,wifi,wi-fi,プロバイダ",
  サブスク: "netflix,ネトフリ,プライム,hulu,u-next,disney,spotify,youtube,icloud,chatgpt,claude,abema,dazn,サブスク",
  宅配便: "宅配,ヤマト,佐川,ゆうパック,郵便",
  "家具・家電": "家具,家電,ニトリ,イケア,ikea",
};
/* 前の分類の名前 → [大分類, はじめの中分類, メモから当てるときに見る中分類（ほかの大分類のものは「大分類/中分類」）] */
const KB_OLD = [
  [["食費", "食料品", "スーパー", "食材"], "食費", "食料品", ["外食", "カフェ", "配達", "おやつ・飲み物"]],
  [["外食"], "食費", "外食", ["カフェ", "配達", "交際費/飲み会"]],
  [["コンビニ"], "食費", "その他食費", ["日用品/タバコ", "おやつ・飲み物", "カフェ", "外食"]],
  [["カフェ"], "食費", "カフェ", []],
  [["配達", "デリバリー", "出前", "ウーバー"], "食費", "配達", []],
  [["おやつ", "お菓子", "間食", "おやつ・飲み物"], "食費", "おやつ・飲み物", []],
  [["日用品"], "日用品", "日用品", ["ドラッグストア", "タバコ"]],
  [["ドラッグストア"], "日用品", "ドラッグストア", []],
  [["タバコ", "たばこ", "煙草"], "日用品", "タバコ", []],
  [["交際費", "交際"], "交際費", "その他交際費", ["飲み会", "プレゼント", "冠婚葬祭"]],
  [["飲み会"], "交際費", "飲み会", []],
  [["娯楽・交際", "娯楽", "趣味", "趣味・娯楽", "遊び"], "趣味・娯楽", "その他趣味・娯楽", ["交際費/飲み会", "交際費/プレゼント", "交際費/冠婚葬祭", "映画・音楽・ゲーム", "本", "旅行", "スポーツ"]],
  [["美容・衣服", "美容/衣服", "衣服・美容", "美容", "衣服", "服"], "衣服・美容", "その他衣服・美容", ["美容院", "化粧品", "クリーニング", "衣服"]],
  [["医療費", "健康・医療", "医療", "病院"], "健康・医療", "病院", ["薬", "フィットネス"]],
  [["交通費", "交通"], "交通費", "その他交通費", ["電車", "バス", "タクシー"]],
  [["住まい", "住宅", "住居"], "住宅", "その他住宅", ["家賃", "特別な支出/家具・家電"]],
  [["家賃"], "住宅", "家賃", []],
  [["光熱費", "水道・光熱費", "水道光熱費"], "水道・光熱費", "", ["電気代", "ガス代", "水道代"]],
  [["電気代", "電気"], "水道・光熱費", "電気代", []],
  [["ガス代", "ガス"], "水道・光熱費", "ガス代", []],
  [["水道代", "水道"], "水道・光熱費", "水道代", []],
  [["通信費", "通信"], "通信費", "", ["携帯電話", "インターネット", "サブスク", "宅配便"]],
  [["サブスク"], "通信費", "サブスク", []],
  [["教養・教育", "教育", "書籍", "習いごと"], "教養・教育", "", ["書籍", "習いごと"]],
  [["保険"], "保険", "", []],
  [["税・社会保障", "税金", "税"], "税・社会保障", "", []],
  [["特別な支出", "家具・家電"], "特別な支出", "", ["家具・家電"]],
  [["その他", "雑費"], "その他", "", []],
];
const kbOldOf = c => KB_OLD.find(o => o[0].includes(c));
/* メモから中分類を当てる（cands は「中分類」か「大分類/中分類」）。当たらなければ null */
function kbGuess(cat, memo, cands) {
  const m = norm(memo);
  if (!m) return null;
  for (const c of cands) {
    const [cc, ss] = c.includes("/") ? c.split("/") : [cat, c];
    const kw = (KB_KW[ss] || "").split(",").map(norm).filter(Boolean);
    if (kw.some(k => m.includes(k))) return [cc, ss];
  }
  return null;
}
/* 前の分類 → [大分類, 中分類]。知らない分類は null（そのまま大分類として残す） */
function kbMapOld(c, memo) {
  const o = kbOldOf(c);
  if (!o) return null;
  return kbGuess(o[1], memo, o[3]) || [o[1], o[2]];
}

/* ===================== 移行（前の分類を大分類・中分類に） ===================== */
function kbMigrate() {
  if (!KS || KS.v >= 2) return false;
  const oldCats = MASTER.cats.slice();
  /* もう新しい分け方になっている明細（ほかの端末で移したあと）はそのまま */
  const ok = (c, s) => s && KB_TREE.some(t => t[0] === c && t[2].includes(s));
  const map = (c, s, memo) => (ok(c, s) ? [c, s] : kbMapOld(c, memo) || [c, ""]);
  /* 明細 */
  items = items.map(i => {
    const [c, s] = map(i.category, i.sub, i.memo);
    const x = { ...i, category: c };
    if (s) x.sub = s;
    else delete x.sub;
    return x;
  });
  /* ルール：条件の分類は大分類に、変える先は大分類・中分類に */
  const toC = c => (c ? map(c, "", "")[0] : c);
  rules = rules.map(r => {
    const x = JSON.parse(JSON.stringify(r));
    if (x.cat) x.cat = toC(x.cat);
    if (x.from) x.from = toC(x.from);
    if (x.to) [x.to, x.toSub] = map(x.to, "", "");
    if (x.set && x.set.category) [x.set.category, x.set.sub] = map(x.set.category, "", x.kw || "");
    return x;
  });
  /* 毎月決まって出るお金 */
  KS.fixed.forEach(f => f.cat && ([f.cat, f.sub] = map(f.cat, f.sub, f.n)));
  /* 大分類の並び：たたき台の順 → 知らない分類 → その他。アイコン・色・予算は前の分類から引きつぐ（予算は足す） */
  const tree = KB_TREE.map(t => t[0]);
  const out = KB_TREE.map(([n, e]) => {
    const same = oldCats.find(x => x.n === n);
    const o = same ? { ...same } : { ...mkE(n), e };
    delete o.b;
    return o;
  });
  const rest = [];
  oldCats.forEach(x => {
    const to = kbOldOf(x.n) ? kbOldOf(x.n)[1] : tree.includes(x.n) ? x.n : null;
    if (!to) return rest.push({ ...x });
    const t = out.find(y => y.n === to);
    if (x.b) t.b = (t.b || 0) + x.b;
  });
  const oth = out.pop();
  MASTER.cats = [...out, ...rest, oth];
  KS.subs = {};
  KB_TREE.forEach(([n, , ss]) => (KS.subs[n] = ss.slice()));
  rest.forEach(x => (KS.subs[x.n] = []));
  applyMaster();
  KS.v = 2;
  kbSaveAll();
  return true;
}
/* 設定で大分類の名前を変えた（まとめた）とき：中分類・決まって出るお金の分も付け替える（kb-events.js の mRenameApply から） */
function kbRenameRef(kind, old, nn) {
  if (!KS) return;
  if (kind === "cats") {
    const a = KS.subs[old] || [];
    KS.subs[nn] = [...new Set([...(KS.subs[nn] || []), ...a])];
    delete KS.subs[old];
  }
  KS.fixed.forEach(f => {
    if (kind === "cats" && f.cat === old) f.cat = nn;
    if (kind === "mets" && f.met === old) f.met = nn;
  });
  saveKS();
}
/* 明細・マスタ・ルール・家計簿の設定をまとめて保存（送るのは変わったところだけ） */
function kbSaveAll() {
  saveMasterLocal();
  saveRulesLocal();
  saveKSLocal();
  save();
}

/* ===================== 毎月決まって出るお金 =====================
  {id, n:名前, a:金額（毎回変わるものは最初の額）, cat, day:毎月何日（31=末日）, met, vary:毎回変わる, memo, last:入れ終わった月 YYYY-MM, until:この月で終わり}
  その日になると明細に入る（明細の ID は "fx-<id>-<月>" にして、2台で同時に入れても1件になるように）。
  毎回変わるものは前回の額で「仮」（kari）として入り、直すまで明細に「仮」が付く */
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
/* クラウドから読み込んだあと（kb.js の onRemote）：移行と自動入力 */
function kbAfterSync() {
  const a = kbMigrate(),
    b = fixedRun();
  if (a || b) render();
}
/* 設定の一覧に出す一言 */
function fixSummary() {
  if (!KS) return "";
  const act = KS.fixed.filter(f => !fxEnded(f)),
    k = kariItems().length;
  return act.length ? `${act.length}件・月 ${yen(act.reduce((s, f) => s + fxAmount(f), 0))}${k ? `・仮 ${k}件` : ""}` : "まだありません";
}

/* ===================== 設定の画面（#st-kb2） ===================== */
const kx = {
  form: null, // 決まって出るお金の入力欄 {id, past, f}
  armed: null,
  exp: { secs: { cats: true, mets: true, fixed: true, items: true }, per: "all", pm: "", fmt: "json" },
};
function kb2Settings(pg) {
  const el = $("st-kb2");
  if (!el || !KS) return;
  el.innerHTML = pg === "kexp" ? expHTML() : pg === "sub" ? subHTML() : fixHTML();
}
const kRe = () => kb2Settings(setting.tab);
const optsOf = (arr, v) => arr.map(x => `<option${x === v ? " selected" : ""}>${esc(x)}</option>`).join("");
const DAY_OPTS = v => Array.from({ length: 31 }, (_, k) => k + 1).map(d => `<option value="${d}"${d === v ? " selected" : ""}>${d === 31 ? "末日" : d + "日"}</option>`).join("");

function fixHTML() {
  const p = thisPeriod(),
    [ps, pe] = FIN.periodRange(p);
  const kari = kariItems();
  const kb = kari.length
    ? `<div class="setsec">仮のまま（届いた額に直してください）</div><div class="setgrp">${kari
        .map(
          i => `<div class="kxk"><div class="kxk-t"><b>${esc(i.memo)}</b><span class="mu">${md(i.date)} に前回の額 ${yen(i.amount)} で入った分</span></div><div class="kxk-r"><input type="number" inputmode="numeric" data-nocalc id="kxk-${esc(i.id)}" placeholder="届いた額" aria-label="${esc(i.memo)}の届いた額"><button type="button" class="pri" data-kxkfix="${esc(i.id)}">直す</button><button type="button" class="ghost" data-kxkok="${esc(i.id)}">この額で合っている</button></div></div>`,
        )
        .join("")}</div>`
    : "";
  const by = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const rows = KS.fixed
    .map(f => {
      const ended = fxEnded(f),
        nx = ended ? null : fxNext(f),
        got = fxItems(f).filter(i => i.date >= ps && i.date <= pe)[0];
      const st = ended || !nx ? `${f.until ? `${+f.until.slice(5)}月で終わり` : "終わり"}` : got ? `${md(got.date)} 入った${got.kari ? "（仮）" : ""}` : `${md(nx)} に入る`;
      return {
        key: ended || !nx ? "9" : nx,
        html: `<button type="button" class="setrow kxf${ended ? " end" : ""}" data-kxf="${esc(f.id)}"><span class="kxf-d">${f.day === 31 ? "末" : f.day}<small>日</small></span><span class="setl"><b>${esc(f.n)}</b><small class="mu">${esc([catLabel(f.cat, f.sub), f.met, f.vary ? "毎回変わる" : ""].filter(Boolean).join("・"))}</small></span><span class="setv"><b class="num">${yen(fxAmount(f))}</b><small class="mu">${st}</small></span>${SET_CV}</button>`,
      };
    })
    .sort((a, b) => by(a.key, b.key))
    .map(x => x.html)
    .join("");
  const act = KS.fixed.filter(f => !fxEnded(f));
  const tot = act.reduce((s, f) => s + fxAmount(f), 0);
  return `<div class="mu st-desc">家賃・携帯・サブスクのように毎月出るお金を登録すると、その日に明細へ自動で入ります。電気・ガスのように毎回変わるものは、前回の額で「仮」として入ります（明細に「仮」と付きます）。</div>
  ${kb}
  ${KS.fixed.length ? `<div class="setsec">登録したもの<span class="kxtot">月 ${yen(tot)}</span></div><div class="setgrp">${rows}</div>` : ""}
  ${kx.form ? fixFormHTML() : `<div class="row mt8"><button type="button" class="pri grow" data-kxnew="1">＋ 決まって出るお金を追加</button></div>`}`;
}
function fixFormHTML() {
  const s = kx.form,
    f = s.f,
    orig = s.id ? KS.fixed.find(x => x.id === s.id) : null;
  return `<div class="rform kxform" id="kxform"><b>${s.id ? `「${esc(orig ? orig.n : "")}」を直す` : "決まって出るお金を追加"}</b>
  <div class="rv">
    <label class="full">名前<input type="text" data-kxf2="n" value="${esc(f.n)}" placeholder="例：家賃・携帯・電気" autocomplete="off"></label>
    <label>金額<input type="number" inputmode="numeric" data-nocalc data-kxf2="a" value="${esc(f.a)}" placeholder="${f.vary ? "前回の額" : "毎月の額"}"></label>
    <label>毎月<select data-kxf2="day">${DAY_OPTS(Number(f.day))}</select></label>
    <label class="full kxck"><input type="checkbox" class="ck" data-kxvary${f.vary ? " checked" : ""}> 毎回額が変わる（前回の額で「仮」として入れる）</label>
    <label class="full">分類<select data-kxf2="cs">${csOpts(f.cat, f.sub)}</select></label>
    <label>支払い方法<select data-kxf2="met">${optsOf(METHODS, f.met)}</select></label>
    <label class="full">メモ<input type="text" data-kxf2="memo" value="${esc(f.memo)}" placeholder="なくてもよい" autocomplete="off"></label>
    ${s.id ? "" : `<label class="full kxck"><input type="checkbox" class="ck" data-kxpast${s.past ? " checked" : ""}> 今月度にもう過ぎた日の分も入れる</label>`}
  </div>
  <div class="row"><button type="button" class="pri grow" data-kxsave="1">${s.id ? "保存する" : "登録する"}</button><button type="button" class="ghost" data-kxno="1">やめる</button></div>
  ${
    s.id
      ? `<div class="row kxfoot"><button type="button" class="ghost" data-kxend="1">${orig && orig.until ? (fxEnded(orig) ? "再開する" : `${+orig.until.slice(5)}月で終わり（取り消す）`) : "今月で終わりにする"}</button><button type="button" class="ghost delbtn" data-kxdel="1">消す</button></div><div class="mu">「終わりにする」は来月から入らなくなるだけで、今までの明細は残ります。消しても今までの明細は残ります。</div>`
      : ""
  }</div>`;
}
function fixOpen(id) {
  const f = id ? KS.fixed.find(x => x.id === id) : null;
  const last = [...items].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  kx.form = { id: f ? f.id : null, past: true, f: f ? { ...f } : { n: "", a: "", vary: false, cat: CATS[0], sub: subFirst(CATS[0]), day: Number(today().slice(8)), met: last && METHODS.includes(last.method) ? last.method : METHODS[0], memo: "" } };
  kx.armed = null;
  kRe();
  const el = $("kxform");
  if (el) {
    el.scrollIntoView({ block: "nearest" });
    if (!id) el.querySelector('[data-kxf2="n"]').focus();
  }
}
function fixedSave() {
  const s = kx.form,
    f = s.f;
  const n = String(f.n || "").trim(),
    a = Math.round(Number(f.a) || 0);
  if (!n) return toast("名前を入れてください");
  if (!(a > 0)) return toast("金額を入れてください");
  if (!CATS.includes(f.cat)) return toast("分類を選んでください");
  if (!METHODS.includes(f.met)) return toast("支払い方法を選んでください");
  const r = { n, a, vary: !!f.vary, cat: f.cat, sub: subsOf(f.cat).includes(f.sub) ? f.sub : "", day: Math.min(31, Math.max(1, Number(f.day) || 1)), met: f.met, memo: String(f.memo || "").trim() };
  if (!KS.v) KS.v = 1; // 移行の前でも保存できるように
  if (s.id) Object.assign(KS.fixed.find(x => x.id === s.id), r);
  else {
    const x = { id: uid(), ...r };
    fixedStart(x, s.past);
    KS.fixed.push(x);
  }
  kx.form = null;
  saveKS();
  fixedRun();
  render();
  kRe();
  toast(s.id ? `「${n}」を保存しました` : `「${n}」を登録しました`);
}
/* 仮の額を直す（v が null なら、いまの額で合っている） */
function kariFix(id, v) {
  const i = items.find(x => x.id === id);
  if (!i) return;
  snap();
  items = items.map(x => {
    if (x.id !== id) return x;
    const y = { ...x };
    if (v != null) y.amount = v;
    delete y.kari;
    return y;
  });
  save();
  render();
  kRe();
  toast(`${i.memo} を ${yen(v != null ? v : i.amount)} にしました`, true);
}

/* ===================== 家計簿の書き出し ===================== */
const expPeriods = () => [...new Set(items.map(i => FIN.periodOf(i.date)))].sort().reverse();
function expItems() {
  const e = kx.exp;
  if (e.per === "cur") return items.filter(i => inPeriod(i.date, thisPeriod()));
  if (e.per === "pick") return items.filter(i => inPeriod(i.date, e.pm || thisPeriod()));
  return items.slice();
}
function expHTML() {
  const e = kx.exp,
    ps = expPeriods();
  if (!e.pm) e.pm = ps[0] || thisPeriod();
  const ck = (k, t, n) => `<label class="setrow kxck"><input type="checkbox" class="ck" data-kxs="${k}"${e.secs[k] ? " checked" : ""}><span class="setl">${t}</span><span class="setv">${n}</span></label>`;
  const rd = (name, k, v, t) => `<label class="setrow kxck"><input type="radio" name="${name}" data-${name}="${k}"${v === k ? " checked" : ""}><span class="setl">${t}</span></label>`;
  return `<div class="mu st-desc">家計簿の設定と明細を1つのファイルにまとめます。</div>
  <div class="setsec">入れるもの</div>
  <div class="setgrp">${ck("cats", "分類（中分類・予算も）", CATS.length)}${ck("mets", "明細の支払い方法", METHODS.length)}${ck("fixed", "毎月決まって出るお金", KS.fixed.length)}${ck("items", "明細", `${expItems().length.toLocaleString("ja-JP")}件`)}</div>
  <div class="setsec">明細の期間</div>
  <div class="setgrp">${rd("kxper", "all", e.per, "全部")}${rd("kxper", "cur", e.per, `今の月度（${FIN.periodLabel(thisPeriod())}）`)}${rd("kxper", "pick", e.per, "月度を選ぶ")}${
    e.per === "pick" ? `<div class="setrow static"><select data-kxpm aria-label="月度">${ps.map(p => `<option value="${p}"${p === e.pm ? " selected" : ""}>${FIN.periodLabel(p)}</option>`).join("")}</select></div>` : ""
  }</div>
  <div class="setsec">形式</div>
  <div class="setgrp">${rd("kxfmt", "json", e.fmt, "JSON（全部入り）")}${rd("kxfmt", "csv", e.fmt, "CSV（明細だけ。表計算ソフトで開く用）")}</div>
  <div class="row mt8"><button type="button" class="pri grow" data-kxgo="1">okane-kakeibo-${today()}.${e.fmt} を書き出す</button></div>`;
}
function expData() {
  const e = kx.exp,
    out = { app: "おかね手帳", kind: "家計簿の書き出し", v: 2, at: new Date().toISOString(), payday: FIN.paydayNum(), period: { now: thisPeriod(), range: FIN.periodRange(thisPeriod()) } };
  if (e.secs.cats) out.categories = MASTER.cats.map(x => ({ name: x.n, icon: x.e, budget: x.b || null, subs: subsOf(x.n) }));
  if (e.secs.mets) out.methods = MASTER.mets.map(x => ({ name: x.n, icon: x.e, card: x.card || null }));
  if (e.secs.fixed) out.fixed = KS.fixed.map(f => ({ id: f.id, name: f.n, amount: f.a, varies: f.vary, category: f.cat, sub: f.sub || null, method: f.met, day: f.day, memo: f.memo, last: f.last || null, until: f.until || null }));
  if (e.secs.items) {
    out.itemsPeriod = e.per === "all" ? "all" : e.per === "cur" ? thisPeriod() : e.pm;
    out.items = expItems()
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
      .map(i => {
        const o = { id: i.id, date: i.date, period: FIN.periodOf(i.date), amount: i.amount, category: i.category, sub: i.sub || "", method: i.method, memo: i.memo && i.memo !== i.category ? i.memo : "" };
        if (i.shop) o.shop = i.shop;
        if (i.fx) o.fixed = i.fx;
        if (i.kari) o.kari = true;
        if (i.rid) o.receipt = i.rid;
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
  const head = ["日付", "月度", "金額", "大分類", "中分類", "支払い方法", "メモ", "仮", "決まって出るお金"];
  const rows = expItems()
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map(i => [i.date, FIN.periodOf(i.date), i.amount, i.category, i.sub || "", i.method, i.memo && i.memo !== i.category ? i.memo : "", i.kari ? "仮" : "", i.fx ? (KS.fixed.find(f => f.id === i.fx) || {}).n || "" : ""]);
  return "﻿" + [head, ...rows].map(r => r.map(q).join(",")).join("\r\n");
}
function expGo() {
  const e = kx.exp;
  if (!Object.values(e.secs).some(Boolean)) return toast("入れるものを選んでください");
  const text = e.fmt === "csv" ? expCSV() : JSON.stringify(expData(), null, 1);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: e.fmt === "csv" ? "text/csv" : "application/json" }));
  a.download = `okane-kakeibo-${today()}.${e.fmt}`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
  toast("書き出しました");
}

/* ===================== 操作 ===================== */
/* 明細の上の「仮のまま」から開く */
document.addEventListener("click", e => {
  if (e.target.closest("[data-kxopen]")) openRules("fix");
});
document.addEventListener("click", e => {
  const b = e.target.closest("#st-kb2 button");
  if (!b) return;
  const d = b.dataset;
  if (d.kxnew) return fixOpen(null);
  if (d.kxf) return fixOpen(d.kxf);
  if (d.kxno) {
    kx.form = null;
    return kRe();
  }
  if (d.kxsave) return fixedSave();
  if (d.kxend) {
    const o = KS.fixed.find(x => x.id === kx.form.id);
    if (!o) return;
    if (o.until) {
      delete o.until;
      toast(`「${o.n}」をまた入るようにしました`);
    } else {
      o.until = today().slice(0, 7);
      toast(`「${o.n}」は今月で終わりにしました（来月から入りません）`);
    }
    kx.form = null;
    saveKS();
    fixedRun();
    render();
    return kRe();
  }
  if (d.kxdel) {
    if (kx.armed !== "del") {
      kx.armed = "del";
      b.textContent = "もう一度押すと消す";
      b.classList.add("armed");
      return;
    }
    const o = KS.fixed.find(x => x.id === kx.form.id);
    KS.fixed = KS.fixed.filter(x => x.id !== kx.form.id);
    kx.form = null;
    saveKS();
    kRe();
    return toast(`「${o ? o.n : ""}」を消しました（今までの明細は残ります）`);
  }
  if (d.kxkfix) {
    const el = $("kxk-" + d.kxkfix),
      v = Math.round(Number(el && el.value) || 0);
    if (!(v > 0)) return toast("届いた額を入れてください");
    return kariFix(d.kxkfix, v);
  }
  if (d.kxkok) return kariFix(d.kxkok, null);
  if (d.kxgo) return expGo();
});
document.addEventListener("input", e => {
  const t = e.target;
  if (!t.closest("#st-kb2") || !kx.form) return;
  if (t.dataset.kxf2 !== undefined) kx.form.f[t.dataset.kxf2] = t.value;
});
document.addEventListener("change", e => {
  const t = e.target,
    d = t.dataset || {};
  if (!t.closest || !t.closest("#st-kb2")) return;
  if (kx.form) {
    if (d.kxf2 === "cs") [kx.form.f.cat, kx.form.f.sub] = csSplit(t.value);
    else if (d.kxf2 !== undefined) kx.form.f[d.kxf2] = d.kxf2 === "day" ? Number(t.value) : t.value;
    if (d.kxvary !== undefined) {
      kx.form.f.vary = t.checked;
      return kRe();
    }
    if (d.kxpast !== undefined) kx.form.past = t.checked;
  }
  if (d.kxs) kx.exp.secs[d.kxs] = t.checked;
  if (d.kxper) kx.exp.per = d.kxper;
  if (d.kxfmt) kx.exp.fmt = d.kxfmt;
  if (d.kxpm !== undefined) kx.exp.pm = t.value;
  if (d.kxs || d.kxper || d.kxfmt || d.kxpm !== undefined) kRe();
});

/* ===================== 設定：中分類（大分類ごと） =====================
  設定の「分類」で大分類の行の「中分類 ›」を押すと開く。追加・名前の変更（同じ名前ならまとめる）・並べ替え・削除（明細は選んだ中分類へ移す） */
kx.subOf = "";
kx.sdel = null; // 削除の確認 {old, to}
const subCnt = (c, s) => items.filter(i => i.category === c && (s ? i.sub === s : !i.sub || !subsOf(c).includes(i.sub))).length;
function subHTML() {
  const c = kx.subOf;
  if (!CATS.includes(c)) return `<div class="mu">分類が見つかりません。</div>`;
  const L = subsOf(c),
    none = subCnt(c, "");
  const rows = L.map(
    (sb, k) => `<div class="setrow static kxs-r"><span class="kxs-mv"><button type="button" class="ghost" data-kxsup="${k}" aria-label="上へ"${k ? "" : " disabled"}>↑</button><button type="button" class="ghost" data-kxsdn="${k}" aria-label="下へ"${k < L.length - 1 ? "" : " disabled"}>↓</button></span><input type="text" class="kxs-n" data-kxsn="${k}" value="${esc(sb)}" aria-label="中分類の名前"><span class="kxs-c mu">${subCnt(c, sb)}件</span><button type="button" class="ghost delbtn" data-kxsdel="${k}">削除</button></div>`,
  ).join("");
  const dl = kx.sdel;
  const conf = dl
    ? `<div class="mcf">「${esc(dl.old)}」を削除します。明細 ${subCnt(c, dl.old)}件を移す先<label class="mcto"><select id="kxsto">${[...L.filter(x => x !== dl.old), ""].map(x => `<option value="${esc(x)}"${x === dl.to ? " selected" : ""}>${x ? esc(x) : "中分類なし"}</option>`).join("")}</select></label><div class="row"><button type="button" class="pri" data-kxsok="1">移して削除する</button><button type="button" class="ghost" data-kxsno="1">やめる</button></div></div>`
    : "";
  return `<div class="mu st-desc">「${esc(c)}」の中分類です。入力で${esc(c)}を選ぶと、この順に下に出ます（いちばん上が最初に選ばれます）。名前を変えると登録済みの明細にも反映されます。既にある名前に変えると、その中分類にまとめます。</div>
  <div class="setgrp">${rows || `<div class="setrow static"><span class="setl mu">中分類はありません（入力では大分類だけを選びます）</span></div>`}${none ? `<div class="setrow static kxs-r"><span class="setl mu">中分類なし</span><span class="kxs-c mu">${none}件</span></div>` : ""}</div>
  ${conf}
  <div class="madd setadd"><input type="text" id="kxsadd" placeholder="新しい中分類の名前" aria-label="新しい中分類の名前" autocomplete="off"><button type="button" data-kxsaddb="1">＋ 追加</button></div>`;
}
/* 明細・ルール・決まって出るお金の中分類を付け替える（to が "" なら中分類なし） */
function subMoveRefs(c, old, to) {
  let k = 0;
  items = items.map(i => {
    if (i.category !== c || i.sub !== old) return i;
    k++;
    const x = { ...i, sub: to };
    if (!to) delete x.sub;
    return x;
  });
  rules = rules.map(r => {
    const x = JSON.parse(JSON.stringify(r));
    if (x.set && x.set.category === c && x.set.sub === old) x.set.sub = to;
    if (x.to === c && x.toSub === old) x.toSub = to;
    return x;
  });
  KS.fixed.forEach(f => f.cat === c && f.sub === old && (f.sub = to));
  if (entry.open && entry.d.category === c && entry.d.sub === old) entry.d.sub = to;
  if (ledger.filter.c === c && ledger.filter.s === old) ledger.filter.s = to;
  return k;
}
function subSave() {
  kbSaveAll();
  render();
  kRe();
}
function subRename(k, nn) {
  const c = kx.subOf,
    L = (KS.subs[c] = subsOf(c).slice()),
    old = L[k];
  nn = String(nn || "").trim();
  if (old == null || nn === old) return;
  if (!nn) {
    toast("名前を空にはできません");
    return kRe();
  }
  const ex = L.includes(nn);
  const n = subMoveRefs(c, old, nn);
  if (ex) L.splice(k, 1);
  else L[k] = nn;
  subSave();
  toast(ex ? `「${old}」を「${nn}」にまとめました（明細 ${n}件）` : `「${old}」を「${nn}」に変えました（明細 ${n}件）`);
}
function subDelete(old, to) {
  const c = kx.subOf,
    L = (KS.subs[c] = subsOf(c).filter(x => x !== old));
  const n = subMoveRefs(c, old, to);
  kx.sdel = null;
  subSave();
  toast(`「${old}」を削除しました${n ? `（明細 ${n}件を${to ? `「${to}」` : "中分類なし"}に）` : ""}`);
  return L;
}
function subAdd() {
  const el = $("kxsadd"),
    n = String((el && el.value) || "").trim(),
    c = kx.subOf;
  if (!n) return toast("名前を入れてください");
  const L = (KS.subs[c] = subsOf(c).slice());
  if (L.includes(n)) return toast(`「${n}」はもうあります`);
  L.push(n);
  subSave();
  toast(`「${n}」を足しました`);
  const a = $("kxsadd");
  if (a) a.focus();
}
document.addEventListener("click", e => {
  const o = e.target.closest("[data-subof]");
  if (o) {
    kx.subOf = o.dataset.subof;
    kx.sdel = null;
    setting.tab = "sub";
    renderSettings();
    $("rulepanel").scrollTop = 0;
    return;
  }
  const b = e.target.closest("#st-kb2 button");
  if (!b || setting.tab !== "sub") return;
  const d = b.dataset,
    c = kx.subOf;
  if (d.kxsup || d.kxsdn) {
    const L = (KS.subs[c] = subsOf(c).slice()),
      k = +(d.kxsup || d.kxsdn),
      j = d.kxsup ? k - 1 : k + 1;
    if (j < 0 || j >= L.length) return;
    [L[k], L[j]] = [L[j], L[k]];
    saveKS();
    kRe();
  } else if (d.kxsdel) {
    const old = subsOf(c)[+d.kxsdel];
    if (!subCnt(c, old)) return subDelete(old, "");
    kx.sdel = { old, to: subsOf(c).find(x => x !== old && /^その他/.test(x)) || subsOf(c).find(x => x !== old) || "" };
    kRe();
  } else if (d.kxsok && kx.sdel) subDelete(kx.sdel.old, kx.sdel.to);
  else if (d.kxsno) {
    kx.sdel = null;
    kRe();
  } else if (d.kxsaddb) subAdd();
});
document.addEventListener("change", e => {
  const t = e.target;
  if (!t.closest || !t.closest("#st-kb2") || setting.tab !== "sub") return;
  if (t.dataset.kxsn !== undefined) subRename(+t.dataset.kxsn, t.value);
  else if (t.id === "kxsto" && kx.sdel) kx.sdel.to = t.value;
});
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
  if (e.target.id === "kxsadd") {
    e.preventDefault();
    subAdd();
  } else if (e.target.dataset && e.target.dataset.kxsn !== undefined) e.target.blur();
});

/* クラウドに接続できなかったとき（kb.js の initSync）は、ここで移行・自動入力する */
if (window.kbNoCloud) kbAfterSync();
