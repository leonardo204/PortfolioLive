import { notFound, permanentRedirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'

/**
 * portfolio/ 가 빠진 옛 주소를 프로젝트 상세로 이어 준다.
 *   /ko/summa-electron → /ko/portfolio/summa-electron (308)
 *
 * README 상대 링크를 고치기 전에 만들어진 화면이나 외부에 퍼진 링크가 이런 주소를 부른다.
 * 실제로 있는 프로젝트일 때만 넘기고, 없는 주소는 지금처럼 404를 낸다.
 * 고정 경로(portfolio 등)는 Next.js가 이 동적 경로보다 먼저 잡으므로 겹치지 않는다.
 */
export const dynamic = 'force-dynamic'

interface Props {
  params: Promise<{ locale: string; slug: string }>
}

export default async function LegacyProjectRedirect({ params }: Props) {
  const { locale, slug } = await params

  let found: { slug: string } | null = null
  try {
    found = await prisma.portfolioProject.findUnique({ where: { slug }, select: { slug: true } })
  } catch {
    found = null
  }

  if (!found) notFound()
  permanentRedirect(`/${locale}/portfolio/${found.slug}`)
}
