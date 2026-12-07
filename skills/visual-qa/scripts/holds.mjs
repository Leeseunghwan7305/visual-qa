// 빠른 녹화의 「멈춤 표시(holds)」를 영상에 입힌다 — 녹화 때 실제로 기다리지 않은 시간만큼 그 순간 화면을 늘려 붙인다.
//  holds: [{ at: 녹화 시각(초), ms: 늘릴 시간 }] (wrap.mjs 가 남긴다)
//  - holdFilter: ffmpeg 필터 (fps → 프레임 반복(loop) → 시각 다시 매김). 메모리를 거의 쓰지 않는다 (한 프레임씩만 붙잡는다)
//  - timeMap: 녹화 시각 → 늘린 영상 시각 (자막 · 장 · 확대 시각을 옮길 때). 필터와 같은 프레임 단위로 반올림해 어긋나지 않게
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

export const FPS = 25

const frames = (holds) => [...(holds || [])]
  .filter((h) => h && h.ms > 0)
  .sort((a, b) => a.at - b.at)
  .map((h) => ({ at: h.at, n: Math.round((h.ms / 1000) * FPS) }))
  .filter((h) => h.n > 0)

/** 녹화 시각 → 늘린 영상 시각 */
export function timeMap(holds) {
  const hs = frames(holds)
  return (t) => {
    let add = 0
    // 멈춤은 「실제로 잠깐 기다린 뒤」 찍히므로, 같은 순간(10ms 안)에 찍힌 다음 일(다음 장면 자막 등)은 멈춤 뒤에 온다
    for (const h of hs) if (h.at < t + 0.01) add += h.n / FPS
    return t + add
  }
}

/** ffmpeg -vf 앞부분. 멈춤이 없으면 fps 만 */
export function holdFilter(holds) {
  const hs = frames(holds)
  if (!hs.length) return `fps=${FPS}`
  const out = [`fps=${FPS}`]
  let added = 0
  for (const h of hs) {
    // loop 의 start 는 이 필터가 받는 프레임 번호 — 앞에서 늘린 프레임만큼 뒤로 밀린다
    out.push(`loop=loop=${h.n}:size=1:start=${Math.round(h.at * FPS) + added}`)
    added += h.n
  }
  out.push(`setpts=N/${FPS}/TB`)
  return out.join(',')
}

/** 멈춤을 입힌 클립 파일 (compare.mjs 처럼 구간을 잘라 쓰는 곳용). 멈춤이 없으면 원본 그대로. 원본보다 새 파일이 있으면 다시 만들지 않는다 */
export function heldFile(ff, webm, holds) {
  if (!frames(holds).length) return webm
  const out = webm.replace(/\.[^.\\/]+$/, '.held.mp4') // .webm · 선명 모드 .sharp.mkv 모두
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(webm).mtimeMs) return out
  execFileSync(ff, ['-y', '-loglevel', 'error', '-i', webm, '-vf', holdFilter(holds), '-r', String(FPS), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-pix_fmt', 'yuv420p', '-an', out],
    { cwd: path.dirname(webm), stdio: ['ignore', 'pipe', 'pipe'] })
  return out
}
