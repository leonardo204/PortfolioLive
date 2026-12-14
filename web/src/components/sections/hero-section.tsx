import { prisma } from '@/lib/prisma'
import { getTranslations } from 'next-intl/server'
import { PERSON, fillCounts, careerYears } from '@/lib/site'
import { Mail } from 'lucide-react'
import { getAppStoreCount } from '@/lib/queries/portfolio'

const HERO_KEYS = ['hero_title', 'hero_subtitle', 'hero_description'] as const

interface Props {
  locale: string
}

export async function HeroSection({ locale }: Props) {
  const t = await getTranslations('hero')

  const HERO_DEFAULTS = {
    hero_title: t('defaultTitle'),
    hero_subtitle: t('defaultSubtitle'),
    hero_description: t('defaultDescription'),
  }

  let settings: Record<string, string> = { ...HERO_DEFAULTS }

  try {
    const rows = await prisma.adminSetting.findMany({
      where: { key: { in: [...HERO_KEYS] } },
    })

    for (const row of rows) {
      // Only use DB values for ko locale; en uses message defaults
      if (locale === 'ko') {
        settings[row.key] = row.value
      }
    }
  } catch {
    // DB unavailable, use defaults
  }

  // 소개 문구에 {appCount}를 써 두면 등록된 앱 개수로 바뀐다.
  // 앱을 추가해도 문구의 숫자를 따로 고칠 필요가 없다.
  const appCount = await getAppStoreCount()
  settings.hero_description = fillCounts(settings.hero_description, { appCount })

  const titleParts = settings.hero_title.replace('\\n', '\n').split('\n')

  return (
    <section className="max-w-7xl mx-auto px-6 md:px-8 py-20 md:py-32 text-left">
      <div className="max-w-3xl">
        {/*
          누구인지가 첫 화면에서 바로 보이도록 이름·소속·경력을 제목 위에 둔다.
          채용 담당자가 가장 먼저 찾는 정보다.
        */}
        <p className="mb-6 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-2xl md:text-3xl font-bold text-[#2b3438] tracking-tight">{t('name')}</span>
          <span className="text-sm md:text-base text-[#586065]">
            {locale === 'en'
              ? `${PERSON.positionEn}, ${PERSON.companyEn}`
              : `${PERSON.companyKo} ${PERSON.departmentKo} ${PERSON.positionKo}`}
            <span className="mx-2 text-[#abb3b9]">·</span>
            {t('yearsLabel', { years: careerYears() })}
          </span>
        </p>

        {/* Main Title */}
        <h1 className="text-6xl md:text-8xl font-extrabold tracking-tight text-[#2b3438] mb-8 leading-[1.05]">
          {titleParts.map((part, i) => (
            <span key={i}>
              {part}
              {i < titleParts.length - 1 && <br />}
            </span>
          ))}
          {/*
            화면에는 보이지 않고 검색엔진과 화면 낭독기만 읽는 부분이다.
            큰 제목의 디자인은 그대로 두면서 이름과 소속을 함께 알린다.
          */}
          <span className="sr-only">
            {locale === 'en'
              ? ` — ${PERSON.nameEn} (${PERSON.nameKo}), ${PERSON.positionEn} at ${PERSON.companyEn} ${PERSON.departmentEn}, ${PERSON.locationEn}`
              : ` — ${PERSON.nameKo} (${PERSON.nameEn}), ${PERSON.companyKo} ${PERSON.departmentKo} ${PERSON.positionKo}, ${PERSON.locationKo}`}
          </span>
        </h1>

        {/* Subtitle */}
        <p className="text-xl md:text-2xl font-semibold text-[#0053db] mb-6 tracking-tight">
          {settings.hero_subtitle}
        </p>

        {/* Description */}
        <p className="text-base md:text-lg text-[#586065] leading-relaxed font-normal max-w-2xl">
          {settings.hero_description}
        </p>

        {/* 연락 단추 — 읽고 바로 연락할 수 있게 첫 화면에 둔다. */}
        <div id="contact" className="mt-10 flex flex-wrap gap-3 scroll-mt-24">
          <a
            href={`mailto:${PERSON.email}`}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-[#0053db] hover:bg-[#0048bf] text-white text-sm font-semibold transition-colors"
          >
            <Mail size={16} aria-hidden="true" />
            {t('emailCta')}
            <span className="hidden sm:inline font-normal text-white/80">{PERSON.email}</span>
          </a>
          <a
            href={PERSON.github}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-[#eaeef2] hover:bg-[#e2e9ee] text-[#2b3438] text-sm font-semibold transition-colors"
          >
            {t('githubCta')}
          </a>
        </div>
      </div>
    </section>
  )
}
