// public/images/portfolio 의 파일 이름 목록을 src/generated/portfolio-images.json 으로 씁니다.
//
// Cloudflare Workers 에는 파일 시스템이 없어 화면을 그릴 때 폴더를 읽을 수 없습니다.
// 그래서 `next build` 전에 이 스크립트로 목록을 만들어 두고, 상세 화면은 그 목록을 읽습니다.
// 사용: node scripts/build-image-manifest.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const imgDir = path.join(root, 'public/images/portfolio')
const outFile = path.join(root, 'src/generated/portfolio-images.json')

let files = []
try {
  files = fs.readdirSync(imgDir).filter((f) => !f.startsWith('.')).sort()
} catch {
  // 폴더가 없으면 빈 목록을 씁니다.
}

fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify(files, null, 2) + '\n')
console.log(`[image-manifest] ${files.length}개 파일 → ${path.relative(root, outFile)}`)
