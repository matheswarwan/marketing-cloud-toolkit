import { describe, it, expect } from 'vitest'
import { SEARCH_SOURCES, searchEverything } from '../searchAll.js'

const api = {
  searchLocalDEs: async (stack, q, page) => ({ total: 12, items: [{ id: 'd1', name: 'Orders_2026', customerKey: 'ORD' }] }),
  searchAutomations: async () => ({ total: 1, entries: [{ id: 'a/1', name: 'Orders import', status: 6 }] }),
  searchJourneys: async (stack, { query }) => ({ total: 1, items: [{ id: 'j1', name: `${query} journey`, status: 'ScheduledToPublish', version: 3 }] }),
  searchActivities: async (stack, endpoint) => { if (endpoint !== 'queries') throw new Error('wrong endpoint'); return { total: 1, items: [{ queryDefinitionId: 'q1', name: 'Orders daily', targetName: 'Orders_2026' }] } },
  searchEmails: async () => { throw new Error('SFMC API error 403: no Content Builder') },
  searchCloudPages: async () => ({ total: 0, items: [] }),
}

describe('Search everything (feedback #1133)', () => {
  it('searches every kind of asset at once and links each match', async () => {
    const got = {}
    await searchEverything('s10', '  orders ', { api, onResult: (id, state) => { got[id] = state } })
    expect(Object.keys(got).sort()).toEqual(SEARCH_SOURCES.map((s) => s.id).sort())
    expect(got.des).toMatchObject({ status: 'ok', total: 12 })
    expect(got.des.items[0]).toEqual({ key: 'd1', name: 'Orders_2026', hint: 'ORD', to: { path: '/data-extensions', query: { q: 'Orders_2026' } } })
    expect(got.automations.items[0].to).toEqual({ path: '/automations/a%2F1' })
    expect(got.journeys.items[0]).toMatchObject({ name: 'orders journey', hint: 'Scheduled to publish · version 3', to: { path: '/journeys/j1', query: { version: '3' } } })
    expect(got.queries.items[0]).toMatchObject({ hint: 'into Orders_2026', to: { path: '/activities', query: { q: 'Orders daily' } } })
    expect(got.cloudpages).toMatchObject({ status: 'ok', total: 0, items: [] })
  })

  it('one refused section does not stop the others', async () => {
    const got = {}
    await searchEverything('s10', 'orders', { api, onResult: (id, state) => { got[id] = state } })
    expect(got.emails.status).toBe('error')
    expect(got.emails.error.message).toMatch(/403/)
    expect(Object.values(got).filter((r) => r.status === 'ok')).toHaveLength(5)
  })

  it('every source names a section page that takes ?q=', () => {
    expect(SEARCH_SOURCES.map((s) => s.path)).toEqual(['/data-extensions', '/automations', '/journeys', '/activities', '/emails', '/cloudpages'])
  })
})
