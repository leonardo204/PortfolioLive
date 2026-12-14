import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath, revalidateTag } from 'next/cache'
import { PORTFOLIO_CACHE_TAG } from '@/lib/queries/portfolio'

/**
 * 동기화 완료 알림. 에이전트 Worker 의 워크플로가 끝날 때 서비스 바인딩(WEB)으로 부릅니다.
 *
 * 웹의 동기화 시작 요청은 워크플로가 끝나기 전에 응답하므로, 캐시 비우기는 이 요청에서 합니다.
 * 이 주소는 workers.dev 로도 열려 있어 공유 비밀(SYNC_CALLBACK_SECRET)을 확인합니다.
 */

function safeEqual(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function POST(req: NextRequest) {
  const secret = process.env.SYNC_CALLBACK_SECRET ?? ''
  if (!safeEqual(secret, req.headers.get('x-sync-secret') ?? '')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = (await req.json().catch(() => ({}))) as { id?: string; success?: number; failed?: number }
  console.log(`[Sync] Pipeline sync completed: id=${body.id} success=${body.success} failed=${body.failed}`)

  // 상세 화면 데이터 캐시(1시간)를 비워 바뀐 README 가 바로 보이게 합니다.
  try { revalidateTag(PORTFOLIO_CACHE_TAG) } catch (e) { console.error('[Sync] revalidateTag failed:', e) }
  try { revalidatePath('/') } catch { /* 캐시 문맥 밖에서는 무시 */ }

  return NextResponse.json({ ok: true })
}
