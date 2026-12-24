import 'server-only'
import { createSign } from 'node:crypto'

let cachedAccessToken: { value: string; expiresAt: number } | null = null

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
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID
  return Boolean(projectId === 'alforsancladding' && apiKey && appId)
}

async function getCloudflareDocuments(
  collectionName: string,
  status?: string,
  maxResults = 100,
  fields: string[] = [],
): Promise<Record<string, unknown>[]> {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'alforsancladding'
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY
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
                ? { projection: { fields: fields.map((fieldPath) => ({ fieldPath })) } }
                : {}),
              where: {
                fieldFilter: {
                  field: { fieldPath: 'status' },
                  op: 'EQUAL',
                  value: { stringValue: status },
                },
              },
              limit: maxResults,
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
  maxResults = 100,
  fields: string[] = [],
) {
  return await getCloudflareDocuments(collectionName, status, maxResults, fields) as T[]
}

export async function getPublicDocumentsAny<T>(collectionName: string) {
  return await getCloudflareDocuments(collectionName) as T[]
}

export async function getPublicDocument<T>(collectionName: string, id: string) {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'alforsancladding'
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY
  const headers = await getFirestoreRequestHeaders()
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collectionName}/${encodeURIComponent(id)}${apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''}`,
    headers ? { headers } : undefined,
  )
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Firestore REST read failed (${response.status})`)
  return decodeDocument(await response.json() as {
    name: string
    fields?: Record<string, Record<string, unknown>>
  }) as T
}
