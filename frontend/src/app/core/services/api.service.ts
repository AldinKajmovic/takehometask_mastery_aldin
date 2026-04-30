import { HttpClient } from '@angular/common/http'
import { Injectable } from '@angular/core'
import { Observable } from 'rxjs'
import { environment } from '../../../environments/environment'

export interface LoginPayload {
  email: string
  password: string
}

export interface UserProfile {
  id: string
  email: string
}

export interface DocumentIssue {
  code: string
  severity: 'error' | 'warning'
  message: string
  field?: string | null
}

export interface DocumentLineItem {
  description?: string | null
  quantity?: number | null
  unitPrice?: number | null
  total?: number | null
}

export type DocumentStatus = 'uploaded' | 'needs_review' | 'validated' | 'rejected'

export interface DocumentSummary {
  id: string
  filename: string
  sourceFormat: string
  status: DocumentStatus
  supplier?: string | null
  documentNumber?: string | null
  total?: number | null
  currency?: string | null
}

export interface DocumentDetail extends DocumentSummary {
  documentType?: string | null
  issueDate?: string | null
  dueDate?: string | null
  subtotal?: number | null
  tax?: number | null
  discount?: number | null
  lineItems: DocumentLineItem[]
  issues: DocumentIssue[]
  rawText?: string
}

export interface PaginatedResponse<T> {
  items: T[]
  total: number
  page: number
  limit: number
  pages: number
}

export interface DashboardStats {
  total_documents: number
  by_status: Record<string, number>
  by_currency_total: Record<string, { total: number; count: number }>
  open_issue_count: number
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly apiUrl = `${environment.apiBaseUrl}/api`

  constructor(private readonly http: HttpClient) {}

  // ── Dashboard ─────────────────────────────────────────────────────────────
  getStats(): Observable<DashboardStats> {
    return this.http.get<DashboardStats>(`${this.apiUrl}/dashboard`, { withCredentials: true })
  }

  // ── Auth ──────────────────────────────────────────────────────────────────
  login(payload: LoginPayload): Observable<{ detail: string }> {
    return this.http.post<{ detail: string }>(`${this.apiUrl}/auth/login`, payload, {
      withCredentials: true
    })
  }

  register(payload: LoginPayload): Observable<{ id: string; email: string }> {
    return this.http.post<{ id: string; email: string }>(`${this.apiUrl}/auth/register`, payload, {
      withCredentials: true
    })
  }

  logout(): Observable<{ detail: string }> {
    return this.http.post<{ detail: string }>(`${this.apiUrl}/auth/logout`, {}, {
      withCredentials: true
    })
  }

  refresh(): Observable<{ detail: string }> {
    return this.http.post<{ detail: string }>(`${this.apiUrl}/auth/refresh`, {}, {
      withCredentials: true
    })
  }

  getProfile(): Observable<UserProfile> {
    return this.http.get<UserProfile>(`${this.apiUrl}/auth/me`, { withCredentials: true })
  }

  changeEmail(payload: { new_email: string; current_password: string }): Observable<UserProfile> {
    return this.http.post<UserProfile>(`${this.apiUrl}/auth/change-email`, payload, {
      withCredentials: true
    })
  }

  changePassword(payload: { old_password: string; new_password: string; confirm_password: string }): Observable<{ detail: string }> {
    return this.http.post<{ detail: string }>(`${this.apiUrl}/auth/change-password`, payload, {
      withCredentials: true
    })
  }

  // ── Documents ─────────────────────────────────────────────────────────────
  listDocuments(page = 1, limit = 10, status?: string): Observable<PaginatedResponse<DocumentSummary>> {
    let url = `${this.apiUrl}/documents?page=${page}&limit=${limit}`
    if (status) url += `&status=${status}`
    return this.http.get<PaginatedResponse<DocumentSummary>>(url, {
      withCredentials: true
    })
  }

  getDocumentById(id: string): Observable<DocumentDetail> {
    return this.http.get<DocumentDetail>(
      `${this.apiUrl}/documents/${encodeURIComponent(id)}`,
      { withCredentials: true }
    )
  }

  uploadDocument(formData: FormData): Observable<DocumentDetail> {
    return this.http.post<DocumentDetail>(`${this.apiUrl}/documents`, formData, {
      withCredentials: true
    })
  }

  updateDocument(id: string, payload: Partial<DocumentDetail> & { status?: string }): Observable<DocumentDetail> {
    return this.http.patch<DocumentDetail>(
      `${this.apiUrl}/documents/${encodeURIComponent(id)}`,
      payload,
      { withCredentials: true }
    )
  }

  confirmDocument(id: string): Observable<DocumentDetail> {
    return this.http.post<DocumentDetail>(
      `${this.apiUrl}/documents/${encodeURIComponent(id)}/confirm`,
      {},
      { withCredentials: true }
    )
  }

  deleteDocument(id: string): Observable<void> {
    return this.http.delete<void>(
      `${this.apiUrl}/documents/${encodeURIComponent(id)}`,
      { withCredentials: true }
    )
  }

  bulkDeleteDocuments(ids: string[]): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/documents/bulk-delete`, { ids }, {
      withCredentials: true
    })
  }
}
