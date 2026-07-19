// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

import { buildLogger } from '../../../electron/services/logger'

const ENV_LEVEL = 'BRAIN_DUMP_LOG_LEVEL'

describe('buildLogger', () => {
  let log: ReturnType<typeof vi.spyOn>
  let warn: ReturnType<typeof vi.spyOn>
  let error: ReturnType<typeof vi.spyOn>
  let savedLevel: string | undefined
  let savedNodeEnv: string | undefined

  beforeEach(() => {
    savedLevel = process.env[ENV_LEVEL]
    savedNodeEnv = process.env.NODE_ENV
    delete process.env[ENV_LEVEL]
    log = vi.spyOn(console, 'log').mockImplementation(() => {})
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    error = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    restoreEnv(ENV_LEVEL, savedLevel)
    restoreEnv('NODE_ENV', savedNodeEnv)
  })

  // ── prefixing ──

  it('prefixes the message with the service name in brackets', () => {
    buildLogger('obsidian-cli').info('Available')

    expect(log).toHaveBeenCalledWith('[obsidian-cli] Available')
  })

  // ── console routing ──

  it('routes debug to console.log', () => {
    buildLogger('svc').debug('tracing')

    expect(log).toHaveBeenCalledWith('[svc] tracing')
  })

  it('routes info to console.log', () => {
    buildLogger('svc').info('ready')

    expect(log).toHaveBeenCalledWith('[svc] ready')
  })

  it('routes warn to console.warn', () => {
    buildLogger('svc').warn('degraded')

    expect(warn).toHaveBeenCalledWith('[svc] degraded')
    expect(log).not.toHaveBeenCalled()
  })

  it('routes error to console.error', () => {
    buildLogger('svc').error('exploded')

    expect(error).toHaveBeenCalledWith('[svc] exploded')
    expect(log).not.toHaveBeenCalled()
  })

  // ── level filtering ──

  it('suppresses levels below the configured threshold', () => {
    process.env[ENV_LEVEL] = 'warn'
    const logger = buildLogger('svc')

    logger.debug('noise')
    logger.info('noise')
    logger.warn('kept')

    expect(log).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith('[svc] kept')
  })

  it('BRAIN_DUMP_LOG_LEVEL overrides the default', () => {
    process.env.NODE_ENV = 'development'
    process.env[ENV_LEVEL] = 'error'

    buildLogger('svc').debug('would print by default in dev')

    expect(log).not.toHaveBeenCalled()
  })

  it('silent suppresses every level', () => {
    process.env[ENV_LEVEL] = 'silent'
    const logger = buildLogger('svc')

    logger.debug('x')
    logger.info('x')
    logger.warn('x')
    logger.error('x')

    expect(log).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('falls back to the default when BRAIN_DUMP_LOG_LEVEL is unrecognized', () => {
    process.env.NODE_ENV = 'development'
    process.env[ENV_LEVEL] = 'loud'

    expect(() => buildLogger('svc').debug('still traced')).not.toThrow()
    expect(log).toHaveBeenCalledWith('[svc] still traced')
  })

  it('defaults to info in production', () => {
    process.env.NODE_ENV = 'production'
    const logger = buildLogger('svc')

    logger.debug('dropped')
    logger.info('kept')

    expect(log).toHaveBeenCalledOnce()
    expect(log).toHaveBeenCalledWith('[svc] kept')
  })

  it('reads the threshold on every call, not once at build time', () => {
    process.env[ENV_LEVEL] = 'silent'
    const logger = buildLogger('svc')

    logger.info('dropped')
    process.env[ENV_LEVEL] = 'info'
    logger.info('kept')

    expect(log).toHaveBeenCalledOnce()
    expect(log).toHaveBeenCalledWith('[svc] kept')
  })

  // ── extra arguments ──

  it('forwards extra arguments to the console method unchanged', () => {
    const err = new Error('boom')

    buildLogger('obsidian-cli').error('openNote failed:', err)

    expect(error).toHaveBeenCalledWith('[obsidian-cli] openNote failed:', err)
  })
})

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}
