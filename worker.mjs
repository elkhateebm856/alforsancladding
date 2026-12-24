import openNextWorker from './.open-next/worker.js'

const STALE_CACHE_PARAM = '__edge_stale'

function isPageCacheable(request) {
  if (request.method !== 'GET') return false
  const { pathname } = new URL(request.url)
  return pathname === '/blog' ||
    pathname === '/sitemap.xml' ||
    /^\/blog\/[^/]+\/?$/.test(pathname)
}

function cacheKeys(request) {
  const url = new URL(request.url)
  url.search = ''
  url.hash = ''
  const primary = new Request(url)
  const staleUrl = new URL(url)
  staleUrl.searchParams.set(STALE_CACHE_PARAM, '1')
  return { primary, stale: new Request(staleUrl) }
}

function withCacheStatus(response, status) {
  const headers = new Headers(response.headers)
  headers.delete('X-Edge-Cacheable')
  headers.set('X-Edge-Cache', status)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

async function storeSuccessfulResponse(cache, keys, response) {
  const cacheControl = response.headers.get('Cache-Control') || ''
  if (
    !response.ok ||
    response.headers.get('X-Edge-Cacheable') === 'false' ||
    !cacheControl.includes('s-maxage=')
  ) return

  await cache.put(keys.primary, response.clone())

  const staleResponse = response.clone()
  const staleHeaders = new Headers(staleResponse.headers)
  staleHeaders.set('Cache-Control', 'public, max-age=604800')
  await cache.put(
    keys.stale,
    new Response(staleResponse.body, {
      status: staleResponse.status,
      statusText: staleResponse.statusText,
      headers: staleHeaders,
    }),
  )
}

async function fetchAndStore(request, env, ctx, cache, keys) {
  const response = await openNextWorker.fetch(request, env, ctx)
  try {
    await storeSuccessfulResponse(cache, keys, response)
  } catch (error) {
    console.error('Edge page cache write failed:', error)
  }
  return withCacheStatus(response, 'MISS')
}

const worker = {
  async fetch(request, env, ctx) {
    if (!isPageCacheable(request) || !globalThis.caches?.default) {
      return openNextWorker.fetch(request, env, ctx)
    }

    const cache = caches.default
    const keys = cacheKeys(request)
    try {
      const cachedResponse = await cache.match(keys.primary)
      if (cachedResponse) return withCacheStatus(cachedResponse, 'HIT')

      const staleResponse = await cache.match(keys.stale)
      if (staleResponse) {
        ctx.waitUntil(fetchAndStore(request, env, ctx, cache, keys).catch((error) => {
          console.error('Edge stale-while-revalidate failed:', error)
        }))
        return withCacheStatus(staleResponse, 'STALE')
      }
    } catch (error) {
      console.error('Edge page cache read failed:', error)
    }

    return fetchAndStore(request, env, ctx, cache, keys)
  },
}

export default worker
