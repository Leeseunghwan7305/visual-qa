// 선명 모드(--sharp on) 녹화 — 2배 해상도 스크린샷 묶음(<clip>.frames/000001.jpg …)을 영상 하나로 만든다.
//  Playwright 녹화(recordVideo)는 화면 크기(CSS px) 그대로 · 약 1Mbps 로 찍혀 글자가 흐리다. 선명 모드는 deviceScaleFactor 2 로
//  스크린샷을 이어 찍고(초당 10~15장) 찍은 시각(frames)을 남긴다 → 여기서 그 시각대로 붙여 고른 25fps 영상으로 만든다.
//  뒤 단계(build · compare · holds · zoom)는 녹화본 대신 이 영상을 그대로 쓴다 (좌표는 CSS px 기준이라 그대로 맞는다)
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

export const frameName = (i) => String(i).padStart(6, '0') + '.jpg'

/**
 * ffmpeg concat 목록 — 각 사진을 다음 사진이 찍힐 때까지 보여 준다. 첫 사진은 0초부터, 마지막 사진은 end 까지
 * @param {number[]} ts 사진마다 찍은 시각(초, 녹화 시작 기준)
 * @param {number} end 녹화가 끝난 시각(초)
 * @param {string} dir 사진 폴더 (목록 파일 기준 상대 경로)
 */
export function concatList(ts, end, dir) {
  const lines = []
  for (let i = 0; i < ts.length; i += 1) {
    const from = i === 0 ? 0 : ts[i]
    const to = i + 1 < ts.length ? ts[i + 1] : Math.max(end, ts[i] + 0.04)
    lines.push(`file '${dir}/${frameName(i + 1)}'`, `duration ${Math.max(0.001, to - from).toFixed(4)}`)
  }
  // concat 은 마지막 줄의 duration 을 무시할 수 있어 마지막 사진을 한 번 더 적는다
  if (ts.length) lines.push(`file '${dir}/${frameName(ts.length)}'`)
  return lines.join('\n') + '\n'
}

/**
 * 클립의 영상 파일 — 선명 모드로 찍었으면 사진 묶음으로 만든 <clip>.sharp.mkv, 아니면 <clip>.webm
 * 사진보다 새 영상이 있으면 다시 만들지 않는다
 */
export function clipVideo(ff, work, name, m) {
  const webm = path.join(work, name + '.webm')
  const ts = m && Array.isArray(m.frames) ? m.frames : null
  if (!ts || !ts.length) return webm
  const dir = name + '.frames'
  const last = path.join(work, dir, frameName(ts.length))
  if (!fs.existsSync(last)) throw new Error(`선명 모드 사진이 없습니다: ${last} — 다시 녹화해 주세요`)
  const out = path.join(work, name + '.sharp.mkv')
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(last).mtimeMs) return out
  const list = path.join(work, name + '.frames.txt')
  fs.writeFileSync(list, concatList(ts, m.fend ?? ts[ts.length - 1], dir), 'utf8')
  execFileSync(ff, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.basename(list),
    '-vf', 'fps=25,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-an', path.basename(out)],
  { cwd: work, stdio: ['ignore', 'pipe', 'pipe'] })
  return out
}

/** 클립이 녹화돼 있는지 (영상 또는 선명 모드 사진) */
export const hasClip = (work, name) => fs.existsSync(path.join(work, name + '.webm')) || fs.existsSync(path.join(work, name + '.frames'))
