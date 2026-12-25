import type { AnalysisReport, AuditItem } from '../types/accessibility';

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
  // Convert markdown links [text](url) -> text (url) and strip backticks
  const plain = input
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  // Keep printable ASCII + Latin-1 (Spanish accents, ñ, ü, ¿, ¡, ·, ×) + newline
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
  const cleanHost = host
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'pagina';

  const date = new Date(report.analyzedAt);
  const datePart = Number.isNaN(date.getTime())
    ? new Date().toISOString().slice(0, 10)
    : date.toISOString().slice(0, 10);

  return `informe-accesibilidad-${cleanHost}-${report.strategy}-${datePart}.pdf`;
}

function getScoreColor(status: AnalysisReport['scoreStatus']): readonly [number, number, number] {
  if (status === 'good') return COLORS.good;
  if (status === 'needs-improvement') return COLORS.warn;
  if (status === 'poor') return COLORS.danger;
  return COLORS.muted;
}

function getScoreLabel(status: AnalysisReport['scoreStatus']): string {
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
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isFirstPage ? 12 : 9.5);
    doc.setTextColor(...COLORS.ink);
    doc.text('Claridad Web', MARGIN_X, MARGIN_TOP);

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
    y += 3;
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.3);
    doc.line(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y);
    y += 6.5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...COLORS.ink);
    doc.text(sanitizeForPdf(title), MARGIN_X, y);
    y += 5;

    if (subtitle) {
      writeWrappedText(subtitle, MARGIN_X, CONTENT_WIDTH, 4.2, 9, COLORS.secondary);
      y += 2;
    }
  };

  // --- First page ---
  drawPageHeader(true);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(...COLORS.ink);
  doc.text('Informe de accesibilidad web', MARGIN_X, y + 2);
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

  // Score summary card
  const cardHeight = 40;
  doc.setFillColor(...COLORS.surface);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.3);
  doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, cardHeight, 2.5, 2.5, 'FD');

  const circleX = MARGIN_X + 22;
  const circleY = y + cardHeight / 2;
  const scoreColor = getScoreColor(report.scoreStatus);

  doc.setFillColor(...COLORS.white);
  doc.setDrawColor(...scoreColor);
  doc.setLineWidth(2.2);
  doc.circle(circleX, circleY, 13, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(...COLORS.ink);
  doc.text(report.score === null ? '-' : String(report.score), circleX, circleY + 1.5, {
    align: 'center',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...COLORS.muted);
  doc.text('de 100', circleX, circleY + 6.5, { align: 'center' });

  const textX = MARGIN_X + 43;
  const textWidth = CONTENT_WIDTH - 48;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...scoreColor);
  doc.text(getScoreLabel(report.scoreStatus), textX, y + 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.secondary);
  const disclaimer =
    'Nota importante: esta puntuación de Lighthouse es una evaluación automatizada orientativa. No constituye una certificación de cumplimiento WCAG ni una garantía de conformidad legal.';
  const disclaimerLines = doc.splitTextToSize(sanitizeForPdf(disclaimer), textWidth) as string[];
  doc.text(disclaimerLines, textX, y + 17.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.accent);
  doc.textWithLink(
    'Generado gratuitamente con Claridad Web - https://webgae.com/',
    textX,
    y + 34,
    { url: WEBGAE_URL },
  );

  y += cardHeight + 7;

  // 4-column KPI strip
  const metrics = [
    { label: 'Problemas detectados', value: String(report.counts.failed), color: COLORS.danger },
    { label: 'Auditorías superadas', value: String(report.counts.passed), color: COLORS.good },
    { label: 'Revisión manual', value: String(report.counts.manual), color: COLORS.ink },
    { label: 'No aplicables', value: String(report.counts.notApplicable), color: COLORS.ink },
  ];
  const colW = CONTENT_WIDTH / 4;
  metrics.forEach((metric, idx) => {
    const mx = MARGIN_X + idx * colW;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(...metric.color);
    doc.text(metric.value, mx, y + 5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.muted);
    doc.text(sanitizeForPdf(metric.label), mx, y + 10);
  });
  y += 15;

  if (report.counts.errorAudits > 0) {
    const notice = `${report.counts.errorAudits} ${report.counts.errorAudits === 1 ? 'comprobación no pudo ejecutarse' : 'comprobaciones no pudieron ejecutarse'} y no se han contabilizado como errores: ${report.incompleteAudits.map((a) => a.title).join(', ')}.`;
    const noticeLines = doc.splitTextToSize(sanitizeForPdf(notice), CONTENT_WIDTH - 8) as string[];
    const boxH = Math.max(10, noticeLines.length * 4 + 5);
    ensureSpace(boxH + 4);
    doc.setFillColor(254, 247, 236);
    doc.setDrawColor(239, 210, 166);
    doc.setLineWidth(0.25);
    doc.roundedRect(MARGIN_X, y, CONTENT_WIDTH, boxH, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...COLORS.warn);
    doc.text(noticeLines, MARGIN_X + 4, y + 5.2);
    y += boxH + 5;
  }

  // --- Section 1: Failed Audits ---
  drawSectionHeading(
    `Problemas detectados (${report.counts.failed})`,
    'Controles automatizados que no superaron la comprobación de Lighthouse, ordenados por impacto.',
  );

  if (report.failedAudits.length === 0) {
    writeWrappedText(
      'No se detectaron problemas en las comprobaciones automatizadas. Recuerda completar la revisión manual.',
      MARGIN_X,
      CONTENT_WIDTH,
      4.5,
      9.5,
      COLORS.good,
      'bold',
    );
    y += 3;
  } else {
    report.failedAudits.forEach((item, index) => {
      ensureSpace(22);

      // Item header line
      const impactText = item.totalElements > 0
        ? `Impacto: ${item.impactLabel} · ${item.totalElements} ${item.totalElements === 1 ? 'elemento' : 'elementos'}`
        : `Impacto: ${item.impactLabel}`;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...COLORS.ink);
      const titleLines = doc.splitTextToSize(
        sanitizeForPdf(`${index + 1}. ${item.title}`),
        CONTENT_WIDTH,
      ) as string[];
      for (const line of titleLines) {
        ensureSpace(5);
        doc.text(line, MARGIN_X, y);
        y += 4.5;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...getImpactColor(item.impact));
      doc.text(sanitizeForPdf(impactText), MARGIN_X, y);
      y += 4.3;

      const explanation = item.plainSummary || item.description;
      if (explanation) {
        writeWrappedText(explanation, MARGIN_X, CONTENT_WIDTH, 4.1, 8.8, COLORS.secondary);
        y += 1.2;
      }

      if (item.recommendation) {
        writeWrappedText(
          `Cómo solucionarlo: ${item.recommendation}`,
          MARGIN_X,
          CONTENT_WIDTH,
          4.1,
          8.8,
          COLORS.ink,
        );
        y += 1.4;
      }

      if (item.elements.length > 0) {
        const shown = item.elements.slice(0, 4);
        for (const el of shown) {
          const selectorText = el.selector ? sanitizeForPdf(`Selector: ${el.selector}`) : '';
          const snippetText = el.snippet ? sanitizeForPdf(el.snippet.slice(0, 220)) : '';
          const blockLines: string[] = [];
          doc.setFont('courier', 'normal');
          doc.setFontSize(7.2);
          if (selectorText) {
            blockLines.push(...(doc.splitTextToSize(selectorText, CONTENT_WIDTH - 6) as string[]));
          }
          if (snippetText) {
            blockLines.push(...(doc.splitTextToSize(snippetText, CONTENT_WIDTH - 6) as string[]));
          }
          if (blockLines.length === 0) continue;

          const maxLines = 8;
          const clipped = blockLines.slice(0, maxLines);
          const blockH = clipped.length * 3.2 + 3.8;
          ensureSpace(blockH + 2);

          doc.setFillColor(...COLORS.surface);
          doc.setDrawColor(...COLORS.border);
          doc.setLineWidth(0.2);
          doc.rect(MARGIN_X, y - 1, CONTENT_WIDTH, blockH, 'FD');

          doc.setTextColor(...COLORS.ink);
          let lineY = y + 2.5;
          for (const bLine of clipped) {
            doc.text(bLine, MARGIN_X + 3, lineY);
            lineY += 3.2;
          }
          y += blockH + 1.5;
        }

        if (item.totalElements > shown.length) {
          writeWrappedText(
            `... y ${item.totalElements - shown.length} elementos adicionales en la página.`,
            MARGIN_X,
            CONTENT_WIDTH,
            3.8,
            7.8,
            COLORS.muted,
          );
        }
      }

      y += 2;
      if (index < report.failedAudits.length - 1) {
        ensureSpace(4);
        doc.setDrawColor(...COLORS.border);
        doc.setLineWidth(0.15);
        doc.line(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y);
        y += 4;
      }
    });
  }

  // --- Section 2: Passed Audits ---
  drawSectionHeading(
    `Auditorías superadas (${report.counts.passed})`,
    'Controles automatizados que tu página cumple correctamente según Lighthouse.',
  );

  if (report.passedAudits.length === 0) {
    writeWrappedText(
      'No se registraron auditorías superadas en este análisis.',
      MARGIN_X,
      CONTENT_WIDTH,
      4.3,
      9,
      COLORS.muted,
    );
  } else {
    for (const item of report.passedAudits) {
      ensureSpace(6.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(...COLORS.good);
      doc.text('OK', MARGIN_X, y);

      doc.setTextColor(...COLORS.ink);
      const lines = doc.splitTextToSize(sanitizeForPdf(item.title), CONTENT_WIDTH - 9) as string[];
      lines.forEach((line, idx) => {
        if (idx > 0) ensureSpace(4.2);
        doc.text(line, MARGIN_X + 8.5, y);
        y += 4.2;
      });
    }
  }

  // --- Section 3: Manual Checks ---
  drawSectionHeading(
    `Comprobaciones manuales (${report.counts.manual})`,
    'Estos puntos no se evalúan automáticamente y no cuentan como errores. Conviene revisarlos con teclado y lector de pantalla.',
  );

  if (report.manualAudits.length === 0) {
    writeWrappedText(
      'No se devolvieron comprobaciones manuales en esta respuesta.',
      MARGIN_X,
      CONTENT_WIDTH,
      4.3,
      9,
      COLORS.muted,
    );
  } else {
    report.manualAudits.forEach((item, index) => {
      ensureSpace(14);
      writeWrappedText(
        `${index + 1}. ${item.title}`,
        MARGIN_X,
        CONTENT_WIDTH,
        4.4,
        9.4,
        COLORS.ink,
        'bold',
      );
      const text = item.plainSummary || item.description;
      if (text) {
        writeWrappedText(text, MARGIN_X, CONTENT_WIDTH, 4, 8.5, COLORS.secondary);
      }
      if (item.recommendation) {
        writeWrappedText(
          `Cómo comprobarlo: ${item.recommendation}`,
          MARGIN_X,
          CONTENT_WIDTH,
          4,
          8.3,
          COLORS.muted,
        );
      }
      y += 2.6;
    });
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
  doc.text(
    '¿Tu web tiene problemas de accesibilidad?',
    MARGIN_X + 6,
    y + 8.5,
  );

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
      'Claridad Web · Herramienta gratuita impulsada por webgae.com',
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
