/* 状態の木（v1.2〜）
 * 確認記録の status は「段階.細分」（例 laying.first_egg）か、段階だけ（例 laying）。
 * 段階：building 造巣 / laying 産卵 / incubating 抱卵 / nestling 育雛 / ended 終了 / none 繁殖なし（今年は使われていない・巣がない）
 * v1.1 までの状態（first_egg・nestlings・fledged など）はそのまま残し、表示と色だけ近い段階に合わせる。
 * ほかに確認記録の列：visibility（巣の中が見えるか）、status_note（状態の補足）、laying_incub（産卵しながら抱卵）、
 * unhatched（未孵化の卵）、fail_causes（失敗の原因、空白区切りで複数）、parasite_eggs / parasite_chicks / parasite_species（托卵）、
 * adult（親鳥。空白区切りで複数） */
'use strict';

const L3 = (ja, zh, en) => ({ ja, zh, en });
const STAGES = [
  { code: 'building', label: L3('造巣', '筑巢', 'Building'), color: '#7a6a3a', subs: [
    ['ongoing', L3('造巣中', '筑巢中', 'In progress')],
    ['done', L3('完成', '完成', 'Complete')],
  ] },
  { code: 'laying', label: L3('産卵', '产卵', 'Laying'), color: '#4a88c7', subs: [
    ['first_egg', L3('初卵', '初卵', 'First egg')],
    ['laying', L3('産卵中', '产卵中', 'Laying')],
  ] },
  { code: 'incubating', label: L3('抱卵', '孵卵', 'Incubating'), color: '#24508a', subs: [
    ['incubating', L3('抱卵中（全卵）', '孵卵中（产卵完成）', 'Incubating (clutch complete)')],
  ] },
  { code: 'nestling', label: L3('育雛', '育雏', 'Nestlings'), color: '#c07a00', subs: [
    ['hatchling', L3('孵化直後', '刚孵化', 'Just hatched')],
    ['feathered', L3('羽毛が生えた', '长羽毛', 'Feathered')],
    ['near_fledge', L3('巣立ち間近', '快离巢', 'About to fledge')],
  ] },
  // v1.2.2〜：抱卵か育雛か見分けられないとき。細かい欄はなし（何かあれば備考へ）
  { code: 'inc_or_nest', label: L3('抱卵か育雛', '孵卵或育雏', 'Incubating or nestlings'), color: '#7b5ea7', subs: [] },
  { code: 'ended', label: L3('終了', '结束', 'Ended'), color: '#1b7a43', subs: [
    ['fledged', L3('巣立ち（確認）', '离巢（确认）', 'Fledged (seen)')],
    ['fledged_presumed', L3('巣立ち（推定）', '离巢（推定）', 'Fledged (presumed)')],
    ['failed', L3('失敗', '失败', 'Failed')],
  ] },
  { code: 'none', label: L3('繁殖なし', '没有繁殖', 'No breeding'), color: '#8d8d8d', subs: [
    ['not_used', L3('今年は使われていない', '今年没有使用', 'Not used this year')],
    ['gone', L3('巣がない（消失）', '巢已不在（消失）', 'Nest gone')],
  ] },
  { code: 'unknown', label: L3('不明', '不明', 'Unknown'), color: '#6d7f8c', subs: [] },   // v1.2.2〜：段階がわからないとき
];
const SUB_OTHER = ['other', L3('その他', '其他', 'Other')];   // どの段階にもある（内容は「状態の補足」に書く）
const STAGE_COLORS = Object.fromEntries(STAGES.map((s) => [s.code, s.color]));
STAGE_COLORS.failed = '#b3382c';                         // 終了のうち失敗は赤

const VISIBILITY = [
  ['full', L3('全部見える', '全部看得到', 'Fully visible')],
  ['partial', L3('一部だけ見える', '只看到一部分', 'Partly visible')],
  ['none', L3('見えない', '看不到', 'Not visible')],
];
const FAIL_CAUSES = [
  ['predation', L3('捕食', '捕食', 'Predation')],
  ['abandoned', L3('放棄', '弃巢', 'Abandoned')],
  ['died', L3('死亡（天候などの外因も）', '死亡（含天气等外因）', 'Died (incl. weather)')],
  ['nest_removed', L3('巣の消失（伐採・刈り取り）', '巢消失（砍伐・割除）', 'Nest removed (cutting)')],
  ['nest_fell', L3('巣の落下', '巢掉落', 'Nest fell')],
  ['chick_fell', L3('雛の落下', '雏鸟掉落', 'Chick fell')],
  ['unknown', L3('不明', '不明', 'Unknown')],
  ['other', L3('その他', '其他', 'Other')],
];
/* 親鳥（段階でわかる「抱卵中」などは入れない） */
const ADULT_OPTS = [
  ['absent', L3('不在', '不在', 'Absent')],
  ['present', L3('近くにいる', '在附近', 'Nearby')],
  ['on_nest', L3('巣にいる（座っている）', '在巢上（坐着）', 'On the nest')],
  ['feeding', L3('給餌', '喂食', 'Feeding')],
  ['alarm', L3('警戒・威嚇', '警戒·威吓', 'Alarm / threat')],
  ['unknown', L3('不明', '不明', 'Unknown')],
];
/* v1.1 までの状態 → 近い段階（色と並べ替えだけに使う。記録は書き換えない） */
const LEGACY_STAGE = { building: 'building', empty: 'building', first_egg: 'laying', laying: 'laying', eggs: 'incubating',
  clutch_complete: 'incubating', incubating: 'incubating', hatching: 'nestling', nestlings: 'nestling',
  fledged: 'ended', failed: 'ended', not_used: 'none', gone: 'none' };

const lbl = (o) => (o ? o[db.settings.lang] || o.ja : '');
const findStage = (code) => STAGES.find((s) => s.code === code);
function splitStatus(code) {
  const [st, sub = ''] = String(code || '').split('.');
  return findStage(st) ? { stage: st, sub, legacy: false } : { stage: LEGACY_STAGE[st] || '', sub: '', legacy: !!code };
}
function subLabel(stage, sub) {
  if (sub === 'other') return lbl(SUB_OTHER[1]);
  return lbl(findStage(stage)?.subs.find(([c]) => c === sub)?.[1]);
}
/* 表示名：「産卵・初卵」。v1.1 までの状態は前の名前のまま */
function statusLabel(code) {
  if (!code) return '';
  const { stage, sub, legacy } = splitStatus(code);
  if (legacy || !stage) return optLabel('status', code);
  const s = lbl(findStage(stage).label);
  return sub ? `${s}・${subLabel(stage, sub)}` : s;
}
function statusColor(code) {
  if (!code) return '#888';
  const { stage, sub, legacy } = splitStatus(code);
  if (sub === 'failed' || (legacy && code === 'failed')) return STAGE_COLORS.failed;
  return legacy ? STATUS_COLORS[code] || STAGE_COLORS[stage] || '#555' : STAGE_COLORS[stage] || '#555';
}
const optLbl = (list, c) => lbl(list.find(([x]) => x === c)?.[1]) || c;
/* 親鳥：v1.1 までの 1 つの値（incubating など）も読める */
function adultLabel(val) {
  return String(val || '').split(/\s+/).filter(Boolean)
    .map((c) => (ADULT_OPTS.some(([x]) => x === c) ? optLbl(ADULT_OPTS, c) : optLabel('adult', c))).join('・');
}
function failLabel(val) { return String(val || '').split(/\s+/).filter(Boolean).map((c) => optLbl(FAIL_CAUSES, c)).join('・'); }
/* 確認記録の一覧に出す細かい内容（備考以外） */
function visitExtras(v) {
  const out = [];
  if (v.visibility && v.visibility !== 'full') out.push(optLbl(VISIBILITY, v.visibility));
  if (v.laying_incub === '1' || v.laying_incub === 1 || v.laying_incub === true) out.push(t('laying_incub_short'));
  if (v.fail_causes) out.push(t('fail_short') + '：' + failLabel(v.fail_causes));
  if (v.unhatched != null && v.unhatched !== '') out.push(t('unhatched') + ' ' + v.unhatched);
  const pe = v.parasite_eggs, pc = v.parasite_chicks;
  if ((pe != null && pe !== '') || (pc != null && pc !== '') || v.parasite_species)
    out.push(t('parasite') + '：' + [v.parasite_species, pe != null && pe !== '' ? `${t('eggs')} ${pe}` : '',
      pc != null && pc !== '' ? `${t('chicks')} ${pc}` : ''].filter(Boolean).join(' '));
  if (v.status_note) out.push(v.status_note);
  return out;
}
/* 数の書き方：見えない・一部だけのときは「≥」（少なくとも） */
function countText(v, k) {
  if (v[k] == null || v[k] === '') return '';
  const min = v.visibility === 'partial' || v.visibility === 'none';
  return `${t(k)} ${min ? '≥' : ''}${v[k]}`;
}

/* ---- 初卵日（v1.2〜）：手で入れた日 > 「初卵」の確認記録の日 > 推定（卵 n 個を見た日 −（n − 1）日。1 日 1 個として） ---- */
const DAY = 86400000;
function ymd(d) { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; }
function firstEgg(nestId, y) {
  const s = seasonOf(nestId, y);
  if (s?.first_egg_date) return { date: s.first_egg_date, kind: 'manual' };
  const vs = visitsIn(nestId, y);
  const fe = vs.find((v) => v.status === 'laying.first_egg' || v.status === 'first_egg');
  if (fe) return { date: ymd(fe.datetime), kind: 'visit' };
  // 卵が見えた最初の確認（雛がいないとき）から逆算。全部見えた確認を優先（一部だけのときの数は「少なくとも」なので）
  const withEggs = vs.filter((v) => Number(v.eggs) >= 1 && !(Number(v.chicks) > 0));
  const ev = withEggs.find((v) => v.visibility !== 'partial' && v.visibility !== 'none') || withEggs[0];
  if (ev) return { date: ymd(Date.parse(ev.datetime) - (Number(ev.eggs) - 1) * DAY), kind: 'estimated', from: ev };
  return null;
}
/* その年の結果：終了の記録から自動で（巣立ち → 成功、失敗 → 失敗）。新しい形の記録がなければ、前に手で入れた結果 */
function autoResult(nestId, y) {
  const vs = visitsIn(nestId, y);
  if (vs.some((v) => /^ended\.fledged/.test(v.status))) return 'success';
  if (vs.some((v) => v.status === 'ended.failed')) return 'failed';
  if (vs.some((v) => v.status === 'none.not_used')) return 'unused';
  return null;
}
