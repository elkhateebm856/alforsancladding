import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getAdminSession } from '@/lib/firebase/admin-auth'
import { refreshBlogIndex } from '@/lib/content-store'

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

  revalidatePath('/blog')
  revalidatePath(`/blog/${encodeURIComponent(slug)}`)
  revalidatePath('/sitemap.xml')
  revalidatePath('/api/sitemap.xml')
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
