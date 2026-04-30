import { CommonModule } from '@angular/common'
import { Component, inject } from '@angular/core'
import { HttpErrorResponse } from '@angular/common/http'
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms'
import { Router, RouterLink } from '@angular/router'
import { ApiService } from '../../../core/services/api.service'
import { AuthService } from '../../../core/services/auth.service'

@Component({
  selector: 'app-login-page',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  template: `
    <section class="card login-card">
      <h2>Login</h2>
      <form [formGroup]="form" (ngSubmit)="onSubmit()" class="grid">
        <label>
          Email
          <input class="input" type="email" formControlName="email" autocomplete="email" />
        </label>

        <label>
          Password
          <input class="input" type="password" formControlName="password" autocomplete="current-password" />
        </label>

        <p *ngIf="error" class="error-message" role="alert">{{ error }}</p>

        <button class="btn btn-primary" type="submit" [disabled]="form.invalid || loading">
          {{ loading ? 'Logging in...' : 'Login' }}
        </button>

        <p class="muted">No account? <a routerLink="/register">Create one</a>.</p>
      </form>
    </section>
  `,
  styles: [
    `
      .login-card {
        max-width: 420px;
        margin: 2rem auto;
      }
      .error-message {
        color: #ef4444;
        margin: 0;
        font-size: 0.875rem;
      }
      .muted {
        color: #64748b;
        font-size: 0.875rem;
      }
    `
  ]
})
export class LoginPageComponent {
  private readonly fb = inject(FormBuilder)
  private readonly api = inject(ApiService)
  private readonly auth = inject(AuthService)
  private readonly router = inject(Router)

  loading = false
  error = ''

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]]
  })

  onSubmit(): void {
    if (this.form.invalid) {
      this.error = 'Please enter a valid email and password.'
      return
    }

    this.loading = true
    this.error = ''

    this.api.login(this.form.getRawValue()).subscribe({
      next: () => {
        this.auth.markAuthenticated()
        this.router.navigateByUrl('/')
      },
      error: (err: HttpErrorResponse) => {
        this.error = err.error?.detail || 'Login failed. Please check your credentials.'
        this.loading = false
      },
      complete: () => {
        this.loading = false
      }
    })
  }
}
