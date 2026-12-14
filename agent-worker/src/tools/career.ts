/** 경력과 업무 프로젝트 DB 조회 도구 (agent/src/graph/tools/career_tools.py 를 옮긴 것) */

import type { Ctx } from "../config";
import { log } from "../util";

/**
 * 날짜 값을 YYYY.MM 형식으로 바꿉니다.
 * D1 에는 Prisma 가 기록한 epoch 밀리초 정수로 들어 있습니다. UTC 기준으로 읽습니다.
 * 값이 없으면 '현재' 를 돌려줍니다(파이썬과 같습니다).
 */
export function formatDate(value: unknown): string {
  if (value === null || value === undefined || value === "") return "현재";
  try {
    let d: Date | null = null;
    if (typeof value === "number") d = new Date(value);
    else if (typeof value === "string" && /^\d+$/.test(value)) d = new Date(Number(value));
    if (d && !Number.isNaN(d.getTime())) {
      return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    }
    // ISO 문자열이면 파이썬과 같이 '-' 로 나눠 연과 월을 뽑습니다.
    const parts = String(value).split("-");
    if (parts.length >= 2) {
      const year = parts[0].trim();
      const month = parts[1].trim().slice(0, 2);
      return `${year}.${month.padStart(2, "0")}`;
    }
  } catch {
    // 아래에서 원래 값을 그대로 돌려줍니다.
  }
  return String(value);
}

function formatCareerEntry(career: Record<string, any>, projects: Record<string, any>[]): string {
  const company = career.company ?? "";
  const companyType = career.company_type ?? "";
  const department = career.department ?? "";
  const position = career.position ?? "";
  const location = career.location ?? "";
  const startedAt = formatDate(career.started_at);
  const endedAt = formatDate(career.ended_at);
  const isCurrent = Boolean(career.is_current);
  const techTransition = career.tech_transition;
  const summary = career.summary;

  const period = `${startedAt} ~ ${isCurrent ? "현재" : endedAt}`;

  const lines = [
    `### ${company} (${companyType})`,
    `- **기간**: ${period}`,
    `- **직무**: ${department} / ${position}`,
    `- **위치**: ${location}`,
  ];

  if (techTransition) lines.push(`- **기술 전환**: ${techTransition}`);
  if (summary) lines.push(`- **요약**: ${summary}`);

  if (projects.length > 0) {
    lines.push("- **주요 프로젝트**:");
    // 파이썬 sorted(reverse=True) 와 같이 연도 내림차순, 같은 연도는 원래 순서 유지
    const sorted = [...projects].sort((a, b) => {
      const ya = String(a.year ?? "");
      const yb = String(b.year ?? "");
      return ya < yb ? 1 : ya > yb ? -1 : 0;
    });
    for (const proj of sorted) {
      lines.push(`  - [${proj.year ?? ""}] **${proj.title ?? ""}**: ${proj.description ?? ""}`);
    }
  }
  return lines.join("\n");
}

/** 회사명이나 키워드로 경력과 업무 프로젝트를 검색합니다. */
export async function searchCareerHistory(ctx: Ctx, query: string): Promise<string> {
  try {
    const db = ctx.env.DB;
    const like = `%${query}%`;
    // SQLite LIKE 는 ASCII 에 대해 대소문자를 가리지 않으므로 ILIKE 와 같게 동작합니다.
    const { results: careers } = await db
      .prepare(
        `SELECT DISTINCT c.id, c.company, c.company_type, c.department,
                c.position, c.location, c.started_at, c.ended_at,
                c.is_current, c.tech_transition, c.summary, c.sort_order
           FROM careers c
           LEFT JOIN work_projects wp ON wp.career_id = c.id
          WHERE c.company LIKE ?1
             OR c.department LIKE ?1
             OR c.position LIKE ?1
             OR c.summary LIKE ?1
             OR c.tech_transition LIKE ?1
             OR wp.title LIKE ?1
             OR wp.description LIKE ?1
             OR CAST(wp.year AS TEXT) LIKE ?1
          ORDER BY c.sort_order ASC, c.started_at DESC`,
      )
      .bind(like)
      .all<Record<string, any>>();

    if (!careers || careers.length === 0) {
      return `해당 키워드로 경력 정보를 찾지 못했습니다. (키워드: ${query})`;
    }

    const careerIds = careers.map((c) => c.id);
    const { results: projects } = await db
      .prepare(
        `SELECT career_id, year, title, description
           FROM work_projects
          WHERE career_id IN (${careerIds.map(() => "?").join(",")})
          ORDER BY year DESC, id ASC`,
      )
      .bind(...careerIds)
      .all<Record<string, any>>();

    const projectsByCareer = new Map<number, Record<string, any>[]>();
    for (const proj of projects || []) {
      const cid = proj.career_id;
      if (!projectsByCareer.has(cid)) projectsByCareer.set(cid, []);
      projectsByCareer.get(cid)!.push(proj);
    }

    const sections = careers.map((career) => formatCareerEntry(career, projectsByCareer.get(career.id) ?? []));
    log.info(`[CareerTools] search_career_history '${query}': ${careers.length} results`);
    return sections.join("\n\n");
  } catch (e) {
    log.error(`[CareerTools] search_career_history failed: ${(e as Error)?.message ?? e}`);
    return `경력 검색 중 오류가 발생했습니다. (키워드: ${query})`;
  }
}

/** 전체 경력 연표 요약. 회사명, 기간, 역할, 한 줄 요약만 돌려줍니다(업무 프로젝트 제외). */
export async function getCareerSummary(ctx: Ctx): Promise<string> {
  try {
    const { results: rows } = await ctx.env.DB.prepare(
      `SELECT company, company_type, department, position,
              started_at, ended_at, is_current, summary
         FROM careers
        ORDER BY sort_order ASC, started_at DESC`,
    ).all<Record<string, any>>();

    if (!rows || rows.length === 0) return "경력 정보를 찾을 수 없습니다.";

    const lines = rows.map((row) => {
      const startedAt = formatDate(row.started_at);
      const endedAt = formatDate(row.ended_at);
      const period = `${startedAt}~${row.is_current ? "현재" : endedAt}`;
      let line = `### ${row.company} (${period}) — ${row.position}`;
      if (row.summary) line += `\n요약: ${row.summary}`;
      return line;
    });

    log.info(`[CareerTools] get_career_summary: ${rows.length} entries`);
    return lines.join("\n\n");
  } catch (e) {
    log.error(`[CareerTools] get_career_summary failed: ${(e as Error)?.message ?? e}`);
    return "경력 요약 조회 중 오류가 발생했습니다.";
  }
}
