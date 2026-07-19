export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent'

export interface Logger {
  debug(message: string, ...details: unknown[]): void
  info(message: string, ...details: unknown[]): void
  warn(message: string, ...details: unknown[]): void
  error(message: string, ...details: unknown[]): void
}

const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3, silent: 4 }

export function buildLogger(service: string): Logger {
  return {
    debug: (message, ...details) => emit('debug', service, message, details),
    info: (message, ...details) => emit('info', service, message, details),
    warn: (message, ...details) => emit('warn', service, message, details),
    error: (message, ...details) => emit('error', service, message, details),
  }
}

// ── emit + level resolution ──

function emit(level: LogLevel, service: string, message: string, details: unknown[]): void {
  if (RANK[level] < RANK[resolveLevel()]) return
  writeTo(level)(`[${service}] ${message}`, ...details)
}

function writeTo(level: LogLevel): (message: string, ...details: unknown[]) => void {
  if (level === 'warn') return console.warn
  if (level === 'error') return console.error
  return console.log
}

function resolveLevel(): LogLevel {
  const override = process.env.BRAIN_DUMP_LOG_LEVEL
  if (override && override in RANK) return override as LogLevel
  return process.env.NODE_ENV === 'production' ? 'info' : 'debug'
}
