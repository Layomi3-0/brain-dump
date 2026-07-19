import { execFile } from 'child_process'

import { buildLogger } from './logger'

const log = buildLogger('obsidian-cli')

export interface CLISearchResult {
  path: string
  title: string
}

export interface CLITag {
  name: string
}

export function filterCLIOutput(raw: string): string {
  return raw
    .split('\n')
    .filter(line =>
      !line.includes('Loading updated app package') &&
      !line.includes('installer is out of date') &&
      !line.includes('better CLI support'),
    )
    .join('\n')
    .trim()
}

export function parsePathLines(output: string): CLISearchResult[] {
  return output
    .split('\n')
    .filter(Boolean)
    .map(line => {
      const path = line.trim()
      const title = path.replace(/\.md$/, '').split('/').pop() || path
      return { path, title }
    })
}

export function prepareContent(content: string): string {
  if (content.length > 100_000) {
    log.warn(`Very large content: ${content.length} chars — may be truncated by CLI`)
  }
  return `content=${content}`
}

const CLI_TIMEOUT = 15_000

export function execCLI(
  binaryPath: string,
  args: string[],
  onSpawnError: () => void,
): Promise<string> {
  const argSummary = args.map(a => a.length > 80 ? `${a.slice(0, 80)}…(${a.length} chars)` : a)
  log.debug(`exec: ${argSummary.join(' ')}`)

  return new Promise((resolve, reject) => {
    execFile(binaryPath, args, { timeout: CLI_TIMEOUT, maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (stderr?.trim()) {
        log.warn(`stderr (${args[0]}):`, stderr.trim())
      }
      if (error) {
        const isSpawnError = 'code' in error && (error.code === 'ENOENT' || error.code === 'EACCES')
        if (isSpawnError) onSpawnError()
        log.error(`exec error (${args[0]}):`, error.message)
        reject(error)
        return
      }
      const result = filterCLIOutput(stdout)
      log.debug(`stdout (${args[0]}): ${result.length > 200 ? result.slice(0, 200) + '…' : result}`)
      resolve(result)
    })
  })
}
