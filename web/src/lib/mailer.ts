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

/** HTML 본문에 넣을 값을 이스케이프합니다. */
function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 받은 시각(한국 시간) "2026-12-15 14:05" */
function receivedAtKst(): string {
  const d = new Date(Date.now() + 9 * 60 * 60 * 1000)
  return d.toISOString().slice(0, 16).replace('T', ' ')
}

function fields(p: ContactNotificationPayload): [string, string][] {
  const rows: [string, string][] = [
    ['이름', p.name],
    ['이메일', p.email],
  ]
  if (p.organization) rows.push(['소속', p.organization])
  rows.push(['받은 시각', `${receivedAtKst()} (한국 시간)`])
  if (p.sessionId) rows.push(['채팅 세션', String(p.sessionId)])
  return rows
}

/** HTML 을 읽지 못하는 메일 프로그램을 위한 글자 본문 */
function buildText(p: ContactNotificationPayload): string {
  const lines = ['me.zerolive.co.kr 에 새 문의가 들어왔습니다.', '']
  for (const [k, v] of fields(p)) lines.push(`${k}: ${v}`)
  lines.push('', '[문의 내용]', p.message, '', '이 메일에 답장하면 문의하신 분에게 바로 전달됩니다.')
  return lines.join('\r\n')
}

/**
 * 메일 프로그램마다 CSS 지원이 달라 표와 인라인 스타일만 씁니다.
 * 색은 포트폴리오 화면과 같은 파랑(#0053db)과 회색 계열입니다.
 */
function buildHtml(p: ContactNotificationPayload): string {
  const rows = fields(p)
    .map(([k, v]) => {
      const value = k === '이메일'
        ? `<a href="mailto:${esc(v)}" style="color:#0053db;text-decoration:none;">${esc(v)}</a>`
        : esc(v)
      return `<tr>
<td style="padding:10px 0;width:96px;color:#586065;font-size:13px;vertical-align:top;border-bottom:1px solid #eef1f4;">${esc(k)}</td>
<td style="padding:10px 0;color:#2b3438;font-size:14px;font-weight:600;vertical-align:top;border-bottom:1px solid #eef1f4;word-break:break-all;">${value}</td>
</tr>`
    })
    .join('')
  const message = esc(p.message).replace(/\r?\n/g, '<br>')
  const replySubject = encodeURIComponent('Re: 포트폴리오 문의 답변')
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f1f4f7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f4f7;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;">
<tr><td style="padding:24px 28px 8px;">
<div style="font-size:12px;font-weight:700;letter-spacing:.08em;color:#0053db;">PORTFOLIO 문의</div>
<div style="margin-top:6px;font-size:20px;font-weight:800;color:#2b3438;">새 문의가 들어왔습니다</div>
<div style="margin-top:4px;font-size:13px;color:#8a949b;">me.zerolive.co.kr 문의 양식으로 접수된 내용입니다.</div>
</td></tr>
<tr><td style="padding:8px 28px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
</td></tr>
<tr><td style="padding:20px 28px 0;">
<div style="font-size:13px;color:#586065;margin-bottom:8px;">문의 내용</div>
<div style="background:#f6f8fa;border-radius:10px;padding:16px 18px;font-size:14px;line-height:1.7;color:#2b3438;word-break:break-all;">${message}</div>
</td></tr>
<tr><td style="padding:24px 28px 8px;">
<a href="mailto:${esc(p.email)}?subject=${replySubject}" style="display:inline-block;background:#0053db;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:11px 20px;border-radius:999px;">답장하기</a>
<a href="https://me.zerolive.co.kr/admin/contacts" style="display:inline-block;margin-left:8px;background:#eaeef2;color:#2b3438;text-decoration:none;font-size:14px;font-weight:700;padding:11px 20px;border-radius:999px;">관리 화면에서 보기</a>
</td></tr>
<tr><td style="padding:12px 28px 24px;font-size:12px;color:#8a949b;line-height:1.6;">
이 메일에 그대로 답장해도 문의하신 분에게 전달됩니다. 이 메일은 발신 전용 주소에서 보냈습니다.
</td></tr>
</table>
</td></tr>
</table>
</body></html>`
}

/** 받는 사람이 답장 단추를 누르면 문의자에게 가도록 Reply-To 를 둔 MIME 원문을 만듭니다(글자 본문 + HTML 본문). */
function buildRaw(p: ContactNotificationPayload): string {
  const subject = `[포트폴리오 문의] ${oneLine(p.name)}${p.organization ? ` (${oneLine(p.organization)})` : ''}`
  const replyTo = oneLine(p.email)
  const boundary = `pl-${crypto.randomUUID()}`
  const headers = [
    `From: ${encodeHeader(FROM_NAME)} <${FROM}>`,
    `To: <${TO}>`,
    `Reply-To: <${replyTo}>`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@zerolive.co.kr>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ]
  const part = (type: string, body: string) =>
    `--${boundary}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(body))}`
  return `${headers.join('\r\n')}\r\n\r\n${part('text/plain', buildText(p))}\r\n${part('text/html', buildHtml(p))}\r\n--${boundary}--\r\n`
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
