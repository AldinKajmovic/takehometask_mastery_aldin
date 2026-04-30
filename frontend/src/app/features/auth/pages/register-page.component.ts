import { CommonModule } from '@angular/common'
import { Component, inject } from '@angular/core'
import { HttpErrorResponse } from '@angular/common/http'
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms'
import { Router, RouterLink } from '@angular/router'
import { ApiService } from '../../../core/services/api.service'
import { AuthService } from '../../../core/services/auth.service'

@Component({
  selector: 'app-register-page',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  template: `
    <section class="card register-card">
      <h2>Create account</h2>
      <form [formGroup]="form" (ngSubmit)="onSubmit()" class="grid">
        <label>
          Email
          <input class="input" type="email" formControlName="email" autocomplete="email" />
        </label>

        <label>
          Password
          <input class="input" type="password" formControlName="password" autocomplete="new-password" />
          <small>Minimum 8 characters.</small>
        </label>

        <p *ngIf="error" class="error" role="alert">{{ error }}</p>

        <button class="btn btn-primary" type="submit" [disabled]="form.invalid || loading">
          {{ loading ? 'Creating account...' : 'Register' }}
        </button>

        <p class="muted">Already have an account? <a routerLink="/login">Log in</a>.</p>
      </form>
    </section>
  `,
  styles: [
    `
      .register-card {
        max-width: 420px;
        margin: 2rem auto;
      }
      .error {
        color: #ef4444;
        margin: 0;
        font-size: 0.875rem;
      }
      small {
        color: #64748b;
        font-size: 0.8rem;
      }
      .muted {
        color: #64748b;
        font-size: 0.875rem;
      }
    `
  ]
})
export class RegisterPageComponent {
  private readonly fb = inject(FormBuilder)
  private readonly api = inject(ApiService)
  private readonly auth = inject(AuthService)
  private readonly router = inject(Router)

  loading = false
  error = ''

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(72)]]
  })

  onSubmit(): void {
    if (this.form.invalid) return

    this.loading = true
    this.error = ''

    const credentials = this.form.getRawValue()
    this.api.register(credentials).subscribe({
      next: () => {
        // Auto-login after successful registration.
        this.api.login(credentials).subscribe({
          next: () => {
            this.auth.markAuthenticated()
            this.router.navigateByUrl('/')
          },
          error: () => {
            this.loading = false
            this.router.navigateByUrl('/login')
          }
        })
      },
      error: (err: HttpErrorResponse) => {
        this.error = err.error?.detail || 'Registration failed.'
        this.loading = false
      }
    })
  }
}
