import { describe, it, expect, vi } from 'vitest'

describe('journeysDoc (feedback #1132)', () => {
  it('summarises several journeys and nests each one, noting one that fails', async () => {
    vi.resetModules()
    const asked = []
    vi.stubGlobal('chrome', { runtime: { lastError: null, sendMessage(msg, cb) {
      const u = msg.url
      asked.push(u)
      if (u.includes('/interactions/J2')) return cb({ error: 'SFMC API error 500: boom' })
      if (u.includes('/interactions/J1')) return cb({ data: {
        id: 'J1', name: 'Welcome', status: 'Published', version: 2,
        activities: [{ key: 'WAIT-1', name: 'Wait 2 days', type: 'WAIT', configurationArguments: { waitDuration: 2, waitUnit: 'DAYS' }, outcomes: [] }],
        triggers: [{ key: 'TRIGGER', name: 'Entry', type: 'EmailAudience' }],
      } })
      cb({ data: {} })
    } } })
    const { journeysDoc } = await import('../journeysDoc.js')
    const progress = []
    const doc = await journeysDoc('s10', [{ id: 'J1', name: 'Welcome', status: 'Published', version: 2 }, { id: 'J2', name: 'Broken', status: 'Draft', version: 1 }], { onProgress: (d) => progress.push(d) })
    expect(doc.title).toBe('2 journeys')
    expect(doc.blocks[0].columns[0]).toBe('Name')
    expect(doc.blocks[0].rows.map((r) => r.slice(0, 3))).toEqual([['Welcome', 'Published', '2'], ['Broken', 'Draft', '1']])
    const heads = doc.blocks.filter((b) => b.type === 'h')
    expect(heads[0]).toMatchObject({ level: 2, text: 'Welcome' })
    expect(heads.find((h) => h.text === 'Overview').level).toBe(3)
    expect(heads.some((h) => h.level === 4 && /Wait 2 days/.test(h.text))).toBe(true)
    expect(doc.blocks.some((b) => b.type === 'p' && /Could not load this journey: .*500/.test(b.text))).toBe(true)
    expect(asked.some((u) => u.includes('/interactions/J1') && u.includes('versionNumber=2'))).toBe(true)
    expect(progress).toEqual([1, 2])
    const one = await journeysDoc('s10', [{ id: 'J1', name: 'Welcome', version: 2 }])
    expect(one.title).toBe('Welcome')
    vi.unstubAllGlobals()
  })
})
