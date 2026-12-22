import { ref, watch } from 'vue'
import type { User } from 'firebase/auth'
import { auth, rtdb } from '@/firebase'
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth'
import { get, ref as dbRef, set, update } from 'firebase/database'
import type { Role } from '@/types'
import { withoutUndefined } from '@/lib/rtdb'

function isoNow(): string {
  return new Date().toISOString()
}

export interface UserProfile {
  uid: string
  email: string | null
  displayName: string
  role: Role
  studentId?: string
  curriculumVersionId?: string
  avatarUrl?: string
  createdAt?: unknown
  updatedAt?: unknown
}

const user = ref<User | null>(null)
const profile = ref<UserProfile | null>(null)
const ready = ref(false)
let initialized = false

/** Roles come from the stored RTDB profile; new or unknown accounts are students. */
function storedRole(value: unknown): Role {
  return value === 'admin' || value === 'faculty' || value === 'student' ? value : 'student'
}

function init() {
  if (initialized) return
  initialized = true
  // Safety net: if Firebase Auth cannot reach the network, unblock the UI anyway.
  setTimeout(() => { if (!ready.value) ready.value = true }, 2500)
  onAuthStateChanged(auth, async (u) => {
    // Re-enter the loading state so router guards wait for this user's profile
    // instead of reading a stale role from the previous session.
    ready.value = false
    user.value = u
    try {
      if (u) {
        const userRef = dbRef(rtdb, `users/${u.uid}`)
        const snap = await get(userRef)
        if (snap.exists()) {
          const data = snap.val() as UserProfile
          profile.value = { ...data, role: storedRole(data.role) }
        } else {
          const data: UserProfile = {
            uid: u.uid,
            email: u.email,
            displayName: u.displayName || '',
            role: 'student',
          }
          await set(userRef, withoutUndefined({
            ...data,
            createdAt: isoNow(),
            updatedAt: isoNow(),
          }))
          profile.value = data
        }
      } else {
        profile.value = null
      }
    } catch (error) {
      // A database rules/network failure must never leave the UI stuck on "Loading".
      console.warn('Could not load/create user profile:', error)
      profile.value = u
        ? { uid: u.uid, email: u.email, displayName: u.displayName || '', role: 'student' }
        : null
    } finally {
      ready.value = true
    }
  })
}

/** Turn raw Firebase auth codes into guidance a user/tester can act on. */
export function authErrorMessage(error: unknown, fallback: string): string {
  const code = (error as { code?: string })?.code || ''
  if (code === 'auth/configuration-not-found') {
    return 'Authentication is not enabled for this Firebase project yet. Enable Email/Password sign-in in the Firebase console (Authentication → Get started).'
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is disabled for this project. Enable it in the Firebase console.'
  }
  if (code === 'auth/invalid-email') return 'Enter a valid email address.'
  if (code === 'auth/invalid-credential') return 'Wrong email or password.'
  if (code === 'permission-denied' || code === 'PERMISSION_DENIED' || code === 'firestore/permission-denied') {
    return 'Cloud access was denied. Make sure the Realtime Database security rules are deployed for this project.'
  }
  return (error as { message?: string })?.message || fallback
}

export function useAuth() {
  init()
  async function login(email: string, password: string) {
    await signInWithEmailAndPassword(auth, email, password)
  }
  async function logout() {
    await signOut(auth)
  }
  async function updateDisplayName(name: string) {
    if (!auth.currentUser) return
    await updateProfile(auth.currentUser, { displayName: name })
    await update(dbRef(rtdb, `users/${auth.currentUser.uid}`), {
      displayName: name,
      updatedAt: isoNow(),
    })
    if (profile.value) profile.value.displayName = name
    user.value = auth.currentUser
  }
  /**
   * Store the avatar as a compressed data URL on the user's database record.
   * No Cloud Storage / billing account required. Any legacy Auth photoURL is
   * cleared so it cannot override the stored image.
   */
  async function updateAvatarUrl(url: string | null) {
    const u = auth.currentUser
    if (!u) return
    const writes: Promise<unknown>[] = [
      update(dbRef(rtdb, `users/${u.uid}`), {
        avatarUrl: url ?? '',
        updatedAt: isoNow(),
      }),
    ]
    if (u.photoURL) writes.push(updateProfile(u, { photoURL: null }))
    await Promise.all(writes)
    if (profile.value) profile.value.avatarUrl = url ?? ''
    user.value = u
  }
  return { user, profile, ready, login, logout, updateDisplayName, updateAvatarUrl }
}

export function waitForAuth() {
  if (ready.value) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const stop = watch(ready, (v) => {
      if (v) {
        stop()
        resolve()
      }
    })
  })
}
