/**
 * 질의 임베딩 (agent/src/pipeline/embedder.py 중 질의 경로만 옮긴 것)
 *
 * 주 모델(gemini-embedding-001)은 한국어 검색 품질이 가장 좋지만 상류
 * (OpenRouter 와 Vertex 사이)의 공용 분당 쿼터가 차면 429 가 납니다. 우리 호출량과
 * 무관하게 발생하므로 짧게 몇 번 다시 시도하고, 그래도 안 되면 예비 모델로 넘어갑니다.
 * 예비 모델은 벡터 공간이 달라 전용 색인에서 검색해야 합니다.
 *
 * 일괄 색인 경로(embedTexts)는 GitHub 동기화 워크플로(pipeline/sync.ts)가 씁니다.
 */

import type { Ctx } from "../config";
import { ProxyError, buildMeta, proxyPost } from "../llm/factory";
import { log, sleep } from "../util";

// 한 번에 보낼 문장 수. 프록시 8MB 본문 상한과 응답 크기를 고려한 값입니다.
const BATCH_SIZE = 50;
const MAX_RETRIES = 3;
const RETRY_DELAY = 2.0;
const EMBED_TIMEOUT = 60.0;

// 429 재시도 간격. 쿼터가 계속 소진되므로 길게 기다리지 않습니다.
const RATE_LIMIT_DELAYS = [0.8, 1.6, 3.0];

// 질의 임베딩 캐시. 같은 질문의 사전 검색과 rag_search 도구 호출이 같은 문장을
// 두 번 임베딩하지 않게 하고, 반복 질문의 상류 호출을 없앱니다.
// 워커 인스턴스(isolate) 안에서만 유지되며 인스턴스가 바뀌면 비워집니다.
const QUERY_CACHE_SIZE = 256;
const queryCache = new Map<string, number[]>();

function cacheGet(key: string): number[] | undefined {
  const v = queryCache.get(key);
  if (v !== undefined) {
    // 최근 사용 순서로 옮깁니다.
    queryCache.delete(key);
    queryCache.set(key, v);
  }
  return v;
}

function cachePut(key: string, value: number[]): void {
  queryCache.delete(key);
  queryCache.set(key, value);
  while (queryCache.size > QUERY_CACHE_SIZE) {
    const oldest = queryCache.keys().next().value as string;
    queryCache.delete(oldest);
  }
}

/** 텍스트 목록을 지정한 모델로 임베딩합니다. BATCH_SIZE 개씩 나눠 보냅니다. */
export async function embedTexts(ctx: Ctx, texts: string[], model: string): Promise<number[][]> {
  const all: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    all.push(...(await embedBatchWithRetry(ctx, texts.slice(i, i + BATCH_SIZE), model)));
  }
  return all;
}

/** 질의 임베딩. 주 모델이 막히면 예비 모델로 넘어갑니다. [벡터, 실제 사용한 모델] 을 돌려줍니다. */
export async function embedQuery(ctx: Ctx, text: string): Promise<[number[], string]> {
  const { settings } = ctx;
  try {
    return await embedQueryWith(ctx, settings.aiEmbeddingModel, text);
  } catch (e) {
    log.warn(`[Embedder] 주 모델 실패, 예비 모델로 전환: ${(e as Error)?.message ?? e}`);
  }

  const [vector, model] = await embedQueryWith(ctx, settings.aiEmbeddingFallbackModel, text);
  log.info(`[Embedder] 예비 모델 사용: ${model}`);
  return [vector, model];
}

async function embedQueryWith(ctx: Ctx, model: string, text: string): Promise<[number[], string]> {
  const key = JSON.stringify([model, ctx.settings.aiEmbeddingDimensions, text]);
  const cached = cacheGet(key);
  if (cached !== undefined) return [cached, model];

  const vector = (await embedBatchWithRetry(ctx, [text], model))[0];
  cachePut(key, vector);
  return [vector, model];
}

/** 재시도를 포함한 임베딩 호출 */
async function embedBatchWithRetry(ctx: Ctx, texts: string[], model: string): Promise<number[][]> {
  let lastError: unknown = null;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    let delay: number;
    try {
      return await embedBatch(ctx, texts, model);
    } catch (e) {
      lastError = e;
      if (e instanceof ProxyError) {
        // 인증, 중지, 본문 초과는 재시도해도 결과가 같습니다.
        if ([401, 403, 413].includes(e.status)) throw e;
        if (e.status === 429) {
          delay = RATE_LIMIT_DELAYS[Math.min(attempt, RATE_LIMIT_DELAYS.length - 1)];
        } else {
          delay = RETRY_DELAY * (attempt + 1);
        }
        log.warn(
          `[Embedder] ${model} 재시도 ${attempt + 1}/${MAX_RETRIES} (응답 ${e.status}, ${delay.toFixed(1)}초 대기)`,
        );
      } else {
        delay = RETRY_DELAY * (attempt + 1);
        log.warn(`[Embedder] ${model} 재시도 ${attempt + 1}/${MAX_RETRIES}: ${(e as Error)?.message ?? e}`);
      }
    }

    if (attempt < MAX_RETRIES - 1) await sleep(delay * 1000);
  }

  const lastMsg = (lastError as Error)?.message ?? String(lastError);
  throw new Error(`${model} 임베딩이 ${MAX_RETRIES}회 모두 실패했습니다: ${lastMsg}`);
}

/** 프록시 임베딩 호출. 입력 순서대로 벡터를 돌려줍니다. */
async function embedBatch(ctx: Ctx, texts: string[], model: string): Promise<number[][]> {
  const dims = ctx.settings.aiEmbeddingDimensions;
  const payload = {
    model,
    input: texts,
    dimensions: dims,
    encoding_format: "float",
    meta: buildMeta("embed", { batch: texts.length }),
  };
  const data = await proxyPost(ctx, "/v1/embeddings", payload, { timeout: EMBED_TIMEOUT });

  const items: any[] = data?.data || [];
  if (items.length !== texts.length) {
    throw new Error(`임베딩 개수 불일치: 요청 ${texts.length}건, 응답 ${items.length}건`);
  }

  // index 가 오면 그 순서를 따르고, 없으면 응답 순서를 그대로 씁니다.
  const ordered = [...items].sort((a, b) => (a?.index ?? 0) - (b?.index ?? 0));
  const vectors = ordered.map((x) => Array.from(x.embedding as number[]));

  for (const v of vectors) {
    if (v.length !== dims) {
      throw new Error(`임베딩 차원 불일치: 기대 ${dims}, 실제 ${v.length}`);
    }
  }
  return vectors;
}
