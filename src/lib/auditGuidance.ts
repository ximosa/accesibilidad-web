import type { ImpactLevel } from '../types/accessibility';

export interface AuditGuidanceEntry {
  plainSummary: string;
  recommendation: string;
}

const AUDIT_GUIDANCE: Record<string, AuditGuidanceEntry> = {
  'image-alt': {
    plainSummary:
      'Hay imágenes sin texto alternativo. Las personas que usan lectores de pantalla no pueden saber qué muestran.',
    recommendation:
      'Añade un atributo alt claro y breve que describa la función o el contenido de la imagen. Si es puramente decorativa, déjalo vacío (alt="").',
  },
  'color-contrast': {
    plainSummary:
      'Algunos textos no tienen suficiente contraste con el color de fondo, lo que dificulta su lectura.',
    recommendation:
      'Aumenta la diferencia de color entre el texto y el fondo (mínimo 4,5:1 para texto normal y 3:1 para texto grande o en negrita).',
  },
  'button-name': {
    plainSummary:
      'Existen botones sin un nombre comprensible, por lo que no se sabe qué acción realizan al usar lectores de pantalla.',
    recommendation:
      'Incluye texto visible dentro del botón o añade un atributo aria-label descriptivo si el botón solo contiene un icono.',
  },
  'link-name': {
    plainSummary:
      'Hay enlaces sin texto identificativo, lo que impide entender a dónde llevan.',
    recommendation:
      'Escribe un texto claro que explique el destino del enlace o añade aria-label cuando el enlace envuelva únicamente una imagen o icono.',
  },
  label: {
    plainSummary:
      'Algunos campos de formulario no tienen una etiqueta asociada que indique qué dato se debe introducir.',
    recommendation:
      'Asocia cada campo con un elemento <label> mediante los atributos for e id, o usa aria-label si no hay etiqueta visible.',
  },
  'document-title': {
    plainSummary:
      'La página no tiene un título definido en la pestaña del navegador.',
    recommendation:
      'Añade una etiqueta <title> única y descriptiva dentro de <head> que resuma el contenido de la página.',
  },
  'html-has-lang': {
    plainSummary:
      'El código de la página no indica en qué idioma está escrita.',
    recommendation:
      'Añade el atributo lang en la etiqueta principal <html> (por ejemplo, <html lang="es"> para español).',
  },
  'html-lang-valid': {
    plainSummary:
      'El código de idioma configurado en la etiqueta <html> no es válido.',
    recommendation:
      'Utiliza un código ISO correcto en lang, como "es" para español, "en" para inglés o "ca" para catalán.',
  },
  'heading-order': {
    plainSummary:
      'Los encabezados (H1, H2, H3…) no siguen un orden jerárquico consecutivo.',
    recommendation:
      'Organiza los títulos de forma ordenada sin saltar niveles (por ejemplo, pasa de H2 a H3 y no directamente de H2 a H4).',
  },
  'meta-viewport': {
    plainSummary:
      'La página bloquea o limita el zoom en móviles, dificultando la lectura para personas con baja visión.',
    recommendation:
      'Elimina user-scalable=no y valores restrictivos de maximum-scale en la etiqueta meta viewport.',
  },
  'frame-title': {
    plainSummary:
      'Uno o varios marcos integrados (iframes) no tienen un título que explique qué contienen.',
    recommendation:
      'Añade un atributo title claro a cada <iframe> (por ejemplo, mapa de ubicación o vídeo de presentación).',
  },
  'form-field-multiple-labels': {
    plainSummary:
      'Un campo de formulario tiene más de una etiqueta asociada, lo que puede confundir a las tecnologías de asistencia.',
    recommendation:
      'Mantén una única etiqueta <label> clara y vinculada correctamente a cada campo del formulario.',
  },
  'input-image-alt': {
    plainSummary:
      'Un botón de imagen en un formulario carece de texto alternativo.',
    recommendation:
      'Añade un atributo alt que describa la acción del botón (por ejemplo, "Buscar" o "Enviar formulario").',
  },
  list: {
    plainSummary:
      'Alguna lista no está construida con la estructura HTML correcta.',
    recommendation:
      'Asegúrate de que las etiquetas <ul> y <ol> contengan únicamente elementos <li> como hijos directos.',
  },
  listitem: {
    plainSummary:
      'Hay elementos de lista (<li>) colocados fuera de una lista.',
    recommendation:
      'Envuelve siempre los elementos <li> dentro de un contenedor <ul> o <ol>.',
  },
  'duplicate-id-active': {
    plainSummary:
      'Varios elementos interactivos comparten el mismo identificador (id).',
    recommendation:
      'Asigna un atributo id único a cada elemento dentro de la página para evitar errores de foco y etiquetas.',
  },
  'duplicate-id-aria': {
    plainSummary:
      'Existen identificadores duplicados referenciados por atributos ARIA.',
    recommendation:
      'Asegúrate de que cada id utilizado en aria-labelledby o aria-describedby sea único en todo el documento.',
  },
  bypass: {
    plainSummary:
      'Falta un mecanismo para saltar menús repetitivos y llegar rápido al contenido principal con el teclado.',
    recommendation:
      'Añade un enlace "Saltar al contenido principal" al principio de la página o define correctamente la región <main>.',
  },
  'landmark-one-main': {
    plainSummary:
      'La página no define claramente una región principal de contenido.',
    recommendation:
      'Envuelve el contenido central de la página dentro de una única etiqueta <main>.',
  },
  'target-size': {
    plainSummary:
      'Algunos botones o enlaces táctiles son demasiado pequeños o están demasiado juntos.',
    recommendation:
      'Aumenta el área pulsable a al menos 24×24 píxeles (idealmente 44×44 píxeles en móvil) y deja separación suficiente entre elementos.',
  },
  tabindex: {
    plainSummary:
      'Se ha utilizado un tabindex positivo que altera el orden natural de navegación con teclado.',
    recommendation:
      'Evita valores de tabindex mayores que 0 y deja que el orden del documento siga la secuencia visual lógica.',
  },
  'label-content-name-mismatch': {
    plainSummary:
      'El nombre accesible de un control no coincide con el texto visible en pantalla.',
    recommendation:
      'Asegúrate de que el atributo aria-label incluya el mismo texto que ve la persona usuaria en el botón o enlace.',
  },
  'aria-allowed-attr': {
    plainSummary:
      'Un elemento utiliza atributos ARIA que no corresponden a su función.',
    recommendation:
      'Revisa el rol del elemento y elimina o sustituye los atributos ARIA no válidos para ese tipo de control.',
  },
  'aria-hidden-focus': {
    plainSummary:
      'Hay elementos ocultos para lectores de pantalla (aria-hidden="true") que aún reciben foco con el teclado.',
    recommendation:
      'No ocultes con aria-hidden contenedores que tengan botones, enlaces o campos enfocables, o retíralos del orden de tabulación.',
  },
  'aria-required-attr': {
    plainSummary:
      'Faltan atributos ARIA obligatorios en un componente interactivo.',
    recommendation:
      'Añade los atributos requeridos por el rol ARIA asignado (por ejemplo, aria-expanded o aria-checked según corresponda).',
  },
  'aria-valid-attr': {
    plainSummary:
      'Hay atributos ARIA mal escritos o inexistentes.',
    recommendation:
      'Comprueba la ortografía exacta de los atributos ARIA y usa solo atributos estándar.',
  },
  'aria-valid-attr-value': {
    plainSummary:
      'Algunos atributos ARIA contienen valores no permitidos.',
    recommendation:
      'Corrige el valor de cada atributo ARIA para que cumpla con la especificación oficial (por ejemplo, "true" o "false").',
  },
  'aria-roles': {
    plainSummary:
      'Se ha asignado un rol ARIA que no existe o no es válido.',
    recommendation:
      'Utiliza únicamente roles ARIA reconocidos o emplea etiquetas HTML semánticas nativas como <button>, <nav> o <main>.',
  },
  'aria-prohibited-attr': {
    plainSummary:
      'Un elemento contiene atributos ARIA no permitidos para su rol.',
    recommendation:
      'Elimina el atributo aria-label o aria-labelledby si el elemento no los admite, o cambia el tipo de etiqueta HTML.',
  },
  'aria-command-name': {
    plainSummary:
      'Un botón, enlace o elemento de menú creado con ARIA no tiene nombre accesible.',
    recommendation:
      'Añade texto visible o un atributo aria-label que describa claramente la acción.',
  },
  'skip-link': {
    plainSummary:
      'El enlace para saltar al contenido principal no funciona correctamente.',
    recommendation:
      'Comprueba que el href del enlace apunte al id exacto de una sección enfocable dentro de la página.',
  },
  'link-in-text-block': {
    plainSummary:
      'Algunos enlaces dentro de párrafos solo se diferencian del resto del texto por el color.',
    recommendation:
      'Subraya los enlaces dentro de bloques de texto o añade otra pista visual clara además del color.',
  },
  'meta-refresh': {
    plainSummary:
      'La página se recarga o redirige automáticamente tras un tiempo determinado.',
    recommendation:
      'Elimina la etiqueta meta http-equiv="refresh" para no desorientar a quienes leen o navegan con teclado.',
  },
  'definition-list': {
    plainSummary:
      'Una lista de definiciones (<dl>) no está estructurada correctamente.',
    recommendation:
      'Incluye únicamente pares de términos (<dt>) y descripciones (<dd>) dentro de <dl>.',
  },
  'dlitem': {
    plainSummary:
      'Hay elementos <dt> o <dd> fuera de una lista de definiciones.',
    recommendation:
      'Asegúrate de colocar todos los elementos <dt> y <dd> dentro de un contenedor <dl>.',
  },
  'video-caption': {
    plainSummary:
      'Hay vídeos sin subtítulos para personas con discapacidad auditiva.',
    recommendation:
      'Añade pistas de subtítulos con la etiqueta <track kind="captions"> en todos los vídeos con voz o audio relevante.',
  },
  'select-name': {
    plainSummary:
      'Un menú desplegable (<select>) no tiene una etiqueta asociada.',
    recommendation:
      'Vincula el desplegable a un <label> claro que indique qué opción debe elegir el usuario.',
  },
  'table-duplicate-name': {
    plainSummary:
      'Una tabla tiene un resumen idéntico a su título, generando repeticiones innecesarias.',
    recommendation:
      'Usa el título (<caption>) para nombrar la tabla y un resumen distinto solo cuando aporte información adicional.',
  },
  'td-headers-attr': {
    plainSummary:
      'Las celdas de una tabla hacen referencia a encabezados inexistentes.',
    recommendation:
      'Verifica que los valores de headers coincidan con los atributos id de los encabezados (<th>) de esa misma tabla.',
  },
  'th-has-data-cells': {
    plainSummary:
      'Una tabla contiene encabezados sin celdas de datos asociadas.',
    recommendation:
      'Revisa la estructura de la tabla para que cada columna o fila con <th> tenga datos asociados.',
  },
  // Manual checks guidance
  'focus-traps': {
    plainSummary:
      'Comprueba con la tecla Tab que puedes entrar y salir libremente de menús, ventanas emergentes y formularios.',
    recommendation:
      'Si el foco queda atrapado en un diálogo o componente, permite cerrarlo con la tecla Escape y devuelve el foco al botón que lo abrió.',
  },
  'logical-tab-order': {
    plainSummary:
      'Pulsa Tab por toda la página y confirma que el foco sigue un orden coherente con la lectura visual.',
    recommendation:
      'Ajusta el orden del código HTML para que coincida con la disposición visual en pantalla.',
  },
  'visual-order-follows-dom': {
    plainSummary:
      'Verifica que la posición visual generada por CSS no desordene la lectura en voz alta del contenido.',
    recommendation:
      'Evita reordenar elementos clave con CSS si esto cambia el sentido al leerlos con un lector de pantalla.',
  },
  'focusable-controls': {
    plainSummary:
      'Asegúrate de que todos los botones, menús y enlaces puedan usarse únicamente con el teclado.',
    recommendation:
      'Usa etiquetas nativas como <button> y <a> en lugar de hacer clicables elementos genéricos como <div>.',
  },
  'interactive-element-affordance': {
    plainSummary:
      'Confirma que se distingue claramente qué elementos son interactivos y cuál tiene el foco activo.',
    recommendation:
      'Mantén un contorno visible al enfocar con teclado (:focus-visible) y estilos claros de interacción.',
  },
  'managed-focus': {
    plainSummary:
      'Cuando se abre una ventana modal o cambia una vista dinámica, el foco debe moverse a ese nuevo contenido.',
    recommendation:
      'Dirige el foco al título o primer control del nuevo panel y restáuralo al cerrar.',
  },
  'offscreen-content-hidden': {
    plainSummary:
      'Comprueba que los menús cerrados u ocultos fuera de la pantalla no puedan recibir foco por error.',
    recommendation:
      'Aplica display: none, visibility: hidden o el atributo inert a los paneles que estén cerrados.',
  },
  'use-landmarks': {
    plainSummary:
      'Verifica que la página divide sus zonas principales con etiquetas claras (header, nav, main, footer).',
    recommendation:
      'Emplea regiones semánticas HTML para facilitar la navegación rápida con lectores de pantalla.',
  },
  'custom-controls-labels': {
    plainSummary:
      'Si utilizas componentes personalizados (pestañas, interruptores, calendarios), revisa que anuncien su nombre y estado.',
    recommendation:
      'Añade etiquetas descriptivas y comunica correctamente si el control está activo, abierto o seleccionado.',
  },
  'custom-controls-roles': {
    plainSummary:
      'Comprueba que los controles personalizados informan adecuadamente de su función.',
    recommendation:
      'Siempre que sea posible usa controles nativos HTML; si son personalizados, asigna el rol ARIA adecuado.',
  },
};

export function getAuditGuidance(auditId: string): AuditGuidanceEntry | undefined {
  return AUDIT_GUIDANCE[auditId];
}

export function classifyImpact(
  weight: number,
  scoreDisplayMode?: string,
): { impact: ImpactLevel; impactLabel: string } {
  if (scoreDisplayMode === 'manual') {
    return { impact: 'info', impactLabel: 'Revisión manual' };
  }
  if (scoreDisplayMode === 'informative' || scoreDisplayMode === 'notApplicable') {
    return { impact: 'info', impactLabel: 'Informativo' };
  }
  if (weight >= 10) {
    return { impact: 'critical', impactLabel: 'Crítico' };
  }
  if (weight >= 7) {
    return { impact: 'serious', impactLabel: 'Alto' };
  }
  if (weight >= 3) {
    return { impact: 'moderate', impactLabel: 'Moderado' };
  }
  if (weight > 0) {
    return { impact: 'minor', impactLabel: 'Menor' };
  }
  return { impact: 'info', impactLabel: 'No especificado' };
}
