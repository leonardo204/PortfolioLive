import { PrismaClient } from '@prisma/client'
import { PrismaD1 } from '@prisma/adapter-d1'
import { getCloudflareContext } from '@opennextjs/cloudflare'

/**
 * Cloudflare D1 에 붙는 Prisma 클라이언트입니다.
 *
 * Workers 에서는 데이터베이스 연결 정보가 요청마다 넘어오는 바인딩(env.DB)에 있으므로
 * 모듈을 읽을 때 클라이언트를 미리 만들 수 없습니다. OpenNext 와 Prisma 안내대로
 * 요청마다 클라이언트를 새로 만들고, 같은 요청 안에서는 한 개를 다시 씁니다.
 *
 * 기존 코드가 `import { prisma } from '@/lib/prisma'` 로 바로 쓰고 있어서,
 * prisma 는 접근하는 순간 현재 요청의 클라이언트로 넘겨 주는 Proxy 로 내보냅니다.
 */

// 요청 단위 보관. 키는 요청마다 새로 생기는 ExecutionContext 입니다.
const clients = new WeakMap<object, PrismaClient>()

function createClient(): PrismaClient {
  const { env } = getCloudflareContext()
  return new PrismaClient({
    adapter: new PrismaD1(env.DB),
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  })
}

/** 현재 요청의 Prisma 클라이언트를 돌려줍니다. 요청 밖(빌드 등)에서 부르면 예외가 납니다. */
export function getPrisma(): PrismaClient {
  const { ctx } = getCloudflareContext()
  if (!ctx) return createClient()
  const key = ctx as unknown as object
  let client = clients.get(key)
  if (!client) {
    client = createClient()
    clients.set(key, client)
  }
  return client
}

export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getPrisma()
    const value = Reflect.get(client, prop, client)
    // $transaction 같은 메서드가 this 를 실제 클라이언트로 쓰도록 묶어 줍니다.
    return typeof value === 'function' ? value.bind(client) : value
  },
})
