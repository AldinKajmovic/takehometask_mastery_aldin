import { CommonModule } from '@angular/common'
import { Component, OnInit, inject } from '@angular/core'
import { HttpErrorResponse } from '@angular/common/http'
import { RouterLink } from '@angular/router'
import { ApiService, DocumentSummary, DashboardStats } from '../../../core/services/api.service'

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <section class="dashboard">
      <header class="head">
        <div>
          <h2>Documents</h2>
          <p class="muted">Your processed documents and their validation status.</p>
        </div>
        <a class="btn btn-primary" routerLink="/upload">+ Upload</a>
      </header>

      <div class="stats" *ngIf="!loading && stats">
        <div class="stat">
          <span class="stat-label">Total</span>
          <span class="stat-value">{{ stats.total_documents }}</span>
        </div>
        <div class="stat">
          <span class="stat-label">Validated</span>
          <span class="stat-value ok">{{ stats.by_status['validated'] || 0 }}</span>
        </div>
        <div class="stat">
          <span class="stat-label">Needs review</span>
          <span class="stat-value warn">{{ stats.by_status['needs_review'] || 0 }}</span>
        </div>
        <div class="stat">
          <span class="stat-label">Rejected</span>
          <span class="stat-value err">{{ stats.by_status['rejected'] || 0 }}</span>
        </div>
      </div>

      <div class="totals-by-currency" *ngIf="!loading && stats && statsByCurrency.length > 0">
        <h3 class="totals-heading">Totals by currency</h3>
        <div class="totals-grid">
          <div class="currency-card" *ngFor="let row of statsByCurrency">
            <div class="currency-card-head">
              <span class="currency-code">{{ row.currency }}</span>
              <span class="muted small">{{ row.count }} {{ row.count === 1 ? 'doc' : 'docs' }}</span>
            </div>
            <div class="currency-amount">{{ row.total | number:'1.2-2' }}</div>
          </div>
        </div>
      </div>

      <div *ngIf="loading" class="empty muted">Loading…</div>
      <p *ngIf="!loading && error" class="banner err" role="alert">{{ error }}</p>
      <p *ngIf="actionError" class="banner err" role="alert">{{ actionError }}</p>

      <div *ngIf="!loading && !error && documents.length === 0" class="empty">
        <p>No documents yet.</p>
        <a class="btn btn-primary" routerLink="/upload">Upload your first document</a>
      </div>

      <div *ngIf="!loading && documents.length > 0" class="toolbar">
        <span class="muted small" *ngIf="selectedIds.size === 0">
          Select documents to delete
        </span>
        <span class="selection" *ngIf="selectedIds.size > 0">
          {{ selectedIds.size }} selected
        </span>
        <div class="toolbar-actions">
          <button type="button" class="btn btn-ghost" (click)="clearSelection()" [disabled]="selectedIds.size === 0 || busy">
            Clear selection
          </button>
          <button type="button" class="btn btn-danger" (click)="deleteSelected()"
                  [disabled]="selectedIds.size === 0 || busy">
            Delete selected
          </button>
        </div>
      </div>

      <div *ngIf="!loading && documents.length > 0" class="table-card">
        <div class="table-responsive">
          <table class="table">
            <thead>
              <tr>
                <th class="check-col">
                  <input type="checkbox" [checked]="allSelected" [indeterminate]="someSelected" (change)="toggleAll($event)" aria-label="Select all" />
                </th>
                <th>Filename</th>
                <th>Supplier</th>
                <th>Number</th>
                <th>Status</th>
                <th class="num">Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let doc of documents" [class.selected]="selectedIds.has(doc.id)">
                <td class="check-col">
                  <input type="checkbox" [checked]="selectedIds.has(doc.id)" (change)="toggleOne(doc.id)" [attr.aria-label]="'Select ' + doc.filename" />
                </td>
                <td class="filename">
                  <span class="ext-tag">{{ doc.sourceFormat }}</span>
                  {{ doc.filename }}
                </td>
                <td>{{ doc.supplier || '—' }}</td>
                <td>{{ doc.documentNumber || '—' }}</td>
                <td>
                  <span class="badge" [class]="'badge-' + doc.status">{{ statusLabel(doc.status) }}</span>
                </td>
                <td class="num">
                  <ng-container *ngIf="doc.total != null; else dash">
                    {{ doc.total | number:'1.2-2' }} {{ doc.currency || '' }}
                  </ng-container>
                  <ng-template #dash>—</ng-template>
                </td>
                <td class="row-action">
                  <a class="link" [routerLink]="['/documents', doc.id]">Open</a>
                  <button type="button" class="icon-btn" (click)="deleteOne(doc)"
                          [disabled]="busy" [attr.aria-label]="'Delete ' + doc.filename" title="Delete">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M3 6h18" />
                      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                      <path d="M10 11v6M14 11v6" />
                    </svg>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="pagination" *ngIf="totalPages > 1">
          <button class="btn btn-ghost btn-sm" [disabled]="currentPage === 1 || loading" (click)="goToPage(currentPage - 1)">
            &laquo; Prev
          </button>
          <div class="page-info">
            Page <strong>{{ currentPage }}</strong> of {{ totalPages }}
          </div>
          <button class="btn btn-ghost btn-sm" [disabled]="currentPage === totalPages || loading" (click)="goToPage(currentPage + 1)">
            Next &raquo;
          </button>
        </div>
      </div>
    </section>
  `,
  styles: [`
    .dashboard { display: flex; flex-direction: column; gap: 1.25rem; }
    .head { display: flex; justify-content: space-between; align-items: flex-end; gap: 1rem; flex-wrap: wrap; }
    .head h2 { margin: 0 0 0.2rem; }
    .muted { color: #64748b; margin: 0; }
    .small { font-size: 0.85rem; }

    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 0.75rem;
    }
    .stat {
      background: #fff; border: 1px solid #e5e7eb; border-radius: 12px;
      padding: 0.85rem 1rem;
      display: flex; flex-direction: column; gap: 0.2rem;
    }
    .stat-label { font-size: 0.78rem; color: #64748b; text-transform: uppercase; letter-spacing: 0.6px; }
    .stat-value { font-size: 1.35rem; font-weight: 700; color: #0f172a; }
    .stat-value.ok { color: #047857; }
    .stat-value.warn { color: #b45309; }
    .stat-value.err { color: #b91c1c; }

    .totals-by-currency { display: flex; flex-direction: column; gap: 0.5rem; }
    .totals-heading {
      margin: 0 0 0.25rem; font-size: 0.78rem;
      color: #64748b; text-transform: uppercase; letter-spacing: 0.6px; font-weight: 600;
    }
    .totals-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 0.75rem;
    }
    .currency-card {
      background: #fff; border: 1px solid #e5e7eb; border-radius: 12px;
      padding: 0.85rem 1rem;
      display: flex; flex-direction: column; gap: 0.35rem;
    }
    .currency-card-head { display: flex; justify-content: space-between; align-items: baseline; }
    .currency-code {
      display: inline-block;
      padding: 0.15rem 0.5rem;
      background: #ecfdf5; color: #065f46;
      border: 1px solid #a7f3d0;
      border-radius: 6px;
      font-size: 0.75rem; font-weight: 700; letter-spacing: 0.5px;
    }
    .currency-amount { font-size: 1.3rem; font-weight: 700; color: #0f172a; font-variant-numeric: tabular-nums; }

    .empty {
      background: #fff; border: 1px dashed #cbd5e1; border-radius: 14px;
      padding: 2.5rem 1rem; text-align: center;
      display: flex; flex-direction: column; align-items: center; gap: 0.75rem;
    }

    .toolbar {
      display: flex; justify-content: space-between; align-items: center;
      flex-wrap: wrap; gap: 0.6rem;
      padding: 0.6rem 0.85rem;
      background: #fff; border: 1px solid #e5e7eb; border-radius: 12px;
    }
    .selection { font-weight: 600; color: #0f172a; }
    .toolbar-actions { display: flex; gap: 0.5rem; flex-wrap: wrap; }

    .table-card {
      background: #fff; border: 1px solid #e5e7eb; border-radius: 14px;
      overflow: hidden;
    }
    .table-responsive {
      overflow-x: auto;
      width: 100%;
    }
    .table { width: 100%; border-collapse: collapse; font-size: 0.92rem; }
    thead th {
      text-align: left; padding: 0.7rem 1rem;
      font-size: 0.78rem; letter-spacing: 0.5px; text-transform: uppercase;
      color: #64748b; background: #f8fafc;
      border-bottom: 1px solid #e5e7eb; font-weight: 600;
    }
    tbody td { padding: 0.85rem 1rem; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
    tbody tr:last-child td { border-bottom: 0; }
    tbody tr:hover { background: #f8fafc; }
    tbody tr.selected { background: #f0fdfa; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .row-action { text-align: right; white-space: nowrap; display: flex; gap: 0.85rem; align-items: center; justify-content: flex-end; }
    .check-col { width: 36px; text-align: center; }
    .check-col input { cursor: pointer; }

    .filename { display: flex; align-items: center; gap: 0.55rem; font-weight: 500; }
    .ext-tag {
      display: inline-block; padding: 0.15rem 0.4rem;
      background: #e2e8f0; color: #334155;
      border-radius: 4px; font-size: 0.7rem; font-weight: 600;
      text-transform: uppercase; letter-spacing: 0.4px;
    }

    .badge {
      display: inline-block; padding: 0.2rem 0.55rem;
      border-radius: 999px; font-size: 0.74rem; font-weight: 600;
      letter-spacing: 0.3px; border: 1px solid transparent;
    }
    .badge-validated { background: #ecfdf5; color: #065f46; border-color: #a7f3d0; }
    .badge-needs_review { background: #fffbeb; color: #92400e; border-color: #fde68a; }
    .badge-rejected { background: #fef2f2; color: #991b1b; border-color: #fecaca; }
    .badge-uploaded { background: #eff6ff; color: #1e40af; border-color: #bfdbfe; }

    .link { color: #0f766e; font-weight: 600; text-decoration: none; }
    .link:hover { text-decoration: underline; }

    .icon-btn {
      display: inline-grid; place-items: center;
      width: 30px; height: 30px;
      background: transparent; border: 1px solid transparent;
      border-radius: 6px; color: #64748b; cursor: pointer;
    }
    .icon-btn:hover:not(:disabled) { background: #fef2f2; color: #b91c1c; border-color: #fecaca; }
    .icon-btn:disabled { opacity: 0.4; cursor: not-allowed; }

    .btn-ghost {
      background: transparent; color: #334155;
      border: 1px solid #cbd5e1;
      padding: 0.5rem 0.85rem; font-weight: 500;
      border-radius: 8px; cursor: pointer;
    }
    .btn-ghost:hover:not(:disabled) { background: #f1f5f9; }
    .btn-danger {
      background: #b91c1c; color: #fff; border: 0;
      padding: 0.5rem 0.85rem; font-weight: 600;
      border-radius: 8px; cursor: pointer;
    }
    .btn-danger:hover:not(:disabled) { background: #991b1b; }
    .btn-danger-ghost {
      background: transparent; color: #b91c1c;
      border: 1px solid #fecaca;
      padding: 0.5rem 0.85rem; font-weight: 600;
      border-radius: 8px; cursor: pointer;
    }
    .btn-danger-ghost:hover:not(:disabled) { background: #fef2f2; }
    .btn-ghost:disabled, .btn-danger:disabled, .btn-danger-ghost:disabled { opacity: 0.5; cursor: not-allowed; }

    .banner.err {
      padding: 0.7rem 0.9rem; border-radius: 10px;
      background: #fef2f2; color: #991b1b; border: 1px solid #fecaca;
    }

    .pagination {
      display: flex; justify-content: center; align-items: center; gap: 1.5rem;
      padding: 1rem; border-top: 1px solid #f1f5f9;
      background: #f8fafc;
    }
    .page-info { font-size: 0.88rem; color: #475569; }
    .btn-sm { padding: 0.35rem 0.7rem; font-size: 0.85rem; }
  `]
})
export class DashboardPageComponent implements OnInit {
  private readonly api = inject(ApiService)

  loading = true
  busy = false
  documents: DocumentSummary[] = []
  stats: DashboardStats | null = null

  currentPage = 1
  totalPages = 0
  totalItems = 0
  pageSize = 10

  selectedIds = new Set<string>()
  error = ''
  actionError = ''

  get allSelected(): boolean {
    return this.documents.length > 0 && this.selectedIds.size === this.documents.length
  }

  get someSelected(): boolean {
    return this.selectedIds.size > 0 && this.selectedIds.size < this.documents.length
  }

  ngOnInit(): void {
    this.load()
  }

  load(): void {
    this.loading = true

    // Fetch stats and documents in parallel
    const stats$ = this.api.getStats()
    const docs$ = this.api.listDocuments(this.currentPage, this.pageSize)

    stats$.subscribe({
      next: (stats) => this.stats = stats,
      error: () => console.error('Failed to load stats')
    })

    docs$.subscribe({
      next: (res) => {
        this.documents = res.items
        this.totalItems = res.total
        this.totalPages = res.pages
        this.currentPage = res.page
        this.loading = false
      },
      error: () => {
        this.error = 'Failed to load documents.'
        this.loading = false
      }
    })
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages) return
    this.currentPage = page
    this.load()
  }

  get statsByCurrency(): { currency: string; total: number; count: number }[] {
    if (!this.stats) return []
    return Object.entries(this.stats.by_currency_total)
      .map(([currency, data]) => ({ currency, ...data }))
      .sort((a, b) => b.total - a.total)
  }

  statusLabel(status: string): string {
    return status.replace(/_/g, ' ')
  }

  toggleOne(id: string): void {
    if (this.selectedIds.has(id)) this.selectedIds.delete(id)
    else this.selectedIds.add(id)
  }

  toggleAll(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked
    if (checked) this.documents.forEach((d) => this.selectedIds.add(d.id))
    else this.selectedIds.clear()
  }

  clearSelection(): void {
    this.selectedIds.clear()
  }

  deleteOne(doc: DocumentSummary): void {
    if (!confirm(`Delete "${doc.filename}"? This cannot be undone.`)) return
    this.busy = true
    this.actionError = ''
    this.api.deleteDocument(doc.id).subscribe({
      next: () => {
        this.selectedIds.delete(doc.id)
        // If it was the only item on the page (not first page), go back
        if (this.documents.length === 1 && this.currentPage > 1) {
          this.currentPage--
        }
        this.load()
        this.busy = false
      },
      error: (err: HttpErrorResponse) => {
        this.actionError = err.error?.detail || 'Failed to delete document.'
        this.busy = false
      }
    })
  }

  deleteSelected(): void {
    const ids = Array.from(this.selectedIds)
    if (ids.length === 0) return
    if (!confirm(`Delete ${ids.length} document${ids.length === 1 ? '' : 's'}? This cannot be undone.`)) return
    
    this.busy = true
    this.actionError = ''
    this.api.bulkDeleteDocuments(ids).subscribe({
      next: () => {
        this.selectedIds.clear()
        // If we deleted everything on this page (not first page), go back
        if (this.documents.length <= ids.length && this.currentPage > 1) {
          this.currentPage--
        }
        this.load()
        this.busy = false
      },
      error: (err: HttpErrorResponse) => {
        this.actionError = err.error?.detail || 'Failed to delete documents.'
        this.busy = false
      }
    })
  }
}
