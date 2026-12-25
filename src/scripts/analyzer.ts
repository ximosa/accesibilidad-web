import type {
  AnalysisReport,
  AnalysisStrategy,
  AnalyzeApiResponse,
  AuditCategoryKey,
  AuditItem,
  CategoryReport,
  CoreWebVitalMetric,
  ScoreStatus,
} from '../types/accessibility';

type UiStatusState =
  | 'preparing'
  | 'analyzing'
  | 'completed'
  | 'error'
  | 'invalid_url'
  | 'rate_limited';

type TabKey = 'failed' | 'passed' | 'manual';

const form = document.getElementById('analyzer-form') as HTMLFormElement | null;
const urlInput = document.getElementById('url-input') as HTMLInputElement | null;
const honeypotInput = document.getElementById('website-confirm') as HTMLInputElement | null;
const submitBtn = document.getElementById('submit-btn') as HTMLButtonElement | null;
const urlError = document.getElementById('url-error') as HTMLParagraphElement | null;

const statusBanner = document.getElementById('status-banner') as HTMLDivElement | null;
const statusIcon = document.getElementById('status-icon') as HTMLDivElement | null;
const statusTitle = document.getElementById('status-title') as HTMLParagraphElement | null;
const statusMessage = document.getElementById('status-message') as HTMLParagraphElement | null;

const reportSection = document.getElementById('report-section') as HTMLElement | null;
const reportUrlLink = document.getElementById('report-url') as HTMLAnchorElement | null;
const reportMetaLine = document.getElementById('report-meta-line') as HTMLParagraphElement | null;
const downloadPdfBtn = document.getElementById('download-pdf-btn') as HTMLButtonElement | null;
const newAnalysisBtn = document.getElementById('new-analysis-btn') as HTMLButtonElement | null;
const pdfFeedback = document.getElementById('pdf-feedback') as HTMLParagraphElement | null;

const scoreboardEl = document.getElementById('category-scoreboard') as HTMLElement | null;
const vitalsPanel = document.getElementById('vitals-panel') as HTMLElement | null;
const labVitalsGrid = document.getElementById('lab-vitals-grid') as HTMLDivElement | null;
const fieldSummaryText = document.getElementById('field-summary-text') as HTMLSpanElement | null;
const fieldVitalsWrap = document.getElementById('field-vitals-wrap') as HTMLDivElement | null;
const fieldVitalsGrid = document.getElementById('field-vitals-grid') as HTMLDivElement | null;
const categoriesSectionsEl = document.getElementById('categories-sections') as HTMLDivElement | null;

let currentReport: AnalysisReport | null = null;
let currentReportId = 0;
let currentPdfUrl: string | null = null;
let currentPdfFilename: string | null = null;
let pdfModulePromise: Promise<typeof import('../lib/pdfReport')> | null = null;
let activeController: AbortController | null = null;
let phaseTimer: number | null = null;

function clearCachedPdf(): void {
  if (currentPdfUrl) {
    URL.revokeObjectURL(currentPdfUrl);
    currentPdfUrl = null;
  }
  currentPdfFilename = null;
  if (pdfFeedback) {
    pdfFeedback.replaceChildren();
    pdfFeedback.hidden = true;
    delete pdfFeedback.dataset.state;
  }
}

function showPdfFeedback(
  state: 'ready' | 'error',
  text: string,
  downloadUrl?: string,
  filename?: string,
): void {
  if (!pdfFeedback) return;
  pdfFeedback.dataset.state = state;
  pdfFeedback.replaceChildren(document.createTextNode(text));
  if (downloadUrl && filename) {
    pdfFeedback.appendChild(document.createTextNode(' '));
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename;
    link.textContent = 'Descargar archivo PDF';
    pdfFeedback.appendChild(link);
  }
  pdfFeedback.hidden = false;
}

function triggerBlobDownload(url: string, filename: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.position = 'fixed';
  anchor.style.left = '-9999px';
  document.body.appendChild(anchor);
  anchor.click();
  window.setTimeout(() => {
    anchor.remove();
  }, 500);
}

function preloadPdfGenerator(): Promise<typeof import('../lib/pdfReport')> {
  if (!pdfModulePromise) {
    pdfModulePromise = import('../lib/pdfReport');
  }
  return pdfModulePromise;
}

function isSafeHttpUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeClientUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

function validateClientUrl(value: string): { ok: true; url: string } | { ok: false; message: string } {
  const trimmed = value.trim();
  if (!trimmed) {
    return {
      ok: false,
      message: 'Escribe la dirección de una página web antes de iniciar el análisis.',
    };
  }

  const normalized = normalizeClientUrl(trimmed);
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return {
      ok: false,
      message: 'El formato de la dirección no es válido. Ejemplo: https://ejemplo.com',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      message: 'Solo se admiten direcciones web que empiecen por http:// o https://.',
    };
  }

  if (!parsed.hostname.includes('.') || parsed.hostname.toLowerCase() === 'localhost') {
    return {
      ok: false,
      message: 'Introduce una dirección web pública válida (por ejemplo, https://ejemplo.com).',
    };
  }

  return { ok: true, url: parsed.toString() };
}

function getSelectedCategories(): AuditCategoryKey[] {
  const checkboxes = Array.from(
    form?.querySelectorAll<HTMLInputElement>('input[name="categories"]:checked') ?? [],
  );
  return checkboxes
    .map((el) => el.value as AuditCategoryKey)
    .filter((v): v is AuditCategoryKey =>
      v === 'accessibility' || v === 'performance' || v === 'seo' || v === 'best-practices',
    );
}

function getScoreRatingText(status: ScoreStatus): string {
  switch (status) {
    case 'good':
      return 'Buena';
    case 'needs-improvement':
      return 'Mejorable';
    case 'poor':
      return 'Prioridad alta';
    default:
      return 'Sin dato';
  }
}

function createStatusSvg(state: UiStatusState): Node {
  if (state === 'preparing' || state === 'analyzing') {
    const spinner = document.createElement('div');
    spinner.className = 'spinner';
    return spinner;
  }

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');

  const circle = document.createElementNS(ns, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '10');
  svg.appendChild(circle);

  if (state === 'completed') {
    svg.setAttribute('stroke', '#156e3e');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'm9 12 2 2 4-4');
    svg.appendChild(path);
    return svg;
  }

  if (state === 'rate_limited') {
    svg.setAttribute('stroke', '#92400e');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M12 6v6l4 2');
    svg.appendChild(path);
    return svg;
  }

  svg.setAttribute('stroke', '#b42318');
  const line1 = document.createElementNS(ns, 'line');
  line1.setAttribute('x1', '12');
  line1.setAttribute('y1', '8');
  line1.setAttribute('x2', '12');
  line1.setAttribute('y2', '12');
  const line2 = document.createElementNS(ns, 'line');
  line2.setAttribute('x1', '12');
  line2.setAttribute('y1', '16');
  line2.setAttribute('x2', '12.01');
  line2.setAttribute('y2', '16');
  svg.appendChild(line1);
  svg.appendChild(line2);
  return svg;
}

function setStatus(state: UiStatusState, title: string, message: string): void {
  if (!statusBanner || !statusIcon || !statusTitle || !statusMessage) return;

  statusBanner.dataset.state = state;
  statusBanner.hidden = false;
  statusIcon.replaceChildren(createStatusSvg(state));
  statusTitle.textContent = title;
  statusMessage.textContent = message;
}

function setInlineError(message: string | null): void {
  if (!urlError || !urlInput) return;

  if (!message) {
    urlError.textContent = '';
    urlError.hidden = true;
    urlInput.setAttribute('aria-invalid', 'false');
    return;
  }

  urlError.textContent = message;
  urlError.hidden = false;
  urlInput.setAttribute('aria-invalid', 'true');
}

function setLoading(isLoading: boolean): void {
  if (submitBtn) {
    submitBtn.disabled = isLoading;
    submitBtn.textContent = isLoading ? 'Analizando…' : 'Analizar web';
  }
  if (urlInput) {
    urlInput.disabled = isLoading;
  }
}

/**
 * Safely converts Lighthouse markdown text ([label](url) and `code`)
 * into DOM nodes without ever using innerHTML.
 */
function appendSafeFormattedText(target: HTMLElement, text: string): void {
  const tokenRegex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|`([^`]+)`/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      target.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }

    if (match[1] && match[2]) {
      const linkText = match[1];
      const href = match[2];
      if (isSafeHttpUrl(href)) {
        const anchor = document.createElement('a');
        anchor.href = href;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = linkText;
        target.appendChild(anchor);
      } else {
        target.appendChild(document.createTextNode(linkText));
      }
    } else if (match[3]) {
      const code = document.createElement('code');
      code.textContent = match[3];
      target.appendChild(code);
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    target.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

function formatDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

function createEmptyState(title: string, message: string): HTMLElement {
  const box = document.createElement('div');
  box.className = 'empty-state';
  const heading = document.createElement('strong');
  heading.textContent = title;
  const text = document.createElement('span');
  text.textContent = message;
  box.appendChild(heading);
  box.appendChild(text);
  return box;
}

function createAuditListItem(
  item: AuditItem,
  mode: 'failed' | 'passed' | 'manual',
): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'audit-item';

  const head = document.createElement('div');
  head.className = 'audit-head';

  const title = document.createElement('h4');
  title.className = 'audit-title';
  title.textContent = item.title;

  const meta = document.createElement('span');
  meta.className = 'audit-meta-text';
  if (mode === 'passed') {
    meta.dataset.impact = 'passed';
    meta.textContent = item.displayValue ? `Superada · ${item.displayValue}` : 'Superada';
  } else if (mode === 'manual') {
    meta.dataset.impact = 'info';
    meta.textContent = 'Revisión manual';
  } else {
    meta.dataset.impact = item.impact;
    const parts = [`Impacto: ${item.impactLabel}`];
    if (item.displayValue) {
      parts.push(item.displayValue);
    } else if (item.totalElements > 0) {
      parts.push(`${item.totalElements} ${item.totalElements === 1 ? 'elemento' : 'elementos'}`);
    }
    meta.textContent = parts.join(' · ');
  }

  head.appendChild(title);
  head.appendChild(meta);
  li.appendChild(head);

  const primaryExplanation = item.plainSummary || item.description;
  if (primaryExplanation) {
    const desc = document.createElement('p');
    desc.className = 'audit-description';
    appendSafeFormattedText(desc, primaryExplanation);
    li.appendChild(desc);
  }

  if (mode !== 'passed' && item.plainSummary && item.description && item.description !== item.plainSummary) {
    const detailText = document.createElement('p');
    detailText.className = 'audit-description';
    appendSafeFormattedText(detailText, item.description);
    li.appendChild(detailText);
  }

  if (mode !== 'passed' && item.recommendation) {
    const rec = document.createElement('p');
    rec.className = 'audit-recommendation';
    const label = document.createElement('strong');
    label.textContent = mode === 'manual' ? 'Cómo comprobarlo: ' : 'Cómo solucionarlo: ';
    rec.appendChild(label);
    rec.appendChild(document.createTextNode(item.recommendation));
    li.appendChild(rec);
  }

  if (mode === 'failed' && item.elements.length > 0) {
    const details = document.createElement('details');
    details.className = 'elements-details';

    const summary = document.createElement('summary');
    summary.className = 'elements-summary';
    summary.textContent =
      item.totalElements === 1
        ? 'Ver elemento o recurso afectado'
        : `Ver elementos afectados (${item.elements.length} de ${item.totalElements})`;
    details.appendChild(summary);

    const list = document.createElement('ul');
    list.className = 'elements-list';

    for (const el of item.elements) {
      const entry = document.createElement('li');
      entry.className = 'element-entry';

      if (el.selector) {
        const selector = document.createElement('p');
        selector.className = 'element-selector';
        selector.textContent = el.selector === 'Recurso' ? 'Recurso:' : `Selector: ${el.selector}`;
        entry.appendChild(selector);
      }

      if (el.snippet) {
        const pre = document.createElement('pre');
        pre.className = 'element-snippet';
        const code = document.createElement('code');
        code.textContent = el.snippet;
        pre.appendChild(code);
        entry.appendChild(pre);
      }

      if (el.explanation) {
        const exp = document.createElement('p');
        exp.className = 'element-explanation';
        exp.textContent = el.explanation;
        entry.appendChild(exp);
      }

      list.appendChild(entry);
    }

    details.appendChild(list);

    if (item.totalElements > item.elements.length) {
      const note = document.createElement('p');
      note.className = 'elements-truncated';
      note.textContent = `Mostrando los primeros ${item.elements.length} elementos de un total de ${item.totalElements}.`;
      details.appendChild(note);
    }

    li.appendChild(details);
  }

  return li;
}

function buildAuditListElement(
  items: AuditItem[],
  mode: 'failed' | 'passed' | 'manual',
  emptyTitle: string,
  emptyMessage: string,
): HTMLElement {
  if (items.length === 0) {
    return createEmptyState(emptyTitle, emptyMessage);
  }
  const ul = document.createElement('ul');
  ul.className = 'audit-list';
  for (const item of items) {
    ul.appendChild(createAuditListItem(item, mode));
  }
  return ul;
}

function createCategorySection(cat: CategoryReport): HTMLElement {
  const section = document.createElement('section');
  section.id = `section-${cat.key}`;
  section.className = 'category-section-block';
  section.setAttribute('aria-labelledby', `heading-${cat.key}`);

  // Header row with title, score, and unboxed counts
  const head = document.createElement('div');
  head.className = 'category-section-head';

  const titleGroup = document.createElement('div');
  titleGroup.className = 'category-section-title-group';

  const heading = document.createElement('h3');
  heading.id = `heading-${cat.key}`;
  heading.className = 'category-section-title';
  heading.textContent = cat.title;

  const scoreSpan = document.createElement('span');
  scoreSpan.className = 'category-section-score';
  scoreSpan.dataset.status = cat.scoreStatus;
  scoreSpan.textContent = cat.score === null ? 'Sin puntuación' : `${cat.score}/100 · ${getScoreRatingText(cat.scoreStatus)}`;

  titleGroup.appendChild(heading);
  titleGroup.appendChild(scoreSpan);

  const countsLine = document.createElement('div');
  countsLine.className = 'active-cat-counts';
  const countItems = [
    { value: cat.counts.failed, label: 'problemas' },
    { value: cat.counts.passed, label: 'superadas' },
    { value: cat.counts.manual, label: 'manuales' },
    { value: cat.counts.notApplicable, label: 'no aplicables' },
  ];
  countItems.forEach((entry, idx) => {
    if (idx > 0) {
      const sep = document.createElement('span');
      sep.className = 'meta-sep';
      sep.setAttribute('aria-hidden', 'true');
      sep.textContent = '·';
      countsLine.appendChild(sep);
    }
    const span = document.createElement('span');
    const strong = document.createElement('strong');
    strong.className = 'tabular';
    strong.textContent = String(entry.value);
    span.appendChild(strong);
    span.appendChild(document.createTextNode(` ${entry.label}`));
    countsLine.appendChild(span);
  });

  head.appendChild(titleGroup);
  head.appendChild(countsLine);
  section.appendChild(head);

  // Incomplete notice if any audit could not execute
  if (cat.counts.errorAudits > 0) {
    const notice = document.createElement('div');
    notice.className = 'incomplete-notice';
    const titles = cat.incompleteAudits.map((a) => a.title).join(', ');
    notice.textContent = `${cat.counts.errorAudits} ${cat.counts.errorAudits === 1 ? 'comprobación no pudo ejecutarse' : 'comprobaciones no pudieron ejecutarse'} y no se han contabilizado como errores: ${titles}.`;
    section.appendChild(notice);
  }

  // Independent accessible tab bar + impact filter per category
  const tabsBar = document.createElement('div');
  tabsBar.className = 'tabs-bar';

  const tablist = document.createElement('div');
  tablist.className = 'tablist';
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', `Resultados de ${cat.title}`);

  const tabDefs: Array<{ key: TabKey; label: string; count: number }> = [
    { key: 'failed', label: 'Problemas', count: cat.counts.failed },
    { key: 'passed', label: 'Superadas', count: cat.counts.passed },
    { key: 'manual', label: 'Manuales', count: cat.counts.manual },
  ];

  const filterWrap = document.createElement('div');
  filterWrap.className = 'filter-wrap';
  const filterId = `impact-filter-${cat.key}`;
  const filterLabel = document.createElement('label');
  filterLabel.className = 'filter-label';
  filterLabel.htmlFor = filterId;
  filterLabel.textContent = 'Impacto';

  const filterSelect = document.createElement('select');
  filterSelect.id = filterId;
  filterSelect.className = 'filter-select';
  [
    ['all', 'Todos los niveles'],
    ['critical', 'Crítico'],
    ['serious', 'Alto'],
    ['moderate', 'Moderado'],
    ['minor', 'Menor'],
  ].forEach(([val, label]) => {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    filterSelect.appendChild(opt);
  });

  filterWrap.appendChild(filterLabel);
  filterWrap.appendChild(filterSelect);

  const panels: Record<TabKey, HTMLDivElement> = {
    failed: document.createElement('div'),
    passed: document.createElement('div'),
    manual: document.createElement('div'),
  };

  const failedContentHost = document.createElement('div');
  const renderCatFailed = (): void => {
    const selectedImpact = filterSelect.value;
    const filtered =
      selectedImpact === 'all'
        ? cat.failedAudits
        : cat.failedAudits.filter((item) => item.impact === selectedImpact);

    const emptyTitle =
      cat.failedAudits.length === 0
        ? `No se detectaron problemas automáticos en ${cat.title}`
        : 'Sin problemas en este nivel de impacto';
    const emptyMsg =
      cat.failedAudits.length === 0
        ? 'Lighthouse no encontró errores en las comprobaciones automatizadas de esta categoría.'
        : 'Prueba a seleccionar «Todos los niveles» para ver el resto de hallazgos.';

    failedContentHost.replaceChildren(
      buildAuditListElement(filtered, 'failed', emptyTitle, emptyMsg),
    );
  };

  filterSelect.addEventListener('change', renderCatFailed);
  renderCatFailed();

  // Build panel contents
  panels.failed.id = `panel-${cat.key}-failed`;
  panels.failed.className = 'tabpanel';
  panels.failed.setAttribute('role', 'tabpanel');
  panels.failed.setAttribute('aria-labelledby', `tab-${cat.key}-failed`);
  const failedIntro = document.createElement('p');
  failedIntro.className = 'panel-intro';
  failedIntro.textContent =
    'Controles automatizados que no superaron la comprobación de Lighthouse o admiten mejoras. Ordenados por impacto.';
  panels.failed.appendChild(failedIntro);
  panels.failed.appendChild(failedContentHost);

  panels.passed.id = `panel-${cat.key}-passed`;
  panels.passed.className = 'tabpanel';
  panels.passed.setAttribute('role', 'tabpanel');
  panels.passed.setAttribute('aria-labelledby', `tab-${cat.key}-passed`);
  panels.passed.hidden = true;
  const passedIntro = document.createElement('p');
  passedIntro.className = 'panel-intro';
  passedIntro.textContent =
    'Controles automatizados en los que tu página ya cumple correctamente según Lighthouse.';
  panels.passed.appendChild(passedIntro);
  panels.passed.appendChild(
    buildAuditListElement(
      cat.passedAudits,
      'passed',
      'Sin auditorías superadas disponibles',
      'No se registraron comprobaciones superadas para esta categoría.',
    ),
  );

  panels.manual.id = `panel-${cat.key}-manual`;
  panels.manual.className = 'tabpanel';
  panels.manual.setAttribute('role', 'tabpanel');
  panels.manual.setAttribute('aria-labelledby', `tab-${cat.key}-manual`);
  panels.manual.hidden = true;
  const manualIntro = document.createElement('p');
  manualIntro.className = 'panel-intro';
  manualIntro.textContent =
    'Estas comprobaciones requieren revisión humana y no cuentan como errores automáticos.';
  panels.manual.appendChild(manualIntro);
  panels.manual.appendChild(
    buildAuditListElement(
      cat.manualAudits,
      'manual',
      'Sin comprobaciones manuales en esta categoría',
      'Lighthouse no devolvió revisiones manuales adicionales para esta sección.',
    ),
  );

  const buttons: HTMLButtonElement[] = [];
  const activateCatTab = (target: TabKey): void => {
    buttons.forEach((b) => {
      const active = b.dataset.tab === target;
      b.setAttribute('aria-selected', String(active));
      b.tabIndex = active ? 0 : -1;
    });
    (Object.keys(panels) as TabKey[]).forEach((k) => {
      panels[k].hidden = k !== target;
    });
    filterWrap.hidden = target !== 'failed';
  };

  tabDefs.forEach((def, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = `tab-${cat.key}-${def.key}`;
    btn.className = 'tab-btn';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(def.key === 'failed'));
    btn.setAttribute('aria-controls', panels[def.key].id);
    btn.tabIndex = def.key === 'failed' ? 0 : -1;
    btn.dataset.tab = def.key;

    btn.appendChild(document.createTextNode(`${def.label} `));
    const countSpan = document.createElement('span');
    countSpan.className = 'tab-count';
    countSpan.textContent = `(${def.count})`;
    btn.appendChild(countSpan);

    btn.addEventListener('click', () => activateCatTab(def.key));
    btn.addEventListener('keydown', (event) => {
      let nextIdx = -1;
      if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabDefs.length;
      if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabDefs.length) % tabDefs.length;
      if (event.key === 'Home') nextIdx = 0;
      if (event.key === 'End') nextIdx = tabDefs.length - 1;
      if (nextIdx !== -1) {
        event.preventDefault();
        activateCatTab(tabDefs[nextIdx].key);
        buttons[nextIdx].focus();
      }
    });

    buttons.push(btn);
    tablist.appendChild(btn);
  });

  tabsBar.appendChild(tablist);
  tabsBar.appendChild(filterWrap);

  section.appendChild(tabsBar);
  section.appendChild(panels.failed);
  section.appendChild(panels.passed);
  section.appendChild(panels.manual);

  return section;
}

function createVitalCard(metric: CoreWebVitalMetric): HTMLElement {
  const card = document.createElement('div');
  card.className = 'vital-item';

  const top = document.createElement('div');
  top.className = 'vital-top';

  const code = document.createElement('span');
  code.className = 'vital-code';
  code.textContent = metric.shortLabel;

  const statusText = document.createElement('span');
  statusText.className = 'vital-status-text';
  statusText.dataset.status = metric.status;
  statusText.textContent = getScoreRatingText(metric.status);

  top.appendChild(code);
  top.appendChild(statusText);

  const val = document.createElement('p');
  val.className = 'vital-value';
  val.textContent = metric.value;

  const label = document.createElement('p');
  label.className = 'vital-label';
  label.textContent = metric.label;

  card.appendChild(top);
  card.appendChild(val);
  card.appendChild(label);
  return card;
}

function renderVitalsPanel(report: AnalysisReport): void {
  if (!vitalsPanel || !labVitalsGrid) return;

  const shouldShow =
    report.selectedCategories.includes('performance') &&
    (report.coreVitals.length > 0 || Boolean(report.fieldExperience));

  vitalsPanel.hidden = !shouldShow;
  if (!shouldShow) return;

  labVitalsGrid.replaceChildren(...report.coreVitals.map(createVitalCard));

  if (fieldSummaryText) {
    fieldSummaryText.textContent = report.fieldExperience
      ? report.fieldExperience.overallCategory
      : 'Datos de laboratorio (Lighthouse)';
  }

  if (fieldVitalsWrap && fieldVitalsGrid) {
    if (report.fieldExperience && report.fieldExperience.metrics.length > 0) {
      fieldVitalsGrid.replaceChildren(...report.fieldExperience.metrics.map(createVitalCard));
      fieldVitalsWrap.hidden = false;
    } else {
      fieldVitalsGrid.replaceChildren();
      fieldVitalsWrap.hidden = true;
    }
  }
}

function renderScoreboard(report: AnalysisReport): void {
  if (!scoreboardEl) return;
  scoreboardEl.replaceChildren();

  for (const key of report.selectedCategories) {
    const cat = report.categories[key];
    if (!cat) continue;

    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'score-tile';

    const head = document.createElement('div');
    head.className = 'score-tile-head';

    const name = document.createElement('span');
    name.className = 'score-tile-name';
    name.textContent = cat.title;

    const num = document.createElement('span');
    num.className = 'score-tile-number';
    num.dataset.status = cat.scoreStatus;
    num.textContent = cat.score === null ? '—' : String(cat.score);

    head.appendChild(name);
    head.appendChild(num);

    const meta = document.createElement('span');
    meta.className = 'score-tile-meta';
    meta.textContent = `${getScoreRatingText(cat.scoreStatus)} · ${cat.counts.failed} ${cat.counts.failed === 1 ? 'problema' : 'problemas'}`;

    const bar = document.createElement('div');
    bar.className = 'score-tile-bar';
    bar.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('div');
    fill.className = 'score-tile-fill';
    fill.dataset.status = cat.scoreStatus;
    fill.style.width = `${cat.score ?? 0}%`;
    bar.appendChild(fill);

    const jump = document.createElement('span');
    jump.className = 'score-tile-jump';
    jump.textContent = 'Ver detalle ↓';

    tile.appendChild(head);
    tile.appendChild(meta);
    tile.appendChild(bar);
    tile.appendChild(jump);

    tile.addEventListener('click', () => {
      const target = document.getElementById(`section-${key}`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    scoreboardEl.appendChild(tile);
  }
}

function renderReport(report: AnalysisReport): void {
  currentReport = report;
  if (!reportSection) return;

  if (reportUrlLink) {
    const safeUrl = isSafeHttpUrl(report.finalUrl) ? report.finalUrl : report.requestedUrl;
    reportUrlLink.href = isSafeHttpUrl(safeUrl) ? safeUrl : '#';
    reportUrlLink.textContent = safeUrl;
  }

  if (reportMetaLine) {
    const strategyLabel = report.strategy === 'desktop' ? 'Escritorio' : 'Móvil';
    const pieces = [`Análisis en ${strategyLabel}`, formatDate(report.analyzedAt)];
    if (report.lighthouseVersion) {
      pieces.push(`Lighthouse ${report.lighthouseVersion}`);
    }
    reportMetaLine.replaceChildren();
    pieces.forEach((piece, index) => {
      if (index > 0) {
        const sep = document.createElement('span');
        sep.className = 'meta-sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = '·';
        reportMetaLine.appendChild(sep);
      }
      const span = document.createElement('span');
      span.textContent = piece;
      reportMetaLine.appendChild(span);
    });
  }

  renderScoreboard(report);
  renderVitalsPanel(report);

  if (categoriesSectionsEl) {
    const sections: HTMLElement[] = [];
    for (const key of report.selectedCategories) {
      const cat = report.categories[key];
      if (!cat) continue;
      sections.push(createCategorySection(cat));
    }
    categoriesSectionsEl.replaceChildren(...sections);
  }

  currentReportId += 1;
  const activeId = currentReportId;
  clearCachedPdf();
  reportSection.hidden = false;
  reportSection.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // Preload and build PDF blob in background so the first click triggers download synchronously
  void preloadPdfGenerator()
    .then((mod) => mod.generateAccessibilityPdf(report))
    .then(({ blob, filename }) => {
      if (activeId !== currentReportId) return;
      clearCachedPdf();
      currentPdfUrl = URL.createObjectURL(blob);
      currentPdfFilename = filename;
    })
    .catch(() => {
      pdfModulePromise = null;
    });
}

function getSelectedStrategy(): AnalysisStrategy {
  const checked = form?.querySelector<HTMLInputElement>('input[name="strategy"]:checked');
  return checked?.value === 'desktop' ? 'desktop' : 'mobile';
}

function clearPhaseTimer(): void {
  if (phaseTimer !== null) {
    window.clearTimeout(phaseTimer);
    phaseTimer = null;
  }
}

async function handleSubmit(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  if (!urlInput) return;

  setInlineError(null);

  const clientValidation = validateClientUrl(urlInput.value);
  if (!clientValidation.ok) {
    setInlineError(clientValidation.message);
    setStatus('invalid_url', 'URL no válida', clientValidation.message);
    urlInput.focus();
    return;
  }

  const categories = getSelectedCategories();
  if (categories.length === 0) {
    const msg = 'Selecciona al menos una categoría para analizar (por ejemplo, Accesibilidad o Rendimiento).';
    setInlineError(msg);
    setStatus('invalid_url', 'Falta seleccionar categorías', msg);
    return;
  }

  urlInput.value = clientValidation.url;

  if (activeController) {
    activeController.abort();
  }
  activeController = new AbortController();
  clearPhaseTimer();

  const strategy = getSelectedStrategy();
  setLoading(true);
  setStatus(
    'preparing',
    'Preparando análisis',
    `Validando la dirección para analizar la versión de ${strategy === 'desktop' ? 'escritorio' : 'móvil'}.`,
  );

  phaseTimer = window.setTimeout(() => {
    setStatus(
      'analyzing',
      'Analizando página',
      'Consultando Google PageSpeed Insights. Este proceso suele tardar entre 15 y 35 segundos según el número de categorías.',
    );
  }, 600);

  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      signal: activeController.signal,
      body: JSON.stringify({
        url: clientValidation.url,
        strategy,
        categories,
        website_confirm: honeypotInput?.value ?? '',
      }),
    });

    clearPhaseTimer();

    let payload: AnalyzeApiResponse | null = null;
    try {
      payload = (await response.json()) as AnalyzeApiResponse;
    } catch {
      payload = null;
    }

    if (!response.ok || !payload || !payload.ok) {
      const code = payload && !payload.ok ? payload.code : 'UPSTREAM_ERROR';
      const msg =
        payload && !payload.ok && payload.message
          ? payload.message
          : 'No fue posible completar el análisis en este momento. Inténtalo de nuevo.';

      if (code === 'INVALID_URL') {
        setInlineError(msg);
        setStatus('invalid_url', 'URL no válida', msg);
      } else if (code === 'RATE_LIMITED' || code === 'QUOTA_EXCEEDED' || response.status === 429) {
        setStatus('rate_limited', 'Límite de peticiones alcanzado', msg);
      } else {
        setStatus('error', 'Error al analizar', msg);
      }
      return;
    }

    setStatus(
      'completed',
      'Análisis completado',
      `Se ha generado el informe completo para ${payload.data.finalUrl}.`,
    );
    renderReport(payload.data);
  } catch (err) {
    clearPhaseTimer();
    if ((err as { name?: string })?.name === 'AbortError') {
      return;
    }
    setStatus(
      'error',
      'Error al analizar',
      'No se pudo conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.',
    );
  } finally {
    setLoading(false);
    activeController = null;
  }
}

function setupEvents(): void {
  form?.addEventListener('submit', handleSubmit);

  urlInput?.addEventListener('input', () => {
    if (urlError && !urlError.hidden) {
      setInlineError(null);
    }
  });

  downloadPdfBtn?.addEventListener('click', async () => {
    if (!currentReport || !downloadPdfBtn) return;

    if (currentPdfUrl && currentPdfFilename) {
      triggerBlobDownload(currentPdfUrl, currentPdfFilename);
      showPdfFeedback(
        'ready',
        `Descarga iniciada (${currentPdfFilename}). Si no ha comenzado automáticamente:`,
        currentPdfUrl,
        currentPdfFilename,
      );
      return;
    }

    const originalChildren = Array.from(downloadPdfBtn.childNodes).map((n) => n.cloneNode(true));
    downloadPdfBtn.disabled = true;
    downloadPdfBtn.textContent = 'Generando PDF...';

    try {
      const pdfMod = await preloadPdfGenerator();
      const { blob, filename } = await pdfMod.generateAccessibilityPdf(currentReport);
      clearCachedPdf();
      currentPdfUrl = URL.createObjectURL(blob);
      currentPdfFilename = filename;

      triggerBlobDownload(currentPdfUrl, currentPdfFilename);
      showPdfFeedback(
        'ready',
        `Informe listo (${currentPdfFilename}). Si tu navegador no inició la descarga:`,
        currentPdfUrl,
        currentPdfFilename,
      );
    } catch (err) {
      console.error('[Webgae] Error generando PDF:', err);
      pdfModulePromise = null;
      showPdfFeedback(
        'error',
        'No se pudo generar el PDF en este momento. Inténtalo de nuevo.',
      );
    } finally {
      downloadPdfBtn.disabled = false;
      if (originalChildren.length > 0) {
        downloadPdfBtn.replaceChildren(...originalChildren);
      } else {
        downloadPdfBtn.textContent = 'Descargar informe PDF';
      }
    }
  });

  newAnalysisBtn?.addEventListener('click', () => {
    if (!urlInput) return;
    urlInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => {
      urlInput.focus();
      urlInput.select();
    }, 250);
  });
}

setupEvents();
