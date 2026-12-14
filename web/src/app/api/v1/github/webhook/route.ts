import { NextRequest, NextResponse } from 'next/server'
// createHmac 은 Workers 의 nodejs_compat 에서 그대로 동작합니다.
import { createHmac } from 'crypto'
import { startPipelineSync } from '@/lib/pipeline-sync'

function verifySignature(payload: string, signature: string, secret: string): boolean {
  if (!secret) return true // secret 미설정 시 검증 스킵 (개발 환경)
  const expected = `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`
  // timing-safe 비교
  if (expected.length !== signature.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i)
  }
  return diff === 0
}

export async function POST(req: NextRequest) {
  const webhookSecret = process.env.GITHUB_WEBHOOK_SECRET ?? ''
  const signature = req.headers.get('x-hub-signature-256') ?? ''
  const event = req.headers.get('x-github-event') ?? ''

  const rawBody = await req.text()

  // 서명 검증
  if (webhookSecret) {
    const isValid = verifySignature(rawBody, signature, webhookSecret)
    if (!isValid) {
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
    }
  }

  // push 이벤트: 에이전트 Worker 의 동기화 워크플로를 시작하고 바로 202 를 돌려줍니다.
  // 캐시 비우기는 워크플로가 끝날 때 /api/v1/github/sync/complete 로 따로 요청합니다.
  // 이미 진행 중이면 이번 요청은 건너뜁니다(기존과 같이 202 로 응답).
  if (event === 'push') {
    try {
      const result = await startPipelineSync()
      if (result.kind === 'started') {
        return NextResponse.json({ ok: true, id: result.id, message: 'Pipeline sync triggered' }, { status: 202 })
      }
      if (result.kind === 'busy') {
        console.log('[Webhook] Pipeline sync already in progress, skipping duplicate')
        return NextResponse.json({ ok: true, id: result.id, message: 'Pipeline sync already in progress' }, { status: 202 })
      }
      console.error(`[Webhook] Pipeline sync start failed: ${result.status} ${result.detail}`)
    } catch (err) {
      console.error('[Webhook] Pipeline sync error:', err)
    }
    return NextResponse.json({ error: 'Pipeline sync start failed' }, { status: 502 })
  }

  // 다른 이벤트는 무시
  return NextResponse.json({ ok: true, message: `Event '${event}' ignored` })
}
