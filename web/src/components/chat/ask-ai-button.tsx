'use client'

import { MessageSquare } from 'lucide-react'

/** 채팅 창을 여는 창 이벤트 이름. chat-wrapper.tsx 가 받아 채팅을 엽니다. */
export const OPEN_CHAT_EVENT = 'portfolio:open-chat'

/** 첫 화면 단추 줄의 'AI에게 경력 물어보기'. 누르면 오른쪽 아래 채팅 창이 열립니다. */
export function AskAiButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent(OPEN_CHAT_EVENT))}
      className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white border-[1.5px] border-[#c7d3ff] hover:bg-[#f4f6ff] text-[#0048bf] text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer"
    >
      <MessageSquare size={16} aria-hidden="true" />
      {label}
    </button>
  )
}
