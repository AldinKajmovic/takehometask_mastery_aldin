import { CommonModule } from '@angular/common'
import { Component, inject } from '@angular/core'
import { RouterLink, RouterLinkActive } from '@angular/router'
import { AuthService } from '../../../core/services/auth.service'

@Component({
  selector: 'app-layout',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive],
  template: `
    <header class="header">
      <div class="container nav-wrap">
        <h1 class="logo">DocProc</h1>
        <nav *ngIf="auth.isAuthenticated()">
          <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">Dashboard</a>
          <a routerLink="/upload" routerLinkActive="active">Upload</a>
          <a routerLink="/profile" routerLinkActive="active">Profile</a>
          <button type="button" class="logout-btn" (click)="logout()">Logout</button>
        </nav>
      </div>
    </header>
    <main class="container main"><ng-content></ng-content></main>
  `,
  styles: [
    `
      .header {
        background: #0f172a;
        color: #fff;
      }
      .nav-wrap {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0.75rem 0;
      }
      .logo {
        margin: 0;
        font-size: 1rem;
      }
      nav {
        display: flex;
        gap: 0.75rem;
        align-items: center;
      }
      nav a {
        color: #cbd5e1;
        text-decoration: none;
      }
      nav a.active {
        color: #fff;
        font-weight: 600;
      }
      .logout-btn {
        background: transparent;
        border: 1px solid #475569;
        color: #cbd5e1;
        padding: 4px 12px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 0.875rem;
        transition: all 0.2s;
      }
      .logout-btn:hover {
        background: #ef4444;
        color: white;
        border-color: #ef4444;
      }
      .main {
        padding: 1rem 0 2rem;
      }
    `
  ]
})
export class LayoutComponent {
  readonly auth = inject(AuthService)

  logout(): void {
    this.auth.logout()
  }
}
