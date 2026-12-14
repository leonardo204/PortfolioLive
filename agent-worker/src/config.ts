/**
 * 설정값 (agent/src/config.py 를 옮긴 것)
 *
 * 워커에서는 요청마다 env 가 주어지므로 모듈 전역 대신 env 에서 읽어 Settings 로 만듭니다.
 * 기본값은 config.py 의 기본값과 같습니다.
 */

export interface Env {
  DB: D1Database;
  VEC_GEMINI: VectorizeIndex;
  VEC_OPENAI: VectorizeIndex;
  // GitHub 동기화 워크플로(pipeline/sync.ts)와 완료 알림을 받을 웹 Worker
  SYNC_WORKFLOW: Workflow;
  WEB: Fetcher;

  AI_PROXY_URL?: string;
  AI_PROXY_TOKEN?: string;
  AI_EMBEDDING_MODEL?: string;
  AI_EMBEDDING_DIMENSIONS?: string;
  AI_EMBEDDING_FALLBACK_MODEL?: string;
  RAG_MIN_SIMILARITY?: string;
  RAG_MIN_SIMILARITY_FALLBACK?: string;
  RAG_MIN_RESULTS?: string;

  // 비밀값(wrangler secret put). GitHub API 토큰과 웹 캐시 비우기 요청용 공유 비밀입니다.
  GITHUB_TOKEN?: string;
  SYNC_CALLBACK_SECRET?: string;
}

export interface Settings {
  aiProxyUrl: string;
  aiProxyToken: string;
  aiEmbeddingModel: string;
  aiEmbeddingDimensions: number;
  aiEmbeddingFallbackModel: string;
  ragMinSimilarity: number;
  ragMinSimilarityFallback: number;
  ragMinResults: number;
}

function num(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function loadSettings(env: Env): Settings {
  return {
    // AI 프록시 (ai.zerolive.co.kr). LLM 과 임베딩 호출은 전부 여기를 거칩니다.
    aiProxyUrl: env.AI_PROXY_URL || "https://ai.zerolive.co.kr",
    aiProxyToken: env.AI_PROXY_TOKEN || "",
    aiEmbeddingModel: env.AI_EMBEDDING_MODEL || "google/gemini-embedding-001",
    aiEmbeddingDimensions: num(env.AI_EMBEDDING_DIMENSIONS, 768),
    // 주 모델이 상류 공용 쿼터 초과(429)로 막히면 이 모델로 만든 예비 색인에서 검색합니다.
    aiEmbeddingFallbackModel: env.AI_EMBEDDING_FALLBACK_MODEL || "openai/text-embedding-3-large",
    // RAG 충분도 판정 기준. 모델마다 유사도 분포가 달라 따로 둡니다.
    ragMinSimilarity: num(env.RAG_MIN_SIMILARITY, 0.63),
    ragMinSimilarityFallback: num(env.RAG_MIN_SIMILARITY_FALLBACK, 0.44),
    ragMinResults: num(env.RAG_MIN_RESULTS, 2),
  };
}

/** 요청 하나를 처리하는 동안 노드와 도구가 함께 쓰는 실행 문맥입니다. */
export interface Ctx {
  env: Env;
  settings: Settings;
}
