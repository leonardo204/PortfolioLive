/** RAG 검색 도구 래퍼 (agent/src/graph/tools/rag_tool.py 를 옮긴 것) */

import type { Ctx } from "../config";
import { TimeoutError_, callLlm } from "../llm/factory";
import { searchRag, type RagResult } from "../rag/retriever";
import { log, pyHead, pyLen, pyStrip } from "../util";

export interface HistoryItem {
  role: string;
  content: string;
}

/** 여러 차례 대화 맥락을 반영해 그 자체로 이해되는 검색 질의로 다시 씁니다. */
export async function rewriteQueryWithHistory(
  ctx: Ctx,
  query: string,
  conversationHistory: HistoryItem[] | null,
): Promise<string> {
  if (!conversationHistory || conversationHistory.length < 2) return query;

  // 모호한 지시어가 없고 충분히 긴 질문이면 원문을 그대로 씁니다.
  const lowerQ = query.toLowerCase().trim();
  const ambiguousPatterns = [
    "그것", "그거", "거기", "이것", "이거", "저것", "저거",
    "그", "이", "저", "더 알려", "자세히", "설명해",
    "what about", "tell me more", "elaborate", "more details",
  ];
  const isAmbiguous = ambiguousPatterns.some((p) => lowerQ.includes(p)) || pyLen(query) < 15;
  if (!isAmbiguous) return query;

  try {
    // 최근 5턴만 사용 (user + assistant 쌍)
    const recent = conversationHistory.slice(-10);
    const historyText = recent
      .map((m) => `${m.role === "user" ? "사용자" : "에이전트"}: ${pyHead(String(m.content ?? ""), 200)}`)
      .join("\n");

    const systemPrompt =
      "당신은 검색 쿼리 재작성 전문가입니다. " +
      "대화 맥락을 분석하여 모호한 참조(그것, 이것 등)를 구체적인 명사로 대체하고, " +
      "독립적으로 이해 가능한 검색 쿼리를 생성합니다. " +
      "결과는 재작성된 쿼리 텍스트만 출력합니다. 설명 없이 쿼리만.";
    const userPrompt =
      `대화 히스토리:\n${historyText}\n\n` +
      `현재 쿼리: ${query}\n\n` +
      "위 대화 맥락을 고려하여 자체 포함적(self-contained) 검색 쿼리로 재작성해주세요.";

    let rewritten = await callLlm(ctx, "flash", systemPrompt, userPrompt, {
      timeout: 5.0,
      maxOutputTokens: 256,
      temperature: 0.3,
      screen: "query-rewrite",
    });
    rewritten = pyStrip(pyStrip(rewritten.trim(), '"'), "'");
    if (rewritten) {
      log.info(`[RAGTool] Query rewritten: '${query}' -> '${rewritten}'`);
      return rewritten;
    }
  } catch (e) {
    if (e instanceof TimeoutError_) {
      log.warn("[RAGTool] Query rewrite timed out, using original query");
    } else {
      log.warn(`[RAGTool] Query rewrite failed: ${(e as Error)?.message ?? e}`);
    }
  }
  return query;
}

/** RAG 벡터 검색 결과만 돌려줍니다. */
export async function ragSearch(ctx: Ctx, query: string, topK = 5): Promise<RagResult[]> {
  const [results] = await ragSearchScored(ctx, query, topK);
  return results;
}

/**
 * RAG 벡터 검색과 이 결과에 적용할 충분도 기준을 함께 돌려줍니다.
 * 검색이 실패하면 빈 결과와 주 모델 기준을 돌려줍니다(웹 검색 보강으로 이어집니다).
 */
export async function ragSearchScored(ctx: Ctx, query: string, topK = 5): Promise<[RagResult[], number]> {
  try {
    return await searchRag(ctx, query, topK);
  } catch (e) {
    log.error(`[RAGTool] 검색 실패: ${(e as Error)?.message ?? e}`);
    return [[], ctx.settings.ragMinSimilarity];
  }
}

/** RAG 결과를 프롬프트용 문맥 문자열로 만듭니다. */
export function formatRagContext(results: RagResult[], maxChars = 3000): string {
  if (!results || results.length === 0) return "관련 정보를 찾지 못했습니다.";

  const contextParts: string[] = [];
  let totalChars = 0;

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const sourceType = result.source_type ?? "unknown";
    const section = result.section ?? "";
    const content = result.content ?? "";
    const similarity = result.similarity ?? 0.0;
    const meta = (result.metadata || {}) as Record<string, unknown>;
    const projTitle = meta.title ?? "";
    const projYear = meta.year ?? "";
    const metaBits = (
      [
        ["프로젝트", projTitle],
        ["연도", projYear],
      ] as [string, unknown][]
    )
      .filter(([, val]) => Boolean(val))
      .map(([label, val]) => `, ${label}: ${String(val)}`)
      .join("");

    const part = `[문서 ${i + 1}] (출처: ${sourceType}${metaBits}, 섹션: ${section}, 유사도: ${similarity.toFixed(2)})\n${content}\n`;

    if (totalChars + pyLen(part) > maxChars) break;
    contextParts.push(part);
    totalChars += pyLen(part);
  }

  return contextParts.join("\n");
}

/** rag_search 도구. 포트폴리오 문서를 검색해 텍스트로 돌려줍니다. */
export async function ragSearchTool(ctx: Ctx, query: string, topK = 5): Promise<string> {
  const results = await ragSearch(ctx, query, topK);
  return formatRagContext(results);
}
