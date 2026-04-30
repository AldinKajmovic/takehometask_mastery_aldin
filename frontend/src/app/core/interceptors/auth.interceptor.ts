import { HttpInterceptorFn, HttpErrorResponse, HttpRequest } from '@angular/common/http'
import { inject } from '@angular/core'
import { Router } from '@angular/router'
import { catchError, switchMap, throwError } from 'rxjs'
import { ApiService } from '../services/api.service'
import { AuthService } from '../services/auth.service'

// Don't try to silently refresh + retry on these — they're either anonymous
// endpoints or session-probe calls where a 401 just means "not logged in".
// Authenticated endpoints where a 401 means "wrong current password", not
// "session expired" — refreshing+retrying would just hit the same 401 and bounce
// the user to /login, hiding the actual error.
const SAFE_PATHS = [
  '/auth/login', '/auth/register', '/auth/refresh', '/auth/logout',
  '/auth/change-email', '/auth/change-password',
]

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;

  const cookies = document.cookie.split('; ');
  const target = cookies.find(c => c.startsWith(`${name}=`));

  return target ? decodeURIComponent(target.split('=')[1]) : null;
}

function attachCredentials(request: HttpRequest<unknown>): HttpRequest<unknown> {
  const setHeaders: Record<string, string> = {}
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    const csrf = readCookie('csrf_token')
    if (csrf) setHeaders['X-CSRF-Token'] = csrf
  }
  return request.clone({ withCredentials: true, setHeaders })
}

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const router = inject(Router)
  const api = inject(ApiService)
  const auth = inject(AuthService)

  const authed = attachCredentials(request)
  const isSafe = SAFE_PATHS.some((p) => authed.url.includes(p))

  return next(authed).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status !== 401 || isSafe) {
        return throwError(() => error)
      }
      return api.refresh().pipe(
        switchMap(() => next(attachCredentials(request))),
        catchError((refreshError) => {
          auth.isAuthenticated.set(false)
          auth.profile.set(null)
          router.navigateByUrl('/login')
          return throwError(() => refreshError)
        })
      )
    })
  )
}
