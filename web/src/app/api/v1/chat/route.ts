import { NextRequest } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'

export async function POST(req: NextRequest) {
  const body = await req.json() // { messages: [...], thread_id?: string, page_context?: string }

  // 채팅 에이전트는 portfoliolive-agent Worker 입니다. 공개 주소 없이 서비스 바인딩(AGENT)으로만 부릅니다.
  // 주소의 호스트는 쓰이지 않고 경로(/awp)만 에이전트 쪽 라우팅에 쓰입니다.
  const { env } = getCloudflareContext()

  // AG-UI 프로토콜 형식으로 agent에 요청
  const response = await env.AGENT.fetch('https://agent/awp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      thread_id: body.thread_id ?? crypto.randomUUID(),
      run_id: crypto.randomUUID(),
      messages: body.messages,
      page_context: body.page_context,
    }),
  })

  if (!response.ok) {
    return new Response(JSON.stringify({ error: 'Agent 연결에 실패했습니다.' }), {
      status: response.status,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  // SSE 스트림 relay
  return new Response(response.body, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  })
}
