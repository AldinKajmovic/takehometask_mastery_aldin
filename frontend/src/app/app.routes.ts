import { Routes } from '@angular/router'
import { authGuard } from './core/guards/auth.guard'

export const appRoutes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./features/auth/pages/login-page.component').then((m) => m.LoginPageComponent)
  },
  {
    path: 'register',
    loadComponent: () =>
      import('./features/auth/pages/register-page.component').then((m) => m.RegisterPageComponent)
  },
  {
    path: '',
    loadComponent: () =>
      import('./features/dashboard/pages/dashboard-page.component').then((m) => m.DashboardPageComponent),
    canActivate: [authGuard]
  },
  {
    path: 'upload',
    loadComponent: () => import('./features/upload/pages/upload-page.component').then((m) => m.UploadPageComponent),
    canActivate: [authGuard]
  },
  {
    path: 'profile',
    loadComponent: () => import('./features/profile/pages/profile-page.component').then((m) => m.ProfilePageComponent),
    canActivate: [authGuard]
  },
  {
    path: 'documents/:id',
    loadComponent: () =>
      import('./features/documents/pages/document-detail-page.component').then((m) => m.DocumentDetailPageComponent),
    canActivate: [authGuard]
  },
  { path: '**', redirectTo: '' }
]
