import 'server-only'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export function hasApplicationDefaultCredentials() {
  const credentialPaths = [
    process.env.GOOGLE_APPLICATION_CREDENTIALS,
    process.env.APPDATA
      ? join(process.env.APPDATA, 'gcloud', 'application_default_credentials.json')
      : null,
    join(homedir(), '.config', 'gcloud', 'application_default_credentials.json'),
  ]

  return credentialPaths.some((credentialPath) => credentialPath && existsSync(credentialPath))
}

export function isFirebaseAdminConfigured() {
  if (process.env.NEXT_DEPLOY_TARGET === 'cloudflare') return false

  return Boolean(
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
      (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) ||
      hasApplicationDefaultCredentials(),
  )
}
