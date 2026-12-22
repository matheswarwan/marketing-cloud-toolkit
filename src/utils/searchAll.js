// Search everything (feedback #1133): one text searched in every kind of asset at once,
// with the same calls the section pages make (first page of each, newest change first).
// Each source: { id, label, path (its section page, which takes ?q=), run(stack, text) }
// and run returns { total, items: [{ key, name, hint, to }] }.
import { searchLocalDEs } from './deApi.js'
import { searchAutomations, searchActivities } from './automationApi.js'
import { searchJourneys } from './journeys.js'
import { searchEmails } from './contentEmails.js'
import { searchCloudPages } from './cloudPagesApi.js'
import { automationStatusName } from './watches.js'
import { statusWords } from './format.js'

const API = { searchLocalDEs, searchAutomations, searchActivities, searchJourneys, searchEmails, searchCloudPages }
const joined = (...parts) => parts.filter(Boolean).join(' · ')

export const SEARCH_SOURCES = [
  {
    id: 'des', label: 'Data extensions', path: '/data-extensions',
    run: async (stack, text, api) => {
      const r = await api.searchLocalDEs(stack, text, 1)
      return { total: r.total, items: r.items.map((d) => ({ key: d.id, name: d.name, hint: d.customerKey || d.key || '', to: { path: '/data-extensions', query: { q: d.name } } })) }
    },
  },
  {
    id: 'automations', label: 'Automations', path: '/automations',
    run: async (stack, text, api) => {
      const r = await api.searchAutomations(stack, text, 0)
      const items = r.entries || []
      return { total: r.total ?? items.length, items: items.map((a) => ({ key: a.id, name: a.name || 'Untitled automation', hint: automationStatusName(a.status), to: { path: `/automations/${encodeURIComponent(a.id)}` } })) }
    },
  },
  {
    id: 'journeys', label: 'Journeys', path: '/journeys',
    run: async (stack, text, api) => {
      const r = await api.searchJourneys(stack, { query: text })
      return { total: r.total, items: r.items.map((j) => ({
        key: j.id, name: j.name || 'Untitled journey', hint: joined(statusWords(j.status), j.version ? `version ${j.version}` : ''),
        to: { path: `/journeys/${encodeURIComponent(j.id)}`, query: j.version ? { version: String(j.version) } : {} },
      })) }
    },
  },
  {
    id: 'queries', label: 'Query activities', path: '/activities',
    run: async (stack, text, api) => {
      const r = await api.searchActivities(stack, 'queries', text, 1)
      return { total: r.total, items: r.items.map((q) => ({ key: q.queryDefinitionId || q.key || q.name, name: q.name, hint: q.targetName ? `into ${q.targetName}` : '', to: { path: '/activities', query: { q: q.name } } })) }
    },
  },
  {
    id: 'emails', label: 'Emails', path: '/emails',
    run: async (stack, text, api) => {
      const r = await api.searchEmails(stack, { text })
      return { total: r.total, capped: !!r.capped, items: r.items.map((e) => ({ key: e.id, name: e.name, hint: joined(e.subject, e.folderName), to: { path: '/emails', query: { q: e.name } } })) }
    },
  },
  {
    id: 'cloudpages', label: 'CloudPages', path: '/cloudpages',
    run: async (stack, text, api) => {
      const r = await api.searchCloudPages(stack, text, 1)
      return { total: r.total, items: r.items.map((p) => ({ key: p.id, name: p.name, hint: joined(p.status, p.categoryName), to: { path: '/cloudpages', query: { q: p.name } } })) }
    },
  },
]

/**
 * Runs every source at once. `onResult(id, state)` gets each source's
 * { status: 'ok', total, items, capped } or { status: 'error', error } as it settles, so one
 * slow or refused section does not hold the others back. `wrap(fn)` runs one source's
 * call (the page passes withReconnect). Resolves when all have settled.
 */
export function searchEverything(stack, text, { onResult, sources = SEARCH_SOURCES, api: overrides, wrap = (fn) => fn() } = {}) {
  const api = { ...API, ...overrides }
  const q = String(text || '').trim()
  return Promise.all(sources.map(async (s) => {
    try {
      const r = await wrap(() => s.run(stack, q, api))
      onResult(s.id, { status: 'ok', total: r.total ?? r.items.length, items: r.items, capped: !!r.capped })
    } catch (error) {
      onResult(s.id, { status: 'error', error })
    }
  }))
}
