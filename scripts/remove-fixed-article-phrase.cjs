const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const applyChanges = process.argv.includes('--apply')
const envFile = path.join(root, '.env.local')

if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
    if (!match || process.env[match[1]] !== undefined) continue
    let value = match[2]
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    process.env[match[1]] =
      match[1] === 'FIREBASE_PRIVATE_KEY' ? value.replace(/\\n/g, '\n') : value
  }
}

const adminApp = require('firebase-admin/app')
const adminFirestore = require('firebase-admin/firestore')
const projectId = process.env.FIREBASE_PROJECT_ID || 'alforsancladding'

if (projectId !== 'alforsancladding') {
  throw new Error('Refusing to connect to a Firebase project other than alforsancladding.')
}

const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n')
const credential = serviceAccountJson
  ? adminApp.cert(JSON.parse(serviceAccountJson))
  : clientEmail && privateKey
    ? adminApp.cert({ projectId, clientEmail, privateKey })
    : adminApp.applicationDefault()

const app = adminApp.initializeApp({ credential, projectId }, 'fixed-phrase-removal')
const db = adminFirestore.getFirestore(app)
const pattern = /تصميم\s+(?:واسرع|وأسرع|اسرع|أسرع|سريع)\s+تنفيذ\s+خدمة\s*24\s*ساعة\s*الفرسان/gi

function cleanValue(value) {
  if (typeof value !== 'string') return value
  return value.replace(pattern, '').replace(/\s{2,}/g, ' ').replace(/>\s+</g, '><').trim()
}

function cleanRecord(record) {
  const cleaned = {}
  const changes = []
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string') {
      const replacement = cleanValue(value)
      cleaned[key] = replacement
      if (replacement !== value) changes.push(key)
    } else {
      cleaned[key] = value
    }
  }
  return { cleaned, changes }
}

async function main() {
  const snapshot = await db.collection('articles').get()
  let changed = 0
  for (const document of snapshot.docs) {
    const { cleaned, changes } = cleanRecord(document.data())
    if (changes.length === 0) continue
    changed++
    console.log(`${document.id}: ${changes.join(', ')}`)
    if (applyChanges) {
      await document.ref.set(cleaned, { merge: true })
    }
  }
  console.log(`Mode: ${applyChanges ? 'APPLY' : 'DRY RUN'}`)
  console.log(`Articles with the fixed phrase: ${changed}/${snapshot.size}`)
  if (!applyChanges) {
    console.log('No changes were written.')
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
