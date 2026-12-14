/**
 * 포트폴리오 에이전트 그래프 (agent/src/graph/portfolio_agent.py 를 옮긴 것)
 *
 * LangGraph 없이 같은 라우팅을 단순 함수 호출로 재현합니다.
 *   supervisor -> CAREER: career, TECHNICAL: technical, 그 외 또는 세션 종료: 끝
 *   career, technical -> needs_grounding 이면 grounding, 아니면 끝
 *   grounding -> 끝 (웹 검색은 한 질문에 최대 1회)
 */

import type { Ctx } from "../config";
import { careerNode, groundingNode, technicalNode } from "./nodes";
import { type AgentState, applyUpdate } from "./state";
import { supervisorNode } from "./supervisor";

export async function runPortfolioGraph(ctx: Ctx, initial: AgentState): Promise<AgentState> {
  let state = applyUpdate(initial, await supervisorNode(ctx, initial));

  if (state.session_ended) return state;

  let next: "career" | "technical" | null = null;
  if (state.intent === "CAREER") next = "career";
  else if (state.intent === "TECHNICAL") next = "technical";
  // CONTACT, GREETING, OUT_OF_SCOPE, ABUSE 는 supervisor 가 이미 응답했습니다.
  if (next === null) return state;

  state = applyUpdate(state, next === "career" ? await careerNode(ctx, state) : await technicalNode(ctx, state));

  if (state.needs_grounding) {
    state = applyUpdate(state, await groundingNode(ctx, state));
  }
  return state;
}
