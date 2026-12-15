'use client'

import { useTranslations, useLocale } from 'next-intl'

const SUGGESTIONS_KO = [
  '현재 맡고 있는 역할은 무엇인가요?',
  'AI 프로젝트에서 리딩한 일을 알려주세요',
  '셋톱박스 개발 경력은 어느 정도인가요?',
]

const SUGGESTIONS_EN = [
  'What is your current role?',
  'What have you led in AI projects?',
  'How much set-top box experience do you have?',
]

interface PreSuggestionProps {
  onSelect: (text: string) => void
  disabled?: boolean
}

export function PreSuggestion({ onSelect, disabled }: PreSuggestionProps) {
  const locale = useLocale()
  const suggestions = locale === 'en' ? SUGGESTIONS_EN : SUGGESTIONS_KO

  return (
    <div className="flex flex-wrap gap-2 mt-1">
      {suggestions.map((text) => (
        <button
          key={text}
          onClick={() => !disabled && onSelect(text)}
          disabled={disabled}
          className="px-4 py-2 text-xs font-medium rounded-full border border-[#dbe1ff] bg-[#dbe1ff]/30 text-[#0048bf] hover:bg-[#dbe1ff] hover:border-[#0053db] transition-all disabled:opacity-40 disabled:cursor-not-allowed text-left"
        >
          {text}
        </button>
      ))}
    </div>
  )
}
