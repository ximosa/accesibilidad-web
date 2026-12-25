import type {
  AffectedElement,
  AnalysisReport,
  AnalysisStrategy,
  ApiErrorCode,
  AuditItem,
} from '../types/accessibility';
import { classifyImpact, getAuditGuidance } from './auditGuidance';

const PAGESPEED_ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const REQUEST_TIMEOUT_MS = 45000;
const MAX_ELEMENTS_PER_AUDIT = 8;
const MAX_SNIPPET_LENGTH = 360;
const MAX_SELECTOR_LENGTH = 220;

interface LighthouseNode {
  snippet?: string;
  selector?: string;
  explanation?: string;
  nodeLabel?: string;
}

interface LighthouseAuditDetailItem {
  node?: LighthouseNode;
  explanation?: string;
}

interface LighthouseAudit {
  id: string;
  title?: string;
  description?: string;
  score?: number | null;
  scoreDisplayMode?: string;
  displayValue?: string;
  errorMessage?: string;
  details?: {
    type?: string;
    items?: LighthouseAuditDetailItem[];
  };
}

interface LighthouseCategoryAuditRef {
  id: string;
  weight?: number;
  group?: string;
}

interface LighthouseResult {
  finalUrl?: string;
  requestedUrl?: string;
  fetchTime?: string;
  lighthouseVersion?: string;
  runtimeError?: {
    code?: string;
    message?: string;
  };
  categories?: {
    accessibility?: {
      score?: number | null;
      auditRefs?: LighthouseCategoryAuditRef[];
    };
  };
  audits?: Record<string, LighthouseAudit>;
}

interface PageSpeedResponse {
  lighthouseResult?: LighthouseResult;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

export class PageSpeedAnalysisError extends Error {
  readonly code: ApiErrorCode;
  readonly httpStatus: number;
  readonly retryAfterSeconds?: number;

  constructor(
    code: ApiErrorCode,
    message: string,
    httpStatus: number,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'PageSpeedAnalysisError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function getApiKey(): string | undefined {
  const fromProcess = typeof process !== 'undefined' ? process.env?.PAGESPEED_API_KEY : undefined;
  const fromMeta = import.meta.env?.PAGESPEED_API_KEY as string | undefined;
  const key = (fromProcess || fromMeta || '').trim();
  return key.length > 0 ? key : undefined;
}

function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength)}…`;
}

function extractElements(audit: LighthouseAudit): {
  elements: AffectedElement[];
  totalElements: number;
} {
  const items = Array.isArray(audit.details?.items) ? audit.details.items : [];
  const elements: AffectedElement[] = [];

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const node = item.node;
    if (!node || typeof node !== 'object') continue;

    const snippet = typeof node.snippet === 'string' ? truncate(node.snippet.trim(), MAX_SNIPPET_LENGTH) : '';
    const selector =
      typeof node.selector === 'string'
        ? truncate(node.selector.trim(), MAX_SELECTOR_LENGTH)
        : typeof node.nodeLabel === 'string'
          ? truncate(node.nodeLabel.trim(), MAX_SELECTOR_LENGTH)
          : '';
    const explanation =
      typeof node.explanation === 'string'
        ? truncate(node.explanation.trim(), 420)
        : typeof item.explanation === 'string'
          ? truncate(item.explanation.trim(), 420)
          : undefined;

    if (!snippet && !selector && !explanation) continue;
    elements.push({ snippet, selector, explanation });
  }

  return {
    elements: elements.slice(0, MAX_ELEMENTS_PER_AUDIT),
    totalElements: elements.length,
  };
}

function buildAuditItem(
  audit: LighthouseAudit,
  ref: LighthouseCategoryAuditRef,
): AuditItem {
  const weight = typeof ref.weight === 'number' ? ref.weight : 0;
  const { impact, impactLabel } = classifyImpact(weight, audit.scoreDisplayMode);
  const guidance = getAuditGuidance(audit.id);
  const { elements, totalElements } = extractElements(audit);

  return {
    id: audit.id,
    title: typeof audit.title === 'string' && audit.title.trim() ? audit.title.trim() : audit.id,
    description: typeof audit.description === 'string' ? audit.description.trim() : '',
    plainSummary: guidance?.plainSummary,
    recommendation: guidance?.recommendation,
    impact,
    impactLabel,
    score: typeof audit.score === 'number' ? audit.score : null,
    weight,
    displayValue: typeof audit.displayValue === 'string' ? audit.displayValue.trim() : undefined,
    group: ref.group,
    elements,
    totalElements,
  };
}

function computeScoreStatus(
  score: number | null,
): 'good' | 'needs-improvement' | 'poor' | 'unavailable' {
  if (score === null) return 'unavailable';
  if (score >= 90) return 'good';
  if (score >= 50) return 'needs-improvement';
  return 'poor';
}

function parseUpstreamError(status: number, body: PageSpeedResponse | null): PageSpeedAnalysisError {
  const rawMessage = (body?.error?.message || '').toLowerCase();

  if (status === 429 || rawMessage.includes('quota') || rawMessage.includes('rate limit')) {
    return new PageSpeedAnalysisError(
      'QUOTA_EXCEEDED',
      'Se ha alcanzado temporalmente el límite de consultas del servicio de análisis. Inténtalo de nuevo en unos minutos.',
      429,
      60,
    );
  }

  if (status === 400) {
    if (
      rawMessage.includes('unable to resolve') ||
      rawMessage.includes('failed_document_request') ||
      rawMessage.includes('dns')
    ) {
      return new PageSpeedAnalysisError(
        'TARGET_UNREACHABLE',
        'No se ha podido acceder a la página indicada. Comprueba que esté activa y sea accesible públicamente.',
        422,
      );
    }

    return new PageSpeedAnalysisError(
      'INVALID_URL',
      'El servicio de análisis no pudo procesar esa dirección web. Verifica que empiece por http:// o https:// y sea pública.',
      400,
    );
  }

  if (status === 403) {
    return new PageSpeedAnalysisError(
      'UPSTREAM_ERROR',
      'El servicio de análisis rechazó temporalmente la solicitud. Inténtalo más tarde.',
      502,
    );
  }

  return new PageSpeedAnalysisError(
    'UPSTREAM_ERROR',
    'No fue posible completar el análisis en este momento. Por favor, inténtalo de nuevo en unos segundos.',
    502,
  );
}

export async function runAccessibilityAnalysis(
  targetUrl: string,
  strategy: AnalysisStrategy,
): Promise<AnalysisReport> {
  const apiKey = getApiKey();
  const params = new URLSearchParams({
    url: targetUrl,
    category: 'ACCESSIBILITY',
    strategy,
    locale: 'es',
  });

  if (apiKey) {
    params.set('key', apiKey);
  }

  const requestUrl = `${PAGESPEED_ENDPOINT}?${params.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(requestUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new PageSpeedAnalysisError(
        'TIMEOUT',
        'El análisis tardó demasiado en responder. La web analizada puede estar lenta o bloqueando peticiones automáticas.',
        504,
      );
    }

    throw new PageSpeedAnalysisError(
      'UPSTREAM_ERROR',
      'No se pudo conectar con el servicio de análisis. Inténtalo de nuevo en unos momentos.',
      502,
    );
  } finally {
    clearTimeout(timer);
  }

  let payload: PageSpeedResponse | null = null;
  try {
    payload = (await response.json()) as PageSpeedResponse;
  } catch {
    if (!response.ok) {
      throw parseUpstreamError(response.status, null);
    }
    throw new PageSpeedAnalysisError(
      'INCOMPLETE_RESPONSE',
      'La respuesta del servicio de análisis llegó incompleta. Inténtalo de nuevo.',
      502,
    );
  }

  if (!response.ok || payload?.error) {
    throw parseUpstreamError(response.status, payload);
  }

  const lhr = payload?.lighthouseResult;
  const accessibilityCategory = lhr?.categories?.accessibility;
  const auditsMap = lhr?.audits;

  if (!lhr || !accessibilityCategory || !auditsMap || typeof auditsMap !== 'object') {
    throw new PageSpeedAnalysisError(
      'INCOMPLETE_RESPONSE',
      'No se recibieron resultados de accesibilidad válidos para esta página.',
      502,
    );
  }

  if (lhr.runtimeError?.code && lhr.runtimeError.code !== 'NO_ERROR') {
    const code = lhr.runtimeError.code;
    if (
      code === 'ERRORED_DOCUMENT_REQUEST' ||
      code === 'DNS_FAILURE' ||
      code === 'FAILED_DOCUMENT_REQUEST' ||
      code === 'CHROME_INTERSTITIAL_ERROR'
    ) {
      throw new PageSpeedAnalysisError(
        'TARGET_UNREACHABLE',
        'No se pudo abrir la página para analizarla. Puede estar caída, exigir contraseña o bloquear el acceso automatizado.',
        422,
      );
    }
  }

  const rawScore =
    typeof accessibilityCategory.score === 'number'
      ? Math.round(Math.min(1, Math.max(0, accessibilityCategory.score)) * 100)
      : null;

  const auditRefs = Array.isArray(accessibilityCategory.auditRefs)
    ? accessibilityCategory.auditRefs
    : [];

  const failedAudits: AuditItem[] = [];
  const passedAudits: AuditItem[] = [];
  const manualAudits: AuditItem[] = [];
  const incompleteAudits: AuditItem[] = [];

  let notApplicableCount = 0;
  let informativeCount = 0;
  let errorAuditCount = 0;

  for (const ref of auditRefs) {
    if (!ref || typeof ref.id !== 'string') continue;
    const audit = auditsMap[ref.id];
    if (!audit || typeof audit !== 'object') continue;

    const mode = audit.scoreDisplayMode;

    if (mode === 'notApplicable') {
      notApplicableCount += 1;
      continue;
    }

    if (mode === 'manual') {
      manualAudits.push(buildAuditItem(audit, ref));
      continue;
    }

    if (mode === 'error' || (typeof audit.errorMessage === 'string' && audit.errorMessage.trim())) {
      errorAuditCount += 1;
      incompleteAudits.push(buildAuditItem(audit, ref));
      continue;
    }

    if (mode === 'informative') {
      informativeCount += 1;
      continue;
    }

    if (audit.score === null || typeof audit.score !== 'number') {
      errorAuditCount += 1;
      incompleteAudits.push(buildAuditItem(audit, ref));
      continue;
    }

    const item = buildAuditItem(audit, ref);
    if (audit.score >= 1) {
      passedAudits.push(item);
    } else {
      failedAudits.push(item);
    }
  }

  // Sort failed audits by weight (highest impact first), then affected elements count
  failedAudits.sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    if (b.totalElements !== a.totalElements) return b.totalElements - a.totalElements;
    return a.title.localeCompare(b.title, 'es');
  });

  passedAudits.sort((a, b) => a.title.localeCompare(b.title, 'es'));
  manualAudits.sort((a, b) => a.title.localeCompare(b.title, 'es'));

  const finalUrl =
    typeof lhr.finalUrl === 'string' && /^https?:\/\//i.test(lhr.finalUrl)
      ? lhr.finalUrl
      : targetUrl;

  return {
    requestedUrl: targetUrl,
    finalUrl,
    strategy,
    analyzedAt: typeof lhr.fetchTime === 'string' ? lhr.fetchTime : new Date().toISOString(),
    score: rawScore,
    scoreStatus: computeScoreStatus(rawScore),
    lighthouseVersion:
      typeof lhr.lighthouseVersion === 'string' ? lhr.lighthouseVersion : undefined,
    counts: {
      failed: failedAudits.length,
      passed: passedAudits.length,
      manual: manualAudits.length,
      notApplicable: notApplicableCount,
      informative: informativeCount,
      errorAudits: errorAuditCount,
    },
    failedAudits,
    passedAudits,
    manualAudits,
    incompleteAudits,
    usingApiKey: Boolean(apiKey),
  };
}
