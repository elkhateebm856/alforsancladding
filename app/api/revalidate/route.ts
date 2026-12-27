import { NextRequest, NextResponse } from 'next/server'
import { revalidateArticleViews } from '@/lib/article-cache'
import { getAdminSession } from '@/lib/firebase/admin-auth'

export const runtime = 'nodejs'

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

  try {
    await revalidateArticleViews(slug, request.nextUrl.origin)
  } catch (error) {
    console.error('Article view revalidation failed:', error)
    return NextResponse.json(
      { error: 'تعذر تحديث المقالات أو مسح كاش الصفحات من Cloudflare.' },
      { status: 500 },
    )
  }

  return NextResponse.json({ ok: true, slug })
}
