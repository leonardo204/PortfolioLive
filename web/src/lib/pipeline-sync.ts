import { getCloudflareContext } from '@opennextjs/cloudflare'

/**
 * GitHub 동기화 시작과 상태 조회. 실제 작업은 portfoliolive-agent Worker 의
 * Cloudflare Workflow 가 맡고, 웹은 서비스 바인딩(AGENT)으로 시작과 조회만 합니다.
 *
 * 동기화가 끝나면 워크플로가 /api/v1/github/sync/complete 를 불러 포트폴리오 캐시를 비웁니다.
 * 웹 응답은 시작 직후(202)에 돌아가므로 캐시 비우기는 웹 요청 안에서 하지 않습니다.
 */

export type SyncStartResult =
  | { kind: 'started'; id: string }
  | { kind: 'busy'; id: string | null }
  | { kind: 'error'; status: number; detail: string }

/** 동기화를 시작합니다. 이미 진행 중이면 busy(에이전트의 409)를 돌려줍니다. */
export async function startPipelineSync(): Promise<SyncStartResult> {
  const { env } = getCloudflareContext()
  // 주소의 호스트는 쓰이지 않고 경로만 에이전트 쪽 라우팅에 쓰입니다.
  const res = await env.AGENT.fetch('https://agent/agent/pipeline/sync', { method: 'POST' })
  const data = (await res.json().catch(() => ({}))) as { id?: string; detail?: string }
  if (res.status === 202 && data.id) return { kind: 'started', id: data.id }
  if (res.status === 409) return { kind: 'busy', id: data.id ?? null }
  return { kind: 'error', status: res.status, detail: data.detail ?? '' }
}

/** 동기화 상태를 조회합니다. 에이전트 응답을 그대로 돌려줍니다. */
export async function getPipelineSyncStatus(id: string): Promise<Response> {
  const { env } = getCloudflareContext()
  return env.AGENT.fetch(`https://agent/agent/pipeline/sync/${encodeURIComponent(id)}`)
}
