// Postgres 에서 내보낸 JSON 줄 파일(.migration/plexport/*.jsonl)을 Prisma(SQLite)로 넣는다.
// Prisma 로 쓰면 날짜·JSON·Bytes 형식이 Worker 의 Prisma(D1)가 읽는 형식과 같아진다.
// 실행: DATABASE_URL=file:<로컬 sqlite> node scripts/import-from-postgres.mjs <plexport 폴더>
import { PrismaClient } from '@prisma/client'
import fs from 'fs'
import path from 'path'

const DIR = path.resolve(process.argv[2] ?? '../.migration/plexport')
const OUT = path.dirname(DIR)
const prisma = new PrismaClient()

const camel = (k) => k.replace(/_([a-z])/g, (_, c) => c.toUpperCase())
const read = (t) =>
  fs.readFileSync(path.join(DIR, t + '.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
const DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/

// Postgres 의 timestamp(시간대 없음)는 UTC 로 저장돼 있다.
function toDate(v) {
  return new Date(/Z$|[+-]\d\d:\d\d$/.test(v) ? v : v + 'Z')
}

function row(r) {
  const o = {}
  for (const [k, v] of Object.entries(r)) {
    o[camel(k)] = typeof v === 'string' && DATE.test(v) ? toDate(v) : v
  }
  return o
}

const plan = [
  ['careers', 'career'],
  ['work_projects', 'workProject'],
  ['portfolio_projects', 'portfolioProject'],
  ['chat_sessions', 'chatSession'],
  ['chat_messages', 'chatMessage'],
  ['page_views', 'pageView'],
  ['chat_analytics', 'chatAnalytics'],
  ['guardrail_events', 'guardrailEvent'],
  ['contact_requests', 'contactRequest'],
  ['admin_settings', 'adminSetting'],
  ['cache_store', 'cacheStore'],
  ['admin_login_blocks', 'adminLoginBlock'],
]

for (const [t, m] of plan) {
  const rows = read(t).map(row)
  for (const r of rows) await prisma[m].create({ data: r })
  console.log(`${t}: 원본 ${rows.length}건, 넣은 뒤 ${await prisma[m].count()}건`)
}

// 패스키: 공개키(bytea)는 \x 로 시작하는 16진 문자열, 서명 횟수는 BigInt
for (const r of read('admin_credentials')) {
  const d = row(r)
  d.publicKey = Buffer.from(String(r.public_key).replace(/^\\x/, ''), 'hex')
  d.counter = BigInt(r.counter)
  await prisma.adminCredential.create({ data: d })
}
console.log(`admin_credentials: 넣은 뒤 ${await prisma.adminCredential.count()}건`)

// RAG 청크: 본문은 D1 에, 벡터는 Vectorize 에 넣을 파일로 따로 뺀다(id 를 같게 맞춘다).
const chunks = read('rag_chunks')
const gem = []
const oai = []
for (const c of chunks) {
  await prisma.ragChunk.create({
    data: {
      id: c.id,
      sourceType: c.source_type,
      sourceId: c.source_id,
      section: c.section ?? '',
      content: c.content,
      metadata: c.metadata ?? {},
      chunkIndex: c.chunk_index,
      totalChunks: c.total_chunks,
      createdAt: toDate(c.created_at),
    },
  })
  const metadata = { source_id: c.source_id }
  gem.push(JSON.stringify({ id: String(c.id), values: JSON.parse(c.gemini), metadata }))
  oai.push(JSON.stringify({ id: String(c.id), values: JSON.parse(c.openai), metadata }))
}
fs.writeFileSync(path.join(OUT, 'vectors-gemini.ndjson'), gem.join('\n') + '\n')
fs.writeFileSync(path.join(OUT, 'vectors-openai.ndjson'), oai.join('\n') + '\n')
console.log(`rag_chunks: 원본 ${chunks.length}건, 넣은 뒤 ${await prisma.ragChunk.count()}건`)

await prisma.$disconnect()
