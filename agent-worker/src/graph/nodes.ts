/**
 * Career, Technical, Grounding 노드
 * (agent/src/graph/nodes/career.py, technical.py, grounding.py 를 옮긴 것)
 */

import type { Ctx } from "../config";
import { ProxyError, TimeoutError_, callLlm, callLlmGrounded, userMessageFor } from "../llm/factory";
import { CAREER_SYSTEM_PROMPT, GROUNDING_SYSTEM_PROMPT, TECHNICAL_SYSTEM_PROMPT, pyFormat } from "../llm/prompts";
import { PORTFOLIO_TOOLS, TOOL_FUNCTIONS } from "../llm/tools-schema";
import { type HistoryItem, formatRagContext, ragSearchScored, rewriteQueryWithHistory } from "../tools/rag";
import { log, pyHead } from "../util";
import { type AgentState, type StateUpdate, lastAiMessage, lastUserMessage } from "./state";

// "최근/최신" 류 질문 감지. LLM 이 sort='recent' 를 놓쳐도 강제하는 확정 안전장치입니다.
const RECENT_PATTERN = /최근|최신|요즘|근래|latest|recent/i;

// 본인 신상을 묻는 질문. 웹 검색으로 보강하면 안 되는 영역입니다.
// 검색 결과에 섞인 동명이인이나 남의 이력을 1인칭으로 옮겨 적는 사고가 실제로 있었습니다.
// 의도가 TECHNICAL 로 분류돼도 내용이 신상이면 웹 검색을 끕니다.
const PERSONAL_PATTERN = new RegExp(
  "소속|직급|직책|재직|회사|팀|연봉|나이|학력|전공|출신|연락처|이메일|메일|전화|" +
    "현재\\s*하는|어디서\\s*일|position|company|contact|email|salary",
  "i",
);

/** 최근 대화 기록을 문자열로 만듭니다. 메시지마다 200자로 자릅니다. */
function buildConversationContext(state: AgentState, lastN = 5): string {
  const messages = state.messages;
  const recent = messages.length > lastN * 2 ? messages.slice(-lastN * 2) : messages;
  const parts = recent.map((m) => `${m.type === "human" ? "사용자" : "에이전트"}: ${pyHead(m.content, 200)}`);
  return parts.length > 0 ? parts.join("\n") : "첫 번째 질문입니다.";
}

/** 대화 기록을 질의 재작성용 role/content 목록으로 바꿉니다. */
function buildHistoryForRewrite(state: AgentState): HistoryItem[] {
  return state.messages.map((m) => ({
    role: m.type === "human" ? "user" : "assistant",
    content: pyHead(m.content, 300),
  }));
}

/**
 * Career 노드: 경력 질문 응답
 * 1. 질의 재작성 후 RAG 사전 검색
 * 2. 프롬프트 작성 (RAG 문맥 + 대화 기록)
 * 3. LLM 호출. 도구로 경력과 포트폴리오 데이터를 그때그때 조회합니다.
 * 경력과 연락처 질문은 웹 검색으로 보강하지 않습니다. 본인의 소속, 직급, 연락처는
 * 웹에서 확인할 수 없고, 검색 결과에 섞인 남의 이력을 옮겨 적는 사고가 있었기 때문입니다.
 */
export async function careerNode(ctx: Ctx, state: AgentState): Promise<StateUpdate> {
  const userMessage = lastUserMessage(state);
  const conversationContext = buildConversationContext(state);
  const modelChoice = state.model_choice || "flash";

  const updates: StateUpdate = {
    thinking: "관련 경력 정보를 검색 중...",
    needs_grounding: false,
  };

  const ragQuery = await rewriteQueryWithHistory(ctx, userMessage, buildHistoryForRewrite(state));
  const [ragResults, minSimilarity] = await ragSearchScored(ctx, ragQuery, 6);
  updates.rag_results = ragResults;

  const good = ragResults.filter((r) => (r.similarity ?? 0) >= minSimilarity);
  if (good.length < ctx.settings.ragMinResults) {
    log.info(
      `[Career] RAG 결과 부족, 기준 ${minSimilarity.toFixed(2)} 이상 ${good.length}건. ` +
        "경력 질문이라 웹 검색 보강 없이 DB 조회 도구로 답합니다.",
    );
  }

  const systemPrompt = pyFormat(CAREER_SYSTEM_PROMPT, {
    rag_context: formatRagContext(ragResults),
    conversation_context: conversationContext,
  });

  let responseText: string;
  try {
    responseText = await callLlm(ctx, modelChoice, systemPrompt, userMessage, {
      maxOutputTokens: 4096,
      tools: PORTFOLIO_TOOLS,
      toolFunctions: TOOL_FUNCTIONS,
      // 경력 질문은 반드시 DB 를 먼저 조회하게 합니다. 모델이 도구를 건너뛰고
      // "자료에 없습니다" 로 답한 뒤 엉뚱한 내용을 지어내는 것을 막습니다.
      toolChoice: "required",
      screen: "career",
    });
  } catch (e) {
    log.error(`[Career] LLM call failed: ${(e as Error)?.message ?? e}`);
    responseText = userMessageFor(e);
  }
  if (!responseText) responseText = "죄송합니다. 잠시 후 다시 시도해주세요.";

  updates.thinking = "";
  updates.messages = [{ type: "ai", content: responseText }];
  return updates;
}

/**
 * Technical 노드: 기술 질문 응답
 * RAG 결과가 기준에 못 미치면 needs_grounding 을 켜서 웹 검색 보강으로 넘깁니다.
 * 단, 신상 질문이면 웹 검색을 건너뜁니다.
 */
export async function technicalNode(ctx: Ctx, state: AgentState): Promise<StateUpdate> {
  const userMessage = lastUserMessage(state);
  const conversationContext = buildConversationContext(state);
  const modelChoice = state.model_choice || "pro";

  const updates: StateUpdate = {
    thinking: "관련 기술 정보를 검색 중...",
    needs_grounding: false,
  };

  const ragQuery = await rewriteQueryWithHistory(ctx, userMessage, buildHistoryForRewrite(state));
  const [ragResults, minSimilarity] = await ragSearchScored(ctx, ragQuery, 6);
  updates.rag_results = ragResults;

  // RAG 충분도 판정
  const good = ragResults.filter((r) => (r.similarity ?? 0) >= minSimilarity);
  if (good.length < ctx.settings.ragMinResults) {
    if (PERSONAL_PATTERN.test(userMessage)) {
      log.info(`[Technical] RAG 결과 부족(${good.length}건)이지만 신상 질문이라 웹 검색 보강을 건너뜁니다.`);
    } else {
      updates.needs_grounding = true;
      log.info(
        `[Technical] RAG 결과 부족, 기준 ${minSimilarity.toFixed(2)} 이상 ${good.length}건, 웹 검색으로 보강합니다.`,
      );
    }
  }

  let systemPrompt = pyFormat(TECHNICAL_SYSTEM_PROMPT, {
    rag_context: formatRagContext(ragResults),
    conversation_context: conversationContext,
  });

  // 안전장치: "최근/최신" 질문이면 연도순 정렬을 강제합니다 (LLM 이 sort 인자를 놓쳐도 보장).
  if (RECENT_PATTERN.test(userMessage)) {
    systemPrompt +=
      "\n\n[중요 힌트] 사용자가 '최근/최신' 프로젝트를 묻고 있습니다. " +
      "반드시 search_portfolio_projects를 sort='recent'로 호출하여 연도 내림차순으로 조회하고, " +
      "가장 최신(2026년 등) 프로젝트부터 상위 3~5개를 연도와 함께 제시하세요.";
    log.info("[Technical] recency 질문 감지, sort='recent' 힌트 주입");
  }

  let responseText: string;
  try {
    responseText = await callLlm(ctx, modelChoice, systemPrompt, userMessage, {
      maxOutputTokens: 4096,
      tools: PORTFOLIO_TOOLS,
      toolFunctions: TOOL_FUNCTIONS,
      screen: "technical",
    });
  } catch (e) {
    log.error(`[Technical] LLM call failed: ${(e as Error)?.message ?? e}`);
    responseText = userMessageFor(e);
  }
  if (!responseText) responseText = "죄송합니다. 잠시 후 다시 시도해주세요.";

  updates.thinking = "";
  updates.messages = [{ type: "ai", content: responseText }];
  return updates;
}

// 웹 검색은 토큰 비용과 별개로 검색료가 붙습니다. 한 질문당 1회만 실행합니다.
const GROUNDING_TIMEOUT = 25.0;
const GROUNDING_MAX_TOKENS = 1024;

/** 출처를 마크다운 목록으로 만듭니다. 화면에 출처를 함께 보여줍니다. */
function formatCitations(citations: { title: string; url: string }[]): string {
  if (citations.length === 0) return "";
  const lines = citations.slice(0, 5).map((c) => `- [${c.title}](${c.url})`);
  return "\n\n*출처:*\n" + lines.join("\n");
}

/**
 * Grounding 노드: RAG 결과가 부족할 때 웹 검색으로 보강합니다.
 * 프록시 앱 설정의 'grounding' 용도가 웹 검색이 켜진 모델로 매핑돼 있어 앱은 용도 이름만 보냅니다.
 */
export async function groundingNode(ctx: Ctx, state: AgentState): Promise<StateUpdate> {
  if (!state.needs_grounding) return {};

  const userMessage = lastUserMessage(state);
  const existingResponse = lastAiMessage(state);
  const updates: StateUpdate = { thinking: "최신 정보를 웹에서 검색 중..." };
  if (!userMessage) return updates;

  const systemPrompt = pyFormat(GROUNDING_SYSTEM_PROMPT, { query: userMessage });

  let groundingResult = "";
  let sources = "";
  try {
    const [text, citations] = await callLlmGrounded(ctx, systemPrompt, userMessage, {
      timeout: GROUNDING_TIMEOUT,
      maxOutputTokens: GROUNDING_MAX_TOKENS,
      temperature: 0.5,
    });
    groundingResult = text;
    sources = formatCitations(citations);
  } catch (e) {
    // 검색 실패는 치명적이지 않습니다. 기존 응답을 그대로 살립니다.
    if (e instanceof ProxyError) log.warn(`[Grounding] Web search failed: ${e.message}`);
    else if (e instanceof TimeoutError_) log.warn("[Grounding] Web search timed out");
    else log.error(`[Grounding] Unexpected error: ${(e as Error)?.message ?? e}`);
  }

  if (groundingResult && existingResponse) {
    // 기존 응답 + 웹 검색 보강 결합
    updates.messages = [
      {
        type: "ai",
        content: `${existingResponse}\n\n---\n*추가 참고 정보 (웹 검색):*\n${groundingResult}${sources}`,
      },
    ];
  } else if (groundingResult && !existingResponse) {
    updates.messages = [{ type: "ai", content: groundingResult + sources }];
  }

  updates.thinking = "";
  updates.needs_grounding = false;
  return updates;
}
