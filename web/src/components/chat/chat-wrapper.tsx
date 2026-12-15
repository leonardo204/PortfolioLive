'use client'

import { useState, useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { ChatTrigger } from './chat-trigger'
import { ChatPanel } from './chat-panel'
import { OPEN_CHAT_EVENT } from './ask-ai-button'

export function ChatWrapper() {
  const [isChatOpen, setIsChatOpen] = useState(false)
  const pathname = usePathname()

  useEffect(() => {
    setIsChatOpen(false)
  }, [pathname])

  // 첫 화면의 'AI에게 경력 물어보기' 단추가 보내는 이벤트를 받아 채팅을 엽니다.
  useEffect(() => {
    const open = () => setIsChatOpen(true)
    window.addEventListener(OPEN_CHAT_EVENT, open)
    return () => window.removeEventListener(OPEN_CHAT_EVENT, open)
  }, [])

  return (
    <>
      <ChatTrigger onClick={() => setIsChatOpen(true)} isOpen={isChatOpen} />
      {isChatOpen && (
        <ChatPanel
          isOpen={isChatOpen}
          onClose={() => setIsChatOpen(false)}
          pathname={pathname}
        />
      )}
    </>
  )
}
