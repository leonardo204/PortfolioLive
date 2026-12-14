import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * D1(SQLite)에는 배열 칸이 없어 technologies·tags·appPlatforms·transports 를
 * JSON 문자열 배열로 보관합니다. 읽은 값을 string[] 로 바꿀 때 씁니다.
 * 배열이 아니거나 비어 있으면 빈 배열을 돌려주고, 문자열이 아닌 항목은 제외합니다.
 */
export function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((v): v is string => typeof v === 'string')
}
