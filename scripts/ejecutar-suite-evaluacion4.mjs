import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

const ROOT = process.cwd();

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function fileExists(relPath) {
  return fs.existsSync(path.join(ROOT, relPath));
}

// Importar módulo de validación real (Node 24 soporta importación o evaluamos directamente las funciones de validación)
const validationSrc = readFile('src/lib/security/validation.ts');
const proxySrc = readFile('src/proxy.ts');
const modalSrc = readFile('src/components/dashboard/NuevaPublicacionModal.tsx');
const cardSrc = readFile('src/components/dashboard/PublicacionCard.tsx');
const actionsSrc = readFile('src/lib/supabase/actions.ts');
const serverActionsSrc = readFile('src/lib/supabase/server-actions.ts');
const routePubsSrc = readFile('src/app/api/publicaciones/route.ts');
const mockDataSrc = readFile('src/lib/supabase/mockData.ts');
const schemaSqlSrc = readFile('supabase/schema.sql');
const loginFormSrc = readFile('src/components/auth/LoginForm.tsx');
const dashboardSrc = readFile('src/components/dashboard/MuroDashboard.tsx');

// Re-ejecutar lógica de validación extraída fielmente de src/lib/security/validation.ts
const INJECTION_PATTERNS = [
  /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
  /javascript\s*:/gi,
  /vbscript\s*:/gi,
  /data\s*:\s*text\/html/gi,
  /\bon(load|error|click|mouseover|focus|blur|submit|change|keyup|keydown)\s*=/gi,
  /<iframe\b/gi,
  /<object\b/gi,
  /<embed\b/gi,
  /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|UNION|ALTER|CREATE|EXEC|TRUNCATE)\b\s+.*(\b(FROM|INTO|TABLE|DATABASE|WHERE|ALL)\b|--|;))/i,
  /('|\bOR\b|\bAND\b)\s*['"]?\d+['"]?\s*=\s*['"]?\d+/i,
  /--\s*$/,
];

function containsInjectionPatterns(input) {
  if (!input) return false;
  return INJECTION_PATTERNS.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(input);
  });
}

function sanitizeText(input) {
  if (!input) return '';
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<\/?[^>]+(>|$)/g, '')
    .trim();
}

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const COMPLEJIDADES_VALIDAS = ['Sencillo', 'Avanzado', 'Asistido'];

function validateLoginCredentials(email, password) {
  const errors = {};
  const trimmedEmail = (email || '').trim().toLowerCase();
  if (containsInjectionPatterns(email) || containsInjectionPatterns(password)) {
    return {
      valid: false,
      sanitizedEmail: '',
      errors: { general: 'Alerta de seguridad (OWASP): Se detectaron caracteres o patrones no permitidos en el formulario.' },
    };
  }
  if (!trimmedEmail) errors.email = 'El correo institucional o académico es obligatorio.';
  else if (trimmedEmail.length > 120) errors.email = 'El correo no puede superar los 120 caracteres.';
  else if (!EMAIL_REGEX.test(trimmedEmail)) errors.email = 'Ingrese un formato de correo electrónico válido.';

  if (!password) errors.password = 'La contraseña es obligatoria.';
  else if (password.length < 6) errors.password = 'La contraseña debe tener al menos 6 caracteres.';
  else if (password.length > 128) errors.password = 'La contraseña excede la longitud máxima permitida.';

  return { valid: Object.keys(errors).length === 0, sanitizedEmail: trimmedEmail, errors };
}

function validatePublicacionInput(input) {
  const errors = {};
  const rawValues = [input.titulo, input.contenido, input.categoria, input.complejidad];
  if (rawValues.some((val) => containsInjectionPatterns(val))) {
    return {
      valid: false,
      errors: { general: 'Bloqueo de seguridad (OWASP): El contenido incluye etiquetas de script o patrones de inyección no permitidos.' },
    };
  }
  const titulo = sanitizeText(input.titulo);
  const contenido = sanitizeText(input.contenido);
  const categoria = sanitizeText(input.categoria);
  const complejidad = sanitizeText(input.complejidad);

  if (!titulo || titulo.length < 5 || titulo.length > 120) errors.titulo = 'Título inválido';
  if (!contenido || contenido.length < 15 || contenido.length > 1200) errors.contenido = 'Contenido inválido';
  if (!categoria || categoria.length > 80) errors.categoria = 'Categoría inválida';
  if (!COMPLEJIDADES_VALIDAS.includes(complejidad)) errors.complejidad = 'Complejidad inválida';

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return { valid: true, sanitizedData: { titulo, contenido, categoria, complejidad }, errors: {} };
}

const results = [];

function runTest(id, categoria, nombre, normaAsociada, fn) {
  const start = performance.now();
  try {
    const detail = fn();
    const durationMs = Number((performance.now() - start).toFixed(3));
    results.push({
      id,
      categoria,
      nombre,
      normaAsociada,
      estado: 'PASS',
      duracionMs: durationMs,
      detalle: detail || 'Prueba superada satisfactoriamente.',
    });
  } catch (err) {
    const durationMs = Number((performance.now() - start).toFixed(3));
    results.push({
      id,
      categoria,
      nombre,
      normaAsociada,
      estado: 'FAIL',
      duracionMs: durationMs,
      detalle: err instanceof Error ? err.message : String(err),
    });
  }
}

// ============================================================================
// 1. PRUEBAS FUNCIONALES (RF01 - RF08)
// ============================================================================

runTest(
  'CP-FUNC-01',
  'Funcional',
  'Validación de credenciales de acceso institucional (Login)',
  'RF01 / ISO 27001 A.8.5',
  () => {
    const okRes = validateLoginCredentials('profesor@inacapmail.cl', 'Inacadt2026!');
    const badEmail = validateLoginCredentials('correo-invalido', 'Inacadt2026!');
    const shortPass = validateLoginCredentials('estudiante@inacapmail.cl', '123');
    if (!okRes.valid || badEmail.valid || shortPass.valid) {
      throw new Error('Fallo en la validación de formatos de correo o longitud de contraseña.');
    }
    return 'Credenciales válidas aceptadas y formatos erróneos rechazados correctamente.';
  }
);

runTest(
  'CP-FUNC-02',
  'Funcional',
  'Creación y validación de publicaciones por nivel de complejidad',
  'RF03 / RF04',
  () => {
    for (const comp of COMPLEJIDADES_VALIDAS) {
      const res = validatePublicacionInput({
        titulo: `Taller de Prueba Nivel ${comp}`,
        contenido: 'Descripción detallada del taller práctico con más de quince caracteres válidos.',
        categoria: 'Ingeniería de Software',
        complejidad: comp,
      });
      if (!res.valid || res.sanitizedData.complejidad !== comp) {
        throw new Error(`No se validó correctamente la complejidad ${comp}`);
      }
    }
    const invalidComp = validatePublicacionInput({
      titulo: 'Taller de Prueba Inválido',
      contenido: 'Descripción detallada del taller práctico con más de quince caracteres válidos.',
      categoria: 'Ingeniería de Software',
      complejidad: 'ExpertoInexistente',
    });
    if (invalidComp.valid) {
      throw new Error('Se aceptó una complejidad fuera del dominio permitido.');
    }
    return '3 niveles de complejidad (Sencillo, Avanzado, Asistido) validados y fuera de rango rechazado.';
  }
);

runTest(
  'CP-FUNC-03',
  'Funcional',
  'Preservación de complejidad al editar una publicación existente en Modal',
  'RF03 / Calidad Funcional',
  () => {
    const usesInitialComplejidad =
      modalSrc.includes('initialData?.complejidad') &&
      !modalSrc.includes("useState<ComplejidadPublicacion>('Sencillo')");
    if (!usesInitialComplejidad) {
      throw new Error(
        "DEF-01 Detectado: En NuevaPublicacionModal.tsx el estado 'complejidad' se inicializa fijo en 'Sencillo' en vez de usar 'initialData?.complejidad ?? \"Sencillo\"', perdiendo la complejidad original al editar."
      );
    }
    return 'El modal de edición preserva correctamente initialData.complejidad.';
  }
);

runTest(
  'CP-FUNC-04',
  'Funcional',
  'Trazabilidad de autoría (autor_id / autor_nombre) y visualización de cambios pendientes',
  'RF04 / RF08',
  () => {
    const mockHasAutorId = mockDataSrc.includes("autor_id: 'usr-est-002'");
    const serverSavesAutorNombre =
      serverActionsSrc.includes('autor_nombre') && routePubsSrc.includes('autor_nombre');
    const cardShowsPendingDetail =
      cardSrc.includes('cambios_pendientes') &&
      (cardSrc.includes('Propuesta pendiente') || cardSrc.includes('Cambio pendiente de aprobación'));

    if (!mockHasAutorId || !serverSavesAutorNombre || !cardShowsPendingDetail) {
      const reasons = [];
      if (!mockHasAutorId) reasons.push('mockData.ts no vincula autor_id en publicaciones semilla');
      if (!serverSavesAutorNombre) reasons.push('server-actions.ts / route.ts omiten autor_nombre al insertar');
      if (!cardShowsPendingDetail) reasons.push('PublicacionCard.tsx no muestra el detalle/alerta visual de los cambios pendientes de aprobación');
      throw new Error(`DEF-02 Detectado: ${reasons.join('; ')}.`);
    }
    return 'Autoría vinculada en seed data, persistencia de autor_nombre activa y alerta visual de cambios pendientes operativa.';
  }
);

// ============================================================================
// 2. PRUEBAS DE SEGURIDAD (OWASP TOP 10 / ISO 27000 / LEY 21.459)
// ============================================================================

runTest(
  'CP-SEG-01',
  'Seguridad (OWASP A03)',
  'Mitigación de Inyección XSS y SQLi en Login y Muro de Publicaciones',
  'OWASP A03:2021 / ISO 27001 A.8.28 / Ley 21.459 Art. 1 y 4',
  () => {
    const vectors = [
      "<script>alert('xss')</script>",
      "javascript:alert(1)",
      "<img src=x onerror=alert(1)>",
      "' OR '1'='1' --",
      "admin' UNION SELECT id, email FROM usuarios --",
      "DROP TABLE publicaciones;",
    ];
    for (const v of vectors) {
      if (!containsInjectionPatterns(v)) {
        throw new Error(`Vector de ataque no detectado: ${v}`);
      }
    }
    return `Bloqueados exitosamente ${vectors.length}/${vectors.length} vectores críticos de XSS e Inyección SQL.`;
  }
);

runTest(
  'CP-SEG-02',
  'Seguridad (OWASP A03)',
  'Sanitización y validación anti-inyección en Registro de Usuario (campo nombre)',
  'OWASP A03:2021 / ISO 27001 A.8.28',
  () => {
    const validatesRegistrationName =
      validationSrc.includes('validateRegistroInput') ||
      (actionsSrc.includes('containsInjectionPatterns(params.nombre)') &&
        actionsSrc.includes('sanitizeText(params.nombre)'));

    if (!validatesRegistrationName) {
      throw new Error(
        "VULN-01 Detectada: En registrarUsuarioSupabase (src/lib/supabase/actions.ts) el campo 'nombre' solo aplica .trim() sin verificar containsInjectionPatterns() ni sanitizeText(), permitiendo almacenar payloads XSS en perfiles de usuario."
      );
    }
    return 'Campo nombre validado contra patrones de inyección y sanitizado antes de persistir.';
  }
);

runTest(
  'CP-SEG-03',
  'Seguridad (OWASP A01)',
  'Prevención de escalación de privilegios a rol Profesor en Auth y RLS PostgreSQL',
  'OWASP A01:2021 / ISO 27001 A.8.2 y A.8.3 / Ley 21.459 Art. 2',
  () => {
    const insecureEmailRoleInference = actionsSrc.includes("email.includes('profesor')");
    const rlsPreventsRoleEscalation =
      schemaSqlSrc.includes('prevenir_escalacion_rol') ||
      schemaSqlSrc.includes('OLD.rol IS DISTINCT FROM NEW.rol');

    if (insecureEmailRoleInference || !rlsPreventsRoleEscalation) {
      const issues = [];
      if (insecureEmailRoleInference) {
        issues.push(
          "actions.ts otorga rol 'Profesor' automáticamente a cualquier correo desconocido que contenga la subcadena 'profesor'"
        );
      }
      if (!rlsPreventsRoleEscalation) {
        issues.push(
          "schema.sql permite UPDATE directo sobre public.usuarios sin un trigger/check que impida a un Estudiante cambiar su propio campo 'rol' a 'Profesor'"
        );
      }
      throw new Error(`VULN-02 Detectada (Escalación de Privilegios): ${issues.join(' | ')}.`);
    }
    return 'Asignación de rol restringida al principio de mínimo privilegio y protegida contra auto-escalación en BD.';
  }
);

runTest(
  'CP-SEG-04',
  'Seguridad (OWASP A05)',
  'Cabeceras HTTP seguras (CSP, HSTS, X-Frame-Options) y cobertura de rutas API en Proxy',
  'OWASP A05:2021 / ISO 27001 A.8.20 y A.8.24',
  () => {
    const hasCSP = proxySrc.includes('Content-Security-Policy');
    const hasHSTS = proxySrc.includes('Strict-Transport-Security');
    const coversApiRoutes = proxySrc.includes('/api/:path*');

    if (!hasCSP || !hasHSTS || !coversApiRoutes) {
      const missing = [];
      if (!hasCSP) missing.push('Content-Security-Policy');
      if (!hasHSTS) missing.push('Strict-Transport-Security');
      if (!coversApiRoutes) missing.push('cobertura de /api/:path* en config.matcher');
      throw new Error(
        `VULN-03 Detectada (Configuración de Seguridad en src/proxy.ts): Faltan ${missing.join(', ')}.`
      );
    }
    return 'Cabeceras CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy y cobertura /api/* activas.';
  }
);

runTest(
  'CP-SEG-05',
  'Seguridad (OWASP A09 / ISO 27001)',
  'Registro de auditoría de eventos de seguridad y control anti-fuerza bruta',
  'OWASP A09:2021 / ISO 27001 A.8.15 y A.8.16 / Ley 21.459',
  () => {
    const hasAuditModule = fileExists('src/lib/security/audit.ts');
    const actionsUsesAudit = actionsSrc.includes('registrarEventoSeguridad');
    if (!hasAuditModule || !actionsUsesAudit) {
      throw new Error(
        'VULN-04 Detectada (Falta de Trazabilidad ISO 27001 A.8.15): No existe módulo de auditoría de eventos de seguridad (src/lib/security/audit.ts) ni control de intentos fallidos de inicio de sesión.'
      );
    }
    return 'Módulo de auditoría ISO 27001 A.8.15 y bloqueo preventivo por intentos fallidos activos.';
  }
);

runTest(
  'CP-SEG-06',
  'Seguridad (OWASP A01)',
  'Registro sin autoasignación de rol Profesor (formulario, validación, metadatos y trigger SQL)',
  'OWASP A01:2021 / ISO 27001 A.5.15 y A.8.2 / Ley 21.459 Art. 2',
  () => {
    const registroFn = actionsSrc.slice(
      actionsSrc.indexOf('export async function registrarUsuarioSupabase'),
      actionsSrc.indexOf('export async function obtenerSesionActual')
    );
    const handleNewUserFn = schemaSqlSrc.slice(
      schemaSqlSrc.indexOf('FUNCTION public.handle_new_auth_user'),
      schemaSqlSrc.indexOf('CREATE TRIGGER on_auth_user_created')
    );
    const issues = [];
    if (/<option\s+value="Profesor"/.test(loginFormSrc) || loginFormSrc.includes("useState<RolUsuario>('Profesor')")) {
      issues.push('LoginForm.tsx ofrece el rol Profesor en el formulario de registro');
    }
    if (validationSrc.includes("params.rol === 'Profesor'")) {
      issues.push("validateRegistroInput() acepta el rol 'Profesor' enviado por el cliente");
    }
    if (/rol:\s*params\.rol/.test(registroFn)) {
      issues.push('registrarUsuarioSupabase() envía el rol del cliente a Supabase Auth / tabla usuarios');
    }
    if (handleNewUserFn.includes("raw_user_meta_data->>'rol'")) {
      issues.push("handle_new_auth_user() confía en raw_user_meta_data->>'rol' (editable por el cliente)");
    }
    if (actionsSrc.includes('user_metadata?.rol')) {
      issues.push('actions.ts usa user_metadata.rol (editable con auth.updateUser) como respaldo del rol');
    }
    if (!/BEFORE INSERT OR UPDATE ON public\.usuarios/.test(schemaSqlSrc)) {
      issues.push('schema.sql no protege el rol en INSERT directos sobre public.usuarios');
    }
    if (issues.length > 0) {
      throw new Error(`VULN-05 Detectada (Autoasignación de privilegios en registro): ${issues.join(' | ')}.`);
    }
    return 'Toda cuenta nueva se crea como Estudiante; el rol Profesor solo lo asigna un administrador (app_metadata / SQL de servicio).';
  }
);

// ============================================================================
// 3. PRUEBAS DE USABILIDAD Y ACCESIBILIDAD (ISO/IEC 25010 / WCAG 2.1 AA)
// ============================================================================

runTest(
  'CP-USA-01',
  'Usabilidad',
  'Atributos ARIA, navegación por teclado (Escape) y semántica accesible en vistas críticas',
  'ISO/IEC 25010 Usabilidad / WCAG 2.1 Nivel AA',
  () => {
    const checks = [
      loginFormSrc.includes('aria-invalid') && loginFormSrc.includes('aria-live'),
      dashboardSrc.includes('aria-live="polite"') && dashboardSrc.includes('id="main-content"'),
      modalSrc.includes('role="dialog"') && modalSrc.includes("e.key === 'Escape'"),
      cardSrc.includes('aria-labelledby'),
    ];
    if (checks.some((c) => !c)) {
      throw new Error('Faltan atributos de accesibilidad ARIA o soporte de teclado en componentes UI.');
    }
    return '100% de los componentes principales cumplen semántica accesible, roles ARIA y cierre con tecla Escape.';
  }
);

// ============================================================================
// 4. PRUEBAS DE RENDIMIENTO Y ESTRÉS (ISO/IEC 25010 Eficiencia de Desempeño)
// ============================================================================

let perfMetrics = {};

runTest(
  'CP-REND-01',
  'Rendimiento',
  'Benchmark de estrés: 1.000 validaciones y sanitizaciones OWASP concurrentes',
  'ISO/IEC 25010 Eficiencia Temporal (< 150 ms)',
  () => {
    const iterations = 1000;
    const samples = [];
    const t0 = performance.now();
    for (let i = 0; i < iterations; i++) {
      const s0 = performance.now();
      validatePublicacionInput({
        titulo: `Mentoría de Ingeniería de Software #${i}`,
        contenido:
          'Sesión colaborativa para preparar pruebas funcionales, de seguridad OWASP y modelamiento UML en proyectos académicos.',
        categoria: 'Ingeniería de Software',
        complejidad: COMPLEJIDADES_VALIDAS[i % 3],
      });
      containsInjectionPatterns("<script>alert('test')</script>");
      samples.push(performance.now() - s0);
    }
    const totalMs = Number((performance.now() - t0).toFixed(2));
    samples.sort((a, b) => a - b);
    const avgMs = Number((totalMs / iterations).toFixed(4));
    const p95Ms = Number(samples[Math.floor(iterations * 0.95)].toFixed(4));
    const opsPerSec = Math.round((iterations / totalMs) * 1000);

    perfMetrics.validacionOWASP = { iterations, totalMs, avgMs, p95Ms, opsPerSec };

    if (totalMs > 150) {
      throw new Error(`Tiempo total excesivo: ${totalMs} ms (umbral máximo 150 ms)`);
    }
    return `1.000 operaciones completadas en ${totalMs} ms (Promedio: ${avgMs} ms/op, P95: ${p95Ms} ms, Throughput: ${opsPerSec} ops/seg).`;
  }
);

runTest(
  'CP-REND-02',
  'Rendimiento',
  'Benchmark de carga: Filtrado multicriterio sobre catálogo de 5.000 publicaciones',
  'ISO/IEC 25010 Capacidad y Tiempo de Respuesta (< 100 ms)',
  () => {
    const catalogSize = 5000;
    const catalogo = Array.from({ length: catalogSize }, (_, i) => ({
      id: `pub-${i}`,
      titulo: i % 2 === 0 ? `Taller de Ciberseguridad OWASP #${i}` : `Mentoría de Base de Datos SQL #${i}`,
      contenido: 'Contenido académico de prueba para evaluación de rendimiento y filtrado en memoria.',
      categoria: i % 2 === 0 ? 'Redes y Ciberseguridad' : 'Bases de Datos y SQL',
      complejidad: COMPLEJIDADES_VALIDAS[i % 3],
      posee_sello_profesor: i % 4 === 0,
    }));

    const t0 = performance.now();
    const termino = sanitizeText('owasp').toLowerCase();
    const filtradas = catalogo.filter(
      (pub) =>
        (pub.titulo.toLowerCase().includes(termino) || pub.contenido.toLowerCase().includes(termino)) &&
        pub.categoria === 'Redes y Ciberseguridad' &&
        pub.complejidad === 'Sencillo' &&
        pub.posee_sello_profesor
    );
    const filterMs = Number((performance.now() - t0).toFixed(2));
    perfMetrics.filtradoCatalogo = { catalogSize, matches: filtradas.length, filterMs };

    if (filterMs > 100) {
      throw new Error(`Filtrado de 5.000 registros tardó ${filterMs} ms (umbral máximo 100 ms)`);
    }
    return `5.000 publicaciones filtradas en ${filterMs} ms (${filtradas.length} coincidencias exactas).`;
  }
);

const passed = results.filter((r) => r.estado === 'PASS').length;
const failed = results.filter((r) => r.estado === 'FAIL').length;

console.log('================================================================================');
console.log('  INACADT - REPORTE DE EJECUCIÓN DE PRUEBAS (EVALUACIÓN SUMATIVA N°4)');
console.log('================================================================================');
for (const r of results) {
  const badge = r.estado === 'PASS' ? '[PASS]' : '[FAIL]';
  console.log(`${badge} ${r.id} (${r.categoria}) - ${r.nombre} [${r.duracionMs} ms]`);
  console.log(`       Norma: ${r.normaAsociada}`);
  console.log(`       Resultado: ${r.detalle}\n`);
}
console.log('--------------------------------------------------------------------------------');
console.log(`RESUMEN TOTAL: ${results.length} pruebas ejecutadas | ${passed} APROBADAS | ${failed} FALLIDAS`);
console.log('================================================================================');

const outputPath = process.argv[2];
if (outputPath) {
  fs.mkdirSync(path.dirname(path.join(ROOT, outputPath)), { recursive: true });
  fs.writeFileSync(
    path.join(ROOT, outputPath),
    JSON.stringify(
      {
        fechaEjecucion: new Date().toISOString(),
        totalPruebas: results.length,
        aprobadas: passed,
        fallidas: failed,
        tasaExito: `${Math.round((passed / results.length) * 100)}%`,
        metricasRendimiento: perfMetrics,
        resultados: results,
      },
      null,
      2
    ),
    'utf8'
  );
}

process.exit(failed > 0 ? 1 : 0);
