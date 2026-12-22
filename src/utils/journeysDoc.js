// One document for several journeys (feedback #1132), as Automations has had since
// feedback #40: a summary table, then each journey's full export (overview, diagram,
// steps) with its headings one level down. Loads 2 journeys at a time; one that cannot
// be read gets a note instead. onProgress(done, total).
import { fetchJourney, journeyGraph, layoutJourney, journeyDoc, sendNames, hasEmailStep } from './journeys.js'
import { journeySvg } from './journeySvg.js'
import { runInBatches } from './batchRunner.js'
import { formatDateTime, statusWords } from './format.js'

export async function journeysDoc(stack, list, { onProgress, shouldStop } = {}) {
  const docs = new Array(list.length)
  // Send classification and profile names for email steps: read once, only when a journey
  // has an email step; when SFMC refuses, the IDs show.
  let names
  const namesFor = (journey) => {
    if (!hasEmailStep(journey)) return null
    names ??= sendNames(stack).catch(() => null)
    return names
  }
  await runInBatches(list, 2, async (j, i) => {
    try {
      const journey = await fetchJourney(stack, j.id, j.version)
      const graph = journeyGraph(journey)
      const layout = layoutJourney(graph)
      let diagram = null
      try { diagram = journeySvg(graph, layout) } catch { /* the steps still list the journey */ }
      docs[i] = journeyDoc(journey, graph, layout, diagram, await namesFor(journey))
    } catch (e) {
      docs[i] = { title: j.name || 'Journey', blocks: [{ type: 'p', text: `Could not load this journey: ${e.message}` }] }
    }
  }, { onProgress, shouldStop })
  const blocks = [{
    type: 'table', columns: ['Name', 'Status', 'Version', 'Modified', 'Last published'],
    rows: list.map((j) => [j.name || '', statusWords(j.status), String(j.version ?? ''), formatDateTime(j.modifiedDate), formatDateTime(j.lastPublishedDate)]),
  }]
  docs.forEach((d) => {
    if (!d) return
    blocks.push({ type: 'h', level: 2, text: d.title })
    for (const b of d.blocks) blocks.push(b.type === 'h' ? { ...b, level: Math.min((b.level || 2) + 1, 6) } : b)
  })
  return { title: list.length === 1 ? list[0].name || 'Journey' : `${list.length} journeys`, blocks }
}
