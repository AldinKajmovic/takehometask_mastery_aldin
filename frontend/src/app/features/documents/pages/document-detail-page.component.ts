import { CommonModule } from '@angular/common'
import { Component, OnInit, inject } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { HttpErrorResponse } from '@angular/common/http'
import { ActivatedRoute, Router, RouterLink } from '@angular/router'
import { ApiService, DocumentDetail, DocumentLineItem } from '../../../core/services/api.service'

interface EditableLineItem {
  description: string
  quantity: number | null
  unitPrice: number | null
  total: number | null
}

interface EditableForm {
  documentType: string
  supplier: string
  documentNumber: string
  issueDate: string
  dueDate: string
  currency: string
  subtotal: number | null
  tax: number | null
  discount: number | null
  total: number | null
  lineItems: EditableLineItem[]
}

@Component({
  selector: 'app-document-detail-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <section class="detail-wrap" *ngIf="!loading && document">
      <header class="head">
        <div>
          <a routerLink="/" class="back-link">← Back to documents</a>
          <h2>{{ document.filename }}</h2>
          <p class="muted small">
            <span class="ext-tag">{{ document.sourceFormat }}</span>
            <span class="badge" [class]="'badge-' + document.status">{{ statusLabel(document.status) }}</span>
          </p>
        </div>
        <div class="head-actions">
          <button type="button" class="btn btn-ghost" (click)="resetForm()" [disabled]="busy || !dirty">Discard</button>
          <button type="button" class="btn btn-danger-ghost" (click)="reject()"
                  [disabled]="busy || rejecting || document.status === 'rejected'">
            {{ rejecting ? 'Rejecting…' : 'Reject' }}
          </button>
          <button type="button" class="btn btn-primary" (click)="save()" [disabled]="busy || !dirty || hasFormErrors">
            {{ busy ? 'Saving…' : 'Save changes' }}
          </button>
          <button type="button" class="btn btn-success" (click)="confirmDoc()"
                  [disabled]="busy || document.status === 'validated' || hasFormErrors">
            Confirm &amp; validate
          </button>
        </div>
      </header>

      <p *ngIf="actionError" class="banner err" role="alert">{{ actionError }}</p>
      <p *ngIf="actionInfo" class="banner ok">{{ actionInfo }}</p>

      <div class="issues-card" *ngIf="visibleIssues.length > 0">
        <h3>Validation issues ({{ visibleIssues.length }})</h3>
        <ul class="issues-list">
          <li *ngFor="let issue of visibleIssues" [class]="'issue ' + issue.severity">
            <span class="issue-tag">{{ issue.severity }}</span>
            <span>{{ issue.message }}</span>
          </li>
        </ul>
      </div>

      <div class="layout">
        <form class="form-card" (ngSubmit)="save()" autocomplete="off">
          <h3>Extracted fields</h3>

          <div class="grid-2">
            <label class="field" [class.has-issue]="hasFieldError('documentType')">
              <span>Document type</span>
              <select class="input" [(ngModel)]="form.documentType" name="documentType"
                      (ngModelChange)="onFieldChange('documentType')">
                <option value="">— select —</option>
                <option value="invoice">Invoice</option>
                <option value="purchase_order">Purchase order</option>
                <option value="receipt">Receipt</option>
              </select>
              <small class="field-issue" *ngIf="fieldError('documentType') as msg">{{ msg }}</small>
            </label>

            <label class="field" [class.has-issue]="hasFieldError('supplier')">
              <span>Supplier / company</span>
              <input class="input" type="text" [(ngModel)]="form.supplier" name="supplier"
                     (ngModelChange)="onFieldChange('supplier')" />
              <small class="field-issue" *ngIf="fieldError('supplier') as msg">{{ msg }}</small>
            </label>

            <label class="field" [class.has-issue]="hasFieldError('documentNumber')">
              <span>Document number</span>
              <input class="input" type="text" [(ngModel)]="form.documentNumber" name="documentNumber"
                     (ngModelChange)="onFieldChange('documentNumber')" />
              <small class="field-issue" *ngIf="fieldError('documentNumber') as msg">{{ msg }}</small>
            </label>

            <label class="field" [class.has-issue]="hasFieldError('currency')">
              <span>Currency</span>
              <input class="input" type="text" maxlength="3" [(ngModel)]="form.currency" name="currency"
                     placeholder="USD" (ngModelChange)="onFieldChange('currency')" />
              <small class="field-issue" *ngIf="fieldError('currency') as msg">{{ msg }}</small>
            </label>

            <label class="field" [class.has-issue]="hasFieldError('issueDate')">
              <span>Issue date</span>
              <input class="input" type="date" [(ngModel)]="form.issueDate" name="issueDate"
                     [max]="today" (ngModelChange)="onFieldChange('issueDate')" />
              <small class="field-issue" *ngIf="fieldError('issueDate') as msg">{{ msg }}</small>
            </label>

            <label class="field" [class.has-issue]="hasFieldError('dueDate')">
              <span>Due date</span>
              <input class="input" type="date" [(ngModel)]="form.dueDate" name="dueDate"
                     (ngModelChange)="onFieldChange('dueDate')" />
              <small class="field-issue" *ngIf="fieldError('dueDate') as msg">{{ msg }}</small>
            </label>
          </div>

          <h3 class="line-heading">
            Line items
            <button type="button" class="link-btn" (click)="addLineItem()">+ Add row</button>
          </h3>

          <div class="lines-empty muted" *ngIf="form.lineItems.length === 0">
            No line items extracted. Click "Add row" to add one.
          </div>

          <div class="table-responsive">
            <div class="lines-table" *ngIf="form.lineItems.length > 0">
              <div class="lines-head">
                <div>Description</div>
                <div class="num">Qty</div>
                <div class="num">Unit price</div>
                <div class="num">Line total</div>
                <div></div>
              </div>
              <div class="lines-row" *ngFor="let li of form.lineItems; let i = index">
                <input class="input" type="text" [(ngModel)]="li.description" [name]="'liDesc' + i"
                       placeholder="Description" (ngModelChange)="onLineItemChange()" />
                <input class="input num" type="number" step="any" [(ngModel)]="li.quantity" [name]="'liQty' + i"
                       (ngModelChange)="onLineItemChange()" />
                <input class="input num" type="number" step="any" [(ngModel)]="li.unitPrice" [name]="'liUnit' + i"
                       (ngModelChange)="onLineItemChange()" />
                <input class="input num" type="number" step="any" [(ngModel)]="li.total" [name]="'liTotal' + i"
                       (ngModelChange)="onLineItemChange()" />
                <button type="button" class="icon-btn" (click)="removeLineItem(i)" aria-label="Remove row" title="Remove row">×</button>
              </div>
            </div>
          </div>

          <h3 class="totals-heading">Totals</h3>
          <div class="grid-4">
            <label class="field" [class.has-issue]="hasFieldError('subtotal')">
              <span>Subtotal</span>
              <input class="input num" type="number" step="any" [(ngModel)]="form.subtotal" name="subtotal"
                     (ngModelChange)="onFieldChange('subtotal')" />
            </label>
            <label class="field" [class.has-issue]="hasFieldError('tax')">
              <span>Tax</span>
              <input class="input num" type="number" step="any" [(ngModel)]="form.tax" name="tax"
                     (ngModelChange)="onFieldChange('tax')" />
            </label>
            <label class="field">
              <span>Discount</span>
              <input class="input num" type="number" step="any" [(ngModel)]="form.discount" name="discount" />
            </label>
            <label class="field" [class.has-issue]="hasFieldError('total')">
              <span>Total</span>
              <input class="input num" type="number" step="any" [(ngModel)]="form.total" name="total"
                     (ngModelChange)="onFieldChange('total')" />
              <small class="field-issue" *ngIf="fieldError('total') as msg">{{ msg }}</small>
            </label>
          </div>
        </form>

        <aside class="raw-card">
          <div class="raw-head">
            <h3>Extracted text</h3>
            <span class="muted small">Source for the form fields</span>
          </div>
          <pre class="raw-text">{{ document.rawText || '(no raw text captured)' }}</pre>
        </aside>
      </div>
    </section>

    <p *ngIf="loading">Loading document…</p>
    <p *ngIf="!loading && error" class="banner err" role="alert">{{ error }}</p>
  `,
  styles: [`
    .detail-wrap { display: flex; flex-direction: column; gap: 1.25rem; }

    .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap; }
    .head h2 { margin: 0.25rem 0 0.4rem; }
    .table-responsive { overflow-x: auto; width: 100%; }
    .back-link { color: #0f766e; text-decoration: none; font-size: 0.88rem; font-weight: 600; }
    .back-link:hover { text-decoration: underline; }
    .head-actions { display: flex; gap: 0.5rem; }
    .muted { color: #64748b; margin: 0; }
    .small { font-size: 0.85rem; display: flex; align-items: center; gap: 0.5rem; }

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

    .issues-card {
      background: #fff; border: 1px solid #e5e7eb; border-radius: 14px;
      padding: 1rem 1.25rem;
    }
    .issues-card h3 { margin: 0 0 0.6rem; font-size: 1rem; }
    .issues-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.4rem; }
    .issue {
      display: flex; align-items: flex-start; gap: 0.6rem;
      padding: 0.55rem 0.7rem; border-radius: 8px;
      border: 1px solid transparent;
      font-size: 0.9rem;
    }
    .issue.error { background: #fef2f2; color: #991b1b; border-color: #fecaca; }
    .issue.warning { background: #fffbeb; color: #92400e; border-color: #fde68a; }
    .issue-tag {
      display: inline-block; padding: 0.05rem 0.4rem;
      border-radius: 4px; font-size: 0.7rem; font-weight: 700;
      text-transform: uppercase; letter-spacing: 0.5px;
      background: rgba(255,255,255,0.7);
    }

    .layout {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
      gap: 1.25rem;
    }
    @media (max-width: 960px) { .layout { grid-template-columns: 1fr; } }

    .form-card, .raw-card {
      background: #fff; border: 1px solid #e5e7eb; border-radius: 14px;
      padding: 1.25rem;
    }
    .form-card h3 { margin: 0 0 0.85rem; font-size: 1rem; }
    .line-heading, .totals-heading {
      display: flex; justify-content: space-between; align-items: center;
      margin-top: 1.5rem !important;
    }

    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem 1rem; }
    .grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.85rem 1rem; }
    @media (max-width: 720px) {
      .grid-2, .grid-4 { grid-template-columns: 1fr; }
    }

    .field { display: flex; flex-direction: column; gap: 0.3rem; }
    .field span { font-size: 0.78rem; color: #334155; font-weight: 600; letter-spacing: 0.3px; }
    .field.has-issue .input { border-color: #f87171; background: #fef2f2; }
    .field-issue { color: #b91c1c; font-size: 0.75rem; }

    .input.num { text-align: right; font-variant-numeric: tabular-nums; }
    .input:focus { outline: 2px solid #0f766e33; border-color: #0f766e; }
    select.input { background: #fff; }

    .lines-empty {
      padding: 1rem; text-align: center;
      border: 1px dashed #cbd5e1; border-radius: 10px;
      font-size: 0.88rem;
    }
    .lines-table { display: flex; flex-direction: column; gap: 0.4rem; }
    .lines-head, .lines-row {
      display: grid;
      grid-template-columns: 2.4fr 0.7fr 1fr 1fr 32px;
      gap: 0.5rem;
      align-items: center;
    }
    .lines-head {
      font-size: 0.74rem; color: #64748b;
      text-transform: uppercase; letter-spacing: 0.4px;
      padding: 0 0.25rem;
    }
    .lines-head .num { text-align: right; }
    @media (max-width: 720px) {
      .lines-head { display: none; }
      .lines-row { grid-template-columns: 1fr 32px; }
    }

    .form-footer {
      display: flex; justify-content: flex-end; gap: 0.5rem;
      margin-top: 1.5rem; padding-top: 1rem;
      border-top: 1px solid #f1f5f9;
    }

    .raw-card h3 { margin: 0; font-size: 1rem; }
    .raw-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.6rem; }
    .raw-text {
      max-height: 480px; overflow: auto;
      background: #0f172a; color: #cbd5e1;
      border-radius: 10px; padding: 0.85rem;
      font-size: 0.78rem; line-height: 1.45;
      white-space: pre-wrap; word-break: break-word;
      margin: 0;
    }

    .link-btn {
      border: 0; background: transparent; color: #0f766e;
      cursor: pointer; font-weight: 600; font-size: 0.85rem;
    }
    .link-btn:hover { text-decoration: underline; }

    .icon-btn {
      width: 28px; height: 28px;
      border: 0; border-radius: 50%;
      background: #f1f5f9; color: #475569;
      cursor: pointer; font-size: 1rem; line-height: 1;
    }
    .icon-btn:hover { background: #fee2e2; color: #991b1b; }

    .btn-primary { padding: 0.55rem 1rem; }
    .btn-primary:disabled, .btn-ghost:disabled,
    .btn-success:disabled, .btn-danger-ghost:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-ghost {
      background: transparent; color: #334155;
      border: 1px solid #cbd5e1;
      padding: 0.55rem 0.9rem; font-weight: 500;
      border-radius: 10px; cursor: pointer;
    }
    .btn-ghost:hover:not(:disabled) { background: #f1f5f9; }
    .btn-success {
      background: #047857; color: #fff; border: 0;
      padding: 0.55rem 1rem; font-weight: 600;
      border-radius: 10px; cursor: pointer;
    }
    .btn-success:hover:not(:disabled) { background: #065f46; }
    .btn-danger-ghost {
      background: transparent; color: #b91c1c;
      border: 1px solid #fecaca;
      padding: 0.55rem 0.9rem; font-weight: 600;
      border-radius: 10px; cursor: pointer;
    }
    .btn-danger-ghost:hover:not(:disabled) { background: #fef2f2; }

    .banner {
      padding: 0.7rem 0.9rem; border-radius: 10px;
      border: 1px solid transparent; font-size: 0.9rem;
    }
    .banner.err { background: #fef2f2; color: #991b1b; border-color: #fecaca; }
    .banner.ok { background: #ecfdf5; color: #065f46; border-color: #a7f3d0; }
  `]
})
export class DocumentDetailPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute)
  private readonly router = inject(Router)
  private readonly api = inject(ApiService)

  loading = true
  busy = false
  document: DocumentDetail | null = null
  error = ''
  actionError = ''
  actionInfo = ''

  form: EditableForm = this.emptyForm()
  private snapshot = ''
  private dismissedFields = new Set<string>()
  readonly today = new Date().toISOString().slice(0, 10)

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id')
    if (!id) {
      this.error = 'Missing document ID.'
      this.loading = false
      return
    }
    this.fetch(id)
  }

  fetch(id: string): void {
    this.api.getDocumentById(id).subscribe({
      next: (doc) => {
        this.document = doc
        this.populateForm(doc)
        this.loading = false
      },
      error: () => {
        this.error = 'Failed to load document.'
        this.loading = false
      }
    })
  }

  private emptyForm(): EditableForm {
    return {
      documentType: '', supplier: '', documentNumber: '',
      issueDate: '', dueDate: '',
      currency: '', subtotal: null, tax: null, discount: null, total: null,
      lineItems: []
    }
  }

  private populateForm(doc: DocumentDetail): void {
    this.form = {
      documentType: doc.documentType || '',
      supplier: doc.supplier || '',
      documentNumber: doc.documentNumber || '',
      issueDate: this.toDateInput(doc.issueDate),
      dueDate: this.toDateInput(doc.dueDate),
      currency: doc.currency || '',
      subtotal: doc.subtotal ?? null,
      tax: doc.tax ?? null,
      discount: doc.discount ?? null,
      total: doc.total ?? null,
      lineItems: (doc.lineItems || []).map((li) => ({
        description: li.description || '',
        quantity: li.quantity ?? null,
        unitPrice: li.unitPrice ?? null,
        total: li.total ?? null
      }))
    }
    this.snapshot = JSON.stringify(this.form)
    this.dismissedFields.clear()
  }

  private toDateInput(value?: string | null): string {
    if (!value) return ''
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(value)
    return m ? m[1] : value
  }

  get dirty(): boolean {
    return JSON.stringify(this.form) !== this.snapshot
  }

  resetForm(): void {
    if (this.document) this.populateForm(this.document)
    this.actionError = this.actionInfo = ''
  }

  addLineItem(): void {
    this.form.lineItems = [
      ...this.form.lineItems,
      { description: '', quantity: null, unitPrice: null, total: null }
    ]
  }

  removeLineItem(idx: number): void {
    this.form.lineItems = this.form.lineItems.filter((_, i) => i !== idx)
  }

  /** Server-reported issues for `field`, minus any the user has dismissed by editing. */
  private serverIssueFor(field: string): string | null {
    if (this.dismissedFields.has(field)) return null
    const issue = this.document?.issues.find((i) => i.field === field)
    return issue ? issue.message : null
  }

  /** Client-side rule check; returns the first error message for `field` or null. */
  private clientErrorFor(field: string): string | null {
    if (field === 'issueDate' && this.form.issueDate) {
      if (this.form.issueDate > this.today) {
        return "Issue date can't be in the future."
      }
    }
    if (field === 'dueDate' && this.form.dueDate && this.form.issueDate) {
      if (this.form.dueDate < this.form.issueDate) {
        return "Due date can't be before the issue date."
      }
    }
    if (field === 'total') {
      return this.totalsMismatch()
    }
    return null
  }

  /** subtotal + tax - discount must equal total (when all are present). */
  private totalsMismatch(): string | null {
    const sub = this.numOrNull(this.form.subtotal)
    const tax = this.numOrNull(this.form.tax) ?? 0
    const discount = this.numOrNull(this.form.discount) ?? 0
    const total = this.numOrNull(this.form.total)
    if (sub === null || total === null) return null
    const expected = sub + tax - discount;
    const observed = total;
    if (Math.abs(expected - observed) > 0.01) {
      return `subtotal + tax - discount = ${expected} but total is ${observed}`
    }
    return null
  }

  private numOrNull(v: number | null): number | null {
    if (v === null || v === undefined || (v as unknown) === '') return null
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }

  fieldError(field: string): string | null {
    return this.clientErrorFor(field) || this.serverIssueFor(field)
  }

  hasFieldError(field: string): boolean {
    return this.fieldError(field) !== null
  }

  /** Fields that share a "totals consistency" server issue. Editing any one
   *  should clear the message on `total` instantly — the client recomputes it. */
  private static readonly TOTAL_FIELDS = ['subtotal', 'tax', 'discount', 'total']

  /** Mark server-reported issues dismissed when the user edits a related field. */
  onFieldChange(field: string): void {
    this.dismissedFields.add(field)
    if (field === 'issueDate') this.dismissedFields.add('dueDate')
    if (DocumentDetailPageComponent.TOTAL_FIELDS.includes(field)) {
      DocumentDetailPageComponent.TOTAL_FIELDS.forEach((f) => this.dismissedFields.add(f))
    }
  }

  onLineItemChange(): void {
    this.dismissedFields.add('lineItems')
    DocumentDetailPageComponent.TOTAL_FIELDS.forEach((f) => this.dismissedFields.add(f))
  }

  /** Issues panel — server issues the user hasn't dismissed yet, plus current client errors. */
  get visibleIssues(): { severity: 'error' | 'warning'; message: string; field?: string | null }[] {
    const list: { severity: 'error' | 'warning'; message: string; field?: string | null }[] = []
    const fieldsCovered = new Set<string>()
    for (const issue of this.document?.issues ?? []) {
      if (issue.field && this.dismissedFields.has(issue.field)) continue
      list.push(issue)
      if (issue.field) fieldsCovered.add(issue.field)
    }
    for (const f of ['issueDate', 'dueDate', 'total'] as const) {
      if (fieldsCovered.has(f)) continue
      const msg = this.clientErrorFor(f)
      if (msg) list.push({ severity: 'error', message: msg, field: f })
    }
    return list
  }

  get hasFormErrors(): boolean {
    return (
      this.clientErrorFor('issueDate') !== null ||
      this.clientErrorFor('dueDate') !== null ||
      this.clientErrorFor('total') !== null
    )
  }

  statusLabel(status: string): string {
    return status.replace(/_/g, ' ')
  }

  private buildPayload(): Partial<DocumentDetail> {
    return {
      documentType: this.form.documentType || null,
      supplier: this.form.supplier || null,
      documentNumber: this.form.documentNumber || null,
      issueDate: this.form.issueDate || null,
      dueDate: this.form.dueDate || null,
      currency: this.form.currency ? this.form.currency.toUpperCase() : null,
      subtotal: this.coerceNum(this.form.subtotal),
      tax: this.coerceNum(this.form.tax),
      discount: this.coerceNum(this.form.discount),
      total: this.coerceNum(this.form.total),
      lineItems: this.form.lineItems.map((li): DocumentLineItem => ({
        description: li.description || null,
        quantity: this.coerceNum(li.quantity),
        unitPrice: this.coerceNum(li.unitPrice),
        total: this.coerceNum(li.total)
      }))
    }
  }

  private coerceNum(v: number | null): number | null {
    if (v === null || v === undefined || v === ('' as unknown)) return null
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }

  save(): void {
    if (!this.document || !this.dirty) return
    this.busy = true
    this.actionError = this.actionInfo = ''

    this.api.updateDocument(this.document.id, this.buildPayload()).subscribe({
      next: (updated) => {
        this.document = updated
        this.populateForm(updated)
        this.busy = false
        this.actionInfo = 'Changes saved.'
      },
      error: (err: HttpErrorResponse) => {
        this.busy = false
        this.actionError = err.error?.detail || 'Failed to save changes.'
      }
    })
  }

  confirmDoc(): void {
    if (!this.document) return
    const proceed = !this.dirty || confirm('You have unsaved changes — save them first?')
    if (!proceed) return

    const run = () => {
      this.busy = true
      this.actionError = this.actionInfo = ''
      this.api.confirmDocument(this.document!.id).subscribe({
        next: (updated) => {
          this.document = updated
          this.populateForm(updated)
          this.busy = false
          this.actionInfo = updated.status === 'validated'
            ? 'Document confirmed and marked as validated.'
            : 'Confirmation blocked — fix remaining errors.'
        },
        error: (err: HttpErrorResponse) => {
          this.busy = false
          this.actionError = err.error?.detail || 'Failed to confirm document.'
        }
      })
    }

    if (this.dirty) {
      this.busy = true
      this.api.updateDocument(this.document.id, this.buildPayload()).subscribe({
        next: (updated) => {
          this.document = updated
          this.populateForm(updated)
          this.busy = false
          run()
        },
        error: (err: HttpErrorResponse) => {
          this.busy = false
          this.actionError = err.error?.detail || 'Failed to save changes.'
        }
      })
    } else {
      run()
    }
  }

  rejecting = false

  reject(): void {
    if (!this.document || this.rejecting || this.document.status === 'rejected') return
    if (!confirm('Mark this document as rejected?')) return
    this.rejecting = true
    this.busy = true
    this.actionError = this.actionInfo = ''
    this.api.updateDocument(this.document.id, { status: 'rejected' }).subscribe({
      next: () => {
        this.router.navigate(['/'])
      },
      error: (err: HttpErrorResponse) => {
        this.busy = false
        this.rejecting = false
        this.actionError = err.error?.detail || 'Failed to reject document.'
      }
    })
  }
}
