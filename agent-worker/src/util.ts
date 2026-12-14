/** 파이썬 문자열 동작을 맞추기 위한 작은 도구 모음입니다. */

/** 파이썬 s[:n] 처럼 코드 포인트 기준으로 앞에서 n 글자를 자릅니다. */
export function pyHead(s: string, n: number): string {
  const chars = Array.from(s);
  return chars.length > n ? chars.slice(0, n).join("") : s;
}

/** 파이썬 len(s) 처럼 코드 포인트 개수를 셉니다. */
export function pyLen(s: string): number {
  return Array.from(s).length;
}

/** 파이썬 str.strip(chars) 와 같습니다. chars 를 생략하면 공백을 제거합니다. */
export function pyStrip(s: string, chars?: string): string {
  if (chars === undefined) return s.trim();
  let start = 0;
  let end = s.length;
  while (start < end && chars.includes(s[start])) start++;
  while (end > start && chars.includes(s[end - 1])) end--;
  return s.slice(start, end);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 로그 출력. wrangler tail 과 Workers 로그에서 확인합니다. */
export const log = {
  info: (msg: string) => console.log(msg),
  warn: (msg: string) => console.warn(msg),
  error: (msg: string) => console.error(msg),
};

// 파이썬 str.isspace() 가 공백으로 보는 문자들입니다. JS trim() 은 BOM(﻿)을 지우고
// \x1c~\x1f, \x85 는 남겨 결과가 달라지므로, README 처리에서는 이 목록을 씁니다.
const PY_WHITESPACE = " \t\n\v\f\r\x1c\x1d\x1e\x1f\x85\xa0                　";

/** 파이썬 str.strip() (인자 없음) 과 같습니다. */
export function pyWsStrip(s: string): string {
  return pyStrip(s, PY_WHITESPACE);
}

/** 파이썬 str.lstrip(chars) 와 같습니다. */
export function pyLStrip(s: string, chars: string): string {
  let start = 0;
  while (start < s.length && chars.includes(s[start])) start++;
  return s.slice(start);
}

/** 파이썬 str.rstrip(chars) 와 같습니다. */
export function pyRStrip(s: string, chars: string): string {
  let end = s.length;
  while (end > 0 && chars.includes(s[end - 1])) end--;
  return s.slice(0, end);
}

/** 파이썬 list(dict.fromkeys(items)) 처럼 순서를 지키며 중복을 제거합니다. */
export function uniq<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}
