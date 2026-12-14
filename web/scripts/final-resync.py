#!/usr/bin/env python3
"""전환 직전 최종 데이터 이관: 집 서버 Postgres 내보내기(plexport/*.jsonl) -> D1 용 SQL.

- rag_chunks 는 건드리지 않는다. 청크와 벡터는 GitHub 동기화(Workflow)가 다시 만든다.
- 날짜는 Worker 의 Prisma D1 어댑터가 쓰는 형식 하나로 맞춘다: 2026-12-14T08:45:42.477+00:00
  (Postgres timestamp 는 시간대 없이 UTC 로 저장돼 있다.)
- rag_chunks 에 남아 있는 정수 날짜도 같은 형식으로 바꾼다.

실행: python3 web/scripts/final-resync.py <plexport 폴더> <출력 sql>
그다음: wrangler d1 execute portfoliolive --remote --file <출력 sql>
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SCHEMA = os.path.join(HERE, '..', 'migrations', '0001_init.sql')

# 부모 표를 먼저 넣고, 지울 때는 반대 순서로 지운다(외래 키).
TABLES = [
    'careers', 'work_projects', 'portfolio_projects', 'chat_sessions', 'chat_messages',
    'page_views', 'chat_analytics', 'guardrail_events', 'contact_requests',
    'admin_settings', 'admin_credentials', 'cache_store', 'admin_login_blocks',
]


def schema_columns():
    """0001_init.sql 에서 표마다 (칸 이름, 형) 목록을 읽는다."""
    text = open(SCHEMA, encoding='utf-8').read()
    cols = {}
    for m in re.finditer(r'CREATE TABLE "(\w+)" \((.*?)\n\);', text, re.S):
        table, body = m.group(1), m.group(2)
        cols[table] = re.findall(r'^\s+"(\w+)" (\w+)', body, re.M)
    return cols


def iso(v):
    """Postgres 날짜 문자열 -> 2026-12-14T08:45:42.477+00:00"""
    m = re.match(r'(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.(\d+))?', v)
    if not m:
        raise ValueError(f'날짜 형식을 읽지 못했습니다: {v}')
    ms = (m.group(3) or '0').ljust(3, '0')[:3]
    return f'{m.group(1)}T{m.group(2)}.{ms}+00:00'


def lit(v, typ):
    if v is None:
        return 'NULL'
    if typ == 'DATETIME':
        return "'" + iso(v) + "'"
    if typ == 'BOOLEAN':
        return '1' if v else '0'
    if typ == 'BLOB':
        return "X'" + str(v).replace('\\x', '') + "'"
    if typ == 'JSONB':
        s = json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    elif isinstance(v, bool):
        return '1' if v else '0'
    elif isinstance(v, (int, float)):
        return repr(v)
    else:
        s = str(v)
    return "'" + s.replace("'", "''") + "'"


def main():
    src, out = sys.argv[1], sys.argv[2]
    cols = schema_columns()
    lines = ['PRAGMA defer_foreign_keys = true;']
    for t in reversed(TABLES):
        lines.append(f'DELETE FROM "{t}";')
    counts = {}
    for t in TABLES:
        names = [c for c, _ in cols[t]]
        types = dict(cols[t])
        n = 0
        with open(os.path.join(src, t + '.jsonl'), encoding='utf-8') as f:
            for raw in f:
                if not raw.strip():
                    continue
                r = json.loads(raw)
                vals = [lit(r.get(c), types[c]) for c in names]
                lines.append(f'INSERT INTO "{t}" ({",".join(chr(34) + c + chr(34) for c in names)}) VALUES ({",".join(vals)});')
                n += 1
        counts[t] = n
    # 이관 1단계에서 들어간 정수 날짜를 같은 형식으로 바꾼다.
    lines.append(
        "UPDATE rag_chunks SET created_at = strftime('%Y-%m-%dT%H:%M:%f', created_at / 1000.0, 'unixepoch') || '+00:00' "
        "WHERE typeof(created_at) = 'integer';"
    )
    with open(out, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    for t, n in counts.items():
        print(f'{t}: {n}건')


if __name__ == '__main__':
    main()
