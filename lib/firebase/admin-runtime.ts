import 'server-only'

export async function getAdminDb() {
  const { adminDb } = await import('@/lib/firebase/admin')
  return adminDb()
}

export async function getAdminStorage() {
  const { adminStorage } = await import('@/lib/firebase/admin')
  return adminStorage()
}

export async function getAdminFieldValue() {
  const { FieldValue } = await import('firebase-admin/firestore')
  return FieldValue
}
