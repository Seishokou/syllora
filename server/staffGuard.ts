import type { RequestHandler } from 'express'
import type { Auth } from 'firebase-admin/auth'
import type { Database } from 'firebase-admin/database'

const STAFF_ROLES = new Set(['admin', 'faculty'])

/** Reusable staff ID-token guard for local and externally hosted Express APIs. */
export function createStaffGuard(auth: Auth, database: Database): RequestHandler {
  return async (req, res, next) => {
    const header = req.headers.authorization
    const token = typeof header === 'string' && header.startsWith('Bearer ')
      ? header.slice('Bearer '.length).trim()
      : ''
    if (!token) {
      res.status(401).json({
        code: 'unauthorized',
        message: 'Sign in with a staff account to use this feature.',
      })
      return
    }

    try {
      const decoded = await auth.verifyIdToken(token)
      let role = typeof decoded.role === 'string' ? decoded.role : ''
      if (!STAFF_ROLES.has(role)) {
        const snapshot = await database.ref(`/users/${decoded.uid}/role`).get()
        const storedRole = snapshot.val()
        role = typeof storedRole === 'string' ? storedRole : ''
      }
      if (!STAFF_ROLES.has(role)) {
        res.status(403).json({
          code: 'forbidden',
          message: 'Staff access is required to use this feature.',
        })
        return
      }
      next()
    } catch {
      res.status(401).json({
        code: 'unauthorized',
        message: 'Your session is invalid or expired. Sign in again.',
      })
    }
  }
}
