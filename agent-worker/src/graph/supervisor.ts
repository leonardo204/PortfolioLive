/** Supervisor 노드: 의도 분류, 가드레일, 라우팅 (agent/src/graph/nodes/supervisor.py 를 옮긴 것) */

import type { Ctx } from "../config";
import { ProxyError, TimeoutError_, callLlm, selectModel } from "../llm/factory";
import {
  CONTACT_RESPONSE,
  GREETING_RESPONSE,
  SUPERVISOR_SYSTEM_PROMPT,
  buildContactResponse,
} from "../llm/prompts";
import { log } from "../util";
import { checkGuardrail } from "./guardrail";
import { type AgentState, type StateUpdate, lastUserMessage } from "./state";

const VALID_INTENTS = new Set(["CAREER", "TECHNICAL", "CONTACT", "GREETING", "OUT_OF_SCOPE", "ABUSE"]);

/** D1 admin_settings 에서 실제 연락처를 읽어 응답을 만듭니다. */
async function fetchContactResponse(ctx: Ctx): Promise<string> {
  try {
    const { results } = await ctx.env.DB.prepare(
      "SELECT key, value FROM admin_settings WHERE key IN ('profile_email', 'profile_github', 'profile_linkedin')",
    ).all<{ key: string; value: string }>();
    const info: Record<string, string> = {};
    for (const row of results || []) info[row.key] = row.value;
    return buildContactResponse(info.profile_email ?? "", info.profile_github ?? "", info.profile_linkedin ?? "");
  } catch (e) {
    log.warn(`[Supervisor] DB contact fetch failed: ${(e as Error)?.message ?? e}`);
    return CONTACT_RESPONSE; // 고정 문구로 대체
  }
}

/** 파이썬 json.JSONDecodeError 를 구분하기 위한 표시용 오류입니다. */
class JsonDecodeError extends Error {}

/** 파이썬 str 의 str() 에 해당하는 오류 문자열 */
function errStr(e: unknown): string {
  if (e instanceof ProxyError) return e.message;
  return (e as Error)?.message ?? String(e);
}

/**
 * Supervisor 노드 실행
 * 1. flash 로 의도 분류
 * 2. 가드레일 판정
 * 3. CONTACT, GREETING 은 직접 응답
 * 4. 나머지는 라우팅 정보만 설정
 */
export async function supervisorNode(ctx: Ctx, state: AgentState): Promise<StateUpdate> {
  const userMessage = lastUserMessage(state);
  const guardrailCount = state.guardrail_count ?? 0;

  const updates: StateUpdate = {
    thinking: "질문 의도를 파악하고 있습니다...",
    guardrail_count: guardrailCount,
    session_ended: state.session_ended ?? false,
    rag_results: [],
    needs_grounding: false,
  };

  if (!userMessage) {
    updates.intent = "GREETING";
    updates.model_choice = "flash";
    return updates;
  }

  // 의도 분류 (flash)
  let intent = "OUT_OF_SCOPE";
  let classificationResult = "";
  try {
    classificationResult = await callLlm(ctx, "flash", SUPERVISOR_SYSTEM_PROMPT, userMessage, {
      timeout: 8.0,
      maxOutputTokens: 512,
      temperature: 0.2,
      screen: "supervisor",
    });

    // JSON 파싱
    let raw = classificationResult.trim();
    // 마크다운 코드 블록 제거
    if (raw.startsWith("```")) {
      raw = raw.split("```")[1] ?? "";
      if (raw.startsWith("json")) raw = raw.slice(4);
    }
    raw = raw.trim();

    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      throw new JsonDecodeError((e as Error).message);
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      // 파이썬에서는 dict 가 아니면 .get 에서 AttributeError 가 납니다.
      throw new Error(`'${Array.isArray(parsed) ? "list" : typeof parsed}' object has no attribute 'get'`);
    }
    const rawIntent = "intent" in parsed ? parsed.intent : "OUT_OF_SCOPE";
    if (typeof rawIntent !== "string") {
      throw new Error(`'${typeof rawIntent}' object has no attribute 'upper'`);
    }
    intent = rawIntent.toUpperCase();
    if (!VALID_INTENTS.has(intent)) intent = "OUT_OF_SCOPE";

    log.info(`[Supervisor] intent=${intent}, confidence=${parsed.confidence ?? 0}`);
  } catch (e) {
    if (e instanceof JsonDecodeError) {
      log.warn(`[Supervisor] JSON parse failed: ${e.message}, raw=${JSON.stringify(classificationResult)}`);
      // 정규식으로 intent 값 추출 시도 (잘린 JSON 대응)
      const intentMatch = /"intent"\s*:\s*"(\w+)"/i.exec(classificationResult);
      if (intentMatch) {
        const extracted = intentMatch[1].toUpperCase();
        if (VALID_INTENTS.has(extracted)) {
          intent = extracted;
          log.info(`[Supervisor] Recovered intent from regex: ${intent}`);
        }
      } else {
        // 텍스트에서 intent 키워드 추출 시도
        for (const kw of ["CAREER", "TECHNICAL", "CONTACT", "GREETING", "ABUSE"]) {
          if (classificationResult.toUpperCase().includes(kw)) {
            intent = kw;
            break;
          }
        }
      }
    } else if (e instanceof TimeoutError_) {
      log.error(`[Supervisor] LLM timeout: ${e.message}`);
      updates.thinking = "";
      updates.intent = "OUT_OF_SCOPE";
      updates.model_choice = "flash";
      updates.messages = [
        { type: "ai", content: "잠시 후 다시 시도해주세요. 현재 응답 생성에 시간이 걸리고 있습니다." },
      ];
      return updates;
    } else {
      const s = errStr(e).toLowerCase();
      log.error(`[Supervisor] Classification failed: ${errStr(e)}`);
      if (s.includes("quota") || s.includes("429") || s.includes("rate")) {
        updates.thinking = "";
        updates.intent = "OUT_OF_SCOPE";
        updates.model_choice = "flash";
        updates.messages = [{ type: "ai", content: "현재 요청이 많습니다. 잠시 후 다시 시도해주세요." }];
        return updates;
      }
      intent = "OUT_OF_SCOPE";
    }
  }

  // 가드레일 판정
  const guardrailResult = checkGuardrail(intent, guardrailCount);
  updates.guardrail_count = guardrailResult.new_count;
  updates.session_ended = guardrailResult.session_ended;
  updates.intent = intent;
  updates.model_choice = selectModel(intent, userMessage);

  // 차단 처리: 직접 응답 메시지 추가
  if (["SOFT_BLOCK", "HARD_BLOCK", "SESSION_END"].includes(guardrailResult.action)) {
    updates.thinking = "";
    updates.messages = [{ type: "ai", content: guardrailResult.response ?? "" }];
    return updates;
  }

  // CONTACT: 연락처 직접 안내 (DB 의 실제 정보 조회)
  if (intent === "CONTACT") {
    updates.thinking = "";
    updates.messages = [{ type: "ai", content: await fetchContactResponse(ctx) }];
    return updates;
  }

  // GREETING: 환영 메시지
  if (intent === "GREETING") {
    updates.thinking = "";
    updates.messages = [{ type: "ai", content: GREETING_RESPONSE }];
    return updates;
  }

  // CAREER, TECHNICAL: 다음 노드로 라우팅
  updates.thinking = intent === "CAREER" ? "Career Agent에 연결 중..." : "Technical Agent에 연결 중...";
  return updates;
}
