import { NextRequest, NextResponse } from 'next/server'

const GITHUB_RAW_BASE =
  'https://raw.githubusercontent.com/leonardo204/Portfolio/main/projects'

const ALLOWED_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.ico',
])

// 원본을 그대로 내보내므로 브라우저와 전송망이 오래 보관하도록 합니다(7일, 이후 하루 동안 보관본 우선).
const CACHE_CONTROL = 'public, max-age=604800, s-maxage=604800, stale-while-revalidate=86400'

/**
 * GitHub 이미지 프록시
 * GET /api/v1/portfolio/image?slug=wander&path=images/01_home_main.png&w=400
 *
 * Cloudflare Workers 에서는 sharp 를 쓸 수 없어 크기 조정과 WebP 변환을 하지 않습니다.
 * 입력 검사는 그대로 두고 원본 이미지를 원래 Content-Type 으로 돌려줍니다.
 * w 값은 예전 주소와 호환되도록 받기만 하고 쓰지 않습니다.
 */
export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get('slug')
  const path = req.nextUrl.searchParams.get('path')

  if (!slug || !path) {
    return NextResponse.json({ error: 'slug and path required' }, { status: 400 })
  }

  // path traversal 방지
  if (path.includes('..') || path.startsWith('/')) {
    return NextResponse.json({ error: 'invalid path' }, { status: 400 })
  }

  // 허용 확장자 검사
  const ext = path.substring(path.lastIndexOf('.')).toLowerCase()
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return NextResponse.json({ error: 'unsupported file type' }, { status: 400 })
  }

  const url = `${GITHUB_RAW_BASE}/${encodeURIComponent(slug)}/${path}`

  try {
    const res = await fetch(url, { next: { revalidate: 86400 } })
    if (!res.ok) {
      return new NextResponse(null, { status: 404 })
    }

    return new NextResponse(await res.arrayBuffer(), {
      headers: {
        'Content-Type': res.headers.get('content-type') || 'image/png',
        'Cache-Control': CACHE_CONTROL,
      },
    })
  } catch {
    return new NextResponse(null, { status: 502 })
  }
}
