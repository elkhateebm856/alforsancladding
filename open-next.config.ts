import { defineCloudflareConfig } from '@opennextjs/cloudflare'
import kvIncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/kv-incremental-cache'
import kvNextModeTagCache from '@opennextjs/cloudflare/overrides/tag-cache/kv-next-tag-cache'

const config = defineCloudflareConfig({
  incrementalCache: kvIncrementalCache,
  tagCache: kvNextModeTagCache,
  queue: 'direct',
})

const finalConfig = {
  ...config,
  cloudflare: {
    ...config.cloudflare,
    useWorkerdCondition: false,
  },
}

export default finalConfig
