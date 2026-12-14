-- CreateTable
CREATE TABLE "careers" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "company" TEXT NOT NULL,
    "company_type" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "started_at" DATETIME NOT NULL,
    "ended_at" DATETIME,
    "is_current" BOOLEAN NOT NULL DEFAULT false,
    "tech_transition" TEXT,
    "summary" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "company_en" TEXT,
    "department_en" TEXT,
    "position_en" TEXT,
    "location_en" TEXT,
    "tech_transition_en" TEXT,
    "summary_en" TEXT
);

-- CreateTable
CREATE TABLE "work_projects" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "career_id" INTEGER NOT NULL,
    "year" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "work_projects_career_id_fkey" FOREIGN KEY ("career_id") REFERENCES "careers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "portfolio_projects" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT,
    "technologies" JSONB NOT NULL DEFAULT '[]',
    "tags" JSONB NOT NULL DEFAULT '[]',
    "year" TEXT,
    "github_url" TEXT,
    "repo_public" BOOLEAN NOT NULL DEFAULT false,
    "live_url" TEXT,
    "app_store_url" TEXT,
    "app_platforms" JSONB NOT NULL DEFAULT '[]',
    "readme_raw" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "featured_order" INTEGER NOT NULL DEFAULT 0,
    "last_synced_at" DATETIME,
    "updated_at" DATETIME NOT NULL,
    "title_en" TEXT,
    "description_en" TEXT,
    "readme_raw_en" TEXT
);

-- CreateTable
CREATE TABLE "chat_sessions" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "visitor_id" TEXT NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "referrer" TEXT,
    "started_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" DATETIME,
    "message_count" INTEGER NOT NULL DEFAULT 0
);

-- CreateTable
CREATE TABLE "chat_messages" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "session_id" INTEGER NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "model_used" TEXT,
    "tokens_used" INTEGER,
    "cost" REAL,
    "latency_ms" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "chat_messages_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "chat_sessions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "page_views" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "path" TEXT NOT NULL,
    "referrer" TEXT,
    "visitor_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "chat_analytics" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "session_id" INTEGER NOT NULL,
    "question_intent" TEXT,
    "satisfaction" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "guardrail_events" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "session_id" INTEGER,
    "ip_address" TEXT,
    "violation_type" TEXT NOT NULL,
    "message" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "contact_requests" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "session_id" INTEGER,
    "name" TEXT NOT NULL,
    "organization" TEXT,
    "email" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "ip_address" TEXT,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "admin_settings" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "admin_credentials" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "public_key" BLOB NOT NULL,
    "counter" BIGINT NOT NULL DEFAULT 0,
    "transports" JSONB NOT NULL DEFAULT '[]',
    "device_type" TEXT NOT NULL DEFAULT '',
    "backed_up" BOOLEAN NOT NULL DEFAULT false,
    "label" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" DATETIME
);

-- CreateTable
CREATE TABLE "cache_store" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" JSONB NOT NULL,
    "expires_at" DATETIME
);

-- CreateTable
CREATE TABLE "admin_login_blocks" (
    "ip" TEXT NOT NULL PRIMARY KEY,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "blocked" BOOLEAN NOT NULL DEFAULT false,
    "first_failed_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_failed_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "blocked_at" DATETIME,
    "last_user_agent" TEXT,
    "note" TEXT
);

-- CreateTable
CREATE TABLE "rag_chunks" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "source_type" TEXT NOT NULL,
    "source_id" INTEGER NOT NULL,
    "section" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "chunk_index" INTEGER NOT NULL DEFAULT 0,
    "total_chunks" INTEGER NOT NULL DEFAULT 1,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "portfolio_projects_slug_key" ON "portfolio_projects"("slug");

-- CreateIndex
CREATE INDEX "idx_portfolio_featured" ON "portfolio_projects"("featured", "featured_order");

-- CreateIndex
CREATE INDEX "admin_login_blocks_blocked_last_failed_at_idx" ON "admin_login_blocks"("blocked", "last_failed_at");

-- CreateIndex
CREATE INDEX "rag_chunks_source_type_source_id_idx" ON "rag_chunks"("source_type", "source_id");

