import type { APIRoute } from 'astro';
import { PageSpeedAnalysisError, runWebAnalysis } from '../../lib/pagespeed';
import { checkRateLimit, extractClientIp } from '../../lib/rateLimit';
import {
  validateCategories,
  validatePublicHttpUrl,
  validateStrategy,
  verifyPublicDnsResolution,
} from '../../lib/validation';
import type { AnalyzeApiResponse, ApiErrorCode } from '../../types/accessibility';

export const prerender = false;

const MAX_BODY_BYTES = 4096;

function jsonResponse(
  body: AnalyzeApiResponse,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function errorResponse(
  code: ApiErrorCode,
  message: string,
  status: number,
  retryAfterSeconds?: number,
): Response {
  const headers: Record<string, string> = {};
  if (typeof retryAfterSeconds === 'number' && retryAfterSeconds > 0) {
    headers['Retry-After'] = String(retryAfterSeconds);
  }

  return jsonResponse(
    {
      ok: false,
      code,
      message,
      ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
    },
    status,
    headers,
  );
}

function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  // Allow same-server/CLI requests without Origin header
  if (!origin) return true;

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
    const host = request.headers.get('host')?.trim().toLowerCase();
    return originHost === forwardedHost || originHost === host;
  } catch {
    return false;
  }
}

export const POST: APIRoute = async ({ request, clientAddress }) => {
  if (!isAllowedOrigin(request)) {
    return errorResponse(
      'FORBIDDEN_ORIGIN',
      'Origen de petición no autorizado.',
      403,
    );
  }

  // Reject unexpected query parameters to prevent parameter tampering
  const requestUrl = new URL(request.url);
  if ([...requestUrl.searchParams.keys()].length > 0) {
    return errorResponse(
      'INVALID_REQUEST',
      'No se admiten parámetros adicionales en la solicitud.',
      400,
    );
  }

  const contentType = request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return errorResponse(
      'INVALID_REQUEST',
      'El formato de la solicitud no es válido.',
      415,
    );
  }

  const contentLength = Number.parseInt(request.headers.get('content-length') || '0', 10);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return errorResponse(
      'INVALID_REQUEST',
      'La solicitud supera el tamaño máximo permitido.',
      413,
    );
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return errorResponse(
      'INVALID_REQUEST',
      'No se pudo leer la solicitud enviada.',
      400,
    );
  }

  if (rawText.length > MAX_BODY_BYTES) {
    return errorResponse(
      'INVALID_REQUEST',
      'La solicitud supera el tamaño máximo permitido.',
      413,
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return errorResponse(
        'INVALID_REQUEST',
        'Los datos enviados no tienen el formato esperado.',
        400,
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return errorResponse(
      'INVALID_REQUEST',
      'No se pudieron procesar los datos enviados.',
      400,
    );
  }

  // Honeypot anti-bot field check
  if (typeof body.website_confirm === 'string' && body.website_confirm.trim() !== '') {
    return errorResponse(
      'RATE_LIMITED',
      'No hemos podido validar tu solicitud en este momento.',
      429,
      60,
    );
  }

  // Allowlist accepted body keys strictly
  const allowedKeys = new Set(['url', 'strategy', 'categories', 'website_confirm']);
  for (const key of Object.keys(body)) {
    if (!allowedKeys.has(key)) {
      return errorResponse(
        'INVALID_REQUEST',
        'La solicitud incluye campos no permitidos.',
        400,
      );
    }
  }

  const clientIp = extractClientIp(request, clientAddress);
  const limit = checkRateLimit(clientIp);
  if (!limit.allowed) {
    const message =
      limit.reason === 'ip_hour'
        ? 'Has alcanzado el límite de análisis por hora. Inténtalo de nuevo más tarde.'
        : 'Has realizado demasiadas consultas seguidas. Espera unos segundos antes de volver a analizar.';
    return errorResponse('RATE_LIMITED', message, 429, limit.retryAfterSeconds ?? 30);
  }

  const validation = validatePublicHttpUrl(body.url);
  if (!validation.ok) {
    return errorResponse('INVALID_URL', validation.message, 400);
  }

  const dnsCheck = await verifyPublicDnsResolution(validation.parsed);
  if (!dnsCheck.ok) {
    return errorResponse(
      dnsCheck.code,
      dnsCheck.message,
      dnsCheck.code === 'INVALID_URL' ? 400 : 422,
    );
  }

  const strategy = validateStrategy(body.strategy);
  const categoryResult = validateCategories(body.categories);
  if (!categoryResult.ok) {
    return errorResponse('INVALID_REQUEST', categoryResult.message, 400);
  }

  try {
    const report = await runWebAnalysis(validation.url, strategy, categoryResult.categories);
    return jsonResponse({ ok: true, data: report }, 200);
  } catch (err) {
    if (err instanceof PageSpeedAnalysisError) {
      return errorResponse(err.code, err.message, err.httpStatus, err.retryAfterSeconds);
    }

    return errorResponse(
      'UPSTREAM_ERROR',
      'Ha ocurrido un problema inesperado al analizar la página. Inténtalo de nuevo.',
      500,
    );
  }
};

export const ALL: APIRoute = () =>
  errorResponse(
    'METHOD_NOT_ALLOWED',
    'Método no permitido. Utiliza POST para solicitar un análisis.',
    405,
  );
