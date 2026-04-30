import { Component, ElementRef, ViewChild, inject } from '@angular/core'
import { CommonModule } from '@angular/common'
import { HttpErrorResponse } from '@angular/common/http'
import { Router } from '@angular/router'
import { forkJoin, of } from 'rxjs'
import { catchError, map } from 'rxjs/operators'
import { ApiService, DocumentDetail } from '../../../core/services/api.service'

const ACCEPTED = '.pdf,.png,.jpg,.jpeg,.csv,.txt'
const ACCEPTED_EXT = ['pdf', 'png', 'jpg', 'jpeg', 'csv', 'txt']

interface QueuedFile {
  id: string
  file: File
  status: 'queued' | 'uploading' | 'success' | 'error'
  error?: string
  resultId?: string
}

@Component({
  selector: 'app-upload-page',
  standalone: true,
  imports: [CommonModule],
  template: `
    <section class="upload-wrap">
      <header class="upload-header">
        <h2>Upload documents</h2>
        <p class="muted">PDF, image, CSV, or TXT — drop one or many. We'll extract structured data automatically.</p>
      </header>

      <div
        class="dropzone"
        [class.dragover]="dragover"
        [class.has-file]="queue.length > 0"
        (click)="fileInput.click()"
        (dragover)="onDragOver($event)"
        (dragleave)="onDragLeave($event)"
        (drop)="onDrop($event)"
        role="button"
        tabindex="0"
        (keydown.enter)="fileInput.click()"
        (keydown.space)="fileInput.click(); $event.preventDefault()"
      >
        <input
          #fileInput
          type="file"
          [accept]="accepted"
          multiple
          (change)="onFileSelected($event)"
          hidden
        />

        <div class="icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 16V4M12 4l-4 4M12 4l4 4" />
            <path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
          </svg>
        </div>
        <p class="title">Drag &amp; drop files here</p>
        <p class="muted">or <span class="link">browse files</span> — multiple supported</p>
        <p class="formats">PDF · PNG · JPG · CSV · TXT</p>
      </div>

      <div class="banner err" *ngIf="rejectMessage" role="alert">{{ rejectMessage }}</div>

      <div class="queue" *ngIf="queue.length > 0">
        <div class="queue-head">
          <h3>Files ({{ queue.length }})</h3>
          <button type="button" class="link-btn" (click)="clearAll()" [disabled]="loading">
            Clear all
          </button>
        </div>

        <ul class="file-list">
          <li *ngFor="let item of queue" class="file-row" [class.row-error]="item.status === 'error'" [class.row-success]="item.status === 'success'">
            <div class="file-icon">{{ fileExt(item.file.name) }}</div>
            <div class="file-meta">
              <p class="file-name">{{ item.file.name }}</p>
              <p class="muted small">
                {{ formatSize(item.file.size) }}
                <span *ngIf="item.status === 'uploading'"> · uploading…</span>
                <span *ngIf="item.status === 'success'" class="ok"> · uploaded</span>
                <span *ngIf="item.status === 'error'" class="err"> · {{ item.error }}</span>
              </p>
            </div>
            <button type="button" class="remove-btn" (click)="removeFile(item.id)"
                    [disabled]="item.status === 'uploading'" aria-label="Remove file">×</button>
          </li>
        </ul>
      </div>

      <div class="actions" *ngIf="queue.length > 0">
        <button class="btn btn-ghost" type="button" (click)="clearAll()" [disabled]="loading">
          Clear all
        </button>
        <button class="btn btn-primary" type="button" (click)="uploadAll()" [disabled]="!hasUploadable || loading">
          {{ loading ? 'Uploading…' : (queue.length === 1 ? 'Upload &amp; extract' : 'Upload all (' + uploadableCount + ')') }}
        </button>
      </div>
    </section>
  `,
  styles: [`
    .upload-wrap { display: flex; flex-direction: column; gap: 1.25rem; }
    .upload-header h2 { margin: 0 0 0.25rem; }
    .muted { color: #64748b; margin: 0; }
    .small { font-size: 0.82rem; }
    .ok { color: #047857; font-weight: 600; }
    .err { color: #b91c1c; font-weight: 600; }

    .dropzone {
      position: relative;
      display: flex; flex-direction: column;
      align-items: center; justify-content: center;
      gap: 0.5rem;
      min-height: 240px;
      padding: 2rem 1.5rem;
      background: #fff;
      border: 2px dashed #cbd5e1;
      border-radius: 16px;
      cursor: pointer;
      text-align: center;
      transition: border-color 0.15s, background 0.15s, transform 0.05s;
    }
    .dropzone:hover { border-color: #0f766e; background: #f0fdfa; }
    .dropzone:focus-visible { outline: 2px solid #0f766e; outline-offset: 2px; }
    .dropzone.dragover { border-color: #0f766e; background: #ccfbf1; transform: scale(1.005); }
    .dropzone.has-file { min-height: 180px; }

    .icon { color: #0f766e; }
    .title { margin: 0.25rem 0 0; font-size: 1.05rem; font-weight: 600; color: #0f172a; }
    .link { color: #0f766e; text-decoration: underline; }
    .formats { margin-top: 0.5rem; color: #94a3b8; font-size: 0.82rem; letter-spacing: 0.3px; }

    .queue {
      background: #fff;
      border: 1px solid #e5e7eb;
      border-radius: 14px;
      padding: 0.5rem 0.5rem 0.75rem;
    }
    .queue-head {
      display: flex; justify-content: space-between; align-items: center;
      padding: 0.5rem 0.75rem 0.25rem;
    }
    .queue-head h3 { margin: 0; font-size: 0.95rem; }
    .link-btn {
      border: 0; background: transparent; color: #0f766e;
      cursor: pointer; font-weight: 600; font-size: 0.85rem;
    }
    .link-btn:hover:not(:disabled) { text-decoration: underline; }
    .link-btn:disabled { opacity: 0.5; cursor: not-allowed; }

    .file-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.4rem; }
    .file-row {
      display: flex; align-items: center; gap: 0.85rem;
      padding: 0.65rem 0.75rem;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      background: #f8fafc;
    }
    .file-row.row-success { border-color: #a7f3d0; background: #ecfdf5; }
    .file-row.row-error { border-color: #fecaca; background: #fef2f2; }

    .file-icon {
      width: 38px; height: 38px;
      display: grid; place-items: center;
      border-radius: 8px;
      background: #0f766e;
      color: #fff;
      font-weight: 700;
      font-size: 0.7rem;
      letter-spacing: 0.5px;
      text-transform: uppercase;
      flex-shrink: 0;
    }
    .file-meta { flex: 1; min-width: 0; }
    .file-name {
      margin: 0; font-weight: 600;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .file-meta .muted { margin: 0.1rem 0 0; }

    .remove-btn {
      width: 28px; height: 28px;
      border: 0; border-radius: 50%;
      background: #e2e8f0; color: #475569;
      cursor: pointer; font-size: 1.05rem; line-height: 1;
      flex-shrink: 0;
    }
    .remove-btn:hover:not(:disabled) { background: #fee2e2; color: #991b1b; }
    .remove-btn:disabled { opacity: 0.4; cursor: not-allowed; }

    .banner.err {
      padding: 0.7rem 0.9rem;
      border-radius: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2; color: #991b1b;
      font-size: 0.9rem;
    }

    .actions { display: flex; justify-content: flex-end; gap: 0.6rem; }
    .btn-primary { padding: 0.7rem 1.4rem; font-weight: 600; }
    .btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-ghost {
      background: transparent; color: #334155;
      border: 1px solid #cbd5e1;
      padding: 0.7rem 1rem; font-weight: 500;
    }
    .btn-ghost:hover:not(:disabled) { background: #f1f5f9; }
    .btn-ghost:disabled { opacity: 0.55; cursor: not-allowed; }
  `]
})
export class UploadPageComponent {
  private readonly api = inject(ApiService)
  private readonly router = inject(Router)

  @ViewChild('fileInput') fileInput!: ElementRef<HTMLInputElement>

  readonly accepted = ACCEPTED
  queue: QueuedFile[] = []
  loading = false
  rejectMessage = ''
  dragover = false

  get hasUploadable(): boolean {
    return this.queue.some((q) => q.status === 'queued' || q.status === 'error')
  }

  get uploadableCount(): number {
    return this.queue.filter((q) => q.status === 'queued' || q.status === 'error').length
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement
    this.addFiles(input.files)
    input.value = ''
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault()
    this.dragover = true
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault()
    this.dragover = false
  }

  onDrop(event: DragEvent): void {
    event.preventDefault()
    this.dragover = false
    this.addFiles(event.dataTransfer?.files ?? null)
  }

  addFiles(list: FileList | null): void {
    this.rejectMessage = ''
    if (!list || list.length === 0) return

    const rejected: string[] = []
    for (const file of Array.from(list)) {
      if (!ACCEPTED_EXT.includes(this.fileExt(file.name).toLowerCase())) {
        rejected.push(file.name)
        continue
      }
      this.queue.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        status: 'queued'
      })
    }
    if (rejected.length > 0) {
      this.rejectMessage = `Skipped unsupported files: ${rejected.join(', ')}`
    }
  }

  removeFile(id: string): void {
    this.queue = this.queue.filter((q) => q.id !== id)
  }

  clearAll(): void {
    if (this.loading) return
    this.queue = []
    this.rejectMessage = ''
  }

  fileExt(name: string): string {
    const i = name.lastIndexOf('.')
    return i >= 0 ? name.slice(i + 1) : '?'
  }

  formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  }

  uploadAll(): void {
    const pending = this.queue.filter((q) => q.status === 'queued' || q.status === 'error')
    if (!pending.length) return

    this.loading = true
    pending.forEach((q) => { q.status = 'uploading'; q.error = undefined })

    const requests = pending.map((item) => {
      const formData = new FormData()
      formData.append('file', item.file)
      return this.api.uploadDocument(formData).pipe(
        map((doc: DocumentDetail) => ({ item, doc, error: null as null | string })),
        catchError((err: HttpErrorResponse) =>
          of({ item, doc: null as DocumentDetail | null, error: err.error?.detail || 'Upload failed' })
        )
      )
    })

    forkJoin(requests).subscribe((results) => {
      let firstSuccessId: string | undefined
      for (const r of results) {
        if (r.error || !r.doc) {
          r.item.status = 'error'
          r.item.error = r.error ?? 'Upload failed'
        } else {
          r.item.status = 'success'
          r.item.resultId = r.doc.id
          if (!firstSuccessId) firstSuccessId = r.doc.id
        }
      }
      this.loading = false

      const successes = results.filter((r) => !r.error).length
      if (results.length === 1 && successes === 1 && firstSuccessId) {
        this.router.navigate(['/documents', firstSuccessId])
      } else if (successes > 0 && results.every((r) => !r.error)) {
        this.router.navigate(['/'])
      }
    })
  }
}
