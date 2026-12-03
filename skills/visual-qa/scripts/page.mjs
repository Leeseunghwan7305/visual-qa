// 영상 옆에 두는 보기 페이지 — 영상 + 장면 목록(누르면 그 장면으로 이동) + 판정 · 확인한 값 · ❌ 사진.
// 영상 파일과 같은 폴더에 <이름>.html 로 둔다. 폴더째 보내거나(메신저 · 드라이브), 사용자가 원하면 웹에 올린다.
// 바깥 파일을 부르지 않는다 (글꼴 · 스크립트 모두 안에) — 회사 화면이 담기므로 어디에도 몰래 보내지 않는다.
import fs from 'node:fs'
import path from 'node:path'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

// rows: [{ id, text, start, pass, detail, before?: { pass } | null, isNew?: boolean }]
export function writePage({ dir, name, video, title, day, kind = 'e2e', rows, total, shots = [], labels }) {
  const passN = rows.filter((r) => r.pass).length
  const failN = rows.length - passN
  const changed = kind === 'compare' ? rows.filter((r) => r.isNew || r.changedScreen || (r.before && r.before.pass !== r.pass)).length : 0
  const mark = (p) => (p ? '<span class="ok">✅</span>' : '<span class="bad">❌</span>')
  const rowHtml = rows.map((r, i) => `
    <button class="row${r.pass ? '' : ' fail'}" data-t="${r.start.toFixed(2)}" data-i="${i}">
      <span class="time">${mmss(r.start)}</span>
      <span class="id">${esc(r.id)}</span>
      <span class="txt">${esc(r.text)}${r.detail ? `<small>${esc(r.detail)}</small>` : ''}</span>
      ${kind === 'compare' ? `<span class="cmp">${r.isNew ? '<em>새 장면</em>' : mark(r.before?.pass)}<i>→</i>${mark(r.pass)}</span>` : `<span class="res">${mark(r.pass)}</span>`}
    </button>`).join('')
  const shotHtml = shots.length ? `<section><h2>실패한 순간</h2><div class="shots">${shots.map((f) => `<a href="${esc(f)}" target="_blank"><img src="${esc(f)}" alt="${esc(f)}" loading="lazy"></a>`).join('')}</div></section>` : ''
  const summary = kind === 'compare'
    ? `<b>${changed}</b>개 장면이 달라짐 · 지금 ${passN} / ${rows.length} 통과`
    : `${failN ? `<b class="bad">${failN}개 실패</b> · ` : ''}${passN} / ${rows.length} 통과`
  const html = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
:root { --bg:#f7f7f5; --card:#fff; --ink:#1c1c1a; --sub:#6b6a64; --line:#e4e2dc; --accent:#2f5bd3; --ok:#1f8a4c; --bad:#c63b32; --soft:#eef2fd; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg:#141518; --card:#1d1f24; --ink:#ecebe6; --sub:#a09f99; --line:#2d2f36; --accent:#7c9cf5; --ok:#5bc584; --bad:#ef7d74; --soft:#242b40; } }
:root[data-theme="dark"] { --bg:#141518; --card:#1d1f24; --ink:#ecebe6; --sub:#a09f99; --line:#2d2f36; --accent:#7c9cf5; --ok:#5bc584; --bad:#ef7d74; --soft:#242b40; }
* { box-sizing:border-box } body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.6 "Pretendard","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif; word-break:keep-all }
.wrap { max-width:1080px; margin:0 auto; padding:24px 16px 60px }
header .k { color:var(--sub); font-size:13px } h1 { font-size:24px; margin:4px 0 6px; line-height:1.35 } .sum { color:var(--sub) } .sum b { color:var(--ink) }
video { width:100%; display:block; margin-top:18px; border-radius:12px; background:#000; aspect-ratio:16/9 }
h2 { font-size:16px; margin:28px 0 10px }
.list { display:grid; gap:6px }
.row { all:unset; box-sizing:border-box; display:grid; grid-template-columns:44px 40px 1fr auto; gap:10px; align-items:center; padding:10px 14px; border-radius:10px; background:var(--card); border:1px solid var(--line); cursor:pointer }
.row:hover, .row:focus-visible { border-color:var(--accent) } .row.on { background:var(--soft); border-color:var(--accent) }
.row.fail { border-left:4px solid var(--bad) }
.time { color:var(--sub); font-variant-numeric:tabular-nums; font-size:13px } .id { font-weight:700; color:var(--accent) }
.txt small { display:block; color:var(--sub); font-size:13px }
.cmp { display:flex; gap:6px; align-items:center; white-space:nowrap } .cmp i { color:var(--sub); font-style:normal } .cmp em { font-style:normal; font-size:12px; color:var(--accent) }
.ok { color:var(--ok) } .bad { color:var(--bad) }
.shots { display:grid; grid-template-columns:repeat(auto-fill,minmax(220px,1fr)); gap:10px } .shots img { width:100%; border-radius:8px; border:1px solid var(--line) }
footer { margin-top:28px; color:var(--sub); font-size:13px }
@media (max-width:560px) { .row { grid-template-columns:38px 1fr auto } .row .time { display:none } }
</style></head><body><div class="wrap">
<header><div class="k">${esc(day)} · ${kind === 'compare' ? `전후 비교 (왼쪽 ${esc(labels?.[0] || '전')} · 오른쪽 ${esc(labels?.[1] || '지금')})` : 'E2E 영상'} · ${mmss(total)}</div>
<h1>${esc(title)}</h1><div class="sum">${summary}</div></header>
<video id="v" src="${esc(video)}" controls preload="metadata" playsinline></video>
<section><h2>장면 — 누르면 그 장면부터 재생</h2><div class="list" id="list">${rowHtml}</div></section>
${shotHtml}
<footer>visual-qa 로 만든 페이지 · 영상 파일(${esc(video)})이 이 페이지와 같은 폴더에 있어야 재생됩니다</footer>
</div>
<script>
const v = document.getElementById('v'); const rows = [...document.querySelectorAll('.row')];
rows.forEach((r) => r.addEventListener('click', () => { v.currentTime = +r.dataset.t; v.play().catch(() => {}); }));
v.addEventListener('timeupdate', () => { let cur = -1; rows.forEach((r, i) => { if (v.currentTime + 0.05 >= +r.dataset.t) cur = i; }); rows.forEach((r, i) => r.classList.toggle('on', i === cur)); });
const h = location.hash.match(/^#(S\\d+)$/); if (h) { const r = rows.find((x) => x.querySelector('.id').textContent === h[1]); if (r) v.addEventListener('loadedmetadata', () => { v.currentTime = +r.dataset.t; }, { once: true }); }
</script></body></html>
`
  const file = path.join(dir, name + '.html')
  fs.writeFileSync(file, html, 'utf8')
  return file
}
