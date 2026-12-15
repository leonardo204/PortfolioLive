'use client'

import { useState, useEffect, Fragment } from 'react'
import { FolderKanban, RefreshCw, Pencil, Check, X, GitFork, Clock, Star } from 'lucide-react'

type Project = {
  id: number
  slug: string
  title: string
  description: string | null
  category: string | null
  technologies: string[]
  tags: string[]
  year: string | null
  githubUrl: string | null
  liveUrl: string | null
  appStoreUrl: string | null
  role: string | null
  roleEn: string | null
  highlight: string | null
  highlightEn: string | null
  period: string | null
  featured: boolean
  featuredOrder: number
  lastSyncedAt: string | null
  updatedAt: string
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '-'
  const d = new Date(dateStr)
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`
}

// 대표작 카드의 역할, 성과, 기간 입력 칸. 비워 두면 다음 동기화 때 README 값으로 채워진다.
type ProfileField = 'role' | 'roleEn' | 'highlight' | 'highlightEn' | 'period'
const PROFILE_FIELDS: { key: ProfileField; label: string; placeholder: string }[] = [
  { key: 'role', label: '역할', placeholder: '예: 음성 비서 서버 설계와 개발 리딩' },
  { key: 'roleEn', label: '역할(영문)', placeholder: 'e.g. Led voice assistant server design' },
  { key: 'highlight', label: '성과', placeholder: '예: 셋톱박스 300만 대 상용 적용' },
  { key: 'highlightEn', label: '성과(영문)', placeholder: 'e.g. Shipped to 3M set-top boxes' },
  { key: 'period', label: '기간', placeholder: '예: 2024.03 ~ 현재' },
]
const EMPTY_PROFILE: Record<ProfileField, string> = {
  role: '',
  roleEn: '',
  highlight: '',
  highlightEn: '',
  period: '',
}

const CATEGORY_OPTIONS = [
  'AI/ML',
  'Backend',
  'Frontend',
  'Fullstack',
  'DevOps',
  'Mobile',
  'Embedded',
  'Open Source',
  'Other',
]

export default function AdminProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [filterCategory, setFilterCategory] = useState<string>('')
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editDesc, setEditDesc] = useState<string>('')
  const [editCategory, setEditCategory] = useState<string>('')
  const [editLiveUrl, setEditLiveUrl] = useState<string>('')
  const [editIsLive, setEditIsLive] = useState<boolean>(false)
  const [editAppStoreUrl, setEditAppStoreUrl] = useState<string>('')
  const [editFeatured, setEditFeatured] = useState<boolean>(false)
  const [editFeaturedOrder, setEditFeaturedOrder] = useState<string>('0')
  const [editProfile, setEditProfile] = useState<Record<ProfileField, string>>(EMPTY_PROFILE)
  const [savingId, setSavingId] = useState<number | null>(null)
  const [error, setError] = useState<string>('')
  const [syncMessage, setSyncMessage] = useState<string>('')

  useEffect(() => {
    fetchProjects()
  }, [])

  async function fetchProjects() {
    setLoading(true)
    try {
      const res = await fetch('/api/v1/admin/projects')
      if (res.ok) {
        const data = await res.json()
        setProjects(data)
      } else {
        setError('데이터를 불러오는 중 오류가 발생했습니다.')
      }
    } catch {
      setError('데이터를 불러오는 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }

  async function handleSync() {
    setSyncing(true)
    setSyncMessage('')
    setError('')
    try {
      const res = await fetch('/api/v1/github/sync', {
        method: 'POST',
      })

      if (res.ok) {
        setSyncMessage('GitHub 동기화가 백그라운드에서 시작되었습니다. 약 1분 후 자동으로 목록을 갱신합니다.')
        setTimeout(() => {
          setSyncMessage('')
          fetchProjects()
        }, 60000)
      } else {
        const data = await res.json().catch(() => ({}))
        setError(data?.error || 'GitHub 동기화 요청 실패')
      }
    } catch {
      setError('GitHub 동기화 요청 중 오류가 발생했습니다.')
    } finally {
      setSyncing(false)
    }
  }

  async function handleSave(project: Project) {
    setSavingId(project.id)
    setError('')
    try {
      // tags 처리: 기존 tags에서 'live' 제거 후, editIsLive이면 추가
      const baseTags = (project.tags ?? []).filter((t) => t !== 'live')
      const newTags = editIsLive ? [...baseTags, 'live'] : baseTags

      // 역할, 성과, 기간도 주소 칸처럼 값이 바뀐 칸만 보낸다.
      const profileChanges: Partial<Record<ProfileField, string | null>> = {}
      for (const { key } of PROFILE_FIELDS) {
        const next = editProfile[key].trim()
        if (next !== (project[key] ?? '')) profileChanges[key] = next || null
      }

      const res = await fetch('/api/v1/admin/projects', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: project.id,
          description: editDesc,
          category: editCategory,
          // 주소 칸은 값이 실제로 바뀐 경우에만 보낸다.
          // 화면을 열어 둔 사이에 다른 곳에서 채워진 값을 저장 한 번으로
          // 지워 버리는 일을 막는다.
          ...(editLiveUrl.trim() !== (project.liveUrl ?? '') && {
            liveUrl: editLiveUrl.trim() || null,
          }),
          ...(editAppStoreUrl.trim() !== (project.appStoreUrl ?? '') && {
            appStoreUrl: editAppStoreUrl.trim() || null,
          }),
          featured: editFeatured,
          featuredOrder: Number(editFeaturedOrder) || 0,
          tags: newTags,
          ...profileChanges,
        }),
      })

      if (!res.ok) {
        const data = await res.json()
        setError(data.error || '저장 실패')
        return
      }

      setProjects((prev) =>
        prev.map((p) =>
          p.id === project.id
            ? {
                ...p,
                description: editDesc,
                category: editCategory || null,
                liveUrl: editLiveUrl || null,
                appStoreUrl: editAppStoreUrl || null,
                featured: editFeatured,
                featuredOrder: Number(editFeaturedOrder) || 0,
                tags: newTags,
                ...profileChanges,
              }
            : p
        )
      )
      setEditingId(null)
    } catch {
      setError('프로젝트 저장 중 오류가 발생했습니다.')
    } finally {
      setSavingId(null)
    }
  }

  function startEdit(project: Project) {
    setEditingId(project.id)
    setEditDesc(project.description ?? '')
    setEditCategory(project.category ?? '')
    setEditLiveUrl(project.liveUrl ?? '')
    setEditIsLive((project.tags ?? []).includes('live'))
    setEditAppStoreUrl(project.appStoreUrl ?? '')
    setEditFeatured(project.featured)
    setEditFeaturedOrder(String(project.featuredOrder ?? 0))
    setEditProfile({
      role: project.role ?? '',
      roleEn: project.roleEn ?? '',
      highlight: project.highlight ?? '',
      highlightEn: project.highlightEn ?? '',
      period: project.period ?? '',
    })
  }

  function cancelEdit() {
    setEditingId(null)
    setEditDesc('')
    setEditCategory('')
    setEditLiveUrl('')
    setEditIsLive(false)
    setEditAppStoreUrl('')
    setEditFeatured(false)
    setEditFeaturedOrder('0')
    setEditProfile(EMPTY_PROFILE)
  }

  // 카테고리 목록 (DB에 있는 것 + 기본값)
  const allCategories = Array.from(
    new Set([
      ...CATEGORY_OPTIONS,
      ...projects.map((p) => p.category).filter(Boolean) as string[],
    ])
  ).sort()

  const filtered = projects.filter((p) => {
    const matchCat = filterCategory ? p.category === filterCategory : true
    const matchSearch = searchQuery
      ? p.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (p.description ?? '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.technologies.some((t) =>
          t.toLowerCase().includes(searchQuery.toLowerCase())
        )
      : true
    return matchCat && matchSearch
  })

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center">
        <div className="text-[#abb3b9] text-sm">로딩 중...</div>
      </div>
    )
  }

  return (
    <div className="p-8">
      {/* 헤더 */}
      <div className="mb-8">
        <div className="flex items-center gap-2 text-xs text-[#586065] mb-4">
          <span className="uppercase tracking-widest">Admin</span>
          <span className="text-[#abb3b9]">/</span>
          <span className="text-[#0053db] uppercase tracking-widest">프로젝트</span>
        </div>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-[#2b3438]">프로젝트 관리</h1>
            <p className="text-sm text-[#586065] mt-1">
              {projects.length}개 프로젝트 · GitHub에서 자동 동기화됩니다
            </p>
          </div>
          <button
            onClick={handleSync}
            disabled={syncing}
            className="flex items-center gap-2 px-4 py-2 bg-[#f1f4f7] hover:bg-[#eaeef2] disabled:bg-[#eaeef2] text-[#2b3438] text-sm font-medium rounded-md transition-colors"
          >
            <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} />
            {syncing ? '동기화 중...' : 'GitHub Sync'}
          </button>
        </div>
      </div>

      {/* 알림 */}
      {error && (
        <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-md">
          <p className="text-sm text-red-600">{error}</p>
        </div>
      )}
      {syncMessage && (
        <div className="mb-4 px-4 py-3 bg-blue-50 border border-blue-200 rounded-md">
          <p className="text-sm text-blue-600">{syncMessage}</p>
        </div>
      )}

      {/* 필터/검색 */}
      <div className="mb-6 flex items-center gap-3">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="제목, 설명, 기술스택 검색..."
          className="flex-1 px-3 py-2 bg-[#f8f9fb] border border-[#eaeef2] rounded-md text-sm text-[#2b3438] placeholder-[#abb3b9] focus:outline-none focus:ring-1 focus:ring-[#0053db]"
        />
        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          className="px-3 py-2 bg-[#f8f9fb] border border-[#eaeef2] rounded-md text-sm text-[#586065] focus:outline-none focus:ring-1 focus:ring-[#0053db]"
        >
          <option value="">전체 카테고리</option>
          {allCategories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
        <span className="text-xs text-[#586065] whitespace-nowrap">
          {filtered.length}개 표시
        </span>
      </div>

      {/* 테이블 */}
      <div className="bg-white rounded-lg border border-[#eaeef2] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <FolderKanban className="mx-auto mb-3 text-[#abb3b9]" size={40} />
            <p className="text-[#586065] text-sm">표시할 프로젝트가 없습니다.</p>
            <p className="text-[#abb3b9] text-xs mt-1">
              GitHub Sync 버튼을 클릭하거나 검색 조건을 변경하세요.
            </p>
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-[#eaeef2] bg-[#f1f4f7]/50">
                <th className="text-left px-4 py-3 text-xs font-medium text-[#586065] uppercase tracking-wider w-[30%]">
                  제목
                </th>
                <th className="text-left px-4 py-3 text-xs font-medium text-[#586065] uppercase tracking-wider w-[15%]">
                  카테고리
                </th>
                <th className="text-left px-4 py-3 text-xs font-medium text-[#586065] uppercase tracking-wider w-[25%]">
                  기술 스택
                </th>
                <th className="text-left px-4 py-3 text-xs font-medium text-[#586065] uppercase tracking-wider w-[10%]">
                  연도
                </th>
                <th className="text-left px-4 py-3 text-xs font-medium text-[#586065] uppercase tracking-wider w-[12%]">
                  마지막 동기화
                </th>
                <th className="text-right px-4 py-3 text-xs font-medium text-[#586065] uppercase tracking-wider w-[8%]">
                  작업
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((project) => (
                <Fragment key={project.id}>
                  <tr
                    className="border-b border-[#eaeef2] hover:bg-[#f1f4f7]/50 transition-colors"
                  >
                    <td className="px-4 py-4">
                      <div className="flex items-start gap-2">
                        <div>
                          <p className="text-sm font-medium text-[#2b3438] flex items-center gap-1.5">
                            {project.featured && (
                              <Star
                                size={13}
                                className="text-[#0053db] fill-[#0053db] shrink-0"
                                aria-label={`대표 프로젝트 ${project.featuredOrder}번`}
                              />
                            )}
                            {project.title}
                            {project.appStoreUrl && (
                              <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 bg-[#dbe1ff] text-[#0048bf] rounded shrink-0">
                                App Store
                              </span>
                            )}
                          </p>
                          {editingId !== project.id && project.description && (
                            <p className="text-xs text-[#586065] mt-0.5 line-clamp-2">
                              {project.description}
                            </p>
                          )}
                          {editingId !== project.id && !project.description && (
                            <p className="text-xs text-[#abb3b9] mt-0.5 italic">
                              설명 없음
                            </p>
                          )}
                        </div>
                        {project.githubUrl && (
                          <a
                            href={project.githubUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-0.5 text-[#abb3b9] hover:text-[#586065] transition-colors shrink-0"
                            title="GitHub에서 보기"
                          >
                            <GitFork size={14} />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      {editingId !== project.id ? (
                        project.category ? (
                          <span className="text-xs px-2 py-1 bg-blue-50 text-blue-600 rounded-full">
                            {project.category}
                          </span>
                        ) : (
                          <span className="text-xs text-[#abb3b9] italic">미분류</span>
                        )
                      ) : null}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-1">
                        {project.technologies.slice(0, 4).map((tech) => (
                          <span
                            key={tech}
                            className="text-[10px] px-1.5 py-0.5 bg-[#eaeef2] text-[#586065] rounded"
                          >
                            {tech}
                          </span>
                        ))}
                        {project.technologies.length > 4 && (
                          <span className="text-[10px] text-[#abb3b9]">
                            +{project.technologies.length - 4}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-sm text-[#586065]">
                      {project.year ?? '-'}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-1 text-xs text-[#abb3b9]">
                        <Clock size={11} />
                        <span>{formatDate(project.lastSyncedAt)}</span>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-right">
                      {editingId !== project.id && (
                        <button
                          onClick={() => startEdit(project)}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-[#f1f4f7] hover:bg-[#eaeef2] text-[#586065] text-xs font-medium rounded-md transition-colors ml-auto"
                        >
                          <Pencil size={12} />
                          수정
                        </button>
                      )}
                    </td>
                  </tr>

                  {/* 인라인 편집 행 */}
                  {editingId === project.id && (
                    <tr
                      key={`edit-${project.id}`}
                      className="bg-[#dbe1ff]/10 border-b border-[#0053db]/10"
                    >
                      <td colSpan={6} className="px-4 py-4">
                        <div className="space-y-3">
                          <p className="text-xs font-semibold text-[#0053db] uppercase tracking-wider">
                            {project.title} 편집
                          </p>
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs font-medium text-[#586065] mb-1 uppercase tracking-wider">
                                카테고리
                              </label>
                              <select
                                value={editCategory}
                                onChange={(e) => setEditCategory(e.target.value)}
                                className="w-full px-3 py-2 bg-[#f8f9fb] border border-[#eaeef2] rounded-md text-sm text-[#2b3438] focus:outline-none focus:ring-1 focus:ring-[#0053db]"
                              >
                                <option value="">미분류</option>
                                {allCategories.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-[#586065] mb-1 uppercase tracking-wider">
                                Live URL
                              </label>
                              <input
                                type="text"
                                value={editLiveUrl}
                                onChange={(e) => setEditLiveUrl(e.target.value)}
                                placeholder="https://example.com"
                                className="w-full px-3 py-2 bg-[#f8f9fb] border border-[#eaeef2] rounded-md text-sm text-[#2b3438] placeholder-[#abb3b9] focus:outline-none focus:ring-1 focus:ring-[#0053db]"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs font-medium text-[#586065] mb-1 uppercase tracking-wider">
                              App Store 주소
                            </label>
                            <input
                              type="text"
                              value={editAppStoreUrl}
                              onChange={(e) => setEditAppStoreUrl(e.target.value)}
                              placeholder="https://apps.apple.com/kr/app/..."
                              className="w-full px-3 py-2 bg-[#f8f9fb] border border-[#eaeef2] rounded-md text-sm text-[#2b3438] placeholder-[#abb3b9] focus:outline-none focus:ring-1 focus:ring-[#0053db]"
                            />
                            <p className="text-[11px] text-[#abb3b9] mt-1">
                              주소를 넣으면 첫 화면 &lsquo;App Store 출시&rsquo; 묶음에 나오고, 소개 문구의 앱 개수도 함께 늘어납니다.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-3 py-3 bg-white rounded-md border border-[#eaeef2]">
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                id={`featured-${project.id}`}
                                checked={editFeatured}
                                onChange={(e) => setEditFeatured(e.target.checked)}
                                className="w-4 h-4 rounded border-[#eaeef2] text-[#0053db] focus:ring-[#0053db]"
                              />
                              <label
                                htmlFor={`featured-${project.id}`}
                                className="text-xs font-medium text-[#586065] uppercase tracking-wider cursor-pointer select-none"
                              >
                                대표 프로젝트 (첫 화면 맨 위에 크게 노출)
                              </label>
                            </div>
                            {editFeatured && (
                              <div className="flex items-center gap-2">
                                <label
                                  htmlFor={`featured-order-${project.id}`}
                                  className="text-xs font-medium text-[#586065] uppercase tracking-wider"
                                >
                                  노출 순서
                                </label>
                                <input
                                  id={`featured-order-${project.id}`}
                                  type="number"
                                  min={0}
                                  max={999}
                                  value={editFeaturedOrder}
                                  onChange={(e) => setEditFeaturedOrder(e.target.value)}
                                  className="w-20 px-2 py-1.5 bg-[#f8f9fb] border border-[#eaeef2] rounded-md text-sm text-[#2b3438] focus:outline-none focus:ring-1 focus:ring-[#0053db]"
                                />
                                <span className="text-[11px] text-[#abb3b9]">작은 값이 먼저</span>
                              </div>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            {PROFILE_FIELDS.map(({ key, label, placeholder }) => (
                              <div key={key}>
                                <label
                                  htmlFor={`${key}-${project.id}`}
                                  className="block text-xs font-medium text-[#586065] mb-1 uppercase tracking-wider"
                                >
                                  {label}
                                </label>
                                <input
                                  id={`${key}-${project.id}`}
                                  type="text"
                                  value={editProfile[key]}
                                  onChange={(e) =>
                                    setEditProfile((prev) => ({ ...prev, [key]: e.target.value }))
                                  }
                                  placeholder={placeholder}
                                  className="w-full px-3 py-2 bg-[#f8f9fb] border border-[#eaeef2] rounded-md text-sm text-[#2b3438] placeholder-[#abb3b9] focus:outline-none focus:ring-1 focus:ring-[#0053db]"
                                />
                              </div>
                            ))}
                          </div>
                          <p className="text-[11px] text-[#abb3b9] -mt-1">
                            역할, 성과, 기간은 대표작 카드에 나옵니다. 비워 두면 다음 동기화 때 README 값으로 채워집니다.
                          </p>

                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              id={`live-tag-${project.id}`}
                              checked={editIsLive}
                              onChange={(e) => setEditIsLive(e.target.checked)}
                              className="w-4 h-4 rounded border-[#eaeef2] text-[#0053db] focus:ring-[#0053db]"
                            />
                            <label
                              htmlFor={`live-tag-${project.id}`}
                              className="text-xs font-medium text-[#586065] uppercase tracking-wider cursor-pointer select-none"
                            >
                              Live 태그 (현재 운영 중인 실서비스)
                            </label>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-[#586065] mb-1 uppercase tracking-wider">
                              설명
                            </label>
                            <textarea
                              value={editDesc}
                              onChange={(e) => setEditDesc(e.target.value)}
                              placeholder="프로젝트 설명을 입력하세요"
                              rows={3}
                              className="w-full px-3 py-2 bg-[#f8f9fb] border border-[#eaeef2] rounded-md text-sm text-[#2b3438] placeholder-[#abb3b9] focus:outline-none focus:ring-1 focus:ring-[#0053db] resize-none"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => handleSave(project)}
                              disabled={savingId === project.id}
                              className="flex items-center gap-1.5 px-4 py-2 bg-[#0053db] hover:bg-[#0048bf] disabled:bg-[#eaeef2] text-white text-sm font-medium rounded-md transition-colors"
                            >
                              <Check size={14} />
                              {savingId === project.id ? '저장 중...' : '저장'}
                            </button>
                            <button
                              onClick={cancelEdit}
                              className="flex items-center gap-1.5 px-4 py-2 bg-[#f1f4f7] hover:bg-[#eaeef2] text-[#586065] text-sm font-medium rounded-md transition-colors"
                            >
                              <X size={14} />
                              취소
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
