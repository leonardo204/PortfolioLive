/**
 * GitHub 저장소 동기화 워크플로 (agent/src/routers/pipeline.py 의 sync_pipeline 을 옮긴 것)
 *
 * 동기화는 약 2분 걸립니다. 요청 한 번의 waitUntil 로는 끝까지 보장되지 않아
 * Cloudflare Workflows 로 돌립니다. 단계(step)마다 결과가 저장되므로 Worker 가 중간에
 * 교체돼도 끝난 단계는 다시 하지 않고, 인스턴스 상태와 결과를 id 로 조회할 수 있습니다.
 *
 * 단계 구성
 *  1) index        : projects/ 폴더 목록과 메인 README 메타데이터 읽기
 *  2) project:<폴더> : 프로젝트마다 README 읽기, DB 저장, 청크 분할, 임베딩 두 벌, 색인 교체
 *  3) revalidate   : 웹 Worker 에 완료를 알려 포트폴리오 캐시를 비우게 함
 *  4) unlock       : 동시 실행 잠금 해제(성공, 실패 모두)
 *
 * 동시 실행은 막습니다. 진행 중에 다시 요청하면 409 로 거부합니다(기존 파이썬 잠금과 같음).
 * 잠금은 D1 cache_store 표의 한 행(key = pipeline:sync:lock)에 둡니다.
 */

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { type Ctx, type Env, loadSettings } from "../config";
import { embedTexts } from "../rag/embedder";
import { log } from "../util";
import { REPO_OWNER, fetchPortfolioIndex, fetchProject, isPublicRepo, type MetaMap } from "./github";
import { extractMetadata, splitIntoChunks } from "./markdown";
import { replaceChunks, setRepoPublic, upsertPortfolioProject } from "./store";

const SOURCE_TYPE = "portfolio_project";

// ─── 동시 실행 잠금 ─────────────────────────────────────────────

const LOCK_KEY = "pipeline:sync:lock";
// 워크플로가 잠금을 풀지 못하고 사라진 경우를 대비한 만료 시간입니다.
// 평소 동기화는 2분 안팎이라 넉넉히 30분으로 둡니다.
const LOCK_TTL_MS = 30 * 60 * 1000;

// 이 상태면 인스턴스가 끝난 것으로 보고 잠금을 넘겨받습니다.
const FINISHED_STATUSES = new Set(["complete", "errored", "terminated"]);

export type LockResult = { acquired: true } | { acquired: false; holder: string };

/**
 * 잠금을 잡습니다. 비어 있거나 만료됐으면 바로 잡고, 남아 있으면 그 인스턴스 상태를
 * 확인해 이미 끝났을 때만 넘겨받습니다.
 */
export async function acquireSyncLock(env: Env, instanceId: string): Promise<LockResult> {
  const now = Date.now();
  const value = JSON.stringify({ instance_id: instanceId, started_at: now });

  const res = await env.DB.prepare(
    `INSERT INTO cache_store (key, value, expires_at) VALUES (?1, ?2, ?3)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at
     WHERE cache_store.expires_at IS NULL OR cache_store.expires_at < ?4`,
  )
    .bind(LOCK_KEY, value, now + LOCK_TTL_MS, now)
    .run();
  if ((res.meta?.changes ?? 0) > 0) return { acquired: true };

  const row = await env.DB.prepare("SELECT value FROM cache_store WHERE key = ?1")
    .bind(LOCK_KEY)
    .first<{ value: string }>();
  let holder = "";
  try {
    holder = String(JSON.parse(row?.value ?? "{}").instance_id ?? "");
  } catch {
    holder = "";
  }

  let finished = !holder;
  if (holder) {
    try {
      const st = await (await env.SYNC_WORKFLOW.get(holder)).status();
      finished = FINISHED_STATUSES.has(st.status);
    } catch {
      // 인스턴스를 찾지 못하면 끝난 것으로 봅니다.
      finished = true;
    }
  }
  if (!finished) return { acquired: false, holder };

  // 앞선 인스턴스가 끝났는데 잠금만 남은 경우입니다. 그 값일 때만 바꿔 경합을 막습니다.
  const take = await env.DB.prepare(
    "UPDATE cache_store SET value = ?2, expires_at = ?3 WHERE key = ?1 AND value = ?4",
  )
    .bind(LOCK_KEY, value, now + LOCK_TTL_MS, row?.value ?? "")
    .run();
  if ((take.meta?.changes ?? 0) > 0) {
    log.warn(`[Pipeline] 끝난 인스턴스(${holder})의 잠금을 넘겨받았습니다.`);
    return { acquired: true };
  }
  return { acquired: false, holder };
}

/** 이 인스턴스가 잡은 잠금만 풉니다. */
export async function releaseSyncLock(env: Env, instanceId: string): Promise<void> {
  await env.DB.prepare(
    "DELETE FROM cache_store WHERE key = ?1 AND json_extract(value, '$.instance_id') = ?2",
  )
    .bind(LOCK_KEY, instanceId)
    .run();
}

// ─── 결과 형태 (기존 SyncResult 와 같은 키) ──────────────────────

export interface ProjectDetail {
  repo: string;
  id?: number;
  chunks?: number;
  embeddings?: number;
  error?: string;
  warning?: string;
  [key: string]: string | number | undefined;
}

export interface SyncResult {
  success: number;
  failed: number;
  total_chunks: number;
  total_embeddings: number;
  details: ProjectDetail[];
  error?: string;
  revalidated?: boolean;
}

// ─── 프로젝트 하나 처리 ─────────────────────────────────────────

/**
 * 프로젝트 하나를 처리합니다. 실패해도 예외를 내지 않고 error 를 담아 돌려줍니다.
 *
 * 임베딩은 두 모델 모두 먼저 만든 뒤에 색인을 교체합니다. 어느 하나라도 실패하면
 * 이 프로젝트의 기존 청크와 두 색인의 벡터는 그대로 둡니다.
 *  - 주 모델 실패: 기존과 같이 이 프로젝트를 실패로 셉니다.
 *  - 예비 모델 실패: 기존과 같이 동기화는 성공으로 두되(warning 기록), 본문 표가 하나라
 *    주 색인만 바꾸면 두 색인의 id 가 어긋나므로 색인 교체를 건너뜁니다.
 */
async function processProject(
  ctx: Ctx,
  token: string,
  dirName: string,
  metaMap: MetaMap,
  enMetaMap: MetaMap,
): Promise<ProjectDetail> {
  const repo = dirName;
  try {
    const data = await fetchProject(token, dirName, metaMap, enMetaMap);
    const readme = data.readme;

    // 메타데이터 추출. 기존 코드는 description 대체값을 비어 있는 키에서 읽어
    // 늘 README 첫 단락을 썼습니다. 그 동작을 그대로 둡니다.
    const meta = extractMetadata(readme, {
      repo,
      description: "",
      category: data.category,
      technologies: data.technologies,
      year: data.year,
    });

    // 기존 코드와 같이 저장소 주소는 개별 저장소 주소로 둡니다.
    const githubUrl = `https://github.com/${REPO_OWNER}/${repo}`;

    const projectId = await upsertPortfolioProject(ctx.env, {
      slug: data.slug || repo.toLowerCase(),
      title: meta.title || repo,
      description: meta.description,
      category: meta.category,
      technologies: meta.technologies,
      year: meta.year,
      github_url: githubUrl,
      readme_raw: readme,
      readme_raw_en: data.readme_en || null,
      description_en: data.description_en || null,
      title_en: data.title_en || null,
      // README 에 스토어 주소가 있으면 함께 넘깁니다(관리 화면 값이 있으면 그 값이 우선).
      app_store_url: data.app_store_url || "",
      app_platforms: data.app_platforms || [],
      app_icon_url: data.app_icon_url || "",
      app_released_at: data.app_released_at || "",
      // 역할, 성과, 기간은 관리 화면 값이 있으면 그 값이 우선입니다.
      role: data.role || "",
      highlight: data.highlight || "",
      period: data.period || "",
      role_en: data.role_en || "",
      highlight_en: data.highlight_en || "",
    });
    await setRepoPublic(ctx.env, projectId, await isPublicRepo(githubUrl));

    const chunks = splitIntoChunks(readme || `# ${repo}\n\n${meta.description}`, SOURCE_TYPE, projectId, {
      title: meta.title,
      slug: data.slug,
      github_url: githubUrl,
      technologies: meta.technologies,
      category: meta.category,
      year: meta.year,
    });

    if (chunks.length === 0) {
      log.info(`[Pipeline] No chunks for ${repo}, skipping embedding`);
      return { repo, id: projectId, chunks: 0, embeddings: 0 };
    }

    // 벡터를 먼저 만듭니다. 여기서 실패하면 기존 색인은 그대로 남습니다.
    const texts = chunks.map((c) => c.content);
    const primary = await embedTexts(ctx, texts, ctx.settings.aiEmbeddingModel);
    let fallback: number[][];
    try {
      fallback = await embedTexts(ctx, texts, ctx.settings.aiEmbeddingFallbackModel);
    } catch (e) {
      const msg = (e as Error)?.message ?? String(e);
      log.warn(`[Pipeline] 예비 모델 임베딩 실패, 색인 교체를 건너뜁니다 (${repo}): ${msg}`);
      return { repo, id: projectId, chunks: chunks.length, embeddings: 0, warning: `예비 임베딩 실패, 기존 색인 유지: ${msg}` };
    }

    const saved = await replaceChunks(ctx.env, SOURCE_TYPE, projectId, chunks, primary, fallback);
    log.info(`[Pipeline] ${repo}: ${chunks.length} chunks, ${saved} embeddings saved`);
    return { repo, id: projectId, chunks: chunks.length, embeddings: saved };
  } catch (e) {
    const msg = (e as Error)?.message ?? String(e);
    log.error(`[Pipeline] Failed for ${repo}: ${msg}`);
    return { repo, error: msg };
  }
}

// ─── 워크플로 ──────────────────────────────────────────────────

export class SyncWorkflow extends WorkflowEntrypoint<Env, Record<string, never>> {
  async run(event: Readonly<WorkflowEvent<Record<string, never>>>, step: WorkflowStep): Promise<SyncResult> {
    const env = this.env;
    const instanceId = event.instanceId;
    const result: SyncResult = { success: 0, failed: 0, total_chunks: 0, total_embeddings: 0, details: [] };

    try {
      let index: { dirs: string[]; metaMap: MetaMap; enMetaMap: MetaMap };
      try {
        index = await step.do(
          "index",
          { retries: { limit: 2, delay: "5 seconds", backoff: "linear" }, timeout: "2 minutes" },
          async () => {
            log.info("[Pipeline] Fetching projects from GitHub...");
            return fetchPortfolioIndex(env.GITHUB_TOKEN ?? "");
          },
        );
      } catch (e) {
        result.error = `GitHub fetch failed: ${(e as Error)?.message ?? e}`;
        log.error(`[Pipeline] ${result.error}`);
        return result;
      }
      log.info(`[Pipeline] Fetched ${index.dirs.length} projects`);

      for (const dir of index.dirs) {
        let detail: ProjectDetail;
        try {
          // processProject 는 실패를 결과로 돌려주므로 단계 재시도는 플랫폼 오류용으로 한 번만 둡니다.
          detail = await step.do(
            `project:${dir}`,
            { retries: { limit: 1, delay: "10 seconds", backoff: "constant" }, timeout: "5 minutes" },
            async () => {
              const ctx: Ctx = { env, settings: loadSettings(env) };
              return processProject(ctx, env.GITHUB_TOKEN ?? "", dir, index.metaMap, index.enMetaMap);
            },
          );
        } catch (e) {
          detail = { repo: dir, error: (e as Error)?.message ?? String(e) };
        }

        result.details.push(detail);
        if (detail.error) {
          result.failed += 1;
        } else {
          result.success += 1;
          result.total_chunks += detail.chunks ?? 0;
          result.total_embeddings += detail.embeddings ?? 0;
        }
      }

      // 웹 Worker 에 완료를 알려 포트폴리오 캐시를 비웁니다(실패해도 동기화 결과는 유지).
      try {
        result.revalidated = await step.do(
          "revalidate",
          { retries: { limit: 3, delay: "5 seconds", backoff: "exponential" }, timeout: "30 seconds" },
          async () => {
            const secret = env.SYNC_CALLBACK_SECRET ?? "";
            if (!secret) throw new Error("SYNC_CALLBACK_SECRET 이 설정되지 않았습니다.");
            const resp = await env.WEB.fetch("https://portfoliolive-web/api/v1/github/sync/complete", {
              method: "POST",
              headers: { "Content-Type": "application/json", "X-Sync-Secret": secret },
              body: JSON.stringify({ id: instanceId, success: result.success, failed: result.failed }),
            });
            const text = await resp.text();
            if (!resp.ok) throw new Error(`웹 캐시 비우기 실패: ${resp.status} ${text.slice(0, 200)}`);
            return true;
          },
        );
      } catch (e) {
        result.revalidated = false;
        log.error(`[Pipeline] 캐시 비우기 요청 실패: ${(e as Error)?.message ?? e}`);
      }

      log.info(
        `[Pipeline] 완료: 성공 ${result.success}, 실패 ${result.failed}, 청크 ${result.total_chunks}, 벡터 ${result.total_embeddings}`,
      );
      return result;
    } finally {
      await step.do("unlock", { retries: { limit: 5, delay: "2 seconds", backoff: "exponential" } }, async () => {
        await releaseSyncLock(env, instanceId);
        return true;
      });
    }
  }
}
