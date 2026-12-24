const { spawnSync } = require('node:child_process')

function run(command) {
  const result = spawnSync('npx', ['opennextjs-cloudflare', command], {
    env: {
      ...process.env,
      NEXT_DEPLOY_TARGET: 'cloudflare',
      CLOUDFLARE_PREVIEW_DEMO: process.env.CLOUDFLARE_PREVIEW_DEMO || 'false',
    },
    shell: true,
    stdio: 'inherit',
  })

  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status || 1)
}

const command = process.argv[2]
if (!['build', 'preview', 'deploy'].includes(command)) {
  throw new Error('Expected build, preview, or deploy.')
}

run('build')
if (command !== 'build') run(command)
