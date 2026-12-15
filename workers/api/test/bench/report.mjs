// Turns the results of the model benchmark (BENCH_OUT files of `npm run bench`) into one page:
// node test/bench/report.mjs results-1.json [results-2.json…] --out report.html
// Several files merge: for one model, case and repeat, a real answer replaces a call the quota
// refused, and a later file replaces an earlier one.
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const out = outAt >= 0 ? args[outAt + 1] : 'bench-report.html';
const files = args.filter((arg, index) => arg !== '--out' && index !== outAt + 1);
if (files.length === 0) {
  console.error('Usage: node test/bench/report.mjs results.json [more.json…] --out report.html');
  process.exit(1);
}

const TASKS = {
  librarian: 'Bibliothécaire',
  setup_questions: 'Création guidée : questions',
  setup_proposal: 'Création guidée : proposition',
  enrich: 'Étoffer',
  rewrite: 'Réécriture',
};
const TASK_OF = (id) =>
  id.startsWith('lib-')
    ? 'librarian'
    : id.startsWith('setup-q-')
      ? 'setup_questions'
      : id.startsWith('setup-p-')
        ? 'setup_proposal'
        : id.startsWith('enrich-')
          ? 'enrich'
          : 'rewrite';

const refused = (status) => status === 'quota_day' || status === 'quota_minute';
const merged = new Map();
const models = [];
const cases = [];
for (const file of files) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  for (const model of data.models) if (!models.includes(model)) models.push(model);
  for (const id of data.cases) if (!cases.includes(id)) cases.push(id);
  for (const result of data.results) {
    const key = `${result.model}|${result.case}|${result.repeat}`;
    const before = merged.get(key);
    if (before && !refused(before.status) && refused(result.status)) continue;
    merged.set(key, result);
  }
}
const results = [...merged.values()];

// The cases' titles come from the source of the cases, so that the page needs nothing else.
const source = readFileSync(new URL('./cases.ts', import.meta.url), 'utf8');
const titles = Object.fromEntries(
  [
    ...source.matchAll(/(?:id: |\(\s*)'([a-z0-9-]+)',\s*(?:task: '[a-z_]+',\s*title: )?'([^']+)'/g),
  ].map((match) => [match[1], match[2]]),
);

const data = {
  generated: new Date().toISOString().slice(0, 16).replace('T', ' '),
  models,
  cases: cases.map((id) => ({ id, task: TASK_OF(id), title: titles[id] ?? id })),
  tasks: TASKS,
  results,
};
const json = JSON.stringify(data).replace(/</g, '\\u003c');

const page = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Banc d’essai Gemini DamdiPedia</title>
<meta name="claude:search" content="Banc d’essai qui compare des modèles Gemini sur les tâches d’IA d’une app de journal personnel : ranger un récit, créer un espace guidé, étoffer et réécrire une fiche. Une grille colorée donne le score de chaque modèle sur chaque cas, avec le temps de réponse, et les textes produits se comparent à l’aveugle avant de révéler les modèles.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Red+Hat+Display:wght@500;800&family=Red+Hat+Text:wght@400;600&display=swap" rel="stylesheet">
<style>
:root{color-scheme:dark;--bg:#0b1433;--panel:#121d45;--line:#26346b;--ink:#eef1ff;--mute:#a9b3dc;--c0:#e8452c;--c1:#f7e463;--c2:#4fc1c6;--c3:#3b4fd8}
*{box-sizing:border-box;min-width:0}
html{scroll-padding-top:72px}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 "Red Hat Text",system-ui,sans-serif;overflow-x:clip}
h1,h2,h3{font-family:"Red Hat Display",system-ui,sans-serif;line-height:1.05;margin:0}
h1{font-size:clamp(32px,5vw,52px);font-weight:800;max-width:22ch}
h2{font-size:clamp(24px,3vw,32px);font-weight:800;margin-bottom:12px}
h3{font-size:19px;font-weight:500;margin:28px 0 8px}
.band{padding-block:clamp(28px,4vw,56px);padding-inline:max(5vw,16px)}
.wrap{max-width:1240px;margin:0 auto}
p{max-width:70ch;margin:8px 0}
.mute{color:var(--mute)}
.scroll{overflow-x:auto}
nav{display:flex;gap:18px;flex-wrap:wrap;margin-top:18px}
nav a{color:var(--c2)}
.figs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:16px;margin-top:28px}
.fig{background:var(--panel);border-radius:14px;padding:18px}
.fig b{font:800 40px/1 "Red Hat Display",sans-serif;display:block;margin:6px 0}
.row{display:grid;grid-template-columns:9em minmax(0,1fr) 4.5em;gap:8px;align-items:center;font-size:14px;margin-top:6px}
.bar{height:10px;border-radius:5px;background:var(--line)}
.bar i{display:block;height:100%;border-radius:5px}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{padding:8px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line)}
th{font-weight:600;color:var(--mute)}
td.cell{text-align:center;font-weight:600;color:#0b1433;border:2px solid var(--bg);white-space:nowrap}
td.cell small{display:block;font-weight:400}
td.off{background:var(--panel);color:var(--mute)}
.legend{height:12px;border-radius:6px;background:linear-gradient(90deg,var(--c0),var(--c1),var(--c2),var(--c3));max-width:420px;margin-top:10px}
.legend+div{display:flex;justify-content:space-between;max-width:420px;font-size:13px;color:var(--mute)}
.case{background:var(--panel);border-radius:14px;padding:18px;margin-top:16px}
.outs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:12px;margin-top:12px}
.out{border:1px solid var(--line);border-radius:10px;padding:12px}
.out h4{margin:0 0 6px;font:600 15px "Red Hat Display",sans-serif;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
.out pre{white-space:pre-wrap;font:14px/1.5 "Red Hat Text",sans-serif;margin:0;max-height:22em;overflow:auto}
.out ul{list-style:none;padding:0;margin:10px 0 0;font-size:13px}
.ok{color:var(--c2)}.ko{color:var(--c0)}
button{font:600 15px "Red Hat Text",sans-serif;min-height:44px;padding:0 16px;border-radius:10px;border:1px solid var(--c2);background:transparent;color:var(--ink);cursor:pointer}
button:focus-visible,a:focus-visible{outline:3px solid var(--c1);outline-offset:2px}
@media(max-width:600px){table{font-size:13px}.row{grid-template-columns:7em minmax(0,1fr) 4em}}
</style>
</head>
<body>
<header class="band"><div class="wrap">
<h1 id="finding">Banc d’essai des modèles Gemini</h1>
<p class="mute" id="sub"></p>
<nav><a href="#grille">Grille</a><a href="#taches">Par tâche</a><a href="#aveugle">Textes à l’aveugle</a><a href="#methode">Méthode</a></nav>
<div class="figs" id="figs"></div>
</div></header>
<section class="band" id="grille"><div class="wrap">
<h2>Chaque cas, chaque modèle</h2>
<p class="mute">Part des vérifications réussies par la réponse, et temps de réponse. Une case grise : l’appel n’a rien donné d’utilisable, et compte dans « Appels qui ont abouti ».</p>
<div class="legend"></div><div><span>0 %</span><span>50 %</span><span>100 %</span></div>
<div class="scroll"><table id="grid"></table></div>
</div></section>
<section class="band" id="taches"><div class="wrap">
<h2>Par tâche</h2>
<div class="scroll"><table id="tasks"></table></div>
</div></section>
<section class="band" id="aveugle"><div class="wrap">
<h2>Les textes, à l’aveugle</h2>
<p>Pour chaque cas, les réponses sont mélangées et nommées A, B, C. Choisis la meilleure, puis révèle les modèles.</p>
<div id="blind"></div>
</div></section>
<section class="band" id="methode"><div class="wrap">
<h2>Méthode</h2>
<p>Chaque cas passe par le vrai code de l’app (prompts, schémas, contrôles des réponses), avec des données de test, sur la clé Gemini des évaluations : le quota de l’app n’est pas touché. Les appels d’un modèle sont espacés de 13 s et abandonnés au bout de 90 s. Après une surcharge, le banc ne refait pas d’essai, car chacun compte dans le quota du jour ; l’app, elle, en refait deux.</p>
<p>« Surchargé » : Gemini a répondu 500, 503 ou 504, ou n’a pas répondu en 90 s. « Invalide » : la réponse est arrivée, mais l’app ne pouvait pas s’en servir. « Quota » : l’appel n’a pas eu lieu.</p>
</div></section>
<script id="data" type="application/json">${json}</script>
<script>
{
const D = JSON.parse(document.getElementById('data').textContent);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const STATUS = {invalid:'invalide', busy:'surchargé', error:'refusé', quota_day:'quota', quota_minute:'quota'};
const refused = (s) => s === 'quota_day' || s === 'quota_minute';
const ofCase = (m, c) => D.results.filter((r) => r.model === m && r.case === c);
// The checks passed by the answers that came; the calls that failed are counted apart.
function score(list) {
  let got = 0, all = 0;
  for (const r of list) {
    if (r.status !== 'ok') continue;
    all += r.checks.length;
    got += r.checks.filter((k) => k.ok).length;
  }
  return all ? got / all : null;
}
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const secs = (ms) => ms == null ? '–' : (ms / 1000).toFixed(1).replace('.', ',') + ' s';
const pct = (x) => x == null ? '–' : Math.round(x * 100) + ' %';
function colour(x) {
  const stops = [[0,'#e8452c'],[0.5,'#f7e463'],[0.8,'#4fc1c6'],[1,'#3b4fd8']];
  for (let i = 1; i < stops.length; i++) if (x <= stops[i][0]) return x - stops[i-1][0] < stops[i][0] - x ? stops[i-1][1] : stops[i][1];
  return stops[3][1];
}
const per = D.models.map((m) => {
  const list = D.results.filter((r) => r.model === m);
  const tried = list.filter((r) => !refused(r.status));
  const ok = tried.filter((r) => r.status === 'ok');
  return { m, score: score(list), calls: tried.length ? ok.length / tried.length : null, tried: tried.length,
    ms: median(ok.map((r) => r.ms)), tokens: ok.length ? Math.round(ok.reduce((a, r) => a + r.inputTokens + r.outputTokens, 0) / ok.length) : null,
    missing: D.cases.length - new Set(tried.map((r) => r.case)).size };
});
const best = [...per].filter((p) => p.score != null).sort((a, b) => b.score - a.score)[0];
if (best) document.getElementById('finding').textContent = best.m + ' réussit ' + pct(best.score) + ' des vérifications';
document.getElementById('sub').textContent = D.cases.length + ' cas, ' + D.models.length + ' modèles · page faite le ' + D.generated + ' (UTC)';
function bars(label, key, fmt, max, good) {
  const rows = per.map((p) => {
    const v = p[key];
    const w = v == null ? 0 : Math.max(4, Math.round(100 * v / max));
    return '<div class="row"><span>' + esc(p.m) + '</span><span class="bar"><i style="width:' + w + '%;background:' + (good ? 'var(--c2)' : 'var(--c1)') + '"></i></span><span>' + fmt(v) + '</span></div>';
  }).join('');
  return '<div class="fig"><span class="mute">' + label + '</span>' + rows + '</div>';
}
const maxMs = Math.max(1, ...per.map((p) => p.ms ?? 0));
const maxTok = Math.max(1, ...per.map((p) => p.tokens ?? 0));
document.getElementById('figs').innerHTML =
  bars('Vérifications réussies (réponses reçues)', 'score', pct, 1, true) +
  bars('Appels qui ont abouti', 'calls', pct, 1, true) +
  bars('Temps de réponse (médiane)', 'ms', secs, maxMs, false) +
  bars('Jetons par appel (moyenne)', 'tokens', (v) => v == null ? '–' : String(v), maxTok, false) +
  (per.some((p) => p.missing) ? '<div class="fig"><span class="mute">Cas pas encore joués (quota)</span>' + per.map((p) => '<div class="row"><span>' + esc(p.m) + '</span><span></span><span>' + p.missing + '</span></div>').join('') + '</div>' : '');
const head = '<tr><th>Cas</th>' + D.models.map((m) => '<th>' + esc(m) + '</th>').join('') + '</tr>';
let grid = head, task = '';
for (const c of D.cases) {
  if (c.task !== task) { task = c.task; grid += '<tr><th colspan="' + (D.models.length + 1) + '">' + esc(D.tasks[task]) + '</th></tr>'; }
  grid += '<tr><td>' + esc(c.title) + '</td>' + D.models.map((m) => {
    const list = ofCase(m, c.id);
    const real = list.filter((r) => !refused(r.status));
    if (!real.length) return '<td class="cell off">' + (list.length ? 'quota' : '–') + '</td>';
    const okd = real.filter((r) => r.status === 'ok');
    if (!okd.length) return '<td class="cell off">' + esc(STATUS[real[0].status] ?? real[0].status) + '</td>';
    const s = score(real);
    return '<td class="cell" style="background:' + colour(s) + '">' + pct(s) + '<small>' + secs(median(okd.map((r) => r.ms))) + '</small></td>';
  }).join('') + '</tr>';
}
document.getElementById('grid').innerHTML = grid;
let tasks = head.replace('Cas', 'Tâche');
for (const [key, name] of Object.entries(D.tasks)) {
  const ids = D.cases.filter((c) => c.task === key).map((c) => c.id);
  if (!ids.length) continue;
  tasks += '<tr><td>' + esc(name) + '</td>' + D.models.map((m) => {
    const list = D.results.filter((r) => r.model === m && ids.includes(r.case));
    const ok = list.filter((r) => r.status === 'ok');
    return '<td>' + pct(score(list)) + '<br><span class="mute">' + secs(median(ok.map((r) => r.ms))) + '</span></td>';
  }).join('') + '</tr>';
}
document.getElementById('tasks').innerHTML = tasks;
// A shuffle that stays the same for a case from one view to the next.
function order(id) {
  let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const list = [...D.models];
  for (let i = list.length - 1; i > 0; i--) { h = (h * 1103515245 + 12345) >>> 0; const j = h % (i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}
document.getElementById('blind').innerHTML = D.cases.map((c) => {
  const outs = order(c.id).map((m, i) => {
    const r = ofCase(m, c.id).filter((x) => !refused(x.status))[0];
    const body = !r ? '<p class="mute">Pas encore joué.</p>' : r.status !== 'ok' ? '<p class="mute">' + esc(STATUS[r.status] ?? r.status) + ' : ' + esc(r.error ?? '') + '</p>' :
      '<pre>' + esc(r.display) + '</pre><ul>' + r.checks.map((k) => '<li class="' + (k.ok ? 'ok' : 'ko') + '">' + (k.ok ? '✓ ' : '✗ ') + esc(k.label) + '</li>').join('') + '</ul>';
    return '<div class="out"><h4><span>' + 'ABCDEFGH'[i] + '<span class="who" hidden> · ' + esc(m) + '</span></span><span class="mute">' + (r && r.status === 'ok' ? secs(r.ms) : '') + '</span></h4>' + body + '</div>';
  }).join('');
  return '<div class="case"><h3>' + esc(D.tasks[c.task]) + ' · ' + esc(c.title) + '</h3><button type="button" id="reveal-' + esc(c.id) + '" data-case>Révéler les modèles</button><div class="outs">' + outs + '</div></div>';
}).join('');
document.getElementById('blind').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-case]');
  if (!b) return;
  const box = b.closest('.case');
  const show = b.textContent.startsWith('Révéler');
  box.querySelectorAll('.who').forEach((w) => { w.hidden = !show; });
  b.textContent = show ? 'Cacher les modèles' : 'Révéler les modèles';
});
}
</script>
</body>
</html>
`;

writeFileSync(out, page);
console.log(`${results.length} résultats, ${models.length} modèles, ${cases.length} cas → ${out}`);
