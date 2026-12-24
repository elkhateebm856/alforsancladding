export const getApps = () => []
export const initializeApp = () => ({})
export const getFirestore = () => ({})
export const getAuth = () => ({})
export const collection = (...args: unknown[]) => ({ args })
export const doc = () => ({})
export const getDoc = () => Promise.resolve({ exists: () => false, data: () => ({}) })
export const getDocs = () => Promise.resolve({ docs: [], forEach: () => undefined })
export const query = () => ({})
export const where = () => ({})
export const addDoc = () => Promise.reject(new Error('Firebase client writes are unavailable on Cloudflare preview'))
export const setDoc = () => Promise.reject(new Error('Firebase client writes are unavailable on Cloudflare preview'))
export const writeBatch = () => ({ set: () => undefined, commit: () => Promise.resolve() })
export const serverTimestamp = () => null
export const signInWithEmailAndPassword = () => Promise.reject(new Error('Admin login is unavailable on Cloudflare preview'))
export const sendPasswordResetEmail = () => Promise.reject(new Error('Admin reset is unavailable on Cloudflare preview'))
export const signOut = () => Promise.resolve()
export const onAuthStateChanged = () => () => undefined
