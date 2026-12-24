function unsupported(): never {
  throw new Error('Firebase Admin SDK is not supported by Cloudflare Workers.')
}

export const applicationDefault = unsupported
export const cert = unsupported
export const getApps = unsupported
export const initializeApp = unsupported
export const getAuth = unsupported
export const getFirestore = unsupported
export const getStorage = unsupported
export const FieldValue = { serverTimestamp: unsupported }
