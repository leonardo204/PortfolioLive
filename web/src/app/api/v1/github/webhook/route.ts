import { NextRequest, NextResponse } from 'next/server'
// createHmac 은 Workers 의 nodejs_compat 에서 그대로 동작합니다.
import { createHmac } from 'crypto'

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

  // TODO(Cloudflare 이관): 저장소 동기화(/agent/pipeline/sync)는 아직 portfoliolive-agent Worker 로
  // 옮기지 않았습니다. 옮긴 뒤 after() 안에서 AGENT 서비스 바인딩으로 호출하고,
  // 끝나면 revalidateTag(PORTFOLIO_CACHE_TAG) 로 포트폴리오 캐시를 비우도록 되돌립니다.
  // 서명 검증은 위에서 그대로 합니다.
  if (event === 'push') {
    return NextResponse.json({ error: '동기화 기능을 이전하는 중입니다.' }, { status: 503 })
  }

  // 다른 이벤트는 무시
  return NextResponse.json({ ok: true, message: `Event '${event}' ignored` })
}
