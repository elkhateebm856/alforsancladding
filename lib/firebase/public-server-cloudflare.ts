import 'server-only'
import { createSign } from 'node:crypto'

let cachedAccessToken: { value: string; expiresAt: number } | null = null
const BLOG_INDEX_CACHE_KEY = new Request(
  'https://www.alforsancladding.com/__runtime-cache/meta/blog-index',
)

function edgeCache() {
  return (globalThis.caches as CacheStorage & { default?: Cache }).default
}

async function readCachedBlogIndex<T>() {
  const cache = edgeCache()
  const response = cache ? await cache.match(BLOG_INDEX_CACHE_KEY) : null
  return response ? await response.json() as T : null
}

async function writeCachedBlogIndex(data: Record<string, unknown>) {
  const cache = edgeCache()
  if (!cache) return
  await cache.put(
    BLOG_INDEX_CACHE_KEY,
    new Response(JSON.stringify(data), {
      headers: { 'Cache-Control': 'public, max-age=3600' },
    }),
  )
}

function base64Url(value: string | Buffer) {
  return Buffer.from(value).toString('base64url')
}

async function getServiceAccountAccessToken() {
  const now = Math.floor(Date.now() / 1000)
  if (cachedAccessToken && cachedAccessToken.expiresAt > now + 60) {
    return cachedAccessToken.value
  }

  const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  const serviceAccount = rawServiceAccount
    ? (JSON.parse(rawServiceAccount) as {
        client_email?: string
        private_key?: string
      })
    : null
  const clientEmail =
    serviceAccount?.client_email || process.env.FIREBASE_CLIENT_EMAIL
  const privateKey =
    (serviceAccount?.private_key || process.env.FIREBASE_PRIVATE_KEY)?.replace(/\\n/g, '\n')

  if (!clientEmail || !privateKey) return null

  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = base64Url(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    }),
  )
  const unsigned = `${header}.${claims}`
  const signer = createSign('RSA-SHA256')
  signer.update(unsigned)
  const signature = signer.sign(privateKey).toString('base64url')
  const assertion = `${unsigned}.${signature}`
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })
  if (!tokenResponse.ok) {
    throw new Error(`Firebase service-account authentication failed (${tokenResponse.status})`)
  }
  const token = await tokenResponse.json() as { access_token?: string; expires_in?: number }
  if (!token.access_token) {
    throw new Error('Firebase service-account authentication returned no access token.')
  }
  cachedAccessToken = {
    value: token.access_token,
    expiresAt: now + (token.expires_in || 3600),
  }
  return token.access_token
}

async function getFirestoreRequestHeaders() {
  const accessToken = await getServiceAccountAccessToken()
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined
}

function decodeFirestoreValue(value: Record<string, unknown>): unknown {
  if ('stringValue' in value) return value.stringValue
  if ('integerValue' in value) return Number(value.integerValue)
  if ('doubleValue' in value) return Number(value.doubleValue)
  if ('booleanValue' in value) return value.booleanValue
  if ('timestampValue' in value) return value.timestampValue
  if ('nullValue' in value) return null
  if ('mapValue' in value) {
    const fields = (value.mapValue as { fields?: Record<string, Record<string, unknown>> }).fields || {}
    return Object.fromEntries(
      Object.entries(fields).map(([key, field]) => [key, decodeFirestoreValue(field)]),
    )
  }
  if ('arrayValue' in value) {
    const values = (value.arrayValue as { values?: Record<string, unknown>[] }).values || []
    return values.map((item) => decodeFirestoreValue(item))
  }
  return null
}

function decodeDocument(document: {
  name: string
  fields?: Record<string, Record<string, unknown>>
}) {
  const id = document.name.split('/').pop() || ''
  const fields = Object.fromEntries(
    Object.entries(document.fields || {}).map(([key, value]) => [key, decodeFirestoreValue(value)]),
  )
  return { id, ...fields }
}

export function isPublicFirebaseConfigured() {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'alforsancladding'
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    'AIzaSyAhfXbvUByzlmOpxWV8GypyXHKLGNjmWH4'
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID ||
    '1:872588360363:web:ab1498c51b66dd527b95ee'
  return Boolean(projectId === 'alforsancladding' && apiKey && appId)
}

async function getCloudflareDocuments(
  collectionName: string,
  status?: string,
  maxResults = 100,
  fields: string[] = [],
  offset = 0,
): Promise<Record<string, unknown>[]> {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'alforsancladding'
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    'AIzaSyAhfXbvUByzlmOpxWV8GypyXHKLGNjmWH4'
  const headers = await getFirestoreRequestHeaders()
  const hasStatus = status !== undefined
  const url = hasStatus
    ? `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery${apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''}`
    : `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collectionName}${apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''}`

  const response = await fetch(url, {
    ...(hasStatus
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: collectionName }],
              ...(fields.length > 0
                ? { select: { fields: fields.map((fieldPath) => ({ fieldPath })) } }
                : {}),
              where: {
                fieldFilter: {
                  field: { fieldPath: 'status' },
                  op: 'EQUAL',
                  value: { stringValue: status },
                },
              },
              limit: maxResults,
              ...(offset > 0 ? { offset } : {}),
            },
          }),
        }
      : headers ? { headers } : {}),
  })
  if (!response.ok) {
    throw new Error(`Firestore REST read failed (${response.status})`)
  }
  if (hasStatus) {
    const rows = await response.json() as Array<{
      document?: { name: string; fields?: Record<string, Record<string, unknown>> }
    }>
    return rows.flatMap((row) => row.document ? [decodeDocument(row.document)] : [])
  }
  const data = await response.json() as {
    documents?: Array<{ name: string; fields?: Record<string, Record<string, unknown>> }>
  }
  return (data.documents || []).map(decodeDocument)
}

export async function getPublicDocuments<T>(
  collectionName: string,
  status: string,
  maxResults = Number.MAX_SAFE_INTEGER,
  fields: string[] = [],
) {
  const batchSize = 100
  const records: Record<string, unknown>[] = []
  for (let offset = 0; offset < maxResults; offset += batchSize) {
    const batch = await getCloudflareDocuments(
      collectionName,
      status,
      Math.min(batchSize, maxResults - offset),
      fields,
      offset,
    )
    records.push(...batch)
    if (batch.length < Math.min(batchSize, maxResults - offset)) break
  }
  return records as T[]
}

export async function getPublicDocumentsAny<T>(collectionName: string) {
  return await getCloudflareDocuments(collectionName) as T[]
}

export async function getPublicDocument<T>(
  collectionName: string,
  id: string,
  preferFresh = false,
) {
  if (!preferFresh && collectionName === 'meta' && id === 'blog-index') {
    const cached = await readCachedBlogIndex<T>()
    if (cached) return cached
  }
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'alforsancladding'
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    'AIzaSyAhfXbvUByzlmOpxWV8GypyXHKLGNjmWH4'
  const headers = await getFirestoreRequestHeaders()
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collectionName}/${encodeURIComponent(id)}${apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''}`,
    headers ? { headers } : undefined,
  )
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Firestore REST read failed (${response.status})`)
  const document = decodeDocument(await response.json() as {
    name: string
    fields?: Record<string, Record<string, unknown>>
  }) as T
  if (collectionName === 'meta' && id === 'blog-index') {
    await writeCachedBlogIndex(document as Record<string, unknown>)
  }
  return document
}

function encodeFirestoreValue(value: unknown): Record<string, unknown> {
  if (value === null) return { nullValue: null }
  if (typeof value === 'boolean') return { booleanValue: value }
  if (typeof value === 'number') return Number.isInteger(value)
    ? { integerValue: String(value) }
    : { doubleValue: value }
  if (typeof value === 'string') return { stringValue: value }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map((item) => encodeFirestoreValue(item)) } }
  }
  if (typeof value === 'object') {
    return {
      mapValue: {
        fields: Object.fromEntries(
          Object.entries(value as Record<string, unknown>)
            .filter(([, item]) => item !== undefined)
            .map(([key, item]) => [key, encodeFirestoreValue(item)]),
        ),
      },
    }
  }
  return { stringValue: String(value) }
}

export async function setPublicDocument(collectionName: string, id: string, data: Record<string, unknown>) {
  if (collectionName === 'meta' && id === 'blog-index') {
    await writeCachedBlogIndex({ id, ...data })
  }
  const headers = await getFirestoreRequestHeaders()
  if (!headers) return false
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'alforsancladding'
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    'AIzaSyAhfXbvUByzlmOpxWV8GypyXHKLGNjmWH4'
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collectionName}/${encodeURIComponent(id)}${apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        fields: Object.fromEntries(
          Object.entries(data)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [key, encodeFirestoreValue(value)]),
        ),
      }),
    },
  )
  if (!response.ok) {
    throw new Error(`Firestore REST write failed (${response.status})`)
  }
  return true
}
