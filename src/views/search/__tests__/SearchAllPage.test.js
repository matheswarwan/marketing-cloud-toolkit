import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

const replace = vi.fn()
const route = { path: '/search', query: { q: 'orders' } }
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ replace, push: vi.fn() }) }))
vi.mock('@/composables/useStack.js', () => ({ useStack: () => ({ stack: ref('s10') }), whenStack: (fn) => fn() }))
vi.mock('@/utils/sfmcErrors.js', () => ({
  withReconnect: (stack, fn) => fn(),
  searchError: (e, what) => ({ message: `Could not ${what}: ${e.message}` }),
}))
let emailsFail = true
vi.mock('@/utils/searchAll.js', () => {
  const SEARCH_SOURCES = [
    { id: 'des', label: 'Data extensions', path: '/data-extensions' },
    { id: 'emails', label: 'Emails', path: '/emails' },
  ]
  return {
    SEARCH_SOURCES,
    searchEverything: async (stack, text, { onResult, sources, wrap }) => {
      for (const s of sources) {
        if (s.id === 'des') onResult('des', { status: 'ok', total: 12, items: Array.from({ length: 10 }, (_, i) => ({ key: `d${i}`, name: `${text}_${i}`, hint: 'KEY', to: { path: '/data-extensions', query: { q: `${text}_${i}` } } })) })
        else if (emailsFail) onResult('emails', { status: 'error', error: new Error('403') })
        else onResult('emails', { status: 'ok', total: 0, items: [] })
      }
    },
  }
})

const mountPage = async () => {
  const { default: Page } = await import('../SearchAllPage.vue')
  return mount(Page, { global: { stubs: { RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' }, ReportErrorButton: true } } })
}

describe('Search everything page (feedback #1133)', () => {
  beforeEach(() => { emailsFail = true })

  it('runs the search from ?q= and shows each section with its matches', async () => {
    const w = await mountPage()
    await flushPromises()
    expect(replace).toHaveBeenCalledWith({ path: '/search' })
    const des = w.find('[data-search-section="des"]')
    expect(des.findAll('li')).toHaveLength(8)
    expect(des.text()).toContain('orders_0')
    expect(des.text()).toContain('All 12 in Data extensions')
    expect(JSON.parse(des.find('header a').attributes('data-to'))).toEqual({ path: '/data-extensions', query: { q: 'orders' } })
    expect(w.find('[data-search-all-summary]').text()).toContain('12 found for "orders"')
  })

  it('shows a refused section as an error and retries only that one', async () => {
    const w = await mountPage()
    await flushPromises()
    const emails = w.find('[data-search-section="emails"]')
    expect(emails.text()).toContain('Could not search emails: 403')
    emailsFail = false
    await emails.findAll('button').find((b) => b.text().includes('Retry')).trigger('click')
    await flushPromises()
    expect(w.find('[data-search-section="emails"]').text()).toContain('No match.')
    expect(w.find('[data-search-section="des"]').findAll('li')).toHaveLength(8)
  })

  it('asks for a text before searching', async () => {
    route.query = {}
    const w = await mountPage()
    await w.find('form').trigger('submit')
    expect(w.text()).toContain('Type a name')
    route.query = { q: 'orders' }
  })
})
