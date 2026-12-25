import type { AnalysisReport, AuditItem, CoreWebVitalMetric, ScoreStatus } from '../types/accessibility';

const WEBGAE_URL = 'https://webgae.com/';
const WEBGAE_CONTACT_URL = 'https://webgae.com/contact';

const PAGE_WIDTH = 210; // A4 mm
const PAGE_HEIGHT = 297;
const MARGIN_X = 18;
const MARGIN_TOP = 18;
const MARGIN_BOTTOM = 20;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const MAX_Y = PAGE_HEIGHT - MARGIN_BOTTOM;

const COLORS = {
  ink: [15, 23, 42] as const,
  secondary: [51, 65, 85] as const,
  muted: [90, 104, 122] as const,
  accent: [15, 94, 99] as const,
  accentSoft: [233, 243, 244] as const,
  surface: [244, 246, 249] as const,
  border: [216, 222, 230] as const,
  good: [21, 110, 62] as const,
  warn: [146, 64, 14] as const,
  danger: [180, 35, 24] as const,
  white: [255, 255, 255] as const,
};

function sanitizeForPdf(input: string): string {
  const plain = input
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  let safe = '';
  for (const ch of plain) {
    const code = ch.charCodeAt(0);
    if (code === 10 || (code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
      safe += ch;
    } else if (code === 9) {
      safe += '  ';
    }
  }
  return safe.trim();
}

function formatDateSpanish(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return sanitizeForPdf(iso);
  return sanitizeForPdf(
    new Intl.DateTimeFormat('es-ES', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date),
  );
}

function buildSafeFilename(report: AnalysisReport): string {
  let host = 'pagina';
  try {
    host = new URL(report.finalUrl || report.requestedUrl).hostname;
  } catch {
    host = 'pagina';
  }
  const cleanHost =
    host
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/[^a-z0-9.-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'pagina';

  const date = new Date(report.analyzedAt);
  const datePart = Number.isNaN(date.getTime())
    ? new Date().toISOString().slice(0, 10)
    : date.toISOString().slice(0, 10);

  return `informe-web-${cleanHost}-${report.strategy}-${datePart}.pdf`;
}

function getScoreColor(status: ScoreStatus): readonly [number, number, number] {
  if (status === 'good') return COLORS.good;
  if (status === 'needs-improvement') return COLORS.warn;
  if (status === 'poor') return COLORS.danger;
  return COLORS.muted;
}

function getScoreLabel(status: ScoreStatus): string {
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

function getImpactColor(impact: AuditItem['impact']): readonly [number, number, number] {
  if (impact === 'critical' || impact === 'serious') return COLORS.danger;
  if (impact === 'moderate') return COLORS.warn;
  return COLORS.muted;
}

function isSafeHttpUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface GeneratedPdf {
  blob: Blob;
  filename: string;
}

export async function generateAccessibilityPdf(report: AnalysisReport): Promise<GeneratedPdf> {
  const { jsPDF } = await import('jspdf');
  const doc = createPdfDocument(jsPDF, report);
  return {
    blob: doc.output('blob'),
    filename: buildSafeFilename(report),
  };
}

function createPdfDocument(
  JsPdfCtor: typeof import('jspdf').jsPDF,
  report: AnalysisReport,
) {
  const doc = new JsPdfCtor({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  let y = MARGIN_TOP;

  const drawPageHeader = (isFirstPage: boolean): void => {
    const iconSize = isFirstPage ? 5.2 : 4.2;
    const iconX = MARGIN_X;
    const iconY = MARGIN_TOP - (isFirstPage ? 4.1 : 3.3);
    const scale = iconSize / 24;
    const px = (vx: number) => iconX + vx * scale;
    const py = (vy: number) => iconY + vy * scale;

    doc.setDrawColor(...COLORS.accent);
    doc.setLineWidth(isFirstPage ? 0.48 : 0.38);
    // Top diamond
    doc.lines(
      [
        [px(2) - px(12), py(7) - py(2)],
        [px(12) - px(2), py(12) - py(7)],
        [px(22) - px(12), py(7) - py(12)],
        [px(12) - px(22), py(2) - py(7)],
      ],
      px(12),
      py(2),
    );
    // Middle layer
    doc.lines(
      [
        [px(12) - px(2), py(17) - py(12)],
        [px(22) - px(12), py(12) - py(17)],
      ],
      px(2),
      py(12),
    );
    // Bottom layer
    doc.lines(
      [
        [px(12) - px(2), py(22) - py(17)],
        [px(22) - px(12), py(17) - py(22)],
      ],
      px(2),
      py(17),
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isFirstPage ? 12 : 9.5);
    doc.setTextColor(...COLORS.ink);
    doc.text('Webgae', MARGIN_X + iconSize + 2, MARGIN_TOP);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isFirstPage ? 9.5 : 8.5);
    doc.setTextColor(...COLORS.accent);
    doc.textWithLink('webgae.com', PAGE_WIDTH - MARGIN_X, MARGIN_TOP, {
      align: 'right',
      url: WEBGAE_URL,
    });

    const ruleY = MARGIN_TOP + 3;
    doc.setDrawColor(...(isFirstPage ? COLORS.accent : COLORS.border));
    doc.setLineWidth(isFirstPage ? 0.6 : 0.25);
    doc.line(MARGIN_X, ruleY, PAGE_WIDTH - MARGIN_X, ruleY);

    y = ruleY + (isFirstPage ? 8 : 7);
  };

  const addNewPage = (): void => {
    doc.addPage();
    drawPageHeader(false);
  };

  const ensureSpace = (neededMm: number): void => {
    if (y + neededMm > MAX_Y) {
      addNewPage();
    }
  };

  const writeWrappedText = (
    text: string,
    x: number,
    width: number,
    lineHeight: number,
    fontSize: number,
    color: readonly [number, number, number],
    fontStyle: 'normal' | 'bold' = 'normal',
    fontName: 'helvetica' | 'courier' = 'helvetica',
  ): void => {
    const clean = sanitizeForPdf(text);
    if (!clean) return;

    doc.setFont(fontName, fontStyle);
    doc.setFontSize(fontSize);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(clean, width) as string[];
    for (const line of lines) {
      ensureSpace(lineHeight + 1);
      doc.text(line, x, y);
      y += lineHeight;
    }
  };

  const drawSectionHeading = (title: string, subtitle?: string): void => {
    ensureSpace(20);
    y += 3.5;
    doc.setDrawColor(...COLORS.accent);
    doc.setLineWidth(0.45);
    doc.line(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y);
    y += 6.5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(...COLORS.ink);
    doc.text(sanitizeForPdf(title), MARGIN_X, y);
    y += 5;

    if (subtitle) {
      writeWrappedText(subtitle, MARGIN_X, CONTENT_WIDTH, 4.1, 8.8, COLORS.secondary);
      y += 2;
    }
  };

  const drawVitalsGrid = (heading: string, metrics: CoreWebVitalMetric[]): void => {
    ensureSpace(24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.8);
    doc.setTextColor(...COLORS.ink);
    doc.text(sanitizeForPdf(heading), MARGIN_X, y);
    y += 4;

    const cols = 3;
    const gap = 3.5;
    const cardW = (CONTENT_WIDTH - gap * (cols - 1)) / cols;
    const cardH = 16;

    for (let i = 0; i < metrics.length; i += cols) {
      ensureSpace(cardH + 3);
      const row = metrics.slice(i, i + cols);
      row.forEach((m, colIdx) => {
        const cx = MARGIN_X + colIdx * (cardW + gap);
        doc.setFillColor(...COLORS.surface);
        doc.setDrawColor(...COLORS.border);
        doc.setLineWidth(0.2);
        doc.roundedRect(cx, y, cardW, cardH, 1.5, 1.5, 'FD');

        doc.setFont('courier', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(...COLORS.muted);
        doc.text(sanitizeForPdf(m.shortLabel), cx + 3, y + 4.5);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(...getScoreColor(m.status));
        doc.text(getScoreLabel(m.status), cx + cardW - 3, y + 4.5, { align: 'right' });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...COLORS.ink);
        doc.text(sanitizeForPdf(m.value), cx + 3, y + 10.2);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.6);
        doc.setTextColor(...COLORS.secondary);
        doc.text(sanitizeForPdf(m.label).slice(0, 34), cx + 3, y + 14);
      });
      y += cardH + 3.2;
    }
    y += 1.5;
  };

  // --- First page ---
  drawPageHeader(true);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(...COLORS.ink);
  doc.text('Informe de análisis web', MARGIN_X, y + 2);
  y += 9;

  const analyzedUrl = sanitizeForPdf(report.finalUrl || report.requestedUrl);
  doc.setFont('courier', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...COLORS.accent);
  const urlLines = doc.splitTextToSize(analyzedUrl, CONTENT_WIDTH) as string[];
  urlLines.forEach((line, idx) => {
    if (idx === 0 && isSafeHttpUrl(report.finalUrl)) {
      doc.textWithLink(line, MARGIN_X, y, { url: report.finalUrl });
    } else {
      doc.text(line, MARGIN_X, y);
    }
    y += 4.5;
  });

  const strategyLabel = report.strategy === 'desktop' ? 'Escritorio' : 'Móvil';
  const metaParts = [
    `Dispositivo: ${strategyLabel}`,
    `Fecha: ${formatDateSpanish(report.analyzedAt)}`,
  ];
  if (report.lighthouseVersion) {
    metaParts.push(`Lighthouse ${sanitizeForPdf(report.lighthouseVersion)}`);
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...COLORS.muted);
  doc.text(metaParts.join(' · '), MARGIN_X, y + 1);
  y += 8;

  // Multi-category scoreboard cards
  const activeCategories = report.selectedCategories.filter((k) => Boolean(report.categories[k]));
  const gap = 3.5;
  const tileCount = Math.max(1, activeCategories.length);
  const tileW = (CONTENT_WIDTH - gap * (tileCount - 1)) / tileCount;
  const tileH = 26;

  activeCategories.forEach((key, idx) => {
    const cat = report.categories[key];
    if (!cat) return;
    const tx = MARGIN_X + idx * (tileW + gap);
    const scColor = getScoreColor(cat.scoreStatus);

    doc.setFillColor(...COLORS.surface);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(tx, y, tileW, tileH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...COLORS.ink);
    doc.text(sanitizeForPdf(cat.title), tx + 3.5, y + 6.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.setTextColor(...scColor);
    doc.text(cat.score === null ? '-' : String(cat.score), tx + 3.5, y + 15.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLORS.muted);
    doc.text('/ 100', tx + (cat.score !== null && cat.score >= 100 ? 15.5 : 12), y + 15.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLORS.secondary);
    doc.text(
      `${getScoreLabel(cat.scoreStatus)} · ${cat.counts.failed} prob.`,
      tx + 3.5,
      y + 21.5,
    );
  });
  y += tileH + 6;

  // Disclaimer + webgae.com note
  doc.setFillColor(...COLORS.accentSoft);
  doc.setDrawColor(...COLORS.accent);
  doc.setLineWidth(0.25);
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, 16, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.secondary);
  const disclaimer =
    'Nota importante: las puntuaciones de Lighthouse son evaluaciones automatizadas orientativas. En accesibilidad, no constituyen una certificación WCAG ni garantía de conformidad legal.';
  doc.text(
    doc.splitTextToSize(sanitizeForPdf(disclaimer), CONTENT_WIDTH - 8) as string[],
    MARGIN_X + 4,
    y + 5.2,
  );
  doc.setTextColor(...COLORS.accent);
  doc.textWithLink('Generado gratuitamente por Webgae - https://webgae.com/', MARGIN_X + 4, y + 13, {
    url: WEBGAE_URL,
  });
  y += 21;

  // Core Web Vitals on page 1 if performance was analyzed
  if (report.coreVitals.length > 0) {
    drawVitalsGrid('Core Web Vitals y métricas de carga (Lighthouse)', report.coreVitals);
  }
  if (report.fieldExperience && report.fieldExperience.metrics.length > 0) {
    drawVitalsGrid(
      `Experiencia real de usuarios en Chrome (CrUX - ${report.fieldExperience.overallCategory})`,
      report.fieldExperience.metrics,
    );
  }

  // Detailed category sections
  for (const key of activeCategories) {
    const cat = report.categories[key];
    if (!cat) continue;

    drawSectionHeading(
      `${cat.title} (${cat.score === null ? '-' : `${cat.score}/100`})`,
      `${cat.counts.failed} problemas detectados · ${cat.counts.passed} auditorías superadas · ${cat.counts.manual} comprobaciones manuales · ${cat.counts.notApplicable} no aplicables`,
    );

    if (cat.counts.errorAudits > 0) {
      writeWrappedText(
        `Aviso: ${cat.counts.errorAudits} ${cat.counts.errorAudits === 1 ? 'comprobación no pudo ejecutarse' : 'comprobaciones no pudieron ejecutarse'} y no se han contabilizado como errores.`,
        MARGIN_X,
        CONTENT_WIDTH,
        4,
        8.3,
        COLORS.warn,
        'bold',
      );
      y += 1.5;
    }

    // Failed audits
    if (cat.failedAudits.length === 0) {
      writeWrappedText(
        `No se detectaron problemas automáticos en ${cat.title}.`,
        MARGIN_X,
        CONTENT_WIDTH,
        4.3,
        9,
        COLORS.good,
        'bold',
      );
      y += 2.5;
    } else {
      cat.failedAudits.forEach((item, index) => {
        ensureSpace(20);
        const metaPartsItem = [`Impacto: ${item.impactLabel}`];
        if (item.displayValue) metaPartsItem.push(item.displayValue);
        else if (item.totalElements > 0) {
          metaPartsItem.push(
            `${item.totalElements} ${item.totalElements === 1 ? 'elemento' : 'elementos'}`,
          );
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.8);
        doc.setTextColor(...COLORS.ink);
        const titleLines = doc.splitTextToSize(
          sanitizeForPdf(`${index + 1}. ${item.title}`),
          CONTENT_WIDTH,
        ) as string[];
        for (const line of titleLines) {
          ensureSpace(4.8);
          doc.text(line, MARGIN_X, y);
          y += 4.3;
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(...getImpactColor(item.impact));
        doc.text(sanitizeForPdf(metaPartsItem.join(' · ')), MARGIN_X, y);
        y += 4.1;

        const explanation = item.plainSummary || item.description;
        if (explanation) {
          writeWrappedText(explanation, MARGIN_X, CONTENT_WIDTH, 4, 8.6, COLORS.secondary);
          y += 1;
        }

        if (item.recommendation) {
          writeWrappedText(
            `Cómo solucionarlo: ${item.recommendation}`,
            MARGIN_X,
            CONTENT_WIDTH,
            4,
            8.6,
            COLORS.ink,
          );
          y += 1.2;
        }

        if (item.elements.length > 0) {
          const shown = item.elements.slice(0, 3);
          for (const el of shown) {
            const labelPrefix = el.selector === 'Recurso' ? 'Recurso: ' : 'Selector: ';
            const selectorText = el.selector
              ? sanitizeForPdf(`${labelPrefix}${el.selector}`)
              : '';
            const snippetText = el.snippet ? sanitizeForPdf(el.snippet.slice(0, 200)) : '';
            const blockLines: string[] = [];
            doc.setFont('courier', 'normal');
            doc.setFontSize(7.1);
            if (selectorText) {
              blockLines.push(...(doc.splitTextToSize(selectorText, CONTENT_WIDTH - 6) as string[]));
            }
            if (snippetText) {
              blockLines.push(...(doc.splitTextToSize(snippetText, CONTENT_WIDTH - 6) as string[]));
            }
            if (blockLines.length === 0) continue;

            const clipped = blockLines.slice(0, 6);
            const blockH = clipped.length * 3.1 + 3.4;
            ensureSpace(blockH + 2);
            doc.setFillColor(...COLORS.surface);
            doc.setDrawColor(...COLORS.border);
            doc.setLineWidth(0.2);
            doc.rect(MARGIN_X, y - 1, CONTENT_WIDTH, blockH, 'FD');

            doc.setTextColor(...COLORS.ink);
            let lineY = y + 2.3;
            for (const bLine of clipped) {
              doc.text(bLine, MARGIN_X + 3, lineY);
              lineY += 3.1;
            }
            y += blockH + 1.4;
          }
        }

        y += 1.8;
        if (index < cat.failedAudits.length - 1) {
          ensureSpace(3.5);
          doc.setDrawColor(...COLORS.border);
          doc.setLineWidth(0.15);
          doc.line(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y);
          y += 3.6;
        }
      });
    }

    // Compact passed summary per category
    if (cat.passedAudits.length > 0) {
      ensureSpace(12);
      y += 2;
      writeWrappedText(
        `Auditorías superadas (${cat.passedAudits.length}):`,
        MARGIN_X,
        CONTENT_WIDTH,
        4.2,
        8.6,
        COLORS.good,
        'bold',
      );
      const passedSummary = cat.passedAudits.map((p) => p.title).join(' · ');
      writeWrappedText(passedSummary, MARGIN_X, CONTENT_WIDTH, 3.8, 7.8, COLORS.secondary);
      y += 1.5;
    }

    // Manual checks summary per category
    if (cat.manualAudits.length > 0) {
      ensureSpace(12);
      y += 1.5;
      writeWrappedText(
        `Comprobaciones manuales (${cat.manualAudits.length} - no cuentan como errores):`,
        MARGIN_X,
        CONTENT_WIDTH,
        4.2,
        8.6,
        COLORS.ink,
        'bold',
      );
      for (const m of cat.manualAudits) {
        ensureSpace(4.5);
        writeWrappedText(
          `- ${m.title}${m.recommendation ? `: ${m.recommendation}` : ''}`,
          MARGIN_X + 2,
          CONTENT_WIDTH - 2,
          3.8,
          7.8,
          COLORS.muted,
        );
      }
      y += 1.5;
    }
  }

  // --- Closing Webgae CTA Box ---
  ensureSpace(34);
  y += 6;
  const ctaHeight = 27;
  doc.setFillColor(...COLORS.accentSoft);
  doc.setDrawColor(...COLORS.accent);
  doc.setLineWidth(0.35);
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, ctaHeight, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...COLORS.ink);
  doc.text('¿Tu web tiene problemas de accesibilidad?', MARGIN_X + 6, y + 8.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(...COLORS.secondary);
  doc.text(
    'Podemos ayudarte a revisar, mejorar y mantener tu página web.',
    MARGIN_X + 6,
    y + 14.5,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(...COLORS.accent);
  doc.textWithLink(
    'Solicitar ayuda en Webgae: https://webgae.com/contact',
    MARGIN_X + 6,
    y + 21.5,
    { url: WEBGAE_CONTACT_URL },
  );

  // --- Footer on every page ---
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    const footerRuleY = PAGE_HEIGHT - 13;
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.2);
    doc.line(MARGIN_X, footerRuleY, PAGE_WIDTH - MARGIN_X, footerRuleY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLORS.muted);
    doc.textWithLink(
      'Webgae · Herramienta gratuita de auditoría web · webgae.com',
      MARGIN_X,
      footerRuleY + 4.8,
      { url: WEBGAE_URL },
    );

    doc.text(
      `Página ${page} de ${totalPages}`,
      PAGE_WIDTH - MARGIN_X,
      footerRuleY + 4.8,
      { align: 'right' },
    );
  }

  return doc;
}
