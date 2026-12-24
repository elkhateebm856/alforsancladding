import { buildSitemapXml } from '@/lib/sitemap'
import { getPublishedArticlesForSitemap, getPublishedPages } from '@/lib/content-store'

export const revalidate = 86400

export async function GET() {
  try {
    const [articles, pages] = await Promise.all([
      getPublishedArticlesForSitemap(),
      getPublishedPages(),
    ])
    return new Response(buildSitemapXml(articles, pages), {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
      },
    })
  } catch (error) {
    console.error('Sitemap generation failed:', error)
    return new Response('Sitemap temporarily unavailable.', {
      status: 503,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
      },
    })
  }
}
