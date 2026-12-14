/** 포트폴리오 프로젝트 DB 조회 도구 (agent/src/graph/tools/portfolio_tools.py 를 옮긴 것) */

import type { Ctx } from "../config";
import { log, pyHead } from "../util";

/** D1 의 JSON 배열 문자열('["ios","swift"]')을 문자열 배열로 바꿉니다. */
function jsonList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== "string" || value === "") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/** year 문자열에서 앞쪽 4자리 연도. 없으면 null 입니다. */
function startYear(year: unknown): number | null {
  const m = /^(\d{4})/.exec(String(year ?? ""));
  return m ? Number(m[1]) : null;
}

/** year 문자열에서 끝쪽 4자리 연도. 없으면 null 입니다. */
function endYear(year: unknown): number | null {
  const m = /(\d{4})\D*$/.exec(String(year ?? ""));
  return m ? Number(m[1]) : null;
}

/** 내림차순, null 은 맨 뒤(Postgres DESC NULLS LAST 와 같습니다). */
function descNullsLast(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

function bySortOrderSlug(a: Record<string, any>, b: Record<string, any>): number {
  const d = Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0);
  if (d !== 0) return d;
  const sa = String(a.slug ?? "");
  const sb = String(b.slug ?? "");
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/**
 * 포트폴리오 프로젝트를 태그로 거릅니다. tags 가 없으면 전체 목록(간략)을 돌려줍니다.
 * sort 가 'recent' 면 시작 연도 내림차순, 같으면 끝 연도 내림차순, 그다음 큐레이션 순서입니다.
 * ("2023-2026" 은 시작 2023, "2026" 은 2026) 이렇게 해야 2026년 신규 프로젝트가
 * 장기(2023-2026) 프로젝트보다 위에 옵니다.
 */
export async function searchPortfolioProjects(
  ctx: Ctx,
  tags: string[] | null = null,
  limit = 10,
  sort = "default",
): Promise<string> {
  try {
    const db = ctx.env.DB;
    const hasTags = Array.isArray(tags) && tags.length > 0;

    // Postgres 의 tags @> $1 (모든 태그 포함)과 같게, 요청한 태그가 전부 들어 있는 행만 고릅니다.
    const uniqueTags = hasTags ? Array.from(new Set(tags!.map(String))) : [];
    const where = hasTags
      ? `WHERE (SELECT COUNT(DISTINCT j.value) FROM json_each(p.tags) j
                 WHERE j.value IN (${uniqueTags.map(() => "?").join(",")})) = ${uniqueTags.length}`
      : "";

    let rows: Record<string, any>[];
    if (sort === "recent") {
      // SQLite 에는 정규식 함수가 없어 전체를 읽은 뒤 여기서 정렬하고 자릅니다.
      const { results } = await db
        .prepare(`SELECT p.slug, p.title, p.description, p.technologies, p.tags, p.year, p.sort_order
                    FROM portfolio_projects p ${where}`)
        .bind(...uniqueTags)
        .all<Record<string, any>>();
      rows = [...(results || [])].sort(
        (a, b) =>
          descNullsLast(startYear(a.year), startYear(b.year)) ||
          descNullsLast(endYear(a.year), endYear(b.year)) ||
          bySortOrderSlug(a, b),
      );
      rows = limit >= 0 ? rows.slice(0, limit) : rows;
    } else {
      const { results } = await db
        .prepare(`SELECT p.slug, p.title, p.description, p.technologies, p.tags, p.year
                    FROM portfolio_projects p ${where}
                   ORDER BY p.sort_order, p.slug
                   LIMIT ?`)
        .bind(...uniqueTags, limit)
        .all<Record<string, any>>();
      rows = results || [];
    }

    if (rows.length === 0) {
      const tagInfo = hasTags ? ` (태그: ${tags!.join(", ")})` : "";
      return `프로젝트를 찾지 못했습니다${tagInfo}.`;
    }

    const lines = rows.map((row) => {
      const desc = pyHead(String(row.description ?? ""), 100);
      const year = row.year || "";
      const techs = jsonList(row.technologies);
      const rowTags = jsonList(row.tags);
      const techsStr = techs.slice(0, 5).join(", ");
      const tagsStr = rowTags.join(", ");
      const yearStr = year ? ` | 연도: ${year}` : "";
      return (
        `- **${row.title}** (slug: \`${row.slug}\`)\n` +
        `  설명: ${desc}\n` +
        `  기술: [${techsStr}] | 태그: [${tagsStr}]${yearStr}`
      );
    });

    const tagHeader = hasTags ? ` (태그 필터: ${tags!.join(", ")})` : "";
    log.info(`[PortfolioTools] search_portfolio_projects${tagHeader}: ${rows.length} results`);
    return `## 포트폴리오 프로젝트${tagHeader}\n\n` + lines.join("\n\n");
  } catch (e) {
    log.error(`[PortfolioTools] search_portfolio_projects failed: ${(e as Error)?.message ?? e}`);
    return "포트폴리오 프로젝트 검색 중 오류가 발생했습니다.";
  }
}

/** 특정 프로젝트의 상세 정보. 설명, 기술, 태그, README 앞부분(500자)을 돌려줍니다. */
export async function getProjectDetail(ctx: Ctx, slug: string): Promise<string> {
  try {
    const row = await ctx.env.DB.prepare(
      `SELECT slug, title, description, technologies, tags,
              readme_raw, github_url, live_url, sort_order
         FROM portfolio_projects
        WHERE slug = ?`,
    )
      .bind(slug)
      .first<Record<string, any>>();

    if (!row) return `프로젝트를 찾지 못했습니다. (slug: ${slug})`;

    const desc = row.description || "";
    const techs = jsonList(row.technologies);
    const tags = jsonList(row.tags);
    const readmeRaw: string = row.readme_raw || "";
    const githubUrl = row.github_url || "";
    const liveUrl = row.live_url || "";

    const techsStr = techs.length ? techs.join(", ") : "(없음)";
    const tagsStr = tags.length ? tags.join(", ") : "(없음)";

    const lines = [
      `## ${row.title} (slug: \`${slug}\`)`,
      `**설명**: ${desc}`,
      `**기술 스택**: ${techsStr}`,
      `**태그**: ${tagsStr}`,
    ];
    if (githubUrl) lines.push(`**GitHub**: ${githubUrl}`);
    if (liveUrl) lines.push(`**데모**: ${liveUrl}`);

    if (readmeRaw) {
      lines.push(`\n**README 요약**:\n${pyHead(readmeRaw, 500)}`);
      if (Array.from(readmeRaw).length > 500) lines.push("_(이하 생략)_");
    }

    log.info(`[PortfolioTools] get_project_detail '${slug}': found`);
    return lines.join("\n");
  } catch (e) {
    log.error(`[PortfolioTools] get_project_detail failed: ${(e as Error)?.message ?? e}`);
    return `프로젝트 상세 조회 중 오류가 발생했습니다. (slug: ${slug})`;
  }
}
