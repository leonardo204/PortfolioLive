/**
 * AI 프록시(ai.zerolive.co.kr) 경유 LLM 호출 (agent/src/llm/factory.py 를 옮긴 것)
 *
 * 앱은 OpenRouter 키를 갖지 않습니다. 앱 전용 토큰으로 프록시를 부르고,
 * 실제 모델은 프록시의 앱 설정(models 맵)에서 정해집니다.
 * 앱이 보내는 것은 용도 이름(X-Ai-Kind)뿐이라 모델 교체에 코드 수정이 필요 없습니다.
 */

import type { Ctx } from "../config";
import { log, pyLen } from "../util";

// 용도 이름 (X-Ai-Kind). 프록시 앱 설정의 models 맵 키와 일치해야 합니다.
export const KIND_FLASH = "flash";
export const KIND_PRO = "pro";
export const KIND_GROUNDING = "grounding";

export const APP_VERSION = "0.1.0";

// Tool calling 최대 반복 횟수
const MAX_TOOL_CALLS = 3;

// 프록시 상한 (PROXY-API.md 3-1)
const PROXY_MAX_TOKENS = 32000;

// 용도별 기본 대기 시간(초). pro 계열 추론 모델은 한 턴이 15초 안팎이라 넉넉히 줍니다.
const DEFAULT_TIMEOUT_BY_KIND: Record<string, number> = {
  [KIND_FLASH]: 30.0,
  [KIND_PRO]: 60.0,
  [KIND_GROUNDING]: 25.0,
};
const FALLBACK_TIMEOUT = 30.0;

// 시간 지정이 없을 때의 상한. 파이썬 httpx 클라이언트 기본값(130초)과 같습니다.
const CLIENT_DEFAULT_TIMEOUT = 130.0;

/** 프록시 호출 실패. status 로 사용자 안내 문구를 가릅니다. */
export class ProxyError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(`[${status}] ${detail}`);
    this.name = "ProxyError";
    this.status = status;
    this.detail = detail;
  }
}

// 상태 코드별 사용자 안내 (PROXY-API.md 7장). 실패를 조용히 넘기지 않습니다.
const USER_MESSAGE_BY_STATUS: Record<number, string> = {
  400: "요청을 처리하지 못했습니다. 질문을 조금 바꿔서 다시 시도해 주세요.",
  401: "AI 연결 설정에 문제가 있습니다. 관리자에게 문의해 주세요.",
  403: "AI 기능이 현재 중지돼 있습니다. 관리자에게 문의해 주세요.",
  413: "질문이 너무 깁니다. 조금 줄여서 다시 보내주세요.",
  429: "요청이 몰리고 있습니다. 잠시 후 다시 시도해 주세요.",
  500: "AI 서버 설정에 문제가 있습니다. 관리자에게 문의해 주세요.",
  502: "AI 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
};
export const DEFAULT_USER_MESSAGE = "죄송합니다. 잠시 후 다시 시도해주세요.";

/** 대기 시간 초과를 나타냅니다. 파이썬 asyncio.TimeoutError 에 해당합니다. */
export class TimeoutError_ extends Error {
  constructor(message = "timeout") {
    super(message);
    this.name = "TimeoutError";
  }
}

/** 예외를 사용자에게 보여줄 안내 문구로 바꿉니다. */
export function userMessageFor(exc: unknown): string {
  if (exc instanceof ProxyError) {
    return USER_MESSAGE_BY_STATUS[exc.status] ?? DEFAULT_USER_MESSAGE;
  }
  if (exc instanceof TimeoutError_) {
    return "응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.";
  }
  return DEFAULT_USER_MESSAGE;
}

/** 의도와 질문 복잡도로 용도(flash | pro)를 고릅니다. */
export function selectModel(intent: string, query = ""): string {
  // 단순 응답은 flash
  if (["OUT_OF_SCOPE", "ABUSE", "GREETING", "CONTACT"].includes(intent)) {
    return KIND_FLASH;
  }
  // 질문 복잡도 기준 판정
  if (pyLen(query) > 200) return KIND_PRO;

  const complexKeywords = ["왜", "비교", "차이", "어떻게", "아키텍처", "설계", "이유", "분석"];
  if (complexKeywords.some((kw) => query.includes(kw))) return KIND_PRO;

  return KIND_FLASH;
}

/** 통계용 부가 정보. 개인정보는 절대 넣지 않습니다 (PROXY-API.md 3-4). */
export function buildMeta(screen: string, extra?: Record<string, unknown>): Record<string, unknown> {
  const meta: Record<string, unknown> = { ver: APP_VERSION, screen };
  if (extra) Object.assign(meta, extra);
  return meta;
}

/** 프록시 호출. 실패하면 ProxyError 를 던집니다(응답 원본을 가리지 않습니다). */
export async function proxyPost(
  ctx: Ctx,
  path: string,
  payload: Record<string, unknown>,
  opts: { kind?: string; timeout?: number } = {},
): Promise<any> {
  const { settings } = ctx;
  if (!settings.aiProxyToken) {
    throw new ProxyError(401, "AI_PROXY_TOKEN이 설정되지 않았습니다.");
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${settings.aiProxyToken}`,
    "Content-Type": "application/json",
  };
  if (opts.kind) headers["X-Ai-Kind"] = opts.kind;

  const timeoutSec = opts.timeout ?? CLIENT_DEFAULT_TIMEOUT;
  const url = settings.aiProxyUrl.replace(/\/+$/, "") + path;

  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(Math.round(timeoutSec * 1000)),
    });
  } catch (e) {
    const err = e as Error;
    // httpx 와 같이 시간 초과와 연결 실패를 모두 502 로 바꿉니다.
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new ProxyError(502, `timeout: ${err.message}`);
    }
    throw new ProxyError(502, `connection: ${err?.message ?? String(e)}`);
  }

  let text: string;
  try {
    text = await resp.text();
  } catch (e) {
    throw new ProxyError(502, `timeout: ${(e as Error)?.message ?? String(e)}`);
  }

  if (resp.status !== 200) {
    const body = text.slice(0, 400);
    log.error(`[Proxy] ${path} kind=${opts.kind ?? "None"} -> ${resp.status}: ${body}`);
    throw new ProxyError(resp.status, body);
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new ProxyError(502, `응답 파싱 실패: ${text.slice(0, 200)}`);
  }
}

/** 도구 이름 -> 실행 함수. 인자는 모델이 보낸 JSON 객체 그대로입니다. */
export type ToolFunction = (ctx: Ctx, args: Record<string, unknown>) => Promise<string>;

/** 단일 tool_call 을 실행해 결과 문자열을 돌려줍니다. */
async function executeToolCall(
  ctx: Ctx,
  toolFunctions: Record<string, ToolFunction>,
  toolCall: any,
): Promise<string> {
  const fnSpec = toolCall?.function || {};
  const name: string = fnSpec.name || "";

  const rawArgs = fnSpec.arguments || "{}";
  let args: Record<string, unknown>;
  if (rawArgs && typeof rawArgs === "object") {
    args = rawArgs as Record<string, unknown>;
  } else {
    try {
      const s = String(rawArgs);
      args = s.trim() ? JSON.parse(s) : {};
    } catch {
      log.warn(`[LLM] Tool '${name}' arguments 파싱 실패: ${String(rawArgs).slice(0, 200)}`);
      return "tool 인자를 해석하지 못했습니다.";
    }
  }

  if (!(name in toolFunctions)) {
    log.warn(`[LLM] Unknown tool: ${name}`);
    return `알 수 없는 tool: ${name}`;
  }

  const fn = toolFunctions[name];
  try {
    log.info(`[LLM] Calling tool '${name}' with args: ${JSON.stringify(args)}`);
    const result = await fn(ctx, args ?? {});
    log.info(`[LLM] Tool '${name}' returned ${result.length} chars`);
    return String(result);
  } catch (e) {
    const msg = (e as Error)?.message ?? String(e);
    log.error(`[LLM] Tool '${name}' failed: ${msg}`);
    return `tool 실행 중 오류 발생: ${msg}`;
  }
}

export interface CallLlmOptions {
  timeout?: number;
  maxOutputTokens?: number;
  temperature?: number;
  tools?: unknown[];
  toolFunctions?: Record<string, ToolFunction>;
  toolChoice?: string;
  screen?: string;
}

/**
 * 프록시 경유 LLM 호출.
 *
 * tools 가 주어지면 tool calling 반복을 안에서 끝내고 최종 텍스트를 돌려줍니다.
 * toolChoice 는 첫 요청에만 적용합니다. 두 번째 요청부터는 항상 'auto' 로 돌립니다.
 * 계속 'required' 면 모델이 매 차례 도구를 불러야 해서 답변을 끝맺지 못합니다.
 */
export async function callLlm(
  ctx: Ctx,
  modelName: string,
  systemPrompt: string,
  userPrompt: string,
  opts: CallLlmOptions = {},
): Promise<string> {
  const timeout = opts.timeout ?? DEFAULT_TIMEOUT_BY_KIND[modelName] ?? FALLBACK_TIMEOUT;
  const maxOutputTokens = opts.maxOutputTokens ?? 2048;
  const temperature = opts.temperature ?? 0.7;
  const toolChoice = opts.toolChoice ?? "auto";
  const screen = opts.screen ?? "agent";

  const messages: Record<string, unknown>[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  const payload: Record<string, unknown> = {
    messages,
    // 일반 텍스트 응답이므로 반드시 명시합니다. 생략하면 서버가 json_object 를 넣습니다.
    response_format: { type: "text" },
    max_tokens: Math.min(maxOutputTokens, PROXY_MAX_TOKENS),
    temperature,
    meta: buildMeta(screen),
  };

  // tools 가 없으면 단순 1회 호출
  if (!opts.tools || opts.tools.length === 0) {
    const data = await proxyPost(ctx, "/v1/ai", payload, { kind: modelName, timeout });
    return firstText(data);
  }

  payload.tools = opts.tools;
  payload.tool_choice = toolChoice;

  let toolCallCount = 0;
  let data: any = {};

  while (toolCallCount < MAX_TOOL_CALLS) {
    data = await proxyPost(ctx, "/v1/ai", payload, { kind: modelName, timeout });
    const message = firstMessage(data);
    const toolCalls: any[] = message.tool_calls || [];

    // tool_call 이 없으면 최종 응답
    if (toolCalls.length === 0) {
      return String(message.content || "").trim();
    }

    // 도구를 한 번 부른 뒤에는 모델이 답변을 끝맺을 수 있어야 합니다.
    payload.tool_choice = "auto";

    // assistant 차례를 대화 기록에 추가
    messages.push({
      role: "assistant",
      content: message.content || "",
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls) {
      toolCallCount += 1;
      if (toolCallCount > MAX_TOOL_CALLS) break;
      const resultText = await executeToolCall(ctx, opts.toolFunctions || {}, tc);
      messages.push({
        role: "tool",
        tool_call_id: tc?.id || "",
        content: resultText,
      });
    }
  }

  log.warn(`[LLM] MAX_TOOL_CALLS (${MAX_TOOL_CALLS}) reached, returning last text`);
  return firstText(data);
}

/**
 * 웹 검색을 켠 채 호출하고 (본문, 출처 목록)을 돌려줍니다.
 * 실제 웹 검색 여부는 프록시 앱 설정의 'grounding' 용도에 매핑된 모델로 정해집니다.
 */
export async function callLlmGrounded(
  ctx: Ctx,
  systemPrompt: string,
  userPrompt: string,
  opts: { timeout?: number; maxOutputTokens?: number; temperature?: number; screen?: string } = {},
): Promise<[string, { title: string; url: string }[]]> {
  const payload: Record<string, unknown> = {
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "text" },
    max_tokens: Math.min(opts.maxOutputTokens ?? 1024, PROXY_MAX_TOKENS),
    temperature: opts.temperature ?? 0.5,
    meta: buildMeta(opts.screen ?? "grounding"),
  };
  const data = await proxyPost(ctx, "/v1/ai", payload, {
    kind: KIND_GROUNDING,
    timeout: opts.timeout ?? 25.0,
  });
  return [firstText(data), citationsOf(data)];
}

/** OpenRouter 응답에서 첫 choice 의 message 를 꺼냅니다. */
function firstMessage(data: any): any {
  const choices = data?.choices || [];
  if (choices.length === 0) return {};
  return choices[0]?.message || {};
}

/**
 * OpenRouter 응답에서 본문 텍스트를 꺼냅니다.
 * max_tokens 가 추론에 모두 쓰이면 content 가 null 이고 finish_reason 이 'length' 로 옵니다.
 */
function firstText(data: any): string {
  const choices = data?.choices || [];
  if (choices.length === 0) return "";
  const choice = choices[0];
  const content = (choice?.message || {}).content;
  if (!content && choice?.finish_reason === "length") {
    log.warn("[LLM] content 없음 (finish_reason=length), max_tokens 부족");
  }
  return String(content || "").trim();
}

/** 웹 검색 응답의 출처(url_citation)를 추려냅니다. */
function citationsOf(data: any): { title: string; url: string }[] {
  const message = firstMessage(data);
  const out: { title: string; url: string }[] = [];
  for (const ann of message.annotations || []) {
    const cite = ann?.url_citation || {};
    const url = cite.url;
    if (url) out.push({ title: cite.title || url, url });
  }
  return out;
}
