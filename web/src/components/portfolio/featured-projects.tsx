import Link from 'next/link'
import { initialsOf } from '@/lib/project-visual'
import { periodLabel } from '@/lib/project-text'
import type { PortfolioListItem } from '@/lib/queries/portfolio'

interface Props {
  projects: PortfolioListItem[]
  locale: string
}

/**
 * 대표작. 첫 화면에서 가장 먼저 눈에 들어와야 하는 자리다.
 * 나머지 목록보다 카드를 크게 잡고 설명도 더 길게 보여준다.
 * 어느 프로젝트를 여기 올릴지는 관리 화면에서 정한다.
 */
export function FeaturedProjects({ projects, locale }: Props) {
  if (projects.length === 0) return null

  const en = locale === 'en'

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-6">
      {projects.map((project) => {
        // 제목 아래 작은 줄: 기간 · 개인/회사 프로젝트
        // 개인 프로젝트 판정: 분류가 개인(Side, Personal)이거나, 저장소가 공개됐거나, App Store 에 직접 올린 앱입니다.
        // 회사 프로젝트 저장소는 모두 비공개라 공개 저장소면 개인 프로젝트로 봅니다.
        const personal =
          /Side|Personal/.test(project.category ?? '') || project.repoPublic || !!project.appStoreUrl
        const kind = personal
          ? en ? 'Personal project' : '개인 프로젝트'
          : en ? 'Work project' : '회사 프로젝트'
        const meta = [periodLabel(project, locale), kind].filter(Boolean).join(' · ')
        // 역할, 성과. 값이 없는 줄은 숨깁니다.
        const facts = [
          { label: en ? 'Role' : '역할', value: project.role },
          { label: en ? 'Result' : '성과', value: project.highlight },
        ].filter((f): f is { label: string; value: string } => Boolean(f.value?.trim()))
        return (
        <Link
          key={project.id}
          href={`/${locale}/portfolio/${project.slug}`}
          className="group flex flex-col p-7 md:p-9 rounded-2xl bg-white hover:shadow-[0px_12px_32px_rgba(43,52,56,0.06)] transition-all duration-300 ring-1 ring-transparent hover:ring-[#c7d3ff]/50"
        >
          <div className="flex items-start gap-4 md:gap-5 mb-5">
            {project.appIconUrl ? (
              // 앱이면 App Store 아이콘. 외부 주소(mzstatic.com)라 일반 img 로 씁니다.
              <img
                src={project.appIconUrl}
                alt={project.title}
                width={56}
                height={56}
                loading="lazy"
                className="shrink-0 w-14 h-14 rounded-xl shadow-[0_1px_3px_rgba(0,0,0,0.12)]"
              />
            ) : (
              /* 썸네일 대신 제목에서 딴 약칭 */
              <span
                aria-hidden="true"
                className="shrink-0 grid place-items-center w-14 h-14 rounded-xl bg-[#f1f4f7] text-[#586065] font-mono font-bold text-base tracking-tight group-hover:bg-[#dbe1ff] group-hover:text-[#0048bf] transition-colors"
              >
                {initialsOf(project.title)}
              </span>
            )}

            <div className="min-w-0">
              <h4 className="text-xl md:text-2xl font-bold text-[#2b3438] leading-tight group-hover:text-[#0053db] transition-colors">
                {project.title}
              </h4>
              {meta && <p className="mt-1.5 text-[13px] text-[#8a949b]">{meta}</p>}
            </div>
          </div>

          {facts.length > 0 && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 mb-5 text-sm leading-normal">
              {facts.map((f) => (
                <div key={f.label} className="contents">
                  <dt className="h-fit whitespace-nowrap rounded-md bg-[#eaf0ff] px-2 py-0.5 text-xs font-bold text-[#0048bf]">
                    {f.label}
                  </dt>
                  <dd className="min-w-0 font-semibold text-[#2b3438] break-words">{f.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {project.description && (
            <p className="text-sm md:text-[0.95rem] text-[#586065] leading-relaxed line-clamp-3 mb-7">
              {project.description}
            </p>
          )}

          <div className="mt-auto flex flex-wrap gap-1.5">
            {(project.technologies ?? []).slice(0, 6).map((tech) => (
              <span
                key={tech}
                className="text-[10px] font-mono font-bold px-2 py-1 bg-[#f1f4f7] text-[#586065] rounded uppercase tracking-tight"
              >
                {tech}
              </span>
            ))}
          </div>
        </Link>
        )
      })}
    </div>
  )
}
