# Claridad Web — Analizador gratuito de accesibilidad web

Herramienta web independiente construida con **Astro**, **TypeScript** y CSS moderno para analizar la accesibilidad de cualquier página web pública a partir de su URL utilizando la **API de Google PageSpeed Insights (Lighthouse)**.

No utiliza base de datos, servicios de pago ni expone claves en el navegador.

## Requisitos

- Node.js `>= 22.23.4`
- Una clave gratuita de Google PageSpeed Insights API (recomendada en producción)

## Instalación local

```bash
npm install
cp .env.example .env
```

Edita `.env` y añade tu clave en `PAGESPEED_API_KEY`:

```env
PAGESPEED_API_KEY=tu_clave_de_pagespeed_insights
```

Inicia el entorno de desarrollo:

```bash
npm run dev
```

La aplicación se ejecuta en `http://localhost:3000`.

Para comprobar la compilación de producción:

```bash
npm run build
```

## Variables de entorno

| Variable | Obligatoria | Descripción |
| :--- | :--- | :--- |
| `PAGESPEED_API_KEY` | Recomendada | Clave de Google PageSpeed Insights API. Solo se lee en el servidor (`/api/analyze`). |
| `APP_URL` | Opcional | URL pública canónica para metadatos SEO y Open Graph en producción. |

> Sin `PAGESPEED_API_KEY`, el endpoint público de Google puede aplicar límites de cuota más estrictos. Nunca uses prefijos `PUBLIC_` ni `VITE_` ni subas `.env` al repositorio.

## Despliegue en Vercel

1. Sube este repositorio a GitHub.
2. Importa el proyecto en Vercel (Astro se detecta automáticamente y `astro.config.mjs` activa el adaptador `@astrojs/vercel` cuando `VERCEL` está definido).
3. En **Project Settings → Environment Variables**, añade `PAGESPEED_API_KEY` (y opcionalmente `APP_URL`).
4. Despliega el proyecto. La ruta `POST /api/analyze` se publica automáticamente como Vercel Function.

## Seguridad y límites incluidos

- Validación estricta de URL: solo `http:` y `https:`, puertos web estándar y bloqueo de `localhost`, IP privadas, reservadas y resoluciones DNS internas.
- Limitación de peticiones en memoria por IP (6/min y 30/h) y protección frente a ráfagas globales. *En despliegues serverless multiinstancia, este límite actúa por instancia activa; para tráfico elevado puedes reforzarlo con Vercel Firewall.*
- Comprobación de origen en el backend y campo trampa invisible en el formulario.
- Renderizado seguro de resultados de Lighthouse sin inyección HTML.

## Alcance del informe

La puntuación de Lighthouse es una **evaluación automatizada orientativa**. No constituye una certificación de cumplimiento WCAG ni una garantía de conformidad legal. Por ello, el informe separa claramente los problemas detectados, las auditorías superadas y las comprobaciones manuales.

Proyecto impulsado por [Webgae](https://webgae.com/).
