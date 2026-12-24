import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getAdminSession } from '@/lib/firebase/admin-auth'
import { refreshBlogIndex } from '@/lib/content-store'

export const runtime = 'nodejs'

async function purgeEdgePageCache(origin: string, pathname: string) {
  const cache = (globalThis.caches as CacheStorage & { default?: Cache }).default
  if (!cache) throw new Error('Cloudflare Cache API is unavailable.')

  const primaryUrl = new URL(pathname, origin)
  await cache.delete(new Request(primaryUrl))
}

export async function POST(request: NextRequest) {
  const token = process.env.REVALIDATE_TOKEN
  const suppliedToken = request.headers.get('x-revalidate-token')
  const authorizedByToken =
    Boolean(token) && Boolean(suppliedToken) && suppliedToken === token
  const authorizedByAdmin = await getAdminSession()

  if (!authorizedByToken && !authorizedByAdmin) {
    return NextResponse.json({ error: 'غير مصرح.' }, { status: 401 })
  }

  const body = await request.json().catch(() => null) as { slug?: unknown } | null
  const slug = typeof body?.slug === 'string' ? body.slug.trim() : ''
  if (!slug) {
    return NextResponse.json({ error: 'slug مطلوب.' }, { status: 400 })
  }

  revalidatePath('/blog')
  revalidatePath(`/blog/${encodeURIComponent(slug)}`)
  revalidatePath('/sitemap.xml')
  revalidatePath('/api/sitemap.xml')
  try {
    await Promise.all([
      purgeEdgePageCache(request.nextUrl.origin, `/blog/${encodeURIComponent(slug)}`),
      purgeEdgePageCache(request.nextUrl.origin, '/blog'),
      purgeEdgePageCache(request.nextUrl.origin, '/sitemap.xml'),
    ])
  } catch (error) {
    console.error('Edge page cache purge failed:', error)
    return NextResponse.json(
      { error: 'تعذر مسح كاش الصفحات من Cloudflare.' },
      { status: 500 },
    )
  }
  try {
    await refreshBlogIndex()
  } catch (error) {
    console.error('Blog index refresh failed:', error)
    return NextResponse.json(
      { error: 'تعذر تحديث فهرس المقالات. تحقق من صلاحيات Firebase Admin في بيئة Worker.' },
      { status: 500 },
    )
  }

  return NextResponse.json({ ok: true, slug })
}
