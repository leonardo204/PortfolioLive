# Postgres 시절 마이그레이션 (보관용)

집 서버 docker compose(Postgres) 로 돌던 때의 기록입니다. Cloudflare D1 로 옮긴 뒤에는 쓰지 않습니다.
D1 스키마 변경은 `web/migrations/*.sql` 에 추가하고 `wrangler d1 migrations apply portfoliolive --remote` 로 적용합니다.
