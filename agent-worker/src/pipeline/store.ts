/**
 * 동기화 결과 저장 (agent/src/pipeline/store.py 를 D1 과 Vectorize 로 옮긴 것)
 *
 * D1 은 SQLite 라 PostgreSQL 과 아래가 다릅니다.
 *  - 배열 칸(technologies, app_platforms)은 JSON 문자열(TEXT)로 저장합니다.
 *  - 시각 칸은 웹의 Prisma D1 어댑터와 같은 문자열 형식(2026-12-14T08:45:42.477+00:00)으로 저장합니다.
 *  - 불리언 칸(repo_public)은 1/0 으로 저장합니다.
 *
 * 색인은 본문 표 하나(rag_chunks)와 벡터 색인 두 개(VEC_GEMINI 주 모델, VEC_OPENAI 예비 모델)로
 * 나뉩니다. 벡터 id 는 String(rag_chunks.id) 이고 두 색인이 같은 id 를 씁니다.
 */

/** Prisma D1 어댑터가 DATETIME 칸에 쓰는 형식과 같은 현재 시각 문자열 */
function d1Now(): string {
  return new Date().toISOString().replace('Z', '+00:00');
}

import type { Env } from "../config";
import { log, sleep } from "../util";
import type { Chunk } from "./markdown";

export interface ProjectRecord {
  slug: string;
  title: string;
  description: string;
  category: string;
  technologies: string[];
  year: string;
  github_url: string;
  readme_raw: string;
  readme_raw_en: string | null;
  description_en: string | null;
  title_en: string | null;
  app_store_url: string;
  app_platforms: string[];
  app_icon_url: string;
  app_released_at: string;
  role: string;
  highlight: string;
  period: string;
  role_en: string;
  highlight_en: string;
}

/**
 * portfolio_projects 에 slug 기준으로 넣거나 고칩니다. project id 를 돌려줍니다.
 * 기존 store.py 의 upsert 규칙을 그대로 따릅니다.
 *  - description_en, title_en: 새 값이 비면 기존 값 유지
 *  - app_store_url: 관리 화면 값이 있으면 그 값 유지, 비어 있을 때만 README 값으로 채움
 *  - app_platforms: 스토어 조회 결과가 비면 기존 값 유지
 *  - app_icon_url: 스토어 조회 결과가 비면 기존 값 유지
 *  - app_released_at: 첫 출시일은 바뀌지 않으므로 기존 값이 있으면 그대로 둠
 *  - role, highlight, period, role_en, highlight_en: 관리 화면 값이 우선, 비어 있을 때만 README 값으로 채움
 *  - tags, live_url, featured 는 동기화가 건드리지 않습니다(관리 화면이 기준 원본).
 */
export async function upsertPortfolioProject(env: Env, p: ProjectRecord): Promise<number> {
  const now = d1Now();
  const row = await env.DB.prepare(
    `INSERT INTO portfolio_projects (
        slug, title, description, category, technologies,
        year, github_url, readme_raw, readme_raw_en,
        description_en, title_en, app_store_url, app_platforms,
        app_icon_url, app_released_at,
        role, highlight, period, role_en, highlight_en,
        last_synced_at, updated_at
      ) VALUES (
        ?1, ?2, ?3, ?4, ?5,
        ?6, ?7, ?8, ?9, ?10, ?11, NULLIF(?12, ''), ?13,
        NULLIF(?15, ''), NULLIF(?16, ''),
        NULLIF(?17, ''), NULLIF(?18, ''), NULLIF(?19, ''), NULLIF(?20, ''), NULLIF(?21, ''),
        ?14, ?14
      )
      ON CONFLICT (slug) DO UPDATE SET
        title          = excluded.title,
        description    = excluded.description,
        category       = excluded.category,
        technologies   = excluded.technologies,
        year           = excluded.year,
        github_url     = excluded.github_url,
        readme_raw     = excluded.readme_raw,
        readme_raw_en  = excluded.readme_raw_en,
        description_en = COALESCE(NULLIF(excluded.description_en, ''), portfolio_projects.description_en),
        title_en       = COALESCE(NULLIF(excluded.title_en, ''), portfolio_projects.title_en),
        app_store_url  = COALESCE(
          NULLIF(portfolio_projects.app_store_url, ''),
          NULLIF(excluded.app_store_url, '')
        ),
        app_platforms  = CASE
          WHEN json_array_length(excluded.app_platforms) > 0 THEN excluded.app_platforms
          ELSE portfolio_projects.app_platforms
        END,
        app_icon_url    = COALESCE(NULLIF(excluded.app_icon_url, ''), portfolio_projects.app_icon_url),
        app_released_at = COALESCE(NULLIF(portfolio_projects.app_released_at, ''), NULLIF(excluded.app_released_at, '')),
        role         = COALESCE(NULLIF(portfolio_projects.role, ''), NULLIF(excluded.role, '')),
        highlight    = COALESCE(NULLIF(portfolio_projects.highlight, ''), NULLIF(excluded.highlight, '')),
        period       = COALESCE(NULLIF(portfolio_projects.period, ''), NULLIF(excluded.period, '')),
        role_en      = COALESCE(NULLIF(portfolio_projects.role_en, ''), NULLIF(excluded.role_en, '')),
        highlight_en = COALESCE(NULLIF(portfolio_projects.highlight_en, ''), NULLIF(excluded.highlight_en, '')),
        last_synced_at = excluded.last_synced_at,
        updated_at     = excluded.updated_at
      RETURNING id`,
  )
    .bind(
      p.slug,
      p.title,
      p.description,
      p.category,
      JSON.stringify(p.technologies ?? []),
      p.year,
      p.github_url,
      p.readme_raw,
      p.readme_raw_en,
      p.description_en,
      p.title_en,
      p.app_store_url || "",
      JSON.stringify(p.app_platforms ?? []),
      now,
      p.app_icon_url || "",
      p.app_released_at || "",
      p.role || "",
      p.highlight || "",
      p.period || "",
      p.role_en || "",
      p.highlight_en || "",
    )
    .first<{ id: number }>();
  if (!row) throw new Error(`프로젝트 저장 결과가 없습니다: ${p.slug}`);
  return Number(row.id);
}

/** 저장소 공개 여부를 적습니다. 확인에 실패해 null 이면 기존 값을 그대로 둡니다. */
export async function setRepoPublic(env: Env, projectId: number, isPublic: boolean | null): Promise<void> {
  if (isPublic === null) return;
  await env.DB.prepare("UPDATE portfolio_projects SET repo_public = ?2 WHERE id = ?1")
    .bind(projectId, isPublic ? 1 : 0)
    .run();
}

/** Vectorize 변경 호출을 짧게 다시 시도합니다. */
async function withRetry<T>(label: string, fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      log.warn(`[Store] ${label} 재시도 ${attempt + 1}/3: ${(e as Error)?.message ?? e}`);
      if (attempt < 2) await sleep(1000 * (attempt + 1));
    }
  }
  throw new Error(`${label} 실패: ${(last as Error)?.message ?? last}`);
}

/**
 * 한 프로젝트의 색인을 통째로 교체합니다. 벡터는 호출 전에 두 모델 모두 만들어 둬야 합니다.
 * (임베딩이 실패하면 이 함수까지 오지 않으므로 기존 청크와 벡터는 그대로 남습니다.)
 *
 * 순서
 *  1) 기존 청크 id 를 읽습니다.
 *  2) D1 batch 한 번(트랜잭션)으로 기존 행을 지우고 새 행을 넣어 새 id 를 받습니다.
 *  3) 새 id 로 두 색인에 벡터를 넣습니다(upsert).
 *  4) 두 색인에서 기존 id 를 지웁니다.
 * 3) 을 4) 보다 먼저 해 검색 공백을 줄입니다. 검색은 표에 없는 id 를 건너뛰므로
 * 2)~4) 사이에 남는 이전 벡터는 결과에 나오지 않습니다.
 */
export async function replaceChunks(
  env: Env,
  sourceType: string,
  sourceId: number,
  chunks: Chunk[],
  primary: number[][],
  fallback: number[][],
): Promise<number> {
  if (chunks.length !== primary.length || chunks.length !== fallback.length) {
    throw new Error(
      `청크 ${chunks.length}개와 벡터 수(주 ${primary.length}, 예비 ${fallback.length})가 다릅니다`,
    );
  }

  const { results: oldRows } = await env.DB.prepare(
    "SELECT id FROM rag_chunks WHERE source_type = ?1 AND source_id = ?2",
  )
    .bind(sourceType, sourceId)
    .all<{ id: number }>();
  const oldIds = (oldRows || []).map((r) => String(r.id));

  const now = d1Now();
  const insert = env.DB.prepare(
    `INSERT INTO rag_chunks (
        source_type, source_id, section, content, metadata, chunk_index, total_chunks, created_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
      RETURNING id`,
  );
  const statements = [
    env.DB.prepare("DELETE FROM rag_chunks WHERE source_type = ?1 AND source_id = ?2").bind(sourceType, sourceId),
    ...chunks.map((c) =>
      insert.bind(
        c.source_type,
        c.source_id,
        c.section ?? "",
        c.content,
        JSON.stringify(c.metadata ?? {}),
        c.chunk_index ?? 0,
        c.total_chunks ?? 1,
        now,
      ),
    ),
  ];
  const batchResults = await env.DB.batch<{ id: number }>(statements);
  const newIds = batchResults.slice(1).map((r, i) => {
    const id = r.results?.[0]?.id;
    if (id === undefined || id === null) throw new Error(`새 청크 id 를 받지 못했습니다(${i}번째)`);
    return String(id);
  });

  const toVectors = (values: number[][]): VectorizeVector[] =>
    newIds.map((id, i) => ({ id, values: values[i], metadata: { source_id: sourceId } }));

  await withRetry("주 색인 upsert", () => env.VEC_GEMINI.upsert(toVectors(primary)));
  await withRetry("예비 색인 upsert", () => env.VEC_OPENAI.upsert(toVectors(fallback)));

  if (oldIds.length > 0) {
    await withRetry("주 색인 이전 벡터 삭제", () => env.VEC_GEMINI.deleteByIds(oldIds));
    await withRetry("예비 색인 이전 벡터 삭제", () => env.VEC_OPENAI.deleteByIds(oldIds));
  }

  return chunks.length;
}
