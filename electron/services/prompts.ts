import { readFileSync, existsSync, mkdirSync, cpSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
import { app } from 'electron'
import { buildLogger } from './logger'

const log = buildLogger('prompts')
const USER_PROMPTS_DIR = join(homedir(), '.brain-dump', 'prompts')
const USER_MEMORY_DIR = join(homedir(), '.brain-dump', 'memory')
// In dev, app.getAppPath() is the project root. In prod, it's the asar.
const REPO_PROMPTS_DIR = join(app?.getAppPath?.() || join(__dirname, '../..'), 'prompts')

export class PromptService {
  constructor() {
    this.ensureUserPrompts()
    this.ensureMemoryDir()
    this.logResolvedPaths()
  }

  private ensureUserPrompts(): void {
    if (!existsSync(USER_PROMPTS_DIR)) {
      try {
        mkdirSync(USER_PROMPTS_DIR, { recursive: true })
        cpSync(REPO_PROMPTS_DIR, USER_PROMPTS_DIR, { recursive: true })
        log.info('Copied default prompts to', USER_PROMPTS_DIR)
      } catch (err) {
        log.error('Failed to copy defaults:', err)
      }
      return
    }

    // Sync skill files: copy any new/updated skills from repo that are
    // newer than the user's copy (user-edited files are preserved if
    // their mtime is newer than the repo version)
    this.syncSkills()
  }

  private ensureMemoryDir(): void {
    if (!existsSync(USER_MEMORY_DIR)) {
      mkdirSync(USER_MEMORY_DIR, { recursive: true })
      log.info('Created memory directory:', USER_MEMORY_DIR)
    }
  }

  private syncSkills(): void {
    const repoSkillsDir = join(REPO_PROMPTS_DIR, 'skills')
    const userSkillsDir = join(USER_PROMPTS_DIR, 'skills')

    if (!existsSync(repoSkillsDir)) return
    if (!existsSync(userSkillsDir)) {
      mkdirSync(userSkillsDir, { recursive: true })
    }

    try {
      const { readdirSync, statSync } = require('fs')
      const files = readdirSync(repoSkillsDir) as string[]

      for (const file of files) {
        if (!file.endsWith('.md')) continue
        const repoPath = join(repoSkillsDir, file)
        const userPath = join(userSkillsDir, file)

        if (!existsSync(userPath)) {
          cpSync(repoPath, userPath)
          log.debug(`Added new skill: ${file}`)
          continue
        }

        const repoMtime = statSync(repoPath).mtimeMs
        const userMtime = statSync(userPath).mtimeMs
        if (repoMtime > userMtime) {
          cpSync(repoPath, userPath)
          log.debug(`Updated skill: ${file}`)
        }
      }
    } catch (err) {
      log.error('Failed to sync skills:', err)
    }
  }

  private logResolvedPaths(): void {
    const paths = [
      ['CORE.md', join(USER_PROMPTS_DIR, 'CORE.md')],
      ['SOUL.md', join(USER_PROMPTS_DIR, 'SOUL.md')],
      ['CONTEXT.md', join(USER_PROMPTS_DIR, 'CONTEXT.md')],
      ['PREFERENCES.md', join(USER_MEMORY_DIR, 'PREFERENCES.md')],
    ]
    log.debug('Resolved paths:')
    for (const [label, path] of paths) {
      const status = existsSync(path) ? 'found' : 'missing'
      log.debug(`  ${label}: ${path} [${status}]`)
    }
    log.debug(`  repo fallback: ${REPO_PROMPTS_DIR}`)
  }

  loadPrompt(name: string): string {
    const userPath = join(USER_PROMPTS_DIR, name)
    if (existsSync(userPath)) return readFileSync(userPath, 'utf-8')

    const repoPath = join(REPO_PROMPTS_DIR, name)
    if (existsSync(repoPath)) return readFileSync(repoPath, 'utf-8')

    return ''
  }

  private loadOptionalFile(absolutePath: string, label: string): string {
    try {
      if (!existsSync(absolutePath)) {
        log.debug(`${label} not found at ${absolutePath} — skipping`)
        return ''
      }
      const content = readFileSync(absolutePath, 'utf-8').trim()
      if (!content) {
        log.debug(`${label} is empty — skipping`)
        return ''
      }
      log.debug(`${label} loaded (${content.length} chars)`)
      return content
    } catch (err) {
      log.error(`Failed to read ${label}:`, err)
      return ''
    }
  }

  assembleSystemPrompt(skillName?: string): string {
    const parts: string[] = []

    parts.push(`## Current Date\n\nToday is ${new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.`)

    const core = this.loadPrompt('CORE.md')
    if (core) parts.push(core)

    const soul = this.loadPrompt('SOUL.md')
    if (soul) parts.push(soul)

    const context = this.loadPrompt('CONTEXT.md')
    if (context) parts.push(context)

    const preferences = this.loadOptionalFile(
      join(USER_MEMORY_DIR, 'PREFERENCES.md'),
      'PREFERENCES.md',
    )
    if (preferences) parts.push(`## User Preferences\n\n${preferences}`)

    if (skillName) {
      const skill = this.loadPrompt(`skills/${skillName}.md`)
      if (skill) parts.push(skill)
    }

    log.debug(`Assembled system prompt: ${parts.length} sections (core=${!!core}, soul=${!!soul}, context=${!!context}, preferences=${!!preferences}, skill=${skillName ?? 'none'})`)

    return parts.join('\n\n---\n\n')
  }

  detectSkill(query: string): string | null {
    // Strip > or / prefix that the renderer adds before matching
    const q = query.replace(/^[>/]\s*/, '').trim().toLowerCase()

    if (q.startsWith('briefing') || q === 'morning') return 'daily-briefing'
    if (q.startsWith('project')) return 'project-template'
    if (q.startsWith('capture')) return 'capture'
    if (q.startsWith('prep')) return 'meeting-prep'
    if (q.includes('summarize') && q.includes('[[')) return 'summarize'
    if (q.startsWith('connect') || q.startsWith('discover')) return 'connection-discovery'
    if (q.includes('youtube.com/') || q.includes('youtu.be/')) return 'youtube-transcript'

    return null
  }
}
