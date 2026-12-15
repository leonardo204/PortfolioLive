'use client'

import { useTranslations } from 'next-intl'
import { MessageSquare } from 'lucide-react'

interface ChatTriggerProps {
  onClick?: () => void
  isOpen?: boolean
}

export function ChatTrigger({ onClick, isOpen }: ChatTriggerProps) {
  const t = useTranslations('chat')

  if (isOpen) return null

  return (
    <button
      onClick={onClick}
      className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40 flex items-center gap-2.5 pl-3 pr-4 py-2.5 sm:pl-4 sm:pr-5 sm:py-3 bg-gray-900 text-white rounded-full hover:bg-gray-800 transition-all shadow-lg hover:shadow-xl cursor-pointer text-left"
      aria-label="채팅 열기"
    >
      <span className="grid place-items-center w-7 h-7 rounded-full bg-[#0053db] shrink-0">
        <MessageSquare size={15} aria-hidden="true" />
      </span>
      <span className="flex flex-col leading-tight">
        <span className="text-sm font-semibold whitespace-nowrap">{t('trigger')}</span>
        {/* 무엇을 물어보면 되는지 예시 질문 하나. 좁은 화면에서는 단추가 커지지 않게 숨깁니다. */}
        <span className="hidden sm:block text-xs font-normal text-[#b9c3cc] mt-0.5 whitespace-nowrap">
          {t('triggerExample')}
        </span>
      </span>
    </button>
  )
}
