<script setup>
// Search everything (feedback #1133): one box, and the matches in data extensions,
// automations, journeys, query activities, emails and CloudPages on one page, each kind
// read on its own so a slow or refused one does not hold back the rest. Read-only.
import { ref } from 'vue'
import { Search, Loader2, ArrowRight, Database, Workflow, Route, ListChecks, Mail, Globe } from 'lucide-vue-next'
import Button from '@/components/ui/button/Button.vue'
import SfmcErrorNotice from '@/components/results/SfmcErrorNotice.vue'
import { useStack, whenStack } from '@/composables/useStack.js'
import { useRouteSearch } from '@/composables/useRouteSearch.js'
import { withReconnect, searchError } from '@/utils/sfmcErrors.js'
import { routeBlocked } from '@/utils/policy.js'
import { SEARCH_SOURCES, searchEverything } from '@/utils/searchAll.js'

defineOptions({ name: 'SearchAllPage' })

const SHOWN = 8
const ICONS = { des: Database, automations: Workflow, journeys: Route, queries: ListChecks, emails: Mail, cloudpages: Globe }
const sources = SEARCH_SOURCES.filter((s) => !routeBlocked(s.path))
const { stack } = useStack()
const text = ref('')
const searched = ref(null) // the text of the results shown
const results = ref({}) // id -> { status: 'loading' | 'ok' | 'error', total, items, capped, error }
const error = ref('')
let run = 0

async function search(only = null) {
  const q = text.value.trim()
  error.value = ''
  if (!q) { error.value = 'Type a name, or part of one, to search for.'; return }
  if (!stack.value) { error.value = 'Not connected to Marketing Cloud. Log in to SFMC in this browser.'; return }
  const mine = only ? run : ++run
  const list = only ? sources.filter((s) => s.id === only) : sources
  searched.value = q
  results.value = { ...(only ? results.value : {}), ...Object.fromEntries(list.map((s) => [s.id, { status: 'loading' }])) }
  await searchEverything(stack.value, q, {
    sources: list,
    wrap: (fn) => withReconnect(stack.value, fn),
    onResult: (id, state) => {
      if (mine !== run) return // a newer search has started
      const s = sources.find((x) => x.id === id)
      results.value = { ...results.value, [id]: state.status === 'error' ? { status: 'error', error: searchError(state.error, `search ${s.label.toLowerCase()}`) } : state }
    },
  })
}
const retry = (id) => { text.value = searched.value; search(id) }
const busy = () => Object.values(results.value).some((r) => r.status === 'loading')
const found = () => Object.values(results.value).reduce((n, r) => n + (r.status === 'ok' ? r.total : 0), 0)

useRouteSearch('/search', (q) => { text.value = q; whenStack(() => search()) })
</script>

<template>
  <div class="h-full flex flex-col" data-search-all>
    <div class="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-border bg-card">
      <form class="flex items-center gap-2" @submit.prevent="search()">
        <div class="relative">
          <Search class="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <input v-model="text" type="search" placeholder="Name, or part of a name" aria-label="Search everything"
            class="h-8 w-96 max-w-[70vw] rounded-md border border-border bg-background pl-7 pr-2 text-xs" />
        </div>
        <Button size="sm" class="h-8 text-xs" type="submit" :disabled="busy()"><Loader2 v-if="busy()" class="h-3.5 w-3.5 mr-1 animate-spin" /> Search everything</Button>
      </form>
      <span class="text-xs text-muted-foreground">Searches {{ sources.map((s) => s.label.toLowerCase()).join(', ') }} by name in this business unit. Nothing is changed.</span>
    </div>
    <div class="flex-1 min-h-0 overflow-y-auto p-4">
      <p v-if="error" class="mb-3 text-sm text-red-600" role="alert">{{ error }}</p>
      <div v-if="searched === null && !error" class="max-w-md mx-auto mt-12 text-center text-sm text-muted-foreground">
        One search across every kind of asset. Each section lists its first matches, most recently changed first, with a link to all of them.
      </div>
      <template v-else-if="searched !== null">
        <p class="mb-3 text-xs text-muted-foreground" data-search-all-summary>
          <template v-if="busy()">Searching for "{{ searched }}"…</template>
          <template v-else>{{ found().toLocaleString() }} found for "{{ searched }}".</template>
        </p>
        <div class="grid gap-3 grid-cols-1 xl:grid-cols-2">
          <section v-for="s in sources" :key="s.id" class="rounded-lg border border-border bg-card" :data-search-section="s.id">
            <header class="flex items-center gap-2 px-3 py-2 border-b border-border">
              <component :is="ICONS[s.id]" class="h-4 w-4 text-muted-foreground" />
              <h2 class="text-sm font-semibold">{{ s.label }}</h2>
              <span v-if="results[s.id]?.status === 'ok'" class="text-xs text-muted-foreground tabular-nums">{{ results[s.id].total.toLocaleString() }}{{ results[s.id].capped ? '+' : '' }}</span>
              <Loader2 v-else-if="results[s.id]?.status === 'loading'" class="h-3.5 w-3.5 animate-spin text-muted-foreground" />
              <div class="flex-1" />
              <RouterLink v-if="results[s.id]?.status === 'ok' && results[s.id].total > 0" :to="{ path: s.path, query: { q: searched } }"
                class="inline-flex items-center gap-1 text-xs text-primary hover:underline" :title="`Open ${s.label} with this search`">
                {{ results[s.id].total > SHOWN ? `All ${results[s.id].total.toLocaleString()}${results[s.id].capped ? '+' : ''}` : 'Open' }} in {{ s.label }} <ArrowRight class="h-3 w-3" />
              </RouterLink>
            </header>
            <div v-if="results[s.id]?.status === 'error'" class="px-3 pt-3"><SfmcErrorNotice :error="results[s.id].error" @retry="retry(s.id)" /></div>
            <p v-else-if="results[s.id]?.status === 'ok' && !results[s.id].items.length" class="px-3 py-3 text-xs text-muted-foreground">No match.</p>
            <ul v-else-if="results[s.id]?.status === 'ok'" class="py-1">
              <li v-for="it in results[s.id].items.slice(0, SHOWN)" :key="it.key">
                <RouterLink :to="it.to" class="flex items-baseline gap-2 px-3 py-1.5 text-xs hover:bg-accent">
                  <span class="font-medium truncate">{{ it.name }}</span>
                  <span class="text-muted-foreground truncate">{{ it.hint }}</span>
                </RouterLink>
              </li>
            </ul>
            <p v-else class="px-3 py-3 text-xs text-muted-foreground">Reading…</p>
          </section>
        </div>
      </template>
    </div>
  </div>
</template>
