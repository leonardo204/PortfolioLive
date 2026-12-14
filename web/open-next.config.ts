// OpenNext(Cloudflare) 설정. 공식 안내의 소규모 사이트 구성을 따릅니다.
//  - 증분 캐시: R2(portfoliolive-next-cache)에 unstable_cache·fetch 결과를 보관합니다.
//  - 큐: Durable Object 로 시간 기준 재검증(revalidate 초)을 처리합니다.
//  - 태그 캐시: D1(portfoliolive-next-tag-cache)에 revalidateTag 기록을 남깁니다.
import { defineCloudflareConfig } from '@opennextjs/cloudflare'
import r2IncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache'
import doQueue from '@opennextjs/cloudflare/overrides/queue/do-queue'
import d1NextTagCache from '@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache'

export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  queue: doQueue,
  tagCache: d1NextTagCache,
})
