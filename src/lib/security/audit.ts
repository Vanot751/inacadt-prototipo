import type { RolUsuario } from '@/types/inacadt';

export type TipoEventoSeguridad =
  | 'AUTH_LOGIN_SUCCESS'
  | 'AUTH_LOGIN_FAILED'
  | 'AUTH_RATE_LIMITED'
  | 'AUTH_REGISTER_SUCCESS'
  | 'OWASP_INJECTION_BLOCKED'
  | 'ACCESS_CONTROL_DENIED'
  | 'SELLO_PROFESOR_OTORGADO'
  | 'CAMBIO_SELLADO_PENDIENTE'
  | 'CAMBIO_SELLADO_APROBADO';

export type SeveridadEvento = 'INFO' | 'WARNING' | 'CRITICAL';

export interface EventoAuditoriaSeguridad {
  id: string;
  timestamp: string;
  tipo: TipoEventoSeguridad;
  severidad: SeveridadEvento;
  actorEmail?: string;
  actorRol?: RolUsuario | 'Anonimo';
  recurso?: string;
  detalle: string;
  controlNormativo: string;
}

const AUDIT_STORAGE_KEY = 'inacadt_security_audit_log';
const MAX_AUDIT_ENTRIES = 100;
const LOGIN_ATTEMPTS_WINDOW_MS = 5 * 60 * 1000; // 5 minutos
const MAX_FAILED_LOGIN_ATTEMPTS = 5;

const memoryAuditLog: EventoAuditoriaSeguridad[] = [];
const failedLoginTracker = new Map<string, { count: number; firstAttemptAt: number }>();

/**
 * Registra un evento de seguridad cumpliendo con:
 * - ISO/IEC 27001:2022 Control A.8.15 (Registros de auditoría / Logging)
 * - ISO/IEC 27001:2022 Control A.8.16 (Actividades de monitoreo)
 * - OWASP Top 10 A09:2021 (Security Logging and Monitoring Failures)
 * - Ley N° 21.459 (Delitos Informáticos Chile - Trazabilidad de accesos e integridad)
 */
export function registrarEventoSeguridad(params: {
  tipo: TipoEventoSeguridad;
  severidad: SeveridadEvento;
  actorEmail?: string;
  actorRol?: RolUsuario | 'Anonimo';
  recurso?: string;
  detalle: string;
  controlNormativo?: string;
}): EventoAuditoriaSeguridad {
  const evento: EventoAuditoriaSeguridad = {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    tipo: params.tipo,
    severidad: params.severidad,
    actorEmail: params.actorEmail || 'anonimo',
    actorRol: params.actorRol || 'Anonimo',
    recurso: params.recurso || 'sistema',
    detalle: params.detalle,
    controlNormativo:
      params.controlNormativo || 'ISO/IEC 27001 A.8.15 / OWASP A09:2021 / Ley 21.459',
  };

  memoryAuditLog.unshift(evento);
  if (memoryAuditLog.length > MAX_AUDIT_ENTRIES) {
    memoryAuditLog.length = MAX_AUDIT_ENTRIES;
  }

  if (typeof window !== 'undefined') {
    try {
      const prevRaw = localStorage.getItem(AUDIT_STORAGE_KEY);
      const prev: EventoAuditoriaSeguridad[] = prevRaw ? JSON.parse(prevRaw) : [];
      const updated = [evento, ...prev].slice(0, MAX_AUDIT_ENTRIES);
      localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  return evento;
}

/**
 * Obtiene el historial de eventos de auditoría de seguridad
 */
export function obtenerEventosSeguridad(): EventoAuditoriaSeguridad[] {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem(AUDIT_STORAGE_KEY);
      if (saved) {
        return JSON.parse(saved) as EventoAuditoriaSeguridad[];
      }
    } catch {
      return memoryAuditLog;
    }
  }
  return memoryAuditLog;
}

/**
 * Verifica y controla intentos fallidos de inicio de sesión contra fuerza bruta
 * (ISO/IEC 27001 A.8.5 Autenticación segura / OWASP A07:2021 Identification and Authentication Failures)
 */
export function verificarBloqueoFuerzaBruta(email: string): {
  bloqueado: boolean;
  intentosRestantes: number;
  mensaje?: string;
} {
  const key = (email || 'anonimo').trim().toLowerCase();
  const record = failedLoginTracker.get(key);
  if (!record) {
    return { bloqueado: false, intentosRestantes: MAX_FAILED_LOGIN_ATTEMPTS };
  }

  const elapsed = Date.now() - record.firstAttemptAt;
  if (elapsed > LOGIN_ATTEMPTS_WINDOW_MS) {
    failedLoginTracker.delete(key);
    return { bloqueado: false, intentosRestantes: MAX_FAILED_LOGIN_ATTEMPTS };
  }

  if (record.count >= MAX_FAILED_LOGIN_ATTEMPTS) {
    registrarEventoSeguridad({
      tipo: 'AUTH_RATE_LIMITED',
      severidad: 'CRITICAL',
      actorEmail: key,
      recurso: '/login',
      detalle: `Cuenta bloqueada temporalmente tras ${record.count} intentos fallidos consecutivos.`,
      controlNormativo: 'ISO/IEC 27001 A.8.5 / OWASP A07:2021 / Ley 21.459 Art. 2',
    });
    return {
      bloqueado: true,
      intentosRestantes: 0,
      mensaje:
        'Seguridad ISO 27001 (A.8.5): Se ha bloqueado temporalmente el acceso por múltiples intentos fallidos. Intente nuevamente en 5 minutos.',
    };
  }

  return {
    bloqueado: false,
    intentosRestantes: MAX_FAILED_LOGIN_ATTEMPTS - record.count,
  };
}

export function registrarIntentoLoginFallido(email: string): void {
  const key = (email || 'anonimo').trim().toLowerCase();
  const now = Date.now();
  const current = failedLoginTracker.get(key);

  if (!current || now - current.firstAttemptAt > LOGIN_ATTEMPTS_WINDOW_MS) {
    failedLoginTracker.set(key, { count: 1, firstAttemptAt: now });
  } else {
    failedLoginTracker.set(key, {
      count: current.count + 1,
      firstAttemptAt: current.firstAttemptAt,
    });
  }

  registrarEventoSeguridad({
    tipo: 'AUTH_LOGIN_FAILED',
    severidad: 'WARNING',
    actorEmail: key,
    recurso: '/login',
    detalle: 'Intento de autenticación fallido con credenciales inválidas.',
    controlNormativo: 'ISO/IEC 27001 A.8.15 / OWASP A07:2021',
  });
}

export function limpiarIntentosLogin(email: string): void {
  const key = (email || 'anonimo').trim().toLowerCase();
  failedLoginTracker.delete(key);
}
