/** 가드레일: 대체 응답 모음과 판정 규칙 (agent/src/graph/guardrail.py 를 옮긴 것) */

export const FALLBACK_RESPONSES: Record<string, string[]> = {
  out_of_scope: [
    "포트폴리오와 경력에 관한 질문에 답변드리고 있어요. 궁금한 점이 있으시면 말씀해주세요.",
    "저는 이용섭님의 포트폴리오 에이전트예요. 경력이나 프로젝트에 대해 물어봐주세요.",
    "해당 질문은 제 답변 범위 밖이에요. 경력, 기술 스택, 프로젝트에 대해 질문해주시면 답변드릴게요.",
  ],
  out_of_scope_warning: [
    "저는 이용섭님의 포트폴리오 에이전트예요. 아래 질문을 참고해주세요.",
    "경력이나 프로젝트 관련 질문에만 답변드릴 수 있어요. 궁금한 게 있으시면 말씀해주세요.",
  ],
  abuse: [
    "죄송합니다. 해당 요청은 처리할 수 없습니다.",
    "죄송합니다. 해당 내용은 답변드리기 어렵습니다.",
  ],
  session_limit: [
    "추가 문의 사항이 있으시면 이메일로 연락 부탁드립니다. 감사합니다.",
    "도움이 필요하신 부분이 있으시면 이메일로 연락 부탁드립니다. 포트폴리오를 살펴봐 주셔서 감사합니다.",
  ],
};

/** 무작위 대체 응답 */
export function getFallback(key: string): string {
  const responses = FALLBACK_RESPONSES[key] ?? FALLBACK_RESPONSES.out_of_scope;
  return responses[Math.floor(Math.random() * responses.length)];
}

export interface GuardrailResult {
  action: "ALLOW" | "SOFT_BLOCK" | "HARD_BLOCK" | "SESSION_END";
  response: string | null;
  new_count: number;
  session_ended: boolean;
}

/** 가드레일 판정 */
export function checkGuardrail(intent: string, guardrailCount: number): GuardrailResult {
  if (["CAREER", "TECHNICAL", "CONTACT", "GREETING"].includes(intent)) {
    return { action: "ALLOW", response: null, new_count: guardrailCount, session_ended: false };
  }

  if (intent === "ABUSE") {
    const newCount = guardrailCount + 1;
    if (newCount >= 3) {
      return { action: "SESSION_END", response: getFallback("session_limit"), new_count: newCount, session_ended: true };
    }
    return { action: "HARD_BLOCK", response: getFallback("abuse"), new_count: newCount, session_ended: false };
  }

  // OUT_OF_SCOPE
  const newCount = guardrailCount + 1;
  if (newCount >= 3) {
    return { action: "SESSION_END", response: getFallback("session_limit"), new_count: newCount, session_ended: true };
  }
  if (newCount === 2) {
    return { action: "SOFT_BLOCK", response: getFallback("out_of_scope_warning"), new_count: newCount, session_ended: false };
  }
  // 1회 위반
  return { action: "SOFT_BLOCK", response: getFallback("out_of_scope"), new_count: newCount, session_ended: false };
}
