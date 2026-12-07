// 화면 문제 자동 검사 — 장면에 적지 않아도 판정(done) 순간마다 지금 보이는 화면에서 흔한 배치 문제를 찾는다.
//
//   가로 넘침  : 페이지가 화면 폭보다 넓어 옆으로 밀린다 (휴대폰 폭에서 흔함) — 넘친 요소를 같이 알린다
//   글자 잘림  : 글자가 상자보다 길어 잘렸다 (말줄임 … · 여러 줄 말줄임은 일부러 자른 것이라 뺀다)
//   글자 겹침  : 서로 다른 글자 덩어리가 겹쳐 그려졌다 (고정 · 떠 있는 층은 빼고)
//   깨진 이미지: 불러오지 못한 이미지
//
// - scanLayout 은 브라우저 안에서 돈다 (toString 으로 녹화 · 검사 코드에 넣는다). 바깥 변수를 쓰지 않는다
// - 녹화용 덧그림(커서 · 자막 · 강조 · 가림)과 scene.json "layoutIgnore" 선택자는 보지 않는다
// - 결과: [{ kind, where, detail, box }] (box = 화면 안 자리, 영상에서 빨간 점선으로 표시) — where 는 사람이 찾을 수 있는 짧은 이름 (태그.클래스 「글자」)

/** @param {{ ignore?: string[] }} o */
export function scanLayout(o) {
  const ignore = ['#__cur', '#__cap', '#__vqa_mask', '#__vqa_mask_css', '[data-vqa]', ...((o && o.ignore) || [])].join(',')
  const skip = (el) => { try { return !!el.closest(ignore) } catch { return false } }
  const vw = innerWidth, vh = innerHeight
  const out = []
  const bx = (r) => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) })
  const name = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter((c) => c && c.length < 24).slice(0, 2).join('.') : ''
    const t = (el.innerText || el.getAttribute('alt') || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ')
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : cls ? '.' + cls : '') + (t ? ` 「${t.length > 24 ? t.slice(0, 23) + '…' : t}」` : '')
  }
  const visible = (el, r) => {
    if (r.width < 2 || r.height < 2) return false
    if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return false
    const s = getComputedStyle(el)
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05
  }
  // 고정 · 떠 있는 층(헤더 · 팝업 · 툴팁) 안이면 겹침을 세지 않는다 — 일부러 위에 그린 것
  const floating = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === 'fixed' || p === 'sticky') return true } return false }

  // 1) 가로 넘침
  const doc = document.scrollingElement || document.documentElement
  if (doc.scrollWidth > vw + 2 && getComputedStyle(document.body).overflowX !== 'hidden' && getComputedStyle(document.documentElement).overflowX !== 'hidden') {
    let worst = null
    for (const el of document.body.querySelectorAll('*')) {
      if (skip(el)) continue
      const r = el.getBoundingClientRect()
      if (r.width < 2 || r.right <= vw + 2) continue
      // 넘친 요소 중 가장 바깥(부모는 안 넘침) 것
      const pr = el.parentElement && el.parentElement.getBoundingClientRect()
      if (pr && pr.right > vw + 2 && el.parentElement !== document.body) continue
      if (!worst || r.right > worst.r.right) worst = { el, r }
    }
    // 넘친 것이 모두 뺀 요소(덧그림 · layoutIgnore)면 알리지 않는다
    if (worst) out.push({ kind: '가로 넘침', where: name(worst.el), detail: `페이지 폭 ${doc.scrollWidth}px > 화면 ${vw}px`, box: bx(worst.r) })
  }

  const els = [...document.body.querySelectorAll('*')].filter((el) => !skip(el))
  // 2) 글자 잘림 — overflow 가 잘리는 상자에서 글자가 넘친 것
  let clipped = 0
  for (const el of els) {
    if (clipped >= 5) break
    if (!el.firstChild || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
    const s = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    if (!visible(el, r)) continue
    if (s.textOverflow === 'ellipsis' || (s.webkitLineClamp && s.webkitLineClamp !== 'none')) continue
    const hidX = s.overflowX === 'hidden' || s.overflowX === 'clip'
    const hidY = s.overflowY === 'hidden' || s.overflowY === 'clip'
    const overX = hidX && el.scrollWidth > el.clientWidth + 2
    const overY = hidY && el.scrollHeight > el.clientHeight + 4 && el.clientHeight > 0
    if (overX || overY) {
      clipped++
      out.push({ kind: '글자 잘림', where: name(el), detail: overX ? `글자 폭 ${el.scrollWidth}px > 상자 ${el.clientWidth}px` : `글자 높이 ${el.scrollHeight}px > 상자 ${el.clientHeight}px`, box: bx(r) })
    }
  }

  // 3) 글자 겹침 — 글자 덩어리(글자를 직접 가진 요소)의 실제 글자 자리끼리
  const texts = []
  for (const el of els) {
    if (texts.length >= 400) break
    const tn = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim())
    if (!tn.length) continue
    const er = el.getBoundingClientRect()
    if (!visible(el, er) || floating(el)) continue
    const range = document.createRange()
    let box = null
    for (const n of tn) {
      range.selectNodeContents(n)
      for (const r of range.getClientRects()) {
        if (r.width < 1 || r.height < 1) continue
        box = box ? { l: Math.min(box.l, r.left), t: Math.min(box.t, r.top), r: Math.max(box.r, r.right), b: Math.max(box.b, r.bottom) } : { l: r.left, t: r.top, r: r.right, b: r.bottom }
      }
    }
    if (box) texts.push({ el, box })
  }
  let overlaps = 0
  for (let i = 0; i < texts.length && overlaps < 5; i++) {
    for (let j = i + 1; j < texts.length && overlaps < 5; j++) {
      const a = texts[i], b = texts[j]
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue
      const w = Math.min(a.box.r, b.box.r) - Math.max(a.box.l, b.box.l)
      const h = Math.min(a.box.b, b.box.b) - Math.max(a.box.t, b.box.t)
      if (w <= 2 || h <= 2) continue
      const small = Math.min((a.box.r - a.box.l) * (a.box.b - a.box.t), (b.box.r - b.box.l) * (b.box.b - b.box.t))
      if ((w * h) / small < 0.25) continue
      // 위에 그려진 쪽이 다른 쪽을 실제로 가리는지 — 겹친 곳 가운데에서 맨 위 요소
      const cx = Math.max(a.box.l, b.box.l) + w / 2, cy = Math.max(a.box.t, b.box.t) + h / 2
      const top = document.elementFromPoint(cx, cy)
      if (top && skip(top)) continue
      overlaps++
      out.push({ kind: '글자 겹침', where: name(a.el) + ' ↔ ' + name(b.el), detail: `${Math.round(w)}×${Math.round(h)}px 겹침`, box: { x: Math.round(Math.min(a.box.l, b.box.l)), y: Math.round(Math.min(a.box.t, b.box.t)), w: Math.round(Math.max(a.box.r, b.box.r) - Math.min(a.box.l, b.box.l)), h: Math.round(Math.max(a.box.b, b.box.b) - Math.min(a.box.t, b.box.t)) } })
    }
  }

  // 4) 깨진 이미지
  let broken = 0
  for (const img of document.images) {
    if (broken >= 5) break
    if (skip(img) || !img.getAttribute('src')) continue
    const r = img.getBoundingClientRect()
    if (!visible(img, r)) continue
    if (img.complete && img.naturalWidth === 0) {
      broken++
      out.push({ kind: '깨진 이미지', where: name(img), detail: String(img.currentSrc || img.src).slice(0, 120), box: bx(r) })
    }
  }
  return out
}

/** 같은 문제는 한 번만 — 앞 장면에서 이미 알린 것은 뺀다 */
export function freshIssues(seen, issues) {
  const out = []
  for (const it of issues || []) {
    const k = it.kind + '|' + it.where
    if (seen.has(k)) continue
    seen.add(k)
    out.push(it)
  }
  return out
}

/** 사람이 읽는 한 줄 — 「⚠ 가로 넘침 div.wrap 「표」 · 페이지 폭 520px > 화면 390px」 */
export const issueLine = (it) => `⚠ ${it.kind} · ${it.where}${it.detail ? ' · ' + it.detail : ''}`
