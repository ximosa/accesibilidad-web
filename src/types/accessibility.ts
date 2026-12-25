export type AnalysisStrategy = 'mobile' | 'desktop';

export type ImpactLevel = 'critical' | 'serious' | 'moderate' | 'minor' | 'info';

export type ApiErrorCode =
  | 'INVALID_URL'
  | 'INVALID_REQUEST'
  | 'RATE_LIMITED'
  | 'QUOTA_EXCEEDED'
  | 'TIMEOUT'
  | 'TARGET_UNREACHABLE'
  | 'UPSTREAM_ERROR'
  | 'INCOMPLETE_RESPONSE'
  | 'METHOD_NOT_ALLOWED'
  | 'FORBIDDEN_ORIGIN';

export interface AnalyzeRequestPayload {
  url: string;
  strategy: AnalysisStrategy;
  website_confirm?: string;
}

export interface AffectedElement {
  snippet: string;
  selector: string;
  explanation?: string;
}

export interface AuditItem {
  id: string;
  title: string;
  description: string;
  plainSummary?: string;
  recommendation?: string;
  impact: ImpactLevel;
  impactLabel: string;
  score: number | null;
  weight: number;
  displayValue?: string;
  group?: string;
  elements: AffectedElement[];
  totalElements: number;
}

export interface AnalysisCounts {
  failed: number;
  passed: number;
  manual: number;
  notApplicable: number;
  informative: number;
  errorAudits: number;
}

export interface AnalysisReport {
  requestedUrl: string;
  finalUrl: string;
  strategy: AnalysisStrategy;
  analyzedAt: string;
  score: number | null;
  scoreStatus: 'good' | 'needs-improvement' | 'poor' | 'unavailable';
  lighthouseVersion?: string;
  counts: AnalysisCounts;
  failedAudits: AuditItem[];
  passedAudits: AuditItem[];
  manualAudits: AuditItem[];
  incompleteAudits: AuditItem[];
  usingApiKey: boolean;
}

export interface ApiErrorResponse {
  ok: false;
  code: ApiErrorCode;
  message: string;
  retryAfterSeconds?: number;
}

export interface ApiSuccessResponse {
  ok: true;
  data: AnalysisReport;
}

export type AnalyzeApiResponse = ApiSuccessResponse | ApiErrorResponse;
