'use client'

import { useState } from 'react'
import Link from 'next/link'
import { initialsOf, appPlatformsOf } from '@/lib/project-visual'
import { formatYearMonth } from '@/lib/project-text'
import type { PortfolioListItem } from '@/lib/queries/portfolio'

interface Props {
  projects: PortfolioListItem[]
  locale: string
}

/** 모바일에서 처음에 보여 줄 앱 수. 나머지는 '모두 보기' 단추로 펼칩니다. */
const MOBILE_INITIAL = 6

/**
 * App Store에 올린 앱만 모아 보여준다.
 * 직접 내려받아 써 볼 수 있다는 점이 다른 프로젝트와 다르므로 따로 묶었다.
 * 목록에 들어가는 기준은 app_store_url 값이 있는지 하나뿐이라,
 * 새 앱을 등록하면 여기에 저절로 나타난다.
 *
 * 카드에는 아이콘, 이름, 기기, 출시 연월만 둔다(설명은 상세 화면에서 본다).
 * PC 5열, 태블릿 3열, 모바일 2열이고 모바일은 처음 6개만 보인다.
 */
export function AppShowcase({ projects, locale }: Props) {
  const [expanded, setExpanded] = useState(false)
  if (projects.length === 0) return null

  const en = locale === 'en'
  const hasMore = projects.length > MOBILE_INITIAL

  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3.5">
        {projects.map((project, i) => {
          const platforms = appPlatformsOf(project.appPlatforms, project.tags)
          const released = formatYearMonth(project.appReleasedAt)
          // 모바일에서 접혀 있을 때는 앞의 6개만 보인다. 태블릿 이상은 늘 전부 보인다.
          const collapsed = !expanded && i >= MOBILE_INITIAL
          return (
            <div
              key={project.id}
              className={`group relative min-w-0 flex-row sm:flex-col items-center sm:items-start gap-2.5 p-3 sm:p-4 rounded-xl bg-white hover:shadow-[0px_8px_24px_rgba(43,52,56,0.05)] transition-all duration-300 ${
                collapsed ? 'hidden sm:flex' : 'flex'
              }`}
            >
              {project.appIconUrl ? (
                // App Store 아이콘. 외부 주소(mzstatic.com)라 일반 img 로 씁니다.
                <img
                  src={project.appIconUrl}
                  alt={project.title}
                  width={56}
                  height={56}
                  loading="lazy"
                  className="shrink-0 w-10 h-10 sm:w-14 sm:h-14 rounded-[10px] sm:rounded-[13px] shadow-[0_1px_3px_rgba(0,0,0,0.12)]"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="shrink-0 grid place-items-center w-10 h-10 sm:w-14 sm:h-14 rounded-[10px] sm:rounded-[13px] bg-[#f1f4f7] text-[#586065] font-mono font-bold text-sm group-hover:bg-[#dbe1ff] group-hover:text-[#0048bf] transition-colors"
                >
                  {initialsOf(project.title)}
                </span>
              )}

              <div className="min-w-0 w-full">
                {/* 카드 전체를 눌러도 상세로 가도록 넓게 잡는다. */}
                <Link
                  href={`/${locale}/portfolio/${project.slug}`}
                  className="before:absolute before:inset-0 text-[13.5px] sm:text-[14.5px] font-bold text-[#2b3438] group-hover:text-[#0053db] transition-colors leading-tight block truncate"
                >
                  {project.title}
                </Link>
                {platforms.length > 0 && (
                  <p className="text-xs text-[#8a949b] leading-normal mt-0.5 truncate">
                    {platforms.join(', ')}
                  </p>
                )}
                {released && (
                  <p className="text-xs text-[#8a949b] leading-normal truncate">
                    {en ? `Released ${released}` : `${released} 출시`}
                  </p>
                )}
              </div>

              {/*
                스토어와 소개 페이지로 바로 가는 단추. 카드 링크 위에 얹어 따로 눌리게 한다.
                좁은 모바일 카드에서는 넘치므로 숨긴다(카드를 눌러 상세 화면에서 연다).
                소개 페이지는 같은 도메인(*.zerolive.co.kr)이라 같은 창에서 연다.
                그래야 Referer 가 남아 트래픽 화면에서 유입 경로를 셀 수 있다.
              */}
              <div className="relative z-10 mt-auto hidden sm:flex flex-wrap items-center gap-1.5 max-w-full">
                <a
                  href={project.appStoreUrl ?? '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 max-w-full text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-1 rounded bg-[#dbe1ff] text-[#0048bf] hover:bg-[#c7d3ff] transition-colors"
                >
                  App Store
                  <span aria-hidden="true">↗</span>
                </a>
                {project.liveUrl && (
                  <a
                    href={project.liveUrl}
                    className="inline-flex items-center max-w-full text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-1 rounded border border-[#dbe1ff] text-[#586065] hover:text-[#0048bf] hover:border-[#c7d3ff] transition-colors"
                  >
                    {en ? 'Website' : '소개 페이지'}
                  </a>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {hasMore && !expanded && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="sm:hidden mt-3 w-full rounded-xl bg-white py-3 text-sm font-semibold text-[#0048bf] cursor-pointer"
        >
          {en ? `Show all ${projects.length} apps` : `앱 ${projects.length}개 모두 보기`}
        </button>
      )}
    </div>
  )
}
