/**
 * README 메타데이터 추출과 청크 분할 (agent/src/pipeline/markdown_parser.py 를 옮긴 것)
 *
 * 파이썬 정규식과 결과를 맞추기 위해 아래를 지킵니다.
 *  - 파이썬의 `.` 은 \r 도 잡지만 JS 의 `.` 은 잡지 않으므로 `[^\n]` 로 씁니다.
 *  - 길이는 코드 포인트 기준(pyLen), 공백 제거는 파이썬 strip() 기준(pyWsStrip)으로 셉니다.
 */

import { pyLStrip, pyLen, pyWsStrip, uniq } from "../util";

export interface ProjectMeta {
  title: string;
  description: string;
  technologies: string[];
  category: string;
  year: string;
}

export interface MetaFallback {
  repo?: string;
  description?: string;
  category?: string;
  technologies?: string[];
  year?: string;
}

export interface Chunk {
  source_type: string;
  source_id: number;
  section: string;
  content: string;
  metadata: Record<string, unknown>;
  chunk_index: number;
  total_chunks: number;
}

/** README 에서 title, description, technologies 등을 뽑습니다. */
export function extractMetadata(readme: string, fallback: MetaFallback = {}): ProjectMeta {
  const lines = readme.split("\n").filter((l) => pyWsStrip(l) !== "");

  // title: 첫 번째 # 헤더
  let title = fallback.repo ?? "";
  for (const line of lines.slice(0, 10)) {
    const h1 = /^#\s+([^\n]+)/.exec(line);
    if (h1) {
      title = pyWsStrip(h1[1]);
      break;
    }
  }

  // description: 첫 번째 의미 있는 단락 (헤더, 배지, 언어 전환 줄, 표 제외)
  let description = fallback.description ?? "";
  if (!description) {
    const skipRe = /^(#|!\[|\||\*\*Language\*\*|🌐|---|\s*$|!\[[^\n]*badge)/;
    for (const line of lines.slice(0, 20)) {
      const stripped = pyWsStrip(line);
      if (skipRe.test(stripped) || pyLen(stripped) < 20) continue;
      // > 인용문도 description 후보
      const cleaned = pyWsStrip(pyLStrip(stripped, "> "));
      description = stripMarkdown(cleaned);
      break;
    }
  }

  // technologies: 인라인 코드에서 기술명처럼 보이는 것(짧고 알파벳)
  let techs: string[] = [...(fallback.technologies ?? [])];
  if (techs.length === 0) {
    for (const m of readme.matchAll(/`([^`]+)`/g)) {
      // 파이썬 `$` 는 끝의 줄바꿈 하나 앞에서도 맞으므로 \n? 를 둡니다.
      if (/^[A-Za-z][A-Za-z0-9.\-+#]{0,20}\n?$/.test(m[1])) techs.push(m[1]);
    }
    techs = uniq(techs).slice(0, 15);
  }

  return {
    title,
    description,
    technologies: techs,
    category: fallback.category ?? "",
    year: fallback.year ?? "",
  };
}

/**
 * 짧은 문장에서 마크다운 기호를 지웁니다.
 * [글](주소) → 글, **굵게**·__굵게__ → 굵게, `코드` → 코드
 */
export function stripMarkdown(text: string): string {
  if (!text) return "";
  return pyWsStrip(
    text
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\*\*|__/g, "")
      .replace(/`/g, ""),
  );
}

/**
 * README 본문의 '- **이름**: 값' 줄(굵게 없이 '- 이름: 값' 도 허용)에서 값을 읽습니다.
 * keys 는 결과 키와 README 에 쓰는 이름 후보입니다. 같은 이름이 여러 번 나오면 첫 줄을 씁니다.
 */
export function extractReadmeFields<K extends string>(
  readme: string,
  keys: Record<K, string[]>,
): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  if (!readme) return out;
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const key of Object.keys(keys) as K[]) {
    const names = keys[key].map(escape).join("|");
    const re = new RegExp(
      `^[ \\t]*[-*][ \\t]+(?:\\*\\*|__)?(?:${names})(?:\\*\\*|__)?[ \\t]*[:：](?:\\*\\*|__)?[ \\t]*([^\\n]+)$`,
      "im",
    );
    const m = re.exec(readme);
    if (m) {
      const value = stripMarkdown(m[1].replace(/\r$/, ""));
      if (value) out[key] = value;
    }
  }
  return out;
}

/** README 를 #~### 헤더 기준 섹션 청크로 나눕니다. 긴 섹션은 단락 기준으로 더 나눕니다. */
export function splitIntoChunks(
  readme: string,
  sourceType: string,
  sourceId: number,
  metadata: Record<string, unknown>,
): Chunk[] {
  const chunks: Chunk[] = [];

  let sections = readme.split(/\n(?=#{1,3}\s)/);
  if (sections.length <= 1) sections = [readme];

  let validSections: string[] = [];
  for (const raw of sections) {
    const sec = pyWsStrip(raw);
    if (pyLen(sec) < 10) continue;
    validSections.push(sec);
  }
  if (validSections.length === 0) validSections = [readme];

  validSections.forEach((section, idx) => {
    const headerMatch = /^(#{1,3})\s+([^\n]+)/.exec(section);
    const sectionName = headerMatch ? pyWsStrip(headerMatch[2]) : "intro";
    const content = headerMatch
      ? pyWsStrip(section.slice(headerMatch[0].length))
      : pyWsStrip(section);
    if (!content) return;

    const subChunks = splitByParagraphs(content, 1500);
    subChunks.forEach((sub, subIdx) => {
      if (!pyWsStrip(sub)) return;
      chunks.push({
        source_type: sourceType,
        source_id: sourceId,
        section: sectionName,
        content: pyWsStrip(sub),
        metadata: { ...metadata, section_index: idx, sub_index: subIdx },
        chunk_index: chunks.length,
        total_chunks: 0, // 아래에서 갱신합니다.
      });
    });
  });

  for (const c of chunks) c.total_chunks = chunks.length;
  return chunks;
}

/** 글자 수가 maxChars 를 넘으면 단락 기준으로 나눕니다. */
function splitByParagraphs(text: string, maxChars = 1500): string[] {
  if (pyLen(text) <= maxChars) return [text];

  const paragraphs = text.split(/\n\n+/);
  const out: string[] = [];
  let current = "";
  for (const para of paragraphs) {
    if (pyLen(current) + pyLen(para) + 2 <= maxChars) {
      current = pyWsStrip(current + "\n\n" + para);
    } else {
      if (current) out.push(current);
      // 단락 하나가 maxChars 를 넘으면 그대로 둡니다.
      current = para;
    }
  }
  if (current) out.push(current);
  return out.length > 0 ? out : [text];
}
