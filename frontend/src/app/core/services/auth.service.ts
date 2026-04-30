import { Injectable, signal } from '@angular/core'
import { Router } from '@angular/router'
import { Observable, catchError, finalize, map, of, tap } from 'rxjs'
import { ApiService, UserProfile } from './api.service'

function hasAuthSignalCookie(): boolean {
  if (typeof document === 'undefined') return false
  return /(?:^|;\s*)csrf_token=/.test(document.cookie)
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  // Signal-based auth state. `null` = unknown (not yet checked), false = anon, true = signed in.
  readonly isAuthenticated = signal<boolean | null>(null)
  readonly profile = signal<UserProfile | null>(null)

  constructor(
    private readonly api: ApiService,
    private readonly router: Router
  ) {}

  /** Hydrate auth state by calling /auth/me. Use in guards. */
  ensureChecked(): Observable<boolean> {
    const current = this.isAuthenticated()
    if (current !== null) return of(current)

    // No csrf_token cookie → definitely anonymous; skip the network call
    // (avoids the noisy 401 when an unauthenticated user lands).
    if (!hasAuthSignalCookie()) {
      this.isAuthenticated.set(false)
      this.profile.set(null)
      return of(false)
    }

    return this.api.getProfile().pipe(
      tap((profile) => {
        this.profile.set(profile)
        this.isAuthenticated.set(true)
      }),
      map(() => true),
      catchError(() => {
        this.isAuthenticated.set(false)
        this.profile.set(null)
        return of(false)
      })
    )
  }

  markAuthenticated(profile: UserProfile | null = null): void {
    this.isAuthenticated.set(true)
    if (profile) this.profile.set(profile)
  }

  markAnonymous(): void {
    this.isAuthenticated.set(false)
    this.profile.set(null)
  }

  logout(): void {
    this.api.logout().pipe(
      finalize(() => {
        this.isAuthenticated.set(false)
        this.profile.set(null)
        this.router.navigateByUrl('/login')
      })
    ).subscribe({ error: () => { /* still log out client-side */ } })
  }
}
