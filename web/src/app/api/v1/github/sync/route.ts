import { NextResponse } from 'next/server'

// TODO(Cloudflare 이관): 저장소 동기화(/agent/pipeline/sync)는 아직 portfoliolive-agent Worker 로
// 옮기지 않았습니다. 옮긴 뒤 AGENT 서비스 바인딩으로 호출하고, 끝나면
// revalidateTag(PORTFOLIO_CACHE_TAG) 로 포트폴리오 캐시를 비우도록 되돌립니다.
export async function POST() {
  return NextResponse.json({ error: '동기화 기능을 이전하는 중입니다.' }, { status: 503 })
}
