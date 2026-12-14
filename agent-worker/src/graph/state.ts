/** 에이전트 상태 (agent/src/graph/state.py 를 옮긴 것) */

/** LangChain 메시지 대신 쓰는 단순 메시지. human 은 사용자, ai 는 에이전트입니다. */
export interface ChatMessage {
  type: "human" | "ai";
  content: string;
}

export interface AgentState {
  messages: ChatMessage[];
  thinking: string; // 현재 작업 상태 (UI 표시용)
  intent: string; // CAREER | TECHNICAL | CONTACT | GREETING | OUT_OF_SCOPE | ABUSE
  guardrail_count: number; // 위반 횟수
  model_choice: string; // flash | pro
  rag_results: unknown[]; // RAG 검색 결과
  session_ended: boolean; // 세션 종료 여부
  needs_grounding: boolean; // 웹 검색 보강 필요 여부
}

/** 노드가 돌려주는 변경분. messages 는 기존 목록 뒤에 추가됩니다(LangGraph add_messages 와 같습니다). */
export type StateUpdate = Partial<AgentState>;

export function applyUpdate(state: AgentState, update: StateUpdate): AgentState {
  const { messages, ...rest } = update;
  return {
    ...state,
    ...rest,
    messages: messages ? [...state.messages, ...messages] : state.messages,
  };
}

/** 마지막 사용자 메시지 텍스트 */
export function lastUserMessage(state: AgentState): string {
  for (let i = state.messages.length - 1; i >= 0; i--) {
    if (state.messages[i].type === "human") return state.messages[i].content;
  }
  return "";
}

/** 마지막 에이전트 메시지 텍스트 */
export function lastAiMessage(state: AgentState): string {
  for (let i = state.messages.length - 1; i >= 0; i--) {
    if (state.messages[i].type === "ai") return state.messages[i].content;
  }
  return "";
}
