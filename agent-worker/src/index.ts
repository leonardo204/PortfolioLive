/**
 * PortfolioLive 채팅 에이전트 워커 (agent/src/main.py, routers/agent.py 를 옮긴 것)
 *
 * POST /awp                       AG-UI 프로토콜 SSE 응답
 * POST /agent/pipeline/sync        GitHub 동기화 시작(202 와 id, 진행 중이면 409)
 * GET  /agent/pipeline/sync/<id>   동기화 상태와 결과
 * GET  /agent/health               상태 확인
 * GET  /             동작 확인
 *
 * SSE 이벤트 순서와 JSON 모양은 파이썬 ag_ui EventEncoder 출력과 같습니다.
 * (`data: {json}\n\n`, 키는 camelCase, 값이 없는 필드는 넣지 않음)
 */

import { type Ctx, type Env, loadSettings } from "./config";
import { runPortfolioGraph } from "./graph/agent";
import type { AgentState, ChatMessage } from "./graph/state";
import { userMessageFor } from "./llm/factory";
import { acquireSyncLock, releaseSyncLock } from "./pipeline/sync";
import { log, sleep } from "./util";

// 워크플로 클래스는 wrangler.jsonc 의 workflows.class_name 과 이름이 같아야 합니다.
export { SyncWorkflow } from "./pipeline/sync";

// 그래프 전체 실행 상한(초).
// 최악의 경우: supervisor 8초 + 질의 재작성 5초 + career/technical(pro 모델 도구 호출
// 2왕복 약 30초) + grounding 웹 검색 25초.
const GRAPH_TIMEOUT = 90.0;

/** 메시지 content 가 배열이면 text 조각을 공백으로 이어 붙입니다. */
function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === "object" ? String((part as any).text ?? "") : String(part)))
      .join(" ");
  }
  return content === undefined || content === null ? "" : String(content);
}

/** AG-UI 메시지 목록에서 마지막 user 메시지 텍스트를 꺼냅니다. */
function extractLastUserContent(messages: any[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i] || {};
    if ((msg.role ?? "") !== "user") continue;
    const content = msg.content ?? "";
    if (typeof content === "string") return content;
    if (Array.isArray(content)) return contentText(content);
    return "";
  }
  return "";
}

/** AG-UI 메시지 목록을 대화 기록으로 바꿉니다 (마지막 user 메시지는 제외). */
function buildHistoryMessages(messages: any[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i] || {};
    const role = msg.role ?? "";
    const content = contentText(msg.content ?? "");
    // 마지막 user 메시지는 따로 처리합니다.
    if (i === messages.length - 1 && role === "user") break;
    if (role === "user") out.push({ type: "human", content });
    else if (role === "assistant") out.push({ type: "ai", content });
  }
  return out;
}

class GraphTimeout extends Error {}

function withTimeout<T>(p: Promise<T>, seconds: number): Promise<T> {
  let timer: any;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new GraphTimeout()), seconds * 1000);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

/** 에이전트를 실행하며 AG-UI 이벤트를 SSE 로 써 내려갑니다. */
async function runPortfolioAgent(ctx: Ctx, body: any, write: (event: object) => Promise<void>): Promise<void> {
  const threadId =
    "threadId" in body ? body.threadId : "thread_id" in body ? body.thread_id : crypto.randomUUID();
  const runId = crypto.randomUUID();
  const messages: any[] = Array.isArray(body.messages) ? body.messages : [];
  const pageContext: string = typeof body.page_context === "string" ? body.page_context : "";

  await write({ type: "RUN_STARTED", threadId, runId });

  let lastUserContent = extractLastUserContent(messages);
  const historyMessages = buildHistoryMessages(messages);

  // 페이지 문맥이 포트폴리오 상세 페이지면 slug 를 힌트로 추가합니다.
  if (pageContext && pageContext.startsWith("/portfolio/")) {
    const parts = pageContext.split("/portfolio/");
    const slug = parts[parts.length - 1].split("/")[0].split("?")[0];
    if (slug) {
      lastUserContent = `[사용자가 현재 '${slug}' 프로젝트 페이지를 보고 있음]\n${lastUserContent}`;
    }
  }

  // 초기 thinking 상태 전송
  await write({
    type: "STATE_DELTA",
    delta: [{ op: "replace", path: "/thinking", value: "질문 의도를 파악하고 있습니다..." }],
  });

  const messageId = crypto.randomUUID();
  let responseText = "";

  try {
    const initialState: AgentState = {
      messages: [...historyMessages, { type: "human", content: lastUserContent }],
      thinking: "",
      intent: "",
      guardrail_count: 0,
      model_choice: "flash",
      rag_results: [],
      session_ended: false,
      needs_grounding: false,
    };

    const result = await withTimeout(runPortfolioGraph(ctx, initialState), GRAPH_TIMEOUT);

    // 마지막 AI 메시지 추출
    for (let i = result.messages.length - 1; i >= 0; i--) {
      if (result.messages[i].type === "ai") {
        responseText = result.messages[i].content;
        break;
      }
    }
    if (!responseText) {
      responseText = "죄송합니다. 응답을 생성하지 못했습니다. 잠시 후 다시 시도해주세요.";
    }

    // thinking 상태 초기화
    await write({ type: "STATE_DELTA", delta: [{ op: "replace", path: "/thinking", value: "" }] });
  } catch (e) {
    if (e instanceof GraphTimeout) {
      log.error(`[AgentRouter] Graph timeout after ${GRAPH_TIMEOUT.toFixed(0)}s`);
      responseText = "잠시 후 다시 시도해주세요. 현재 응답 생성에 시간이 걸리고 있습니다.";
    } else {
      log.error(`[AgentRouter] Agent execution failed: ${(e as Error)?.stack ?? e}`);
      // 프록시 오류는 상태 코드에 맞춘 안내를 줍니다 (PROXY-API.md 7장).
      responseText = userMessageFor(e);
    }
  }

  // 텍스트 메시지 스트리밍
  await write({ type: "TEXT_MESSAGE_START", messageId, role: "assistant" });

  // 단어 단위로 스트리밍
  const words = responseText.split(" ");
  for (let i = 0; i < words.length; i++) {
    const chunk = i === 0 ? words[i] : ` ${words[i]}`;
    await write({ type: "TEXT_MESSAGE_CONTENT", messageId, delta: chunk });
    await sleep(20);
  }

  await write({ type: "TEXT_MESSAGE_END", messageId });
  await write({ type: "RUN_FINISHED", threadId, runId });
}

/** FastAPI CORSMiddleware(allow_origins=*, allow_credentials=True) 와 같은 헤더 */
function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin");
  if (!origin) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    Vary: "Origin",
  };
}

function json(data: unknown, req: Request, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(req) },
  });
}

export default {
  async fetch(req: Request, env: Env, execCtx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === "OPTIONS") {
      return new Response("OK", {
        status: 200,
        headers: {
          ...corsHeaders(req),
          "Access-Control-Allow-Methods": "DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT",
          "Access-Control-Allow-Headers": req.headers.get("Access-Control-Request-Headers") ?? "*",
          "Access-Control-Max-Age": "600",
        },
      });
    }

    if (url.pathname === "/agent/health" && req.method === "GET") {
      return json({ status: "ok" }, req);
    }
    if (url.pathname === "/" && req.method === "GET") {
      return json({ message: "PortfolioLive Agent is running" }, req);
    }

    // GitHub 동기화 시작. 웹 Worker 가 서비스 바인딩으로만 부릅니다(workers_dev 꺼짐).
    if (url.pathname === "/agent/pipeline/sync" && req.method === "POST") {
      const id = crypto.randomUUID();
      const lock = await acquireSyncLock(env, id);
      if (!lock.acquired) {
        log.info("[Pipeline] Sync already in progress, rejecting duplicate request");
        return json({ detail: "Pipeline sync already in progress", id: lock.holder }, req, 409);
      }
      try {
        await env.SYNC_WORKFLOW.create({ id });
      } catch (e) {
        await releaseSyncLock(env, id).catch(() => undefined);
        log.error(`[Pipeline] 워크플로 시작 실패: ${(e as Error)?.message ?? e}`);
        return json({ detail: "동기화를 시작하지 못했습니다." }, req, 500);
      }
      return json({ id, status: "queued" }, req, 202);
    }

    // 동기화 상태. output 은 기존 SyncResult 와 같은 모양입니다(끝난 뒤에만 채워짐).
    const statusMatch = /^\/agent\/pipeline\/sync\/([A-Za-z0-9_-]{1,100})$/.exec(url.pathname);
    if (statusMatch && req.method === "GET") {
      try {
        const instance = await env.SYNC_WORKFLOW.get(statusMatch[1]);
        const st = await instance.status();
        return json({ id: statusMatch[1], status: st.status, output: st.output ?? null, error: st.error ?? null }, req);
      } catch {
        return json({ detail: "Not Found" }, req, 404);
      }
    }

    if (url.pathname === "/awp" && req.method === "POST") {
      let body: any;
      try {
        body = await req.json();
      } catch {
        return json({ detail: "요청 본문이 JSON 이 아닙니다." }, req, 400);
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) body = {};

      const ctx: Ctx = { env, settings: loadSettings(env) };
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
      const writer = writable.getWriter();
      const encoder = new TextEncoder();
      let closed = false;
      const write = async (event: object) => {
        if (closed) return;
        try {
          await writer.write(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // 클라이언트가 연결을 끊으면 이후 쓰기는 버립니다.
          closed = true;
        }
      };

      const task = runPortfolioAgent(ctx, body, write)
        .catch((e) => log.error(`[AgentRouter] stream failed: ${(e as Error)?.stack ?? e}`))
        .finally(() => writer.close().catch(() => undefined));
      execCtx.waitUntil(task);

      return new Response(readable, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          "X-Accel-Buffering": "no",
          ...corsHeaders(req),
        },
      });
    }

    return json({ detail: "Not Found" }, req, 404);
  },
} satisfies ExportedHandler<Env>;
