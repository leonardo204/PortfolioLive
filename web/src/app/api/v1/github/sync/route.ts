import { NextRequest, NextResponse } from 'next/server'
import { requireAdminAuth } from '@/lib/admin-auth'
import { getPipelineSyncStatus, startPipelineSync } from '@/lib/pipeline-sync'

/**
 * 관리 화면의 'GitHub 동기화' 단추가 부릅니다. 관리자 세션 쿠키가 있어야 합니다.
 * 동기화는 에이전트 Worker 의 워크플로에서 돌고, 여기서는 시작만 하고 202 를 돌려줍니다.
 * 캐시 비우기는 워크플로가 끝날 때 sync/complete 로 따로 요청합니다.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdminAuth(request)
  if (!auth.ok) return auth.response

  try {
    const result = await startPipelineSync()
    if (result.kind === 'started') {
      return NextResponse.json({ ok: true, id: result.id, message: 'Pipeline sync triggered' }, { status: 202 })
    }
    if (result.kind === 'busy') {
      console.log('[Sync] Pipeline sync already in progress, skipping duplicate')
      return NextResponse.json({ error: '이미 동기화가 진행 중입니다.', id: result.id }, { status: 409 })
    }
    console.error(`[Sync] Pipeline sync start failed: ${result.status} ${result.detail}`)
    return NextResponse.json({ error: 'GitHub 동기화 요청 실패' }, { status: 502 })
  } catch (err) {
    console.error('[Sync] Pipeline sync error:', err)
    return NextResponse.json({ error: 'GitHub 동기화 요청 실패' }, { status: 502 })
  }
}

/** 동기화 진행 상태와 결과(?id=<시작 때 받은 id>). 관리자만 볼 수 있습니다. */
export async function GET(request: NextRequest) {
  const auth = await requireAdminAuth(request)
  if (!auth.ok) return auth.response

  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) {
    return NextResponse.json({ error: 'id 가 필요합니다.' }, { status: 400 })
  }
  const res = await getPipelineSyncStatus(id)
  return new NextResponse(await res.text(), {
    status: res.status,
    headers: { 'Content-Type': 'application/json' },
  })
}
