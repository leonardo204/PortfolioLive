/**
 * RAG 벡터 검색 (agent/src/rag/retriever.py 를 옮긴 것)
 *
 * 색인은 두 벌입니다. 주 모델로 만든 색인(VEC_GEMINI)에서 검색하고, 주 모델이 막혀
 * 예비 모델로 질의를 임베딩했다면 예비 색인(VEC_OPENAI)에서 검색합니다. 두 모델은
 * 벡터 공간이 달라 섞어 쓰면 유사도가 어긋나므로 질의를 만든 모델과 같은 색인만 봅니다.
 *
 * 벡터 id 는 String(rag_chunks.id) 이고, 본문은 D1 의 rag_chunks 에서 읽습니다.
 * Vectorize 코사인 점수는 pgvector 의 1 - 거리 값과 같습니다.
 */

import type { Ctx } from "../config";
import { log } from "../util";
import { embedQuery } from "./embedder";

export interface RagResult {
  id: number;
  source_type: string;
  source_id: number;
  section: string;
  content: string;
  metadata: Record<string, unknown>;
  chunk_index: number;
  total_chunks: number;
  similarity: number;
}

/** 질의를 임베딩해 유사도 검색합니다. [상위 topK 결과, 이 결과에 적용할 충분도 기준] 을 돌려줍니다. */
export async function searchRag(ctx: Ctx, query: string, topK = 5): Promise<[RagResult[], number]> {
  const { env, settings } = ctx;
  const [queryEmbedding, model] = await embedQuery(ctx, query);

  let index: VectorizeIndex;
  let threshold: number;
  if (model === settings.aiEmbeddingModel) {
    index = env.VEC_GEMINI;
    threshold = settings.ragMinSimilarity;
  } else {
    index = env.VEC_OPENAI;
    threshold = settings.ragMinSimilarityFallback;
    log.info("[RAG] 예비 색인(portfoliolive-openai)에서 검색합니다.");
  }

  const matches = await index.query(queryEmbedding, {
    topK,
    returnValues: false,
    returnMetadata: "none",
  });
  const hits = (matches.matches || []).filter((m) => /^\d+$/.test(m.id));
  if (hits.length === 0) return [[], threshold];

  const ids = hits.map((m) => Number(m.id));
  const placeholders = ids.map(() => "?").join(",");
  const { results: rows } = await env.DB.prepare(
    `SELECT id, source_type, source_id, section, content, metadata, chunk_index, total_chunks
       FROM rag_chunks WHERE id IN (${placeholders})`,
  )
    .bind(...ids)
    .all<Record<string, any>>();

  const byId = new Map<number, Record<string, any>>();
  for (const row of rows || []) byId.set(Number(row.id), row);

  const results: RagResult[] = [];
  for (const m of hits) {
    const row = byId.get(Number(m.id));
    // 색인에만 있고 표에는 없는 벡터는 건너뜁니다.
    if (!row) continue;
    let meta: unknown = row.metadata;
    if (typeof meta === "string") {
      try {
        meta = JSON.parse(meta);
      } catch {
        meta = {};
      }
    }
    results.push({
      id: Number(row.id),
      source_type: row.source_type,
      source_id: row.source_id,
      section: row.section,
      content: row.content,
      metadata: (meta && typeof meta === "object" ? meta : {}) as Record<string, unknown>,
      chunk_index: row.chunk_index,
      total_chunks: row.total_chunks,
      similarity: Number(m.score),
    });
  }

  // Vectorize 결과는 점수 내림차순이지만 한 번 더 정렬해 순서를 보장합니다.
  results.sort((a, b) => b.similarity - a.similarity);
  return [results, threshold];
}
