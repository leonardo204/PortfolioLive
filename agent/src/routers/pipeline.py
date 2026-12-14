from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Any

from ..pipeline.github_fetcher import GitHubFetcher
from ..pipeline.markdown_parser import MarkdownParser
from ..pipeline.store import PipelineStore
from ..config import settings
from ..pipeline.embedder import Embedder
from ..pipeline.store import PRIMARY_TABLE, FALLBACK_TABLE
from ..rag.retriever import RAGRetriever
import httpx


async def _is_public_repo(url: str) -> bool | None:
    """로그인 없이 저장소 주소를 열어 본다. 200이면 공개, 404면 비공개.

    토큰을 붙이면 비공개 저장소도 200이 나오므로 일부러 빈손으로 부른다.
    네트워크 오류나 그 밖의 코드는 판단을 미루고 None을 돌려준다.
    """
    if not url or "github.com" not in url:
        return None
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=True) as client:
            resp = await client.head(url)
        if resp.status_code == 200:
            return True
        if resp.status_code == 404:
            return False
    except Exception:
        pass
    return None

router = APIRouter(prefix="/agent", tags=["pipeline"])

# 동시 sync 차단 락: 진행 중이면 409로 거부 (Gemini 쿼터/중복 처리 방지)
_sync_in_progress = False


class SyncResult(BaseModel):
    success: int
    failed: int
    total_chunks: int
    total_embeddings: int
    details: list[dict[str, Any]] = []


class SearchRequest(BaseModel):
    query: str
    top_k: int = 5


@router.post("/pipeline/sync", response_model=SyncResult)
async def sync_pipeline() -> SyncResult:
    """
    GitHub Portfolio 리포지토리에서 프로젝트를 fetch하고
    파싱 → DB 저장 → 임베딩 생성까지 전체 파이프라인을 실행합니다.
    """
    global _sync_in_progress
    if _sync_in_progress:
        print("[Pipeline] Sync already in progress, rejecting duplicate request")
        raise HTTPException(status_code=409, detail="Pipeline sync already in progress")
    _sync_in_progress = True

    try:
        return await _run_sync_pipeline()
    finally:
        _sync_in_progress = False


async def _run_sync_pipeline() -> SyncResult:
    fetcher = GitHubFetcher()
    parser = MarkdownParser()
    store = PipelineStore()
    embedder = Embedder()
    fallback_embedder = Embedder(model=settings.ai_embedding_fallback_model)

    success_count = 0
    failed_count = 0
    total_chunks = 0
    total_embeddings = 0
    details: list[dict[str, Any]] = []

    try:
        # 1. GitHub에서 프로젝트 목록 fetch
        print("[Pipeline] Fetching projects from GitHub...")
        projects = await fetcher.fetch_portfolio_projects()
        print(f"[Pipeline] Fetched {len(projects)} projects")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"GitHub fetch failed: {e}")

    for project_data in projects:
        repo = project_data.get("repo", "unknown")
        try:
            # 2. 메타데이터 추출
            readme = project_data.get("readme", "")
            meta = parser.extract_metadata(readme, fallback={
                "repo": repo,
                "description": project_data.get("meta", {}).get("description", ""),
                "category": project_data.get("category", ""),
                "technologies": project_data.get("technologies", []),
                "year": project_data.get("year", ""),
            })

            repo_meta = project_data.get("meta", {})
            github_url = repo_meta.get("html_url", f"https://github.com/leonardo204/{repo}")

            # 3. DB에 upsert
            project_record = {
                "slug": project_data.get("slug", repo.lower()),
                "title": meta["title"] or repo,
                "description": meta["description"],
                "category": meta["category"],
                "technologies": meta["technologies"],
                "year": meta["year"],
                "github_url": github_url,
                "readme_raw": readme,
                "readme_raw_en": project_data.get("readme_en", "") or None,
                "description_en": project_data.get("description_en", "") or None,
                "title_en": project_data.get("title_en", "") or None,
                # README에 스토어 링크가 있으면 함께 넘긴다(관리 화면 값이 있으면 그쪽이 우선).
                "app_store_url": project_data.get("app_store_url", "") or "",
                "app_platforms": project_data.get("app_platforms") or [],
            }
            project_id = await store.upsert_portfolio_project(project_record)
            await store.set_repo_public(project_id, await _is_public_repo(github_url))

            # 4. 청크 분할
            chunks = parser.split_into_chunks(
                readme or f"# {repo}\n\n{meta['description']}",
                source_type="portfolio_project",
                source_id=project_id,
                metadata={
                    "title": meta["title"],
                    "slug": project_data.get("slug", ""),
                    "github_url": github_url,
                    "technologies": meta["technologies"],
                    "category": meta["category"],
                    "year": meta["year"],
                },
            )

            if not chunks:
                print(f"[Pipeline] No chunks for {repo}, skipping embedding")
                success_count += 1
                details.append({"repo": repo, "id": project_id, "chunks": 0, "embeddings": 0})
                continue

            # 5~7. 색인 두 벌을 각각 다시 만든다.
            #  - 주 색인: 평소 검색에 쓴다.
            #  - 예비 색인: 주 모델이 상류에서 막혔을 때만 쓴다(쿼터·인증 오류 등).
            # 예비 색인이 실패해도 동기화 자체는 성공으로 둔다(검색은 주 색인으로 된다).
            texts = [c["content"] for c in chunks]
            saved = 0

            for embedder_for_table, table, required in (
                (embedder, PRIMARY_TABLE, True),
                (fallback_embedder, FALLBACK_TABLE, False),
            ):
                try:
                    # 벡터를 먼저 만든다. 여기서 실패하면 기존 색인은 그대로 남는다.
                    vectors = await embedder_for_table.embed_texts(texts)
                    count = await store.replace_embeddings(
                        "portfolio_project", project_id, chunks, vectors, table=table
                    )
                    if required:
                        saved = count
                except Exception as e:
                    if required:
                        raise
                    print(f"[Pipeline] 예비 색인 갱신 실패 ({repo}): {e}")

            total_chunks += len(chunks)
            total_embeddings += saved
            success_count += 1
            details.append({
                "repo": repo,
                "id": project_id,
                "chunks": len(chunks),
                "embeddings": saved,
            })
            print(f"[Pipeline] {repo}: {len(chunks)} chunks, {saved} embeddings saved")

        except Exception as e:
            failed_count += 1
            details.append({"repo": repo, "error": str(e)})
            print(f"[Pipeline] Failed for {repo}: {e}")

    return SyncResult(
        success=success_count,
        failed=failed_count,
        total_chunks=total_chunks,
        total_embeddings=total_embeddings,
        details=details,
    )


@router.post("/rag/search")
async def rag_search(request: SearchRequest) -> dict[str, Any]:
    """
    쿼리 텍스트로 RAG 검색을 수행합니다.
    임베딩 생성 후 pgvector에서 유사도 검색합니다.
    """
    retriever = RAGRetriever()
    try:
        results, min_similarity = await retriever.search(request.query, top_k=request.top_k)
        return {
            "query": request.query,
            "top_k": request.top_k,
            "min_similarity": min_similarity,
            "results": results,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"RAG search failed: {e}")
