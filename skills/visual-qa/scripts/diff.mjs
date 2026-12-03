// 전 ↔ 후 화면에서 달라진 곳 찾기 — 장면 판정 순간의 두 화면을 픽셀로 비교해 달라진 자리(상자)를 돌려준다.
//  compare.mjs 가 그 자리에 분홍 테두리를 그린다 → "S4 에서 이 버튼 문구가 바뀌었다" 가 한눈에 보인다
//  - 칸(기본 16px) 단위로 보고, 붙어 있는 칸은 한 상자로 묶는다. 아주 작은 차이(글자 깜빡임 · 커서)는 버린다
//  - 화면 대부분이 다르면(스크롤 위치가 다르거나 다른 화면) 상자 대신 whole: true
import { execFileSync } from 'node:child_process'

/** 영상의 t 초 화면을 w × h 회색조 픽셀로 (ffmpeg) */
export function grayFrame(ff, file, t, w, h) {
  return execFileSync(ff, ['-v', 'error', '-ss', Math.max(0, t).toFixed(2), '-i', file, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
    { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: w * h * 4 })
}

/**
 * 두 화면(같은 크기 회색조)의 달라진 자리
 * @returns {{ boxes: { x: number, y: number, w: number, h: number }[], ratio: number, whole: boolean }} 좌표는 w × h 기준
 */
export function diffBoxes(a, b, w, h, { cell = 16, thr = 30, fill = 0.03, minCells = 2, max = 6, wholeAt = 0.55 } = {}) {
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell)
  const on = new Uint8Array(gw * gh)
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let n = 0, total = 0
      for (let y = gy * cell; y < Math.min(h, (gy + 1) * cell); y++) {
        for (let x = gx * cell; x < Math.min(w, (gx + 1) * cell); x++) {
          total++
          if (Math.abs(a[y * w + x] - b[y * w + x]) > thr) n++
        }
      }
      if (total && n / total > fill) on[gy * gw + gx] = 1
    }
  }
  let count = 0
  for (const v of on) count += v
  const ratio = count / (gw * gh)
  if (ratio >= wholeAt) return { boxes: [], ratio, whole: true }
  // 붙어 있는(한 칸 띄운 것까지) 칸끼리 묶기
  const seen = new Uint8Array(gw * gh)
  const groups = []
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || seen[i]) continue
    const stack = [i]; seen[i] = 1
    let x0 = gw, y0 = gh, x1 = 0, y1 = 0, cells = 0
    while (stack.length) {
      const k = stack.pop(); const kx = k % gw, ky = (k - kx) / gw
      cells++; x0 = Math.min(x0, kx); y0 = Math.min(y0, ky); x1 = Math.max(x1, kx); y1 = Math.max(y1, ky)
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = kx + dx, ny = ky + dy
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue
        const j = ny * gw + nx
        if (on[j] && !seen[j]) { seen[j] = 1; stack.push(j) }
      }
    }
    if (cells >= minCells) groups.push({ x: x0 * cell, y: y0 * cell, w: Math.min(w, (x1 + 1) * cell) - x0 * cell, h: Math.min(h, (y1 + 1) * cell) - y0 * cell, cells })
  }
  groups.sort((p, q) => q.cells - p.cells)
  return { boxes: groups.slice(0, max).map(({ x, y, w: bw, h: bh }) => ({ x, y, w: bw, h: bh })), ratio, whole: false }
}
