import { revalidatePath } from 'next/cache'
import { refreshBlogIndex } from '@/lib/content-store'

const STALE_CACHE_PARAM = '__edge_stale'

function edgeCache() {
  return (globalThis.caches as CacheStorage & { default?: Cache }).default
}

export async function revalidateSitemap(origin: string) {
  revalidatePath('/sitemap.xml')
  revalidatePath('/api/sitemap.xml')

  const cache = edgeCache()
  if (!cache) {
    if (process.env.NEXT_DEPLOY_TARGET === 'cloudflare') {
      throw new Error('Cloudflare Cache API is unavailable.')
    }
    return
  }

  const paths = ['/sitemap.xml', '/api/sitemap.xml']
  await Promise.all(paths.flatMap((pathname) => {
    const url = new URL(pathname, origin)
    const staleUrl = new URL(url)
    staleUrl.searchParams.set(STALE_CACHE_PARAM, '1')
    return [
      cache.delete(new Request(url)),
      cache.delete(new Request(staleUrl)),
    ]
  }))
}

export async function revalidateArticleViews(slug: string, origin: string) {
  const articlePath = `/blog/${encodeURIComponent(slug)}`
  revalidatePath('/blog')
  revalidatePath(articlePath)
  revalidatePath('/sitemap.xml')
  revalidatePath('/api/sitemap.xml')

  const cache = edgeCache()
  const purgeCache = async () => {
    if (!cache) {
      if (process.env.NEXT_DEPLOY_TARGET === 'cloudflare') {
        throw new Error('Cloudflare Cache API is unavailable.')
      }
      return
    }

    const paths = [
      '/blog',
      '/blog/',
      articlePath,
      `${articlePath}/`,
      '/sitemap.xml',
      '/api/sitemap.xml',
    ]
    await Promise.all(paths.flatMap((pathname) => {
      const url = new URL(pathname, origin)
      const staleUrl = new URL(url)
      staleUrl.searchParams.set(STALE_CACHE_PARAM, '1')
      return [
        cache.delete(new Request(url)),
        cache.delete(new Request(staleUrl)),
      ]
    }))
  }

  const tasks: Promise<unknown>[] = [purgeCache()]
  if (process.env.NEXT_DEPLOY_TARGET === 'cloudflare') {
    tasks.push(refreshBlogIndex())
  }
  const results = await Promise.allSettled(tasks)
  const errors = results.flatMap((result) =>
    result.status === 'rejected' ? [result.reason] : [],
  )
  if (errors.length > 0) {
    errors.forEach((error) => console.error('Article view invalidation failed:', error))
    throw new Error('Failed to refresh article views and purge the Cloudflare cache.')
  }
}
