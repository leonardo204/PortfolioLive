/**
 * 문의 알림 메일.
 *
 * 예전에는 nodemailer 로 Gmail SMTP 에 보냈지만 Cloudflare Workers 에서는 SMTP 연결을 쓸 수 없습니다.
 * 대신 Cloudflare Email Workers 의 send_email 바인딩으로 보낼 계획인데,
 * zerolive.co.kr 영역에 Email Routing 이 아직 켜져 있지 않아(MX 레코드 없음) 지금은 보내지 않습니다.
 * 문의 내용은 호출부가 먼저 D1(contact_requests)에 저장하므로 관리 화면에서 확인할 수 있습니다.
 *
 * TODO(Cloudflare 이관): 대시보드에서 아래를 마친 뒤 send_email 바인딩으로 실제 발송을 붙입니다.
 *  1) zerolive.co.kr 영역의 Email Routing 활성화(MX·SPF 레코드 추가는 대시보드가 안내)
 *  2) 받는 주소 zerolive7@gmail.com 을 Destination address 로 등록하고 확인 메일 승인
 *  3) wrangler.jsonc 에 send_email 바인딩 추가(destination_address: zerolive7@gmail.com)
 */

export interface ContactNotificationPayload {
  name: string
  email: string
  message: string
  organization?: string | null
  ipAddress?: string | null
  sessionId?: number | null
}

/**
 * 방문자가 Contact Form 을 제출하면 관리자에게 알림 메일을 보냅니다.
 * 지금은 메일 발송 수단이 없어 기록만 남기고 false 를 돌려줍니다. 예외는 내지 않습니다.
 */
export async function sendContactNotification(
  payload: ContactNotificationPayload,
): Promise<boolean> {
  void payload
  console.warn('[mailer] 메일 발송 비활성화(Email Routing 미설정). 문의는 DB에만 저장됨')
  return false
}
