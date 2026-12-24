import { buildSitemapXml } from '@/lib/sitemap'
import { getPublishedArticlesForSitemap } from '@/lib/content-store'

export const dynamic = 'force-dynamic'

let lastSuccessfulSitemap: string | null = null

function sitemapHeaders() {
  return {
    'Content-Type': 'application/xml; charset=utf-8',
    'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
  }
}

async function getCachedSitemap(requestUrl: string) {
  if (lastSuccessfulSitemap) return lastSuccessfulSitemap
  const cache = (globalThis.caches as CacheStorage & { default?: Cache }).default
  if (!cache) return null
  const key = new Request(new URL('/sitemap.xml?cache=last-successful', requestUrl))
  const cached = await cache.match(key)
  return cached ? cached.text() : null
}

export async function GET(request: Request) {
  try {
    const articles = await getPublishedArticlesForSitemap()
    const sitemap = buildSitemapXml(articles, [])
    lastSuccessfulSitemap = sitemap
    const cache = (globalThis.caches as CacheStorage & { default?: Cache }).default
    if (cache) {
      const key = new Request(new URL('/sitemap.xml?cache=last-successful', request.url))
      await cache.put(key, new Response(sitemap, { headers: sitemapHeaders() }))
    }
    return new Response(sitemap, {
      status: 200,
      headers: sitemapHeaders(),
    })
  } catch (error) {
    console.error('Sitemap generation failed:', error)
    const sitemap = await getCachedSitemap(request.url)
    return new Response(sitemap || buildSitemapXml([], []), {
      status: 200,
      headers: {
        ...sitemapHeaders(),
        ...(sitemap ? {} : { 'X-Edge-Cacheable': 'false' }),
      },
    })
  }
}
