// 영상 옆에 두는 보기 페이지 — 결과 요약 · 영상 · 장면 띠(누르면 이동) · 장면 목록 · ❌ 사진.
// 영상 파일과 같은 폴더에 <이름>.html 로 둔다. 폴더째 보내거나(메신저 · 드라이브), 사용자가 원하면 웹에 올린다.
// 바깥 파일을 부르지 않는다 (글꼴 · 스크립트 · 아이콘 모두 안에) — 회사 화면이 담기므로 어디에도 몰래 보내지 않는다.
import fs from 'node:fs'
import path from 'node:path'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

// 아이콘 (이모지는 운영체제마다 다르게 보여서 그림으로)
const ICON = {
  ok: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bad: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" fill="currentColor"/></svg>',
}

// rows: [{ id, text, start, pass, detail, layout?: [{ kind, where, detail }], before?: { pass } | null, isNew?: boolean, changedScreen?: boolean }]
export function writePage({ dir, name, video, title, day, kind = 'e2e', rows, total, shots = [], labels }) {
  const cmp = kind === 'compare'
  const passN = rows.filter((r) => r.pass).length
  const failN = rows.length - passN
  const isChanged = (r) => !!(r.isNew || r.changedScreen || (r.before && r.before.pass !== r.pass))
  const changed = cmp ? rows.filter(isChanged).length : 0
  const pill = (p, label) => `<span class="pill ${p ? 'ok' : 'bad'}">${p ? ICON.ok : ICON.bad}${label ?? (p ? '통과' : '실패')}</span>`
  const ends = rows.map((r, i) => (i + 1 < rows.length ? rows[i + 1].start : Math.max(r.start + 1, total - 3)))

  // 장면 띠 — 장면마다 길이만큼, 통과는 초록 · 실패는 빨강 (비교: 달라진 장면은 노랑 점)
  const bar = rows.map((r, i) => {
    const w = Math.max(0.5, ((ends[i] - r.start) / total) * 100)
    return `<button class="seg ${r.pass ? 'ok' : 'bad'}${cmp && isChanged(r) ? ' chg' : ''}" style="left:${((r.start / total) * 100).toFixed(2)}%;width:${w.toFixed(2)}%" data-t="${r.start.toFixed(2)}" title="${esc(r.id)} · ${esc(r.text)}"><span>${esc(r.id)}</span></button>`
  }).join('')

  const rowHtml = rows.map((r, i) => {
    const tags = (cmp ? [
      r.isNew ? '<span class="tag new">새 장면</span>' : '',
      !r.isNew && r.before && r.before.pass !== r.pass ? '<span class="tag chg">판정 달라짐</span>' : '',
      r.changedScreen ? '<span class="tag chg">화면 달라짐</span>' : '',
    ].join('') : '') + (r.layout || []).map((x) => `<span class="tag chg" title="${esc(x.where)} · ${esc(x.detail)}">⚠ ${esc(x.kind)}</span>`).join('')
    const res = cmp
      ? `<span class="res">${r.isNew ? '<span class="pill none">없음</span>' : pill(r.before?.pass, r.before?.pass ? '통과' : '실패')}<i>→</i>${pill(r.pass)}</span>`
      : `<span class="res">${pill(r.pass)}</span>`
    return `
    <button class="row${r.pass ? '' : ' fail'}" data-t="${r.start.toFixed(2)}" data-i="${i}">
      <span class="id">${esc(r.id)}</span>
      <span class="txt"><span class="t">${esc(r.text)}</span>${r.detail || tags ? `<small>${tags}${esc(r.detail)}</small>` : ''}</span>
      ${res}
      <span class="time">${ICON.play}${mmss(r.start)}</span>
      <span class="prog"></span>
    </button>`
  }).join('')

  const shotHtml = shots.length ? `<section class="shots-sec"><h2>실패한 순간 <span class="cnt">${shots.length}</span></h2><div class="shots">${shots.map((f) => `<a href="${esc(f)}" target="_blank"><img src="${esc(f)}" alt="${esc(f)}" loading="lazy"><span>${esc(f.replace(/^.*?_(clip\d+-)/, '$1').replace(/\.png$/, ''))}</span></a>`).join('')}</div></section>` : ''

  const allOk = cmp ? changed === 0 && failN === 0 : failN === 0
  const verdict = cmp
    ? (changed ? `${changed}개 장면이 달라졌어요` : '달라진 장면이 없어요')
    : (failN ? `${failN}개 장면이 실패했어요` : '모든 장면을 통과했어요')
  const stats = [
    ['장면', rows.length],
    ['통과', passN, 'ok'],
    ['실패', failN, failN ? 'bad' : ''],
    ...(cmp ? [['달라짐', changed, changed ? 'warn' : '']] : []),
    ['길이', mmss(total)],
  ].map(([k, v, c]) => `<div class="stat ${c || ''}"><b>${v}</b><span>${k}</span></div>`).join('')

  const html = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}${cmp ? ' 전후 비교' : ' 화면 검증'}</title>
<style>
:root { --bg:#f5f5f2; --card:#fff; --ink:#17171a; --sub:#6c6b66; --faint:#9a9993; --line:#e6e4de; --accent:#4f46e5; --accent-soft:#eef0ff;
  --ok:#16a34a; --ok-soft:#e8f7ee; --bad:#dc2626; --bad-soft:#fdecec; --warn:#d97706; --warn-soft:#fff4e0; --shadow:0 1px 2px rgba(20,20,30,.04),0 4px 16px rgba(20,20,30,.05); }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg:#111214; --card:#1a1b1f; --ink:#ededea; --sub:#a3a29c; --faint:#75746f; --line:#2a2c32; --accent:#8b85ff; --accent-soft:#23234a;
  --ok:#4ade80; --ok-soft:#173523; --bad:#f87171; --bad-soft:#3d1a1a; --warn:#fbbf24; --warn-soft:#3a2c10; --shadow:none; } }
:root[data-theme="dark"] { --bg:#111214; --card:#1a1b1f; --ink:#ededea; --sub:#a3a29c; --faint:#75746f; --line:#2a2c32; --accent:#8b85ff; --accent-soft:#23234a;
  --ok:#4ade80; --ok-soft:#173523; --bad:#f87171; --bad-soft:#3d1a1a; --warn:#fbbf24; --warn-soft:#3a2c10; --shadow:none; }
* { box-sizing:border-box }
body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.6 "Pretendard","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif; word-break:keep-all; -webkit-font-smoothing:antialiased }
.wrap { max-width:1320px; margin:0 auto; padding:28px 20px 64px }
svg { width:14px; height:14px; flex:none }
/* 머리 */
header { display:flex; flex-wrap:wrap; gap:18px 28px; align-items:flex-end; justify-content:space-between; margin-bottom:20px }
.kicker { display:inline-flex; gap:8px; align-items:center; color:var(--sub); font-size:13px }
.kicker .badge { background:var(--accent-soft); color:var(--accent); font-weight:700; padding:2px 9px; border-radius:99px; font-size:12px }
h1 { font-size:28px; margin:6px 0 4px; line-height:1.3; letter-spacing:-.01em }
.verdict { display:inline-flex; align-items:center; gap:8px; font-weight:600; font-size:15px }
.verdict .dot { width:10px; height:10px; border-radius:50%; background:var(--ok); box-shadow:0 0 0 4px var(--ok-soft) }
.verdict.bad .dot { background:var(--bad); box-shadow:0 0 0 4px var(--bad-soft) } .verdict.warn .dot { background:var(--warn); box-shadow:0 0 0 4px var(--warn-soft) }
.stats { display:flex; gap:8px; flex-wrap:wrap }
.stat { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:8px 14px; min-width:72px; box-shadow:var(--shadow) }
.stat b { display:block; font-size:20px; line-height:1.2; font-variant-numeric:tabular-nums } .stat span { color:var(--sub); font-size:12px }
.stat.ok b { color:var(--ok) } .stat.bad b { color:var(--bad) } .stat.warn b { color:var(--warn) }
/* 본문: 넓으면 영상 | 장면 목록 */
.main { display:grid; gap:20px }
@media (min-width:1080px) { .main { grid-template-columns:minmax(0,1fr) 400px; align-items:start } .player { position:sticky; top:20px } .list { max-height:calc(100vh - 60px); overflow:auto; padding-right:4px } }
.player { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:10px; box-shadow:var(--shadow) }
video { width:100%; display:block; border-radius:10px; background:#0b0d12; max-height:72vh }
.bar { position:relative; height:30px; margin:10px 2px 2px; border-radius:8px; background:var(--bg); overflow:hidden }
.seg { all:unset; position:absolute; top:0; bottom:0; cursor:pointer; border-right:2px solid var(--card); display:flex; align-items:center; justify-content:center; font-size:11px; font-weight:700; color:#fff; overflow:hidden }
.seg.ok { background:color-mix(in srgb, var(--ok) 75%, transparent) } .seg.bad { background:var(--bad) }
.seg.chg::after { content:''; position:absolute; top:4px; right:4px; width:6px; height:6px; border-radius:50%; background:var(--warn); box-shadow:0 0 0 2px var(--card) }
.seg:hover, .seg:focus-visible { filter:brightness(1.12) } .seg span { white-space:nowrap }
.head { position:absolute; top:-2px; bottom:-2px; width:2px; background:var(--ink); left:0; pointer-events:none; transition:left .15s linear }
.legend { display:flex; gap:14px; color:var(--faint); font-size:12px; padding:6px 4px 2px } .legend i { display:inline-block; width:9px; height:9px; border-radius:3px; margin-right:5px; vertical-align:-1px }
/* 장면 목록 */
h2 { font-size:15px; margin:0 0 10px; display:flex; gap:8px; align-items:center } .cnt { color:var(--sub); font-weight:500 }
.list { display:grid; gap:8px; align-content:start }
.row { all:unset; position:relative; box-sizing:border-box; display:grid; grid-template-columns:auto 1fr auto; grid-template-rows:auto auto; column-gap:12px; row-gap:6px; padding:12px 14px; border-radius:12px; background:var(--card); border:1px solid var(--line); cursor:pointer; overflow:hidden; box-shadow:var(--shadow); transition:border-color .15s, transform .15s }
.row:hover, .row:focus-visible { border-color:var(--accent); transform:translateY(-1px) }
.row.on { border-color:var(--accent); background:var(--accent-soft) }
.row.fail { border-left:4px solid var(--bad) }
.id { grid-row:1 / span 2; align-self:start; font-weight:800; font-size:12px; color:var(--accent); background:var(--accent-soft); border-radius:8px; padding:4px 8px; min-width:36px; text-align:center }
.row.on .id { background:var(--card) }
.txt { min-width:0 } .txt .t { font-weight:600 } .txt small { display:flex; flex-wrap:wrap; gap:6px; align-items:center; color:var(--sub); font-size:13px; margin-top:2px }
.res { grid-column:3; grid-row:1; display:flex; gap:6px; align-items:center; white-space:nowrap } .res i { color:var(--faint); font-style:normal }
.time { grid-column:2 / span 2; grid-row:2; display:inline-flex; gap:4px; align-items:center; color:var(--faint); font-size:12px; font-variant-numeric:tabular-nums }
.time svg { width:10px; height:10px }
.prog { position:absolute; left:0; bottom:0; height:3px; width:0; background:var(--accent) }
.pill { display:inline-flex; gap:3px; align-items:center; font-size:12px; font-weight:700; padding:3px 9px 3px 7px; border-radius:99px }
.pill.ok { color:var(--ok); background:var(--ok-soft) } .pill.bad { color:var(--bad); background:var(--bad-soft) } .pill.none { color:var(--sub); background:var(--bg); padding:3px 9px }
.tag { font-size:11px; font-weight:700; padding:1px 7px; border-radius:6px } .tag.chg { color:var(--warn); background:var(--warn-soft) } .tag.new { color:var(--accent); background:var(--accent-soft) }
/* 실패 사진 */
.shots-sec { margin-top:28px }
.shots { display:grid; grid-template-columns:repeat(auto-fill,minmax(240px,1fr)); gap:12px }
.shots a { display:block; background:var(--card); border:1px solid var(--line); border-radius:12px; overflow:hidden; color:var(--sub); text-decoration:none; font-size:12px; box-shadow:var(--shadow) }
.shots img { width:100%; display:block; border-bottom:1px solid var(--line) } .shots span { display:block; padding:8px 10px }
footer { margin-top:32px; color:var(--faint); font-size:12px }
@media (max-width:560px) { .wrap { padding:20px 16px 48px } h1 { font-size:22px } .stat { min-width:0; flex:1; padding:6px 10px } .stat b { font-size:17px } .seg span { display:none } }
</style></head><body><div class="wrap">
<header>
  <div>
    <div class="kicker"><span class="badge">${cmp ? '전후 비교' : '화면 검증'}</span>${esc(day)}${cmp ? ` · 왼쪽 ${esc(labels?.[0] || '전')} · 오른쪽 ${esc(labels?.[1] || '지금')}` : ''}</div>
    <h1>${esc(title)}</h1>
    <div class="verdict ${allOk ? '' : cmp && !failN ? 'warn' : 'bad'}"><span class="dot"></span>${verdict}${cmp ? ` · 지금 ${passN} / ${rows.length} 통과` : ''}</div>
  </div>
  <div class="stats">${stats}</div>
</header>
<div class="main">
  <div class="player">
    <video id="v" src="${esc(video)}" controls preload="metadata" playsinline></video>
    <div class="bar" id="bar">${bar}<div class="head" id="head"></div></div>
    <div class="legend"><span><i style="background:var(--ok)"></i>통과</span><span><i style="background:var(--bad)"></i>실패</span>${cmp ? '<span><i style="background:var(--warn);border-radius:50%"></i>달라짐</span>' : ''}<span>띠나 장면을 누르면 그 장면부터 재생</span></div>
  </div>
  <section><h2>장면 <span class="cnt">${rows.length}</span></h2><div class="list" id="list">${rowHtml}</div></section>
</div>
${shotHtml}
<footer>visual-qa 로 만든 페이지 · 영상 파일(${esc(video)})이 이 페이지와 같은 폴더에 있어야 재생됩니다</footer>
</div>
<script>
const v = document.getElementById('v'); const rows = [...document.querySelectorAll('.row')]; const head = document.getElementById('head');
const T = ${JSON.stringify(rows.map((r) => +r.start.toFixed(2)))}; const E = ${JSON.stringify(ends.map((e) => +e.toFixed(2)))}; const TOTAL = ${+total.toFixed(2)};
const go = (t) => { v.currentTime = t; v.play().catch(() => {}); };
document.querySelectorAll('[data-t]').forEach((el) => el.addEventListener('click', () => go(+el.dataset.t)));
let last = -2;
v.addEventListener('timeupdate', () => {
  const t = v.currentTime; let cur = -1; T.forEach((s, i) => { if (t + 0.05 >= s) cur = i; });
  head.style.left = Math.min(100, (t / (v.duration || TOTAL)) * 100) + '%';
  rows.forEach((r, i) => { r.classList.toggle('on', i === cur); r.querySelector('.prog').style.width = i === cur ? Math.min(100, ((t - T[i]) / Math.max(0.1, E[i] - T[i])) * 100) + '%' : '0'; });
  if (cur !== last && cur >= 0 && matchMedia('(min-width:1080px)').matches) rows[cur].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  last = cur;
});
const h = location.hash.match(/^#(S\\d+)$/); if (h) { const r = rows.find((x) => x.querySelector('.id').textContent === h[1]); if (r) v.addEventListener('loadedmetadata', () => { v.currentTime = +r.dataset.t; }, { once: true }); }
</script></body></html>
`
  const file = path.join(dir, name + '.html')
  fs.writeFileSync(file, html, 'utf8')
  return file
}
