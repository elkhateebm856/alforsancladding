import { buildSitemapXml } from '@/lib/sitemap'
import { getPublishedArticlesForSitemap } from '@/lib/content-store'

export const dynamic = 'force-dynamic'

function sitemapHeaders() {
  return {
    'Content-Type': 'application/xml; charset=utf-8',
    'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
  }
}

export async function GET() {
  try {
    const articles = await getPublishedArticlesForSitemap()
    return new Response(buildSitemapXml(articles, []), {
      status: 200,
      headers: sitemapHeaders(),
    })
  } catch (error) {
    console.error('Sitemap generation failed:', error)
    return new Response('Sitemap generation failed.', {
      status: 500,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Edge-Cacheable': 'false',
      },
    })
  }
}
