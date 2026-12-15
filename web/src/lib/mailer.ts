/**
 * 문의 알림 메일.
 *
 * Cloudflare Workers 에서는 SMTP 연결을 쓸 수 없어 Email Routing 의 send_email 바인딩(SEND_EMAIL)으로 보냅니다.
 *  - 보내는 주소: noreply@zerolive.co.kr (Email Routing 을 켠 영역의 주소여야 합니다)
 *  - 받는 주소: zerolive7@gmail.com (Email Routing 목적지 주소로 인증된 주소만 받을 수 있고,
 *    wrangler.jsonc 의 destination_address 로도 고정해 두었습니다)
 * 문의 내용은 호출부가 먼저 D1(contact_requests)에 저장하므로, 발송에 실패해도 관리 화면에서 볼 수 있습니다.
 */
import { getCloudflareContext } from '@opennextjs/cloudflare'

export interface ContactNotificationPayload {
  name: string
  email: string
  message: string
  organization?: string | null
  ipAddress?: string | null
  sessionId?: number | null
}

const FROM = 'noreply@zerolive.co.kr'
const FROM_NAME = 'PortfolioLive'
const TO = 'zerolive7@gmail.com'

type SendEmailBinding = { send(message: unknown): Promise<void> }

/** UTF-8 문자열을 base64 로 바꿉니다. */
function b64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

/** 메일 header 에 한글을 넣을 때 쓰는 인코딩(RFC 2047) */
function encodeHeader(text: string): string {
  return `=?UTF-8?B?${b64(text)}?=`
}

/** header 에 줄바꿈이 끼어들지 못하게 막습니다. */
function oneLine(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').trim()
}

/** base64 본문을 76자마다 끊습니다. */
function wrap76(text: string): string {
  return text.replace(/.{1,76}/g, '$&\r\n')
}

function buildBody(p: ContactNotificationPayload): string {
  const lines = [
    'me.zerolive.co.kr 에 새 문의가 들어왔습니다.',
    '',
    `이름: ${p.name}`,
    `이메일: ${p.email}`,
  ]
  if (p.organization) lines.push(`소속: ${p.organization}`)
  if (p.sessionId) lines.push(`채팅 세션: ${p.sessionId}`)
  lines.push('', '[문의 내용]', p.message, '', '이 메일에 답장하면 문의하신 분에게 바로 전달됩니다.')
  return lines.join('\r\n')
}

/** 받는 사람이 답장 단추를 누르면 문의자에게 가도록 Reply-To 를 둔 MIME 원문을 만듭니다. */
function buildRaw(p: ContactNotificationPayload): string {
  const subject = `[포트폴리오 문의] ${oneLine(p.name)}${p.organization ? ` (${oneLine(p.organization)})` : ''}`
  const replyTo = oneLine(p.email)
  const headers = [
    `From: ${encodeHeader(FROM_NAME)} <${FROM}>`,
    `To: <${TO}>`,
    `Reply-To: <${replyTo}>`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@zerolive.co.kr>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ]
  return `${headers.join('\r\n')}\r\n\r\n${wrap76(b64(buildBody(p)))}`
}

/**
 * 방문자가 문의 양식을 제출하면 관리자에게 알림 메일을 보냅니다.
 * 바인딩이 없거나 발송에 실패하면 false 를 돌려주고 예외는 내지 않습니다.
 */
export async function sendContactNotification(payload: ContactNotificationPayload): Promise<boolean> {
  try {
    const { env } = getCloudflareContext()
    const binding = (env as unknown as { SEND_EMAIL?: SendEmailBinding }).SEND_EMAIL
    if (!binding) {
      console.warn('[mailer] SEND_EMAIL 바인딩이 없어 메일을 보내지 않습니다')
      return false
    }
    // cloudflare:email 은 Workers 실행 환경에만 있는 모듈이라 번들러가 건드리지 않게 동적으로 불러옵니다.
    const { EmailMessage } = (await import(/* webpackIgnore: true */ 'cloudflare:email' as string)) as {
      EmailMessage: new (from: string, to: string, raw: string) => unknown
    }
    await binding.send(new EmailMessage(FROM, TO, buildRaw(payload)))
    return true
  } catch (err) {
    console.error('[mailer] 문의 알림 메일 발송 실패', err)
    return false
  }
}
