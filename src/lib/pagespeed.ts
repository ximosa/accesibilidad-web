import type {
  AffectedElement,
  AnalysisReport,
  AnalysisStrategy,
  ApiErrorCode,
  AuditCategoryKey,
  AuditItem,
  CategoryReport,
  CoreWebVitalMetric,
  FieldExperienceData,
  ScoreStatus,
} from '../types/accessibility';
import { classifyImpact, getAuditGuidance } from './auditGuidance';

const PAGESPEED_ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const REQUEST_TIMEOUT_MS = 55000;
const MAX_ELEMENTS_PER_AUDIT = 8;
const MAX_SNIPPET_LENGTH = 360;
const MAX_SELECTOR_LENGTH = 220;

const CATEGORY_API_NAMES: Record<AuditCategoryKey, string> = {
  accessibility: 'ACCESSIBILITY',
  performance: 'PERFORMANCE',
  seo: 'SEO',
  'best-practices': 'BEST_PRACTICES',
};

const CATEGORY_TITLES: Record<AuditCategoryKey, string> = {
  accessibility: 'Accesibilidad',
  performance: 'Rendimiento',
  seo: 'SEO',
  'best-practices': 'Buenas prácticas',
};

interface LighthouseNode {
  snippet?: string;
  selector?: string;
  explanation?: string;
  nodeLabel?: string;
}

interface LighthouseAuditDetailItem {
  node?: LighthouseNode;
  url?: string;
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

interface LighthouseCategory {
  score?: number | null;
  auditRefs?: LighthouseCategoryAuditRef[];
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
  categories?: Record<string, LighthouseCategory | undefined>;
  audits?: Record<string, LighthouseAudit>;
}

interface CruxMetric {
  percentile?: number;
  category?: string;
}

interface LoadingExperience {
  overall_category?: string;
  metrics?: Record<string, CruxMetric | undefined>;
}

interface PageSpeedResponse {
  lighthouseResult?: LighthouseResult;
  loadingExperience?: LoadingExperience;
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

function computeScoreStatus(score: number | null): ScoreStatus {
  if (score === null) return 'unavailable';
  if (score >= 90) return 'good';
  if (score >= 50) return 'needs-improvement';
  return 'poor';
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

    if (node && typeof node === 'object') {
      const snippet =
        typeof node.snippet === 'string'
          ? truncate(node.snippet.trim(), MAX_SNIPPET_LENGTH)
          : '';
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

      if (snippet || selector || explanation) {
        elements.push({ snippet, selector, explanation });
      }
      continue;
    }

    // Some performance / best-practice items report resource URLs instead of DOM nodes
    if (typeof item.url === 'string' && /^https?:\/\//i.test(item.url)) {
      elements.push({
        selector: 'Recurso',
        snippet: truncate(item.url.trim(), MAX_SNIPPET_LENGTH),
      });
    }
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

  // For performance/SEO numeric audits without explicit weight, derive sensible impact from score
  let finalImpact = impact;
  let finalImpactLabel = impactLabel;
  if (
    weight === 0 &&
    (audit.scoreDisplayMode === 'numeric' || audit.scoreDisplayMode === 'metricSavings') &&
    typeof audit.score === 'number' &&
    audit.score < 0.9
  ) {
    if (audit.score < 0.5) {
      finalImpact = 'serious';
      finalImpactLabel = 'Alto';
    } else {
      finalImpact = 'moderate';
      finalImpactLabel = 'Moderado';
    }
  }

  return {
    id: audit.id,
    title: typeof audit.title === 'string' && audit.title.trim() ? audit.title.trim() : audit.id,
    description: typeof audit.description === 'string' ? audit.description.trim() : '',
    plainSummary: guidance?.plainSummary,
    recommendation: guidance?.recommendation,
    impact: finalImpact,
    impactLabel: finalImpactLabel,
    score: typeof audit.score === 'number' ? audit.score : null,
    weight,
    displayValue: typeof audit.displayValue === 'string' ? audit.displayValue.trim() : undefined,
    group: ref.group,
    elements,
    totalElements,
  };
}

function parseCategory(
  key: AuditCategoryKey,
  lhr: LighthouseResult,
  auditsMap: Record<string, LighthouseAudit>,
): CategoryReport | undefined {
  const category = lhr.categories?.[key];
  if (!category || typeof category !== 'object') return undefined;

  const rawScore =
    typeof category.score === 'number'
      ? Math.round(Math.min(1, Math.max(0, category.score)) * 100)
      : null;

  const auditRefs = Array.isArray(category.auditRefs) ? category.auditRefs : [];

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
    if (audit.score >= 0.9) {
      passedAudits.push(item);
    } else {
      failedAudits.push(item);
    }
  }

  failedAudits.sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    const scoreA = a.score ?? 1;
    const scoreB = b.score ?? 1;
    if (scoreA !== scoreB) return scoreA - scoreB;
    if (b.totalElements !== a.totalElements) return b.totalElements - a.totalElements;
    return a.title.localeCompare(b.title, 'es');
  });

  passedAudits.sort((a, b) => a.title.localeCompare(b.title, 'es'));
  manualAudits.sort((a, b) => a.title.localeCompare(b.title, 'es'));

  return {
    key,
    title: CATEGORY_TITLES[key],
    score: rawScore,
    scoreStatus: computeScoreStatus(rawScore),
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
  };
}

function extractCoreWebVitals(auditsMap: Record<string, LighthouseAudit>): CoreWebVitalMetric[] {
  const definitions: Array<{
    id: string;
    shortLabel: string;
    label: string;
    description: string;
  }> = [
    {
      id: 'largest-contentful-paint',
      shortLabel: 'LCP',
      label: 'Renderizado del mayor elemento',
      description: 'Tiempo hasta mostrar el contenido principal visible. Ideal: <= 2,5 s.',
    },
    {
      id: 'cumulative-layout-shift',
      shortLabel: 'CLS',
      label: 'Estabilidad visual',
      description: 'Mide si los elementos saltan durante la carga. Ideal: <= 0,1.',
    },
    {
      id: 'total-blocking-time',
      shortLabel: 'TBT',
      label: 'Tiempo total de bloqueo',
      description: 'Tiempo en que la página no responde a interacciones. Ideal: <= 200 ms.',
    },
    {
      id: 'first-contentful-paint',
      shortLabel: 'FCP',
      label: 'Primer pintado con contenido',
      description: 'Primer texto o imagen visible al abrir la web. Ideal: <= 1,8 s.',
    },
    {
      id: 'speed-index',
      shortLabel: 'SI',
      label: 'Índice de velocidad',
      description: 'Rapidez con la que se rellena visualmente la pantalla.',
    },
    {
      id: 'server-response-time',
      shortLabel: 'TTFB',
      label: 'Respuesta del servidor',
      description: 'Tiempo que tarda el servidor en responder inicialmente.',
    },
  ];

  const metrics: CoreWebVitalMetric[] = [];
  for (const def of definitions) {
    const audit = auditsMap[def.id];
    if (!audit || typeof audit.displayValue !== 'string' || !audit.displayValue.trim()) {
      continue;
    }

    const numericScore = typeof audit.score === 'number' ? audit.score : null;
    const status: ScoreStatus =
      numericScore === null
        ? 'unavailable'
        : numericScore >= 0.9
          ? 'good'
          : numericScore >= 0.5
            ? 'needs-improvement'
            : 'poor';

    metrics.push({
      id: def.id,
      shortLabel: def.shortLabel,
      label: def.label,
      value: audit.displayValue.trim(),
      status,
      description: def.description,
    });
  }

  return metrics;
}

function mapCruxStatus(category?: string): ScoreStatus {
  if (category === 'FAST') return 'good';
  if (category === 'AVERAGE') return 'needs-improvement';
  if (category === 'SLOW') return 'poor';
  return 'unavailable';
}

function mapCruxOverallLabel(category?: string): string {
  if (category === 'FAST') return 'Buena experiencia real';
  if (category === 'AVERAGE') return 'Experiencia real mejorable';
  if (category === 'SLOW') return 'Experiencia real lenta';
  return 'Datos reales limitados';
}

function extractFieldExperience(le?: LoadingExperience): FieldExperienceData | undefined {
  if (!le || !le.metrics || typeof le.metrics !== 'object') return undefined;

  const specs: Array<{
    key: string;
    shortLabel: string;
    label: string;
    description: string;
    format: (v: number) => string;
  }> = [
    {
      key: 'LARGEST_CONTENTFUL_PAINT_MS',
      shortLabel: 'LCP',
      label: 'Carga principal (usuarios reales)',
      description: 'Percentil 75 de visitas reales en Chrome.',
      format: (v) => `${(v / 1000).toFixed(1).replace('.', ',')} s`,
    },
    {
      key: 'INTERACTION_TO_NEXT_PAINT',
      shortLabel: 'INP',
      label: 'Respuesta a interacción (real)',
      description: 'Fluidez real al tocar o hacer clic.',
      format: (v) => `${Math.round(v)} ms`,
    },
    {
      key: 'CUMULATIVE_LAYOUT_SHIFT_SCORE',
      shortLabel: 'CLS',
      label: 'Estabilidad visual (real)',
      description: 'Saltos de diseño experimentados por usuarios.',
      format: (v) => (v / 100).toFixed(2).replace('.', ','),
    },
    {
      key: 'FIRST_CONTENTFUL_PAINT_MS',
      shortLabel: 'FCP',
      label: 'Primer contenido visible (real)',
      description: 'Tiempo medio alto hasta ver el primer elemento.',
      format: (v) => `${(v / 1000).toFixed(1).replace('.', ',')} s`,
    },
  ];

  const metrics: CoreWebVitalMetric[] = [];
  for (const spec of specs) {
    const raw = le.metrics[spec.key];
    if (!raw || typeof raw.percentile !== 'number') continue;
    metrics.push({
      id: spec.key,
      shortLabel: spec.shortLabel,
      label: spec.label,
      value: spec.format(raw.percentile),
      status: mapCruxStatus(raw.category),
      description: spec.description,
    });
  }

  if (metrics.length === 0) return undefined;

  return {
    overallCategory: mapCruxOverallLabel(le.overall_category),
    metrics,
  };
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

export async function runWebAnalysis(
  targetUrl: string,
  strategy: AnalysisStrategy,
  selectedCategories: AuditCategoryKey[],
): Promise<AnalysisReport> {
  const apiKey = getApiKey();
  const params = new URLSearchParams({
    url: targetUrl,
    strategy,
    locale: 'es',
  });

  for (const category of selectedCategories) {
    params.append('category', CATEGORY_API_NAMES[category]);
  }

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
  const auditsMap = lhr?.audits;

  if (!lhr || !lhr.categories || !auditsMap || typeof auditsMap !== 'object') {
    throw new PageSpeedAnalysisError(
      'INCOMPLETE_RESPONSE',
      'No se recibieron resultados válidos para esta página.',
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

  const categories: Partial<Record<AuditCategoryKey, CategoryReport>> = {};
  const returnedCategories: AuditCategoryKey[] = [];

  for (const key of selectedCategories) {
    const parsed = parseCategory(key, lhr, auditsMap);
    if (parsed) {
      categories[key] = parsed;
      returnedCategories.push(key);
    }
  }

  if (returnedCategories.length === 0) {
    throw new PageSpeedAnalysisError(
      'INCOMPLETE_RESPONSE',
      'No se pudieron obtener las categorías solicitadas para esta página.',
      502,
    );
  }

  const coreVitals = selectedCategories.includes('performance')
    ? extractCoreWebVitals(auditsMap)
    : [];
  const fieldExperience = selectedCategories.includes('performance')
    ? extractFieldExperience(payload?.loadingExperience)
    : undefined;

  const finalUrl =
    typeof lhr.finalUrl === 'string' && /^https?:\/\//i.test(lhr.finalUrl)
      ? lhr.finalUrl
      : targetUrl;

  return {
    requestedUrl: targetUrl,
    finalUrl,
    strategy,
    analyzedAt: typeof lhr.fetchTime === 'string' ? lhr.fetchTime : new Date().toISOString(),
    lighthouseVersion:
      typeof lhr.lighthouseVersion === 'string' ? lhr.lighthouseVersion : undefined,
    selectedCategories: returnedCategories,
    categories,
    coreVitals,
    fieldExperience,
    usingApiKey: Boolean(apiKey),
  };
}
