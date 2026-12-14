-- 저장소 공개 여부. 비공개 저장소로 가는 GitHub 단추가 404를 내던 문제를 막는다.
ALTER TABLE "portfolio_projects" ADD COLUMN IF NOT EXISTS "repo_public" BOOLEAN NOT NULL DEFAULT false;
