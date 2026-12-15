/**
 * 프로젝트 문구를 화면에 맞게 다듬는 함수 모음
 *  - stripMarkdown : README 에서 가져온 짧은 문장의 마크다운 기호 제거
 *  - periodLabel   : 목록과 카드에 쓰는 기간 표시
 */

/**
 * 짧은 문장에서 마크다운 기호를 지웁니다.
 * [글](주소) → 글, **굵게**·__굵게__ → 굵게, `코드` → 코드
 * (agent-worker/src/pipeline/markdown.ts 의 stripMarkdown 과 같은 규칙입니다.)
 */
export function stripMarkdown(text: string | null | undefined): string {
  if (!text) return ''
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__/g, '')
    .replace(/`/g, '')
    // 화면 문구에는 엠대시를 쓰지 않습니다. README 소개 줄의 " — " 는 쌍점으로 바꿉니다.
    .replace(/\s*[—–]\s+/g, ': ')
    .trim()
}

type PeriodSource = {
  period?: string | null
  appReleasedAt?: string | null
  year?: string | null
}

/** "2026-09" → "2026.09". 형식이 다르면 그대로 돌려줍니다. */
export function formatYearMonth(value: string | null | undefined): string {
  if (!value) return ''
  const m = /^(\d{4})-(\d{2})/.exec(value)
  return m ? `${m[1]}.${m[2]}` : value
}

/**
 * 기간 표시
 *  1) period 가 있으면 그대로 씁니다(영어 화면이면 "현재"를 "Present"로).
 *  2) 없고 App Store 첫 출시 연월이 있으면 "2026.09 출시" / "Released 2026.09".
 *  3) 둘 다 없으면 year.
 */
export function periodLabel(project: PeriodSource, locale: string): string {
  const period = project.period?.trim()
  if (period) return locale === 'en' ? period.replace(/현재/g, 'Present') : period
  const released = formatYearMonth(project.appReleasedAt)
  if (released) return locale === 'en' ? `Released ${released}` : `${released} 출시`
  return project.year ?? ''
}
