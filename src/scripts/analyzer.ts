import type {
  AnalysisReport,
  AnalysisStrategy,
  AnalyzeApiResponse,
  AuditItem,
} from '../types/accessibility';

type UiStatusState =
  | 'preparing'
  | 'analyzing'
  | 'completed'
  | 'error'
  | 'invalid_url'
  | 'rate_limited';

type TabKey = 'failed' | 'passed' | 'manual';

const SCORE_CIRCUMFERENCE = 2 * Math.PI * 50; // ~314.159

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
const scoreSvg = document.getElementById('score-svg') as SVGElement | null;
const scoreArc = document.getElementById('score-arc') as SVGCircleElement | null;
const scoreValue = document.getElementById('score-value') as SVGTextElement | null;
const scoreRatingLabel = document.getElementById('score-rating-label') as HTMLSpanElement | null;
const reportUrlLink = document.getElementById('report-url') as HTMLAnchorElement | null;
const reportMetaLine = document.getElementById('report-meta-line') as HTMLParagraphElement | null;
const downloadPdfBtn = document.getElementById('download-pdf-btn') as HTMLButtonElement | null;
const newAnalysisBtn = document.getElementById('new-analysis-btn') as HTMLButtonElement | null;
const pdfFeedback = document.getElementById('pdf-feedback') as HTMLParagraphElement | null;

const countFailed = document.getElementById('count-failed') as HTMLSpanElement | null;
const countPassed = document.getElementById('count-passed') as HTMLSpanElement | null;
const countManual = document.getElementById('count-manual') as HTMLSpanElement | null;
const countNotApplicable = document.getElementById('count-not-applicable') as HTMLSpanElement | null;
const incompleteNotice = document.getElementById('incomplete-notice') as HTMLDivElement | null;

const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tab]'));
const tabPanels: Record<TabKey, HTMLElement | null> = {
  failed: document.getElementById('panel-failed'),
  passed: document.getElementById('panel-passed'),
  manual: document.getElementById('panel-manual'),
};
const tabCounts: Record<TabKey, HTMLElement | null> = {
  failed: document.getElementById('tab-count-failed'),
  passed: document.getElementById('tab-count-passed'),
  manual: document.getElementById('tab-count-manual'),
};

const impactFilterWrap = document.getElementById('impact-filter-wrap') as HTMLDivElement | null;
const impactFilter = document.getElementById('impact-filter') as HTMLSelectElement | null;

const failedContainer = document.getElementById('failed-container') as HTMLDivElement | null;
const passedContainer = document.getElementById('passed-container') as HTMLDivElement | null;
const manualContainer = document.getElementById('manual-container') as HTMLDivElement | null;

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

  const path = document.createElementNS(ns, 'path');

  if (state === 'completed') {
    svg.setAttribute('stroke', '#156e3e');
    const circle = document.createElementNS(ns, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '10');
    path.setAttribute('d', 'm9 12 2 2 4-4');
    svg.appendChild(circle);
    svg.appendChild(path);
    return svg;
  }

  if (state === 'rate_limited') {
    svg.setAttribute('stroke', '#92400e');
    const circle = document.createElementNS(ns, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '10');
    path.setAttribute('d', 'M12 6v6l4 2');
    svg.appendChild(circle);
    svg.appendChild(path);
    return svg;
  }

  svg.setAttribute('stroke', '#b42318');
  const circle = document.createElementNS(ns, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '10');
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
  svg.appendChild(circle);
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

  const title = document.createElement('h3');
  title.className = 'audit-title';
  title.textContent = item.title;

  const meta = document.createElement('span');
  meta.className = 'audit-meta-text';
  if (mode === 'passed') {
    meta.dataset.impact = 'passed';
    meta.textContent = 'Superada';
  } else if (mode === 'manual') {
    meta.dataset.impact = 'info';
    meta.textContent = 'Revisión manual';
  } else {
    meta.dataset.impact = item.impact;
    meta.textContent =
      item.totalElements > 0
        ? `Impacto: ${item.impactLabel} · ${item.totalElements} ${item.totalElements === 1 ? 'elemento' : 'elementos'}`
        : `Impacto: ${item.impactLabel}`;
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
        ? 'Ver elemento HTML afectado'
        : `Ver elementos HTML afectados (${item.elements.length} de ${item.totalElements})`;
    details.appendChild(summary);

    const list = document.createElement('ul');
    list.className = 'elements-list';

    for (const el of item.elements) {
      const entry = document.createElement('li');
      entry.className = 'element-entry';

      if (el.selector) {
        const selector = document.createElement('p');
        selector.className = 'element-selector';
        selector.textContent = `Selector: ${el.selector}`;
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

function renderFailedList(): void {
  if (!failedContainer || !currentReport) return;

  const filterValue = impactFilter?.value || 'all';
  const filtered =
    filterValue === 'all'
      ? currentReport.failedAudits
      : currentReport.failedAudits.filter((item) => item.impact === filterValue);

  if (currentReport.failedAudits.length === 0) {
    failedContainer.replaceChildren(
      createEmptyState(
        'No se han detectado problemas automáticos',
        'Lighthouse no encontró errores en las comprobaciones automatizadas. Recuerda revisar también la pestaña de comprobaciones manuales.',
      ),
    );
    return;
  }

  if (filtered.length === 0) {
    failedContainer.replaceChildren(
      createEmptyState(
        'Sin problemas en este nivel de impacto',
        'Prueba a seleccionar «Todos los niveles» para ver el resto de hallazgos detectados.',
      ),
    );
    return;
  }

  const ul = document.createElement('ul');
  ul.className = 'audit-list';
  for (const item of filtered) {
    ul.appendChild(createAuditListItem(item, 'failed'));
  }
  failedContainer.replaceChildren(ul);
}

function renderPassedList(): void {
  if (!passedContainer || !currentReport) return;

  if (currentReport.passedAudits.length === 0) {
    passedContainer.replaceChildren(
      createEmptyState(
        'Sin auditorías superadas disponibles',
        'No se registraron comprobaciones superadas en este análisis.',
      ),
    );
    return;
  }

  const ul = document.createElement('ul');
  ul.className = 'audit-list';
  for (const item of currentReport.passedAudits) {
    ul.appendChild(createAuditListItem(item, 'passed'));
  }
  passedContainer.replaceChildren(ul);
}

function renderManualList(): void {
  if (!manualContainer || !currentReport) return;

  if (currentReport.manualAudits.length === 0) {
    manualContainer.replaceChildren(
      createEmptyState(
        'No se devolvieron comprobaciones manuales',
        'Aunque no aparezcan en esta respuesta, siempre conviene revisar manualmente la navegación con teclado y lector de pantalla.',
      ),
    );
    return;
  }

  const ul = document.createElement('ul');
  ul.className = 'audit-list';
  for (const item of currentReport.manualAudits) {
    ul.appendChild(createAuditListItem(item, 'manual'));
  }
  manualContainer.replaceChildren(ul);
}

function activateTab(tabKey: TabKey): void {
  for (const btn of tabButtons) {
    const isActive = btn.dataset.tab === tabKey;
    btn.setAttribute('aria-selected', String(isActive));
    btn.tabIndex = isActive ? 0 : -1;
  }

  (Object.keys(tabPanels) as TabKey[]).forEach((key) => {
    const panel = tabPanels[key];
    if (!panel) return;
    panel.hidden = key !== tabKey;
  });

  if (impactFilterWrap) {
    impactFilterWrap.hidden = tabKey !== 'failed';
  }
}

function getScoreRatingText(status: AnalysisReport['scoreStatus']): string {
  switch (status) {
    case 'good':
      return 'Buena puntuación orientativa';
    case 'needs-improvement':
      return 'Necesita mejoras';
    case 'poor':
      return 'Prioridad alta de mejora';
    default:
      return 'Puntuación no disponible';
  }
}

function renderReport(report: AnalysisReport): void {
  currentReport = report;
  if (!reportSection) return;

  // Score gauge
  if (scoreArc && scoreValue && scoreRatingLabel && scoreSvg) {
    const numericScore = report.score;
    if (typeof numericScore === 'number') {
      const offset = SCORE_CIRCUMFERENCE * (1 - numericScore / 100);
      scoreArc.setAttribute('stroke-dashoffset', offset.toFixed(2));
      scoreValue.textContent = String(numericScore);
      scoreSvg.setAttribute(
        'aria-label',
        `Puntuación de accesibilidad: ${numericScore} de 100. ${getScoreRatingText(report.scoreStatus)}.`,
      );
    } else {
      scoreArc.setAttribute('stroke-dashoffset', SCORE_CIRCUMFERENCE.toFixed(2));
      scoreValue.textContent = '—';
      scoreSvg.setAttribute('aria-label', 'Puntuación de accesibilidad no disponible');
    }

    scoreArc.dataset.status = report.scoreStatus;
    scoreRatingLabel.dataset.status = report.scoreStatus;
    scoreRatingLabel.textContent = getScoreRatingText(report.scoreStatus);
  }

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

  if (countFailed) countFailed.textContent = String(report.counts.failed);
  if (countPassed) countPassed.textContent = String(report.counts.passed);
  if (countManual) countManual.textContent = String(report.counts.manual);
  if (countNotApplicable) countNotApplicable.textContent = String(report.counts.notApplicable);

  if (tabCounts.failed) tabCounts.failed.textContent = `(${report.counts.failed})`;
  if (tabCounts.passed) tabCounts.passed.textContent = `(${report.counts.passed})`;
  if (tabCounts.manual) tabCounts.manual.textContent = `(${report.counts.manual})`;

  if (incompleteNotice) {
    if (report.counts.errorAudits > 0) {
      const titles = report.incompleteAudits.map((a) => a.title).join(', ');
      incompleteNotice.textContent = `${report.counts.errorAudits} ${report.counts.errorAudits === 1 ? 'comprobación no pudo ejecutarse' : 'comprobaciones no pudieron ejecutarse'} y no se han contabilizado como errores: ${titles}.`;
      incompleteNotice.hidden = false;
    } else {
      incompleteNotice.hidden = true;
      incompleteNotice.textContent = '';
    }
  }

  if (impactFilter) {
    impactFilter.value = 'all';
  }

  renderFailedList();
  renderPassedList();
  renderManualList();
  activateTab('failed');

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
      // Fallback: will retry when the user clicks the button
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

  // Reflect normalized URL clearly in the input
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
      'Consultando Google PageSpeed Insights. Este proceso suele tardar entre 10 y 30 segundos.',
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
      `Se ha generado el informe para ${payload.data.finalUrl}.`,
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

  impactFilter?.addEventListener('change', () => {
    renderFailedList();
  });

  downloadPdfBtn?.addEventListener('click', async () => {
    if (!currentReport || !downloadPdfBtn) return;

    // If PDF for this report is already generated, trigger immediately inside user gesture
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
      console.error('[Claridad Web] Error generando PDF:', err);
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

  tabButtons.forEach((btn, index) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.tab as TabKey | undefined;
      if (key) activateTab(key);
    });

    btn.addEventListener('keydown', (event) => {
      let nextIndex = -1;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabButtons.length;
      if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabButtons.length) % tabButtons.length;
      if (event.key === 'Home') nextIndex = 0;
      if (event.key === 'End') nextIndex = tabButtons.length - 1;

      if (nextIndex !== -1) {
        event.preventDefault();
        const nextBtn = tabButtons[nextIndex];
        const key = nextBtn.dataset.tab as TabKey | undefined;
        if (key) {
          activateTab(key);
          nextBtn.focus();
        }
      }
    });
  });
}

setupEvents();
