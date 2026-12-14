/**
 * OpenAI 형식 tools 스키마와 도구 함수 연결 (agent/src/llm/tools_schema.py 를 옮긴 것)
 * AI 프록시는 OpenAI 형식(messages + tools)을 그대로 상류에 전달합니다.
 * PORTFOLIO_TOOLS 는 파이썬 값을 JSON 으로 옮겨 글자까지 같습니다.
 */

import type { Ctx } from "../config";
import type { ToolFunction } from "./factory";
import { getCareerSummary, searchCareerHistory } from "../tools/career";
import { getProjectDetail, searchPortfolioProjects } from "../tools/portfolio";
import { ragSearchTool } from "../tools/rag";

export const PORTFOLIO_TOOLS: unknown[] = [
  {
    "type": "function",
    "function": {
      "name": "search_portfolio_projects",
      "description": "포트폴리오 프로젝트를 태그로 검색합니다. 개인/회사/AI/iOS 등 다양한 기준으로 필터링 가능. '최근/최신 프로젝트' 질문이면 sort='recent'로 호출하세요.",
      "parameters": {
        "type": "object",
        "properties": {
          "tags": {
            "type": "array",
            "items": {
              "type": "string"
            },
            "description": "필터할 태그 목록. 예: ['side-project'], ['ai-ml', 'python'], ['work-b2b']. 태그 종류: side-project, work-b2b, work-internal / web, ios, android, desktop, embedded, cloud, watch, tv / c, cpp, java, python, swift, typescript, javascript, csharp, rust / ai-ml, voice-stt-tts, stb-middleware, devtools, media, productivity. 특수 태그 'live': 현재 운영 중인 실서비스"
          },
          "limit": {
            "type": "integer",
            "description": "반환할 최대 프로젝트 수 (기본 10)"
          },
          "sort": {
            "type": "string",
            "enum": [
              "default",
              "recent"
            ],
            "description": "정렬 기준. 'recent'=최신 연도순(year 내림차순) — '최근/최신/요즘 프로젝트' 질문 시 반드시 사용. 'default'=큐레이션 순서(기본)."
          }
        }
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "get_project_detail",
      "description": "특정 포트폴리오 프로젝트의 상세 정보를 가져옵니다.",
      "parameters": {
        "type": "object",
        "properties": {
          "slug": {
            "type": "string",
            "description": "프로젝트 slug (예: dotclaude, mytammi)"
          }
        },
        "required": [
          "slug"
        ]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "search_career_history",
      "description": "경력과 업무 프로젝트를 키워드로 검색합니다. 회사명, 기술, 프로젝트명 등으로 검색 가능.",
      "parameters": {
        "type": "object",
        "properties": {
          "query": {
            "type": "string",
            "description": "검색 키워드 (예: 'AI', '알티캐스트', 'STB', '2022')"
          }
        },
        "required": [
          "query"
        ]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "get_career_summary",
      "description": "전체 경력 타임라인 간략 요약을 가져옵니다. 회사명, 기간, 역할만 포함된 개요.",
      "parameters": {
        "type": "object",
        "properties": {}
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "rag_search",
      "description": "포트폴리오 문서를 벡터 유사도로 검색합니다. 구체적인 기술 질문이나 프로젝트 세부사항 검색에 유용.",
      "parameters": {
        "type": "object",
        "properties": {
          "query": {
            "type": "string",
            "description": "검색 쿼리"
          },
          "top_k": {
            "type": "integer",
            "description": "반환할 결과 수 (기본 5)"
          }
        },
        "required": [
          "query"
        ]
      }
    }
  }
];

/**
 * 파이썬 fn(**args) 호출과 같게 인자를 검사합니다.
 * 모르는 인자나 빠진 필수 인자는 TypeError 로 던져 'tool 실행 중 오류 발생' 문구가 되게 합니다.
 */
function bindArgs(
  fnName: string,
  args: Record<string, unknown>,
  allowed: string[],
  required: string[],
): Record<string, unknown> {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) {
      throw new TypeError(`${fnName}() got an unexpected keyword argument '${key}'`);
    }
  }
  const missing = required.filter((k) => !(k in args));
  if (missing.length > 0) {
    throw new TypeError(
      `${fnName}() missing ${missing.length} required positional argument${missing.length > 1 ? "s" : ""}: ` +
        missing.map((m) => `'${m}'`).join(" and "),
    );
  }
  return args;
}

function toInt(value: unknown, fallback: number): number {
  if (value === undefined || value === null) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

/** 도구 이름 -> 실행 함수 */
export const TOOL_FUNCTIONS: Record<string, ToolFunction> = {
  search_portfolio_projects: async (ctx: Ctx, args) => {
    const a = bindArgs("search_portfolio_projects", args, ["tags", "limit", "sort"], []);
    const tags = Array.isArray(a.tags) ? (a.tags as unknown[]).map(String) : null;
    return searchPortfolioProjects(ctx, tags, toInt(a.limit, 10), a.sort === undefined ? "default" : String(a.sort));
  },
  get_project_detail: async (ctx: Ctx, args) => {
    const a = bindArgs("get_project_detail", args, ["slug"], ["slug"]);
    return getProjectDetail(ctx, String(a.slug));
  },
  search_career_history: async (ctx: Ctx, args) => {
    const a = bindArgs("search_career_history", args, ["query"], ["query"]);
    return searchCareerHistory(ctx, String(a.query));
  },
  get_career_summary: async (ctx: Ctx, args) => {
    bindArgs("get_career_summary", args, [], []);
    return getCareerSummary(ctx);
  },
  rag_search: async (ctx: Ctx, args) => {
    const a = bindArgs("rag_search_tool", args, ["query", "top_k"], ["query"]);
    return ragSearchTool(ctx, String(a.query), toInt(a.top_k, 5));
  },
};
