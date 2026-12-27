import 'server-only'
import { getApps, initializeApp } from 'firebase/app'
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  setDoc,
  startAfter,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore'

export function isPublicFirebaseConfigured() {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'alforsancladding'
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID
  return Boolean(projectId === 'alforsancladding' && apiKey && appId)
}

function publicDb() {
  if (!isPublicFirebaseConfigured()) return null

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'alforsancladding'
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY as string
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID as string
  const name = 'alforsan-public-server'
  const existingApp = getApps().find((app) => app.name === name)
  const app =
    existingApp ||
    initializeApp(
      {
        apiKey,
        appId,
        projectId,
        authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
        messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
      },
      name,
    )
  return getFirestore(app)
}

export async function getPublicDocuments<T>(
  collectionName: string,
  status: string,
  maxResults = 100,
  _fields: string[] = [],
) {
  const db = publicDb()
  if (!db) return [] as T[]

  const batchSize = 100
  const records: T[] = []
  let cursor: QueryDocumentSnapshot | undefined

  while (records.length < maxResults) {
    const requestedSize = Math.min(batchSize, maxResults - records.length)
    const snapshot = cursor
      ? await getDocs(query(
          collection(db, collectionName),
          where('status', '==', status),
          startAfter(cursor),
          limit(requestedSize),
        ))
      : await getDocs(query(
          collection(db, collectionName),
          where('status', '==', status),
          limit(requestedSize),
        ))

    records.push(...snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as T))
    if (snapshot.docs.length < requestedSize) break
    cursor = snapshot.docs[snapshot.docs.length - 1]
  }

  return records
}

export async function getPublicDocumentsAny<T>(collectionName: string) {
  const db = publicDb()
  if (!db) return [] as T[]

  const snapshot = await getDocs(collection(db, collectionName))
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as T)
}

export async function getPublicDocument<T>(
  collectionName: string,
  id: string,
  _preferFresh = false,
) {
  const db = publicDb()
  if (!db) return null

  const snapshot = await getDoc(doc(db, collectionName, id))
  return snapshot.exists()
    ? ({ id: snapshot.id, ...snapshot.data() } as T)
    : null
}

export async function setPublicDocument(
  collectionName: string,
  id: string,
  data: Record<string, unknown>,
) {
  const db = publicDb()
  if (!db) return false
  await setDoc(doc(db, collectionName, id), data)
  return true
}
