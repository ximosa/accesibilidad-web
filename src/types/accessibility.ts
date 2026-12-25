export type AnalysisStrategy = 'mobile' | 'desktop';

export type AuditCategoryKey = 'accessibility' | 'performance' | 'seo' | 'best-practices';

export type ScoreStatus = 'good' | 'needs-improvement' | 'poor' | 'unavailable';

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
  categories?: AuditCategoryKey[];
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

export interface CategoryReport {
  key: AuditCategoryKey;
  title: string;
  score: number | null;
  scoreStatus: ScoreStatus;
  counts: AnalysisCounts;
  failedAudits: AuditItem[];
  passedAudits: AuditItem[];
  manualAudits: AuditItem[];
  incompleteAudits: AuditItem[];
}

export interface CoreWebVitalMetric {
  id: string;
  label: string;
  shortLabel: string;
  value: string;
  status: ScoreStatus;
  description: string;
}

export interface FieldExperienceData {
  overallCategory: string;
  metrics: CoreWebVitalMetric[];
}

export interface AnalysisReport {
  requestedUrl: string;
  finalUrl: string;
  strategy: AnalysisStrategy;
  analyzedAt: string;
  lighthouseVersion?: string;
  selectedCategories: AuditCategoryKey[];
  categories: Partial<Record<AuditCategoryKey, CategoryReport>>;
  coreVitals: CoreWebVitalMetric[];
  fieldExperience?: FieldExperienceData;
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
