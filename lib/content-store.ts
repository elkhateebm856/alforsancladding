import 'server-only'
import type { DocumentData, QueryDocumentSnapshot } from 'firebase-admin/firestore'
import { blogPosts as legacyBlogPosts } from '@/data/blog'
import { testimonials as legacyTestimonials } from '@/data/testimonials'
import { isFirebaseAdminConfigured } from '@/lib/firebase/admin-config'
import { getAdminDb } from '@/lib/firebase/admin-runtime'
import { sanitizeArticleHtml } from '@/lib/content-sanitize'
import { getArticleSlugAliases } from '@/lib/slug'

function findArticleBySlug<T extends { id?: string; slug?: string; title?: string }>(
  articles: T[],
  slug: string,
): T | undefined {
  let requested: string
  try {
    requested = decodeURIComponent(slug).normalize('NFKC').toLowerCase()
  } catch {
    requested = slug.normalize('NFKC').toLowerCase()
  }
  return articles.find((article) => {
    const aliases = getArticleSlugAliases(
      String(article.slug || article.id || ''),
      String(article.title || ''),
    )
    if (aliases.includes(requested)) return true
    return aliases.some((alias) =>
      requested.length >= 8 && (
        alias.includes(requested) ||
        requested.includes(alias)
      ),
    )
  })
}
import {
  getPublicDocument,
  getPublicDocuments,
  getPublicDocumentsAny,
  isPublicFirebaseConfigured,
  setPublicDocument,
} from '@/lib/firebase/public-server'

export type ArticleStatus = 'draft' | 'published' | 'deleted'
export type TestimonialStatus =
  | 'pending'
  | 'approved'
  | 'hidden'
  | 'rejected'
  | 'deleted'

export interface ArticleRecord {
  id: string
  slug: string
  title: string
  excerpt: string
  content: string
  image: string
  imageAlt?: string
  date: string
  publishedAt?: unknown
  author: string
  authorAccentClass?: string
  category?: string
  tags?: string[]
  seoTitle?: string
  seoDescription?: string
  keywords?: string[]
  status: ArticleStatus
  source?: 'legacy' | 'firestore'
  [key: string]: unknown
}

export interface ContentPageRecord {
  id: string
  slug: string
  title: string
  excerpt: string
  content: string
  seoTitle?: string
  seoDescription?: string
  keywords?: string[]
  status: 'draft' | 'published' | 'deleted'
  date?: string
  updatedAt?: unknown
  [key: string]: unknown
}

export interface TestimonialRecord {
  id: string
  name: string
  title?: string
  position: string
  company: string
  text: string
  rating: number
  sourcePath?: string
  image?: string
  status: TestimonialStatus
  [key: string]: unknown
}

function toPlainRecord<T extends Record<string, unknown>>(
  snapshot: QueryDocumentSnapshot<DocumentData>,
): T {
  const data = snapshot.data()
  const toIsoString = (value: unknown) => {
    if (
      value &&
      typeof value === 'object' &&
      'toDate' in value &&
      typeof value.toDate === 'function'
    ) {
      return (value.toDate as () => Date)().toISOString()
    }
    return value
  }

  return {
    ...data,
    id: String(data.id ?? snapshot.id),
    createdAt: toIsoString(data.createdAt),
    publishedAt: toIsoString(data.publishedAt),
    updatedAt: toIsoString(data.updatedAt),
  } as unknown as T
}

function legacyArticles(): ArticleRecord[] {
  return legacyBlogPosts.map((post) => ({
    ...post,
    id: String(post.id),
    status: 'published',
    source: 'legacy',
  }))
}

let publishedArticlesFallback: ArticleRecord[] | null = null
let sitemapArticlesFallback: ArticleRecord[] | null = null
const BLOG_INDEX_FIELDS = [
  'slug',
  'title',
  'excerpt',
  'image',
  'imageAlt',
  'date',
  'publishedAt',
  'author',
  'authorAccentClass',
  'category',
  'status',
] as const

function isNextProductionBuild() {
  return process.env.NEXT_PHASE === 'phase-production-build'
}

export async function getAdminArticles(): Promise<ArticleRecord[]> {
  const legacy = legacyArticles()
  if (!isFirebaseAdminConfigured()) return legacy

  const db = await getAdminDb()
  const snapshot = await db.collection('articles').get()
  const legacyBySlug = new Map(legacy.map((article) => [article.slug, article]))
  const firestoreArticles: ArticleRecord[] = snapshot.docs.map((doc) => {
    const record = toPlainRecord<ArticleRecord>(doc)
    const source = legacyBySlug.get(String(record.slug || doc.id))
    const merged = {
      ...(source || {}),
      ...Object.fromEntries(
        Object.entries(record).filter(([, value]) => value !== undefined),
      ),
    } as Partial<ArticleRecord>
    return {
      ...merged,
      id: record.id || doc.id,
      slug: record.slug || doc.id,
      title: record.title || source?.title || '',
      excerpt: record.excerpt || source?.excerpt || '',
      content: record.content || source?.content || '',
      image: record.image || source?.image || '',
      date: record.date || source?.date || '',
      author: record.author || source?.author || '',
      status: record.status || 'published',
      source: 'firestore' as const,
    }
  })
  const bySlug = new Map(firestoreArticles.map((article) => [article.slug, article]))

  for (const article of legacy) {
    if (!bySlug.has(article.slug)) bySlug.set(article.slug, article)
  }

  return [...bySlug.values()]
    .filter((article) => article.status !== 'deleted')
    .sort((first, second) => second.date.localeCompare(first.date))
}

async function loadPublishedArticles(): Promise<ArticleRecord[]> {
  if (isNextProductionBuild()) {
    const legacy = legacyArticles()
      .filter((article) => article.status === 'published')
      .sort((first, second) => second.date.localeCompare(first.date))
    publishedArticlesFallback = legacy
    return legacy
  }

  if (!isPublicFirebaseConfigured()) {
    if (process.env.NEXT_DEPLOY_TARGET === 'cloudflare') {
      console.error('Cloudflare Firebase variables are missing; legacy blog fallback is disabled.')
      throw new Error('Firebase public configuration is unavailable.')
    }
    const legacy = legacyArticles()
      .filter((article) => article.status === 'published')
      .sort((first, second) => second.date.localeCompare(first.date))
    publishedArticlesFallback = legacy
    return legacy
  }

  try {
    const index = await getPublicDocument<{ articles?: ArticleRecord[] }>('meta', 'blog-index')
    if (index?.articles) {
      const articles = index.articles
        .filter((article) => article.status === 'published')
        .sort((first, second) => String(second.date || '').localeCompare(String(first.date || '')))
      publishedArticlesFallback = articles
      return articles
    }
  } catch (error) {
    console.error('Blog index read failed:', error)
  }

  const remote = await getPublicDocuments<ArticleRecord>(
    'articles',
    'published',
    Number.MAX_SAFE_INTEGER,
    [...BLOG_INDEX_FIELDS],
  )
  if (process.env.NEXT_DEPLOY_TARGET === 'cloudflare') {
    const articles = remote
      .filter((article) => article.status === 'published')
      .sort((first, second) => String(second.date || '').localeCompare(String(first.date || '')))
    try {
      const saved = await setPublicDocument('meta', 'blog-index', {
        articles,
        updatedAt: new Date().toISOString(),
      })
      if (!saved) {
        console.error(
          'Blog index was built in memory but not persisted: configure FIREBASE_SERVICE_ACCOUNT_JSON for the Worker.',
        )
      }
    } catch (error) {
      console.error('Blog index auto-build failed:', error)
    }
    publishedArticlesFallback = articles
    return articles
  }
  const legacyBySlug = new Map(legacyArticles().map((article) => [article.slug, article]))
  const merged = remote.map((article) => ({
    ...legacyBySlug.get(article.slug || article.id),
    ...article,
    source: 'firestore' as const,
  }))
  const remoteSlugs = new Set(merged.map((article) => article.slug))
  const articles = [
    ...merged,
    ...legacyArticles().filter((article) =>
      !remoteSlugs.has(article.slug),
    ),
  ]
  const result = articles
    .filter((article) => article.status === 'published')
    .sort((first, second) => second.date.localeCompare(first.date))
  publishedArticlesFallback = result
  return result
}

export async function getPublishedArticles(): Promise<ArticleRecord[]> {
  try {
    return await loadPublishedArticles()
  } catch (error) {
    if (process.env.NEXT_DEPLOY_TARGET === 'cloudflare') {
      console.error('Cloudflare published article read failed:', error)
      if (publishedArticlesFallback) return publishedArticlesFallback
      throw error
    }
    console.error('Public Firestore article read failed; using local source:', error)
    return (publishedArticlesFallback || legacyArticles())
      .filter((article) => article.status === 'published')
      .sort((first, second) => second.date.localeCompare(first.date))
  }
}

export async function getPublishedArticlesForSitemap(): Promise<ArticleRecord[]> {
  try {
    const articles = await loadPublishedArticles()
    sitemapArticlesFallback = articles
    return articles
  } catch (error) {
    if (sitemapArticlesFallback) return sitemapArticlesFallback
    if (process.env.NEXT_DEPLOY_TARGET === 'cloudflare') {
      if (publishedArticlesFallback) {
        sitemapArticlesFallback = publishedArticlesFallback
        return publishedArticlesFallback
      }
      throw error
    }
    return legacyArticles()
      .filter((article) => article.status === 'published')
      .sort((first, second) => second.date.localeCompare(first.date))
  }
}

export async function refreshBlogIndex(): Promise<ArticleRecord[]> {
  const existingIndex = await getPublicDocument<{
    articles?: ArticleRecord[]
  }>('meta', 'blog-index', true)
  if (existingIndex?.articles) {
    const articles = existingIndex.articles
      .filter((article) => article.status === 'published')
      .sort((first, second) => String(second.date || '').localeCompare(String(first.date || '')))
    await setPublicDocument('meta', 'blog-index', {
      articles,
      updatedAt: new Date().toISOString(),
    })
    publishedArticlesFallback = articles
    sitemapArticlesFallback = articles
    return articles
  }

  const articles = await getPublicDocuments<ArticleRecord>(
    'articles',
    'published',
    Number.MAX_SAFE_INTEGER,
    [...BLOG_INDEX_FIELDS],
  )
  const published = articles
    .filter((article) => article.status === 'published')
    .sort((first, second) => String(second.date || '').localeCompare(String(first.date || '')))
  const saved = await setPublicDocument('meta', 'blog-index', {
    articles: published,
    updatedAt: new Date().toISOString(),
  })
  if (!saved) {
    throw new Error('Cannot persist meta/blog-index without Firebase service-account credentials.')
  }
  publishedArticlesFallback = published
  sitemapArticlesFallback = published
  return published
}

export async function getPublishedArticle(slug: string) {
  if (isNextProductionBuild()) {
    const legacy = legacyBlogPosts.find((post) => post.slug === slug)
    return legacy
      ? ({ ...legacy, id: String(legacy.id), status: 'published' } as ArticleRecord)
      : null
  }
  try {
    const state = await getPublicDocument<{ status: string }>(
      'contentVisibility',
      `article-${slug}`,
    )
    if (state && state.status !== 'published') return null
    const remote = await getPublicDocument<ArticleRecord>('articles', slug)
    if (remote) {
      const legacy = legacyBlogPosts.find((post) => post.slug === slug)
      const article = {
        ...(legacy || {}),
        ...remote,
        id: remote.id || slug,
        slug: remote.slug || slug,
        status: remote.status || 'published',
      } as ArticleRecord
      return article.status === 'published' ? article : null
    }
  } catch (error) {
    console.error('Public Firestore article read failed; using local source:', error)
  }

  const legacy = legacyBlogPosts.find((post) => post.slug === slug)
  return legacy
    ? ({ ...legacy, id: String(legacy.id), status: 'published' } as ArticleRecord)
    : null
}

export async function getPublishedPages(): Promise<ContentPageRecord[]> {
  if (isNextProductionBuild()) return []
  return getPublicDocuments<ContentPageRecord>('pages', 'published')
}

export async function getPublishedPage(slug: string) {
  if (isNextProductionBuild()) return null
  try {
    const page = await getPublicDocument<ContentPageRecord>('pages', slug)
    return page?.status === 'published' ? page : null
  } catch (error) {
    console.error(`Public Firestore page read failed for "${slug}":`, error)
    return null
  }
}

export async function getAdminTestimonials(): Promise<TestimonialRecord[]> {
  const legacy: TestimonialRecord[] = legacyTestimonials.map((testimonial) => ({
    ...testimonial,
    id: String(testimonial.id),
    status: 'approved',
    source: 'legacy',
  }))
  if (!isFirebaseAdminConfigured()) return legacy

  const db = await getAdminDb()
  const snapshot = await db.collection('testimonials').get()
  const legacyById = new Map(legacy.map((record) => [record.id, record]))
  const records: TestimonialRecord[] = snapshot.docs.map((doc) => {
    const record = toPlainRecord<TestimonialRecord>(doc)
    const source = legacyById.get(record.id || doc.id)
    const merged = {
      ...(source || {}),
      ...Object.fromEntries(
        Object.entries(record).filter(([, value]) => value !== undefined),
      ),
    } as Partial<TestimonialRecord>
    return {
      ...merged,
      id: record.id || doc.id,
      name: record.name || source?.name || '',
      position: record.position || source?.position || '',
      company: record.company || source?.company || '',
      text: record.text || source?.text || '',
      rating: record.rating || source?.rating || 5,
      status: record.status || (source ? 'approved' : 'pending'),
    }
  })
  const byId = new Map(records.map((record) => [record.id, record]))
  for (const record of legacy) {
    if (!byId.has(record.id)) byId.set(record.id, record)
  }
  return [...byId.values()].filter((testimonial) => testimonial.status !== 'deleted')
}

export async function getApprovedTestimonials(): Promise<TestimonialRecord[]> {
  let testimonials: TestimonialRecord[]
  if (!isPublicFirebaseConfigured()) {
    testimonials = legacyTestimonials.map((item) => ({
      ...item,
      id: String(item.id),
      status: 'approved' as const,
    }))
  } else {
    try {
      const [remote, states] = await Promise.all([
        getPublicDocuments<TestimonialRecord>('testimonials', 'approved'),
        getPublicDocumentsAny<{ id: string; kind: string; status: string }>('contentVisibility'),
      ])
      const legacy = legacyTestimonials.map((item) => ({
        ...item,
        id: String(item.id),
        status: 'approved' as const,
      }))
      const merged = remote.map((record) => ({
        ...legacy.find((item) => item.id === record.id),
        ...record,
        status: 'approved' as const,
      }))
      const ids = new Set(merged.map((item) => item.id))
      const visibility = new Map(
        states.filter((state) => state.kind === 'testimonial').map((state) => [state.id, state.status]),
      )
      testimonials = [
        ...merged,
        ...legacy.filter((item) =>
          !ids.has(item.id) &&
          (!visibility.has(item.id) || visibility.get(item.id) === 'approved'),
        ),
      ]
    } catch (error) {
      console.error('Public Firestore testimonial read failed; using local source:', error)
      testimonials = legacyTestimonials.map((item) => ({
        ...item,
        id: String(item.id),
        status: 'approved',
      }))
    }
  }
  return testimonials.filter((testimonial) => testimonial.status === 'approved')
}

export function sanitizeArticleContent(content: string) {
  return sanitizeArticleHtml(content)
}
