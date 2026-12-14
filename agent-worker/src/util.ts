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
