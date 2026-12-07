/* 年度（v0.15〜）
 * 巣を 3 層に分ける：
 *   巣（位置）     db.nests   … 位置・高さ・タイプ・営巣場所・備考・消失（gone_year）。長く変わらないもの
 *   年度記録       db.seasons … 巣ごと・年ごとに 1 件。その年の名前・種・結果・備考。season_id = 「巣ID@年」
 *   確認記録       db.visits  … 1 回ごと。year = 記録した「調査の年」（日付ではなく、その時の調査の年）
 * 調査の年（db.surveyYear）は自動では変わらない。「○年の調査を始める」ボタンで変える。
 *   ラボ調査：ラボのアカウントが始め、マスターに書き込む。メンバーはマスターを読み込むと切り替わる。
 *   個人調査：自分で始める。
 * 前の年に切り替えると（viewYear）、その年を見たり書き足したりできる（補記）。
 */
'use strict';

const SEASON_COLS = ['season_id', 'nest_id', 'year', 'name', 'species', 'season_result', 'note', 'recorder', 'created_at', 'updated_at',
  'first_egg_date'];   // v1.2〜：手で入れた初卵日
const SUMMARY_COLS = ['year', 'name', 'nest_id', 'species', 'season_result', 'category', 'lat', 'lon', 'height_m', 'nest_type', 'site',
  'visits', 'first_visit', 'last_visit', 'last_status', 'max_eggs', 'max_chicks', 'season_note', 'nest_note', 'gone_year',
  'first_egg_date', 'first_egg_estimated', 'fail_causes', 'parasite'];   // v1.2〜
const SEASON_FIELDS = ['name', 'species', 'season_result'];   // 以前は巣に入っていた、年ごとの項目

let viewYear = null;             // 前の年を表示しているとき、その年（null = 調査の年）
const thisYear = () => new Date().getFullYear();
const yearOf = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : d.getFullYear(); };
function surveyYear() { return Number(db.surveyYear) || thisYear(); }
function curYear() { return viewYear || surveyYear(); }
const seasonIdOf = (nestId, y) => `${nestId}@${y}`;
function seasonOf(nestId, y = curYear()) { return db.seasons.find((s) => s.nest_id === nestId && Number(s.year) === Number(y)); }
function seasonsOf(nestId) { return db.seasons.filter((s) => s.nest_id === nestId).sort((a, b) => a.year - b.year); }
function visitYear(v) { return Number(v.year) || yearOf(v.datetime) || surveyYear(); }
function visitsIn(nestId, y = curYear()) { return visitsOf(nestId).filter((v) => visitYear(v) === Number(y)); }
function firstYear(n) { return Number(n.first_year) || yearOf(n.created_at) || surveyYear(); }

/* その年の年度記録がなければ作る（巣を作った・確認した・年の項目を書いたとき） */
function ensureSeason(nestId, y = curYear()) {
  let s = seasonOf(nestId, y);
  if (s) return s;
  const now = nowIso();
  s = { season_id: seasonIdOf(nestId, y), nest_id: nestId, year: Number(y), name: '', species: '', season_result: '', note: '',
    recorder: rec(), created_at: now, updated_at: now };
  db.seasons.push(s);
  logEdit('seasons', s.season_id, '(created)', '', nestId);
  return s;
}
/* その年までで、名前か種が入っている一番新しい年度記録（今年まだの巣に、去年の名前を薄く出すため） */
function latestSeason(nestId, upto = curYear()) {
  const ss = seasonsOf(nestId).filter((s) => s.year <= upto && (s.name || s.species));
  return ss[ss.length - 1] || null;
}
function lastCheckedYear(n) {
  const ys = [...seasonsOf(n.nest_id).map((s) => Number(s.year)), ...visitsOf(n.nest_id).map(visitYear)];
  return ys.length ? Math.max(...ys) : null;
}
/* その年の巣の様子：'none' = まだない年 / 'hidden' = 前の年に消失 / 'gone' = この年に消失 / 'unchecked' / 'checked' */
function nestState(n, y = curYear()) {
  if (firstYear(n) > y) return 'none';
  const g = Number(n.gone_year) || 0;
  if (g && g < y) return 'hidden';
  if (g && g === y) return 'gone';
  return seasonOf(n.nest_id, y) ? 'checked' : 'unchecked';
}
/* 表示用：その年の名前・種・結果（なければ前の年の名前を「old」として） */
function nestView(n, y = curYear()) {
  const s = seasonOf(n.nest_id, y), old = s && (s.name || s.species) ? null : latestSeason(n.nest_id, y);
  return { ...n, name: s?.name || '', species: s?.species || '', season_result: s?.season_result || '', season: s || null,
    oldName: old ? old.name || old.species : '', oldYear: old ? old.year : null };
}
function displayName(n, y = curYear()) {
  const v = nestView(n, y);
  return v.name || v.oldName || n.nest_id;
}
function allYears() {
  const ys = new Set([surveyYear(), ...db.seasons.map((s) => Number(s.year)), ...db.visits.map(visitYear)]);
  return [...ys].filter(Boolean).sort((a, b) => b - a);
}

/* ---- 以前の形（巣に名前・種・結果・巣材が入っている）を年度記録に移す ----
 * 起動時と、古い形の CSV を読み込んだあとに呼ぶ。巣の更新が年度記録より新しければ、その値で上書きする */
function migrateSeasons(d) {
  d.seasons = d.seasons || [];
  for (const n of d.nests) {
    const y = Number(n.first_year) || yearOf(n.created_at) || thisYear();
    if (!n.first_year) n.first_year = y;
    if (n.material) { n.note = [n.note, `巣材：${n.material}`].filter(Boolean).join(' / '); }
    delete n.material;
    if (!SEASON_FIELDS.some((f) => f in n)) continue;
    const vals = Object.fromEntries(SEASON_FIELDS.map((f) => [f, n[f] ?? '']));
    SEASON_FIELDS.forEach((f) => delete n[f]);
    if (!SEASON_FIELDS.some((f) => vals[f] !== '' && vals[f] != null)) continue;
    let s = d.seasons.find((x) => x.nest_id === n.nest_id && Number(x.year) === y);
    if (!s) {
      s = { season_id: seasonIdOf(n.nest_id, y), nest_id: n.nest_id, year: y, ...vals, note: '',
        recorder: n.recorder || '', created_at: n.created_at || nowIso(), updated_at: n.updated_at || nowIso() };
      d.seasons.push(s);
    } else {
      const newer = Date.parse(n.updated_at || 0) > Date.parse(s.updated_at || 0);
      for (const f of SEASON_FIELDS) if (vals[f] !== '' && (newer || !s[f])) s[f] = vals[f];
    }
  }
  for (const v of d.visits) if (!v.year) v.year = yearOf(v.datetime) || thisYear();
  for (const s of d.seasons) s.year = Number(s.year);
}

/* ---- 書き出し：1 つの巣・1 年 = 1 行のまとめ（統計用） ---- */
function summaryRows() {
  const out = [];
  for (const s of db.seasons.slice().sort((a, b) => a.year - b.year || String(a.name).localeCompare(String(b.name)))) {
    const n = findNest(s.nest_id); if (!n) continue;
    const vs = visitsIn(n.nest_id, s.year);
    const nums = (k) => vs.map((v) => v[k]).filter((x) => x != null && x !== '').map(Number);
    const mx = (k) => (nums(k).length ? Math.max(...nums(k)) : '');
    const lv = vs[vs.length - 1];
    out.push({ year: s.year, name: s.name, nest_id: n.nest_id, species: s.species,
      season_result: s.season_result ? optLabel('season_result', s.season_result) : '',
      category: n.category, lat: n.lat, lon: n.lon, height_m: n.height_m,
      nest_type: n.nest_type ? optLabel('nest_type', n.nest_type) : '', site: n.site,
      visits: vs.length, first_visit: vs[0]?.datetime || '', last_visit: lv?.datetime || '',
      last_status: lv ? statusLabel(lv.status) : '', max_eggs: mx('eggs'), max_chicks: mx('chicks'),
      season_note: s.note, nest_note: n.note, gone_year: n.gone_year || '',
      ...(() => {                                  // v1.2〜：初卵日（推定なら 1）・失敗の原因・托卵
        const fe = firstEgg(n.nest_id, s.year), fv = vs.filter((v) => v.fail_causes).pop();
        const para = vs.filter((v) => v.parasite_species || (v.parasite_eggs ?? '') !== '' || (v.parasite_chicks ?? '') !== '').pop();
        return { first_egg_date: fe?.date || '', first_egg_estimated: fe?.kind === 'estimated' ? 1 : fe ? 0 : '',
          fail_causes: fv ? failLabel(fv.fail_causes) : '',
          parasite: para ? [para.parasite_species, (para.parasite_eggs ?? '') !== '' ? `${t('eggs')} ${para.parasite_eggs}` : '',
            (para.parasite_chicks ?? '') !== '' ? `${t('chicks')} ${para.parasite_chicks}` : ''].filter(Boolean).join(' ') : '' };
      })() });
  }
  return out;
}
/* My Maps 用：調査の年の様子にした巣（消失した巣は出さない。結果を表すアイコンは年が変わったら使わない） */
function kmzNests(list, y = surveyYear()) {
  return list.filter((n) => ['checked', 'unchecked', 'gone'].includes(nestState(n, y))).map((n) => {
    const v = nestView(n, y), code = (n.mm_icon || '').split('-')[0];
    const resultIcon = typeof MM_ICONS !== 'undefined' && MM_ICONS[code]?.result;
    return { ...n, name: v.name || v.oldName || '', species: v.species, season_result: v.season_result,
      mm_icon: resultIcon && v.season?.season_result !== MM_ICONS[code].result ? '' : n.mm_icon };
  });
}
