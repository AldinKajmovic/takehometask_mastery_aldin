import { Component, OnInit, inject } from '@angular/core'
import { CommonModule } from '@angular/common'
import { FormsModule } from '@angular/forms'
import { HttpErrorResponse } from '@angular/common/http'
import { Router } from '@angular/router'
import { ApiService, UserProfile } from '../../../core/services/api.service'
import { AuthService } from '../../../core/services/auth.service'

type Banner = { kind: 'ok' | 'err'; text: string } | null

@Component({
  selector: 'app-profile-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <section class="profile-wrap">
      <header class="profile-header">
        <div class="avatar">{{ initial }}</div>
        <div>
          <h2>Account</h2>
          <p class="muted">{{ profile?.email || 'Loading…' }}</p>
        </div>
      </header>

      <p *ngIf="loading" class="muted">Loading profile…</p>
      <p *ngIf="loadError" class="banner err" role="alert">{{ loadError }}</p>

      <div class="grid" *ngIf="!loading && profile">
        <div class="card">
          <h3>Change email</h3>
          <p class="muted small">You'll be signed out of all sessions after a successful change.</p>

          <div class="banner" *ngIf="emailBanner" [class.ok]="emailBanner.kind === 'ok'" [class.err]="emailBanner.kind === 'err'">
            {{ emailBanner.text }}
          </div>

          <form (ngSubmit)="submitEmail()" #emailForm="ngForm" autocomplete="off">
            <label class="field">
              <span>New email</span>
              <input class="input" type="email" name="newEmail" [(ngModel)]="newEmail" required autocomplete="email" />
            </label>
            <label class="field">
              <span>Current password</span>
              <input class="input" type="password" name="emailPwd" [(ngModel)]="emailCurrentPassword" required autocomplete="current-password" />
            </label>
            <button class="btn btn-primary" type="submit" [disabled]="emailLoading || !emailForm.valid">
              {{ emailLoading ? 'Updating…' : 'Update email' }}
            </button>
          </form>
        </div>

        <div class="card">
          <h3>Change password</h3>
          <p class="muted small">Enter your new password twice to confirm.</p>

          <div class="banner" *ngIf="passwordBanner" [class.ok]="passwordBanner.kind === 'ok'" [class.err]="passwordBanner.kind === 'err'">
            {{ passwordBanner.text }}
          </div>

          <form (ngSubmit)="submitPassword()" #pwdForm="ngForm" autocomplete="off">
            <label class="field">
              <span>Current password</span>
              <input class="input" type="password" name="oldPwd" [(ngModel)]="oldPassword" required autocomplete="current-password" />
            </label>
            <label class="field">
              <span>New password</span>
              <input class="input" type="password" name="newPwd" [(ngModel)]="newPassword" required minlength="8" autocomplete="new-password" />
            </label>
            <label class="field">
              <span>Confirm new password</span>
              <input class="input" type="password" name="confirmPwd" [(ngModel)]="confirmPassword" required minlength="8" autocomplete="new-password" />
            </label>
            <p class="hint err" *ngIf="newPassword && confirmPassword && newPassword !== confirmPassword">
              Passwords do not match.
            </p>
            <button class="btn btn-primary" type="submit"
                    [disabled]="passwordLoading || !pwdForm.valid || newPassword !== confirmPassword">
              {{ passwordLoading ? 'Updating…' : 'Update password' }}
            </button>
          </form>
        </div>
      </div>
    </section>
  `,
  styles: [`
    .profile-wrap { display: flex; flex-direction: column; gap: 1.25rem; }
    .profile-header {
      display: flex; align-items: center; gap: 1rem;
      padding: 1.25rem 1.25rem;
      background: #fff;
      border: 1px solid #e5e7eb;
      border-radius: 14px;
    }
    .profile-header h2 { margin: 0 0 0.15rem; font-size: 1.15rem; }
    .avatar {
      width: 52px; height: 52px; border-radius: 50%;
      background: #0f766e; color: #fff;
      display: grid; place-items: center;
      font-weight: 600; font-size: 1.25rem;
      letter-spacing: 0.5px;
    }
    .muted { color: #64748b; margin: 0; }
    .small { font-size: 0.85rem; }

    .grid {
      display: grid;
      gap: 1rem;
      grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    }
    .card {
      background: #fff;
      border: 1px solid #e5e7eb;
      border-radius: 14px;
      padding: 1.25rem;
    }
    .card h3 { margin: 0 0 0.25rem; font-size: 1rem; }

    .field { display: flex; flex-direction: column; gap: 0.35rem; margin-top: 0.85rem; }
    .field span { font-size: 0.82rem; color: #334155; font-weight: 500; }

    .input:focus { outline: 2px solid #0f766e33; border-color: #0f766e; }
    .btn-primary { margin-top: 1rem; }
    .btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }

    .banner {
      margin-top: 0.85rem;
      padding: 0.6rem 0.75rem;
      border-radius: 8px;
      font-size: 0.88rem;
      border: 1px solid transparent;
    }
    .banner.ok { background: #ecfdf5; color: #065f46; border-color: #a7f3d0; }
    .banner.err { background: #fef2f2; color: #991b1b; border-color: #fecaca; }
    .hint.err { color: #b91c1c; font-size: 0.82rem; margin: 0.4rem 0 0; }
  `]
})
export class ProfilePageComponent implements OnInit {
  private readonly api = inject(ApiService)
  private readonly auth = inject(AuthService)
  private readonly router = inject(Router)

  loading = true
  loadError = ''
  profile: UserProfile | null = null

  newEmail = ''
  emailCurrentPassword = ''
  emailLoading = false
  emailBanner: Banner = null

  oldPassword = ''
  newPassword = ''
  confirmPassword = ''
  passwordLoading = false
  passwordBanner: Banner = null

  get initial(): string {
    const e = this.profile?.email || ''
    return e.charAt(0).toUpperCase() || '?'
  }

  ngOnInit(): void {
    this.api.getProfile().subscribe({
      next: (profile) => {
        this.profile = profile
        this.newEmail = profile.email
        this.loading = false
      },
      error: () => {
        this.loadError = 'Failed to load profile.'
        this.loading = false
      }
    })
  }

  submitEmail(): void {
    if (!this.profile) return
    this.emailBanner = null
    this.emailLoading = true

    this.api.changeEmail({
      new_email: this.newEmail.trim(),
      current_password: this.emailCurrentPassword
    }).subscribe({
      next: () => {
        this.emailLoading = false
        this.auth.markAnonymous()
        this.router.navigate(['/login'], { queryParams: { reason: 'email-changed' } })
      },
      error: (err: HttpErrorResponse) => {
        this.emailLoading = false
        this.emailBanner = { kind: 'err', text: err.error?.detail || 'Failed to update email.' }
      }
    })
  }

  submitPassword(): void {
    this.passwordBanner = null
    if (this.newPassword !== this.confirmPassword) {
      this.passwordBanner = { kind: 'err', text: 'New passwords do not match.' }
      return
    }
    this.passwordLoading = true

    this.api.changePassword({
      old_password: this.oldPassword,
      new_password: this.newPassword,
      confirm_password: this.confirmPassword
    }).subscribe({
      next: () => {
        this.passwordLoading = false
        this.auth.markAnonymous()
        this.router.navigate(['/login'], { queryParams: { reason: 'password-changed' } })
      },
      error: (err: HttpErrorResponse) => {
        this.passwordLoading = false
        this.passwordBanner = { kind: 'err', text: err.error?.detail || 'Failed to update password.' }
      }
    })
  }
}
