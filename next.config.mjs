/** @type {import('next').NextConfig} */
const cloudflareAdminAliases =
  process.env.NEXT_DEPLOY_TARGET === 'cloudflare' &&
  process.env.CLOUDFLARE_PREVIEW_DEMO === 'true'
    ? {
        'firebase-admin/app': './lib/firebase/cloudflare-admin-stub.ts',
        'firebase-admin/auth': './lib/firebase/cloudflare-admin-stub.ts',
        'firebase-admin/firestore': './lib/firebase/cloudflare-admin-stub.ts',
        'firebase-admin/storage': './lib/firebase/cloudflare-admin-stub.ts',
        '@/lib/firebase/public-server': './lib/firebase/public-server-cloudflare.ts',
        'firebase/app': './lib/firebase/cloudflare-firebase-stub.ts',
        'firebase/firestore': './lib/firebase/cloudflare-firebase-stub.ts',
        'firebase/auth': './lib/firebase/cloudflare-firebase-stub.ts',
      }
    : process.env.NEXT_DEPLOY_TARGET === 'cloudflare'
      ? {
          'firebase-admin/app': './lib/firebase/cloudflare-admin-stub.ts',
          'firebase-admin/auth': './lib/firebase/cloudflare-admin-stub.ts',
          'firebase-admin/firestore': './lib/firebase/cloudflare-admin-stub.ts',
          'firebase-admin/storage': './lib/firebase/cloudflare-admin-stub.ts',
          '@/lib/firebase/public-server': './lib/firebase/public-server-cloudflare.ts',
        }
      : undefined

const nextConfig = {
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: '/blog',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=3600, stale-while-revalidate=604800' },
        ],
      },
      {
        source: '/blog/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=86400, stale-while-revalidate=604800' },
        ],
      },
      {
        source: '/sitemap.xml',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=86400, stale-while-revalidate=604800' },
        ],
      },
    ]
  },
  ...(cloudflareAdminAliases
    ? {
        transpilePackages: ['firebase-admin'],
        turbopack: { resolveAlias: cloudflareAdminAliases },
      }
    : {}),
}

export default nextConfig
