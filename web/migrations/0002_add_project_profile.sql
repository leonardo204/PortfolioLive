-- 대표작 카드의 역할, 성과, 기간과 App Store 아이콘, 첫 출시 연월
ALTER TABLE "portfolio_projects" ADD COLUMN "role" TEXT;
ALTER TABLE "portfolio_projects" ADD COLUMN "role_en" TEXT;
ALTER TABLE "portfolio_projects" ADD COLUMN "highlight" TEXT;
ALTER TABLE "portfolio_projects" ADD COLUMN "highlight_en" TEXT;
ALTER TABLE "portfolio_projects" ADD COLUMN "period" TEXT;
ALTER TABLE "portfolio_projects" ADD COLUMN "app_icon_url" TEXT;
ALTER TABLE "portfolio_projects" ADD COLUMN "app_released_at" TEXT;
