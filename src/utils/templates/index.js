// Automation Templates: each template describes the data extensions, Query
// activities and automation it needs (plan), and what the user does before and
// after. createFromPlan makes them in SFMC; nothing is scheduled or run.
import { orphanContacts } from './orphanContacts.js'
import { dataViewArchive } from './dataViewArchive.js'
import { unengagedSubscribers, heldBounced, automationRunLog, crmUnsubscribes } from './engagement.js'
import { emailValidationTemplate } from './emailValidation.js'
import { notSent } from './notSent.js'
import {
  buildDEFields, createTemplateDE, createQueryActivity, createAutomation, getDERootFolderId, getQueryRootFolderId,
  getAnyQueryActivityId, validateQueryText, deleteDE, deleteQueryActivity, deleteAutomation,
  createScriptActivity, deleteScriptActivity, getScriptRootFolderId,
  createDataExtract, createFileTransfer, createImportActivity, deleteDataExtract, deleteFileTransfer, deleteImportActivity, getDataExtractTypeId,
} from '../sfmcApi.js'

export const TEMPLATES = [orphanContacts, dataViewArchive, unengagedSubscribers, heldBounced, automationRunLog, crmUnsubscribes, emailValidationTemplate, notSent]

const mentions = (sql, name) => sql.toLowerCase().includes(`[${name.toLowerCase()}]`)

/**
 * Asks SFMC to validate each query that reads only existing tables (not the plan's
 * own data extensions), so a missing list or synchronized DE is found before
 * anything is created (feedback #44). Returns [{ name, error }] for the invalid
 * ones; skipped (empty, with `skipped`) when the business unit has no Query
 * activity to validate through.
 */
export async function checkPlan(stack, plan) {
  let qaId
  try { qaId = await getAnyQueryActivityId(stack) } catch { return Object.assign([], { skipped: true }) }
  const problems = []
  for (const q of plan.queries) {
    if (plan.des.some((d) => mentions(q.sql, d.name))) continue
    try {
      const r = await validateQueryText(stack, qaId, q.sql)
      if (r && r.queryValid === false) {
        problems.push({ name: q.name, error: (r.errors || []).map((e) => e.message).join(' ').replace(/<br\s*\/?>/gi, ' ') || 'SFMC says the query is not valid.' })
      }
    } catch (e) {
      problems.push({ name: q.name, error: e.message })
    }
  }
  return problems
}

/** Deletes what a stopped run created: automation first, then queries, then data extensions. */
export async function deleteCreated(stack, created) {
  const order = { automation: 0, query: 1, script: 1, extract: 1, transfer: 1, import: 1, de: 2 }
  const del = { automation: deleteAutomation, query: deleteQueryActivity, script: deleteScriptActivity, extract: deleteDataExtract, transfer: deleteFileTransfer, import: deleteImportActivity, de: deleteDE }
  const failed = []
  for (const c of [...created].sort((a, b) => order[a.kind] - order[b.kind])) {
    if (!c.id) { failed.push({ ...c, error: 'No ID was returned when it was created; delete it in SFMC.' }); continue }
    try { await del[c.kind](stack, c.id) } catch (e) { failed.push({ ...c, error: e.message }) }
  }
  return failed
}

/**
 * Creates a plan's data extensions, then its Query activities, then the
 * automation, stopping at the first failure. progress(entry) is called for each
 * object ({ kind, name, status: 'creating' | 'done' | 'failed', id?, error?, note? }).
 * Returns { created: [...], failed: entry | null }, so a partial run can be cleaned up.
 */
export async function createFromPlan(stack, plan, progress = () => {}, where = {}) {
  const created = []
  const step = async (kind, name, fn) => {
    progress({ kind, name, status: 'creating' })
    try {
      const r = await fn()
      const entry = { kind, name, status: 'done', ...r }
      created.push(entry)
      progress(entry)
      return entry
    } catch (e) {
      const entry = { kind, name, status: 'failed', error: e.message }
      progress(entry)
      throw Object.assign(e, { entry })
    }
  }
  try {
    progress({ kind: 'check', name: 'Checking the queries with SFMC', status: 'creating' })
    const problems = await checkPlan(stack, plan)
    if (problems.length) {
      const entry = { kind: 'check', name: 'Checking the queries with SFMC', status: 'failed', error: problems.map((p) => `${p.name}: ${p.error}`).join('\n') }
      progress(entry)
      return { created, failed: entry }
    }
    progress({ kind: 'check', name: 'Checking the queries with SFMC', status: 'done', note: problems.skipped ? 'Skipped: this business unit has no Query activity to check through.' : '' })
    // Script activities need a Scripts folder; without one the BU most likely has them turned off.
    let scriptFolder = null
    if (plan.scripts?.length) {
      scriptFolder = where.scriptFolderId ?? await getScriptRootFolderId(stack).catch(() => null)
      if (scriptFolder == null) {
        const entry = { kind: 'check', name: 'Script activities', status: 'failed', error: 'This business unit has no Scripts folder in Automation Studio, so Script activities are most likely turned off (SFMC calls it the SERVER_SIDE_JS_ACTIVITY business rule). Ask Salesforce support to turn them on, then try again.' }
        progress(entry)
        return { created, failed: entry }
      }
    }
    // Folders the user picked (feedback #152), else the root folders.
    const deFolder = where.deFolderId != null ? Number.parseInt(where.deFolderId, 10) : await getDERootFolderId(stack)
    const queryFolder = where.queryFolderId ?? await getQueryRootFolderId(stack).catch(() => null)
    const deByRef = {}
    for (const de of plan.des) {
      deByRef[de.ref] = await step('de', de.name, async () => {
        const r = await createTemplateDE(stack, { name: de.name, key: de.key, fields: buildDEFields(de.fields), categoryID: deFolder, sendableField: de.sendableField, dataRetentionProperties: de.retention || undefined })
        return {
          id: r?.id ?? null, key: r?.customerKey ?? de.key,
          note: r?.sendableFailed ? `Created as not sendable. Make it sendable in Contact Builder (send relationship ${de.sendableField} to Subscriber Key) before using it to delete contacts.` : '',
        }
      })
    }
    const queryByRef = {}
    for (const q of plan.queries) {
      const target = deByRef[q.target]
      queryByRef[q.ref] = await step('query', q.name, async () => {
        const r = await createQueryActivity(stack, {
          name: q.name, description: 'Created by Marketing Cloud Toolkit (Automation Templates).', queryText: q.sql,
          targetName: target.name, targetKey: target.key, targetId: target.id, updateType: q.updateType, categoryId: queryFolder,
        })
        return { id: r?.queryDefinitionId ?? r?.id ?? null }
      })
    }
    const scriptByRef = {}
    for (const sc of plan.scripts || []) {
      scriptByRef[sc.ref] = await step('script', sc.name, async () => {
        const r = await createScriptActivity(stack, { name: sc.name, key: sc.key, description: 'Created by Marketing Cloud Toolkit (Automation Templates).', script: sc.script, categoryId: scriptFolder })
        return { id: r?.ssjsActivityId ?? r?.id ?? null }
      })
    }
    // Data extract, file transfer and import activities (Not Sent report template).
    const desc = 'Created by Marketing Cloud Toolkit (Automation Templates).'
    const extractByRef = {}
    for (const x of plan.extracts || []) {
      extractByRef[x.ref] = await step('extract', x.name, async () => {
        const r = await createDataExtract(stack, {
          name: x.name, key: x.key, description: desc, dataExtractTypeId: await getDataExtractTypeId(stack, x.typeName),
          fileSpec: x.fileSpec, intervalType: x.intervalType, dataFields: x.dataFields,
        })
        return { id: r?.dataExtractDefinitionId ?? r?.id ?? null }
      })
    }
    const transferByRef = {}
    for (const t of plan.transfers || []) {
      transferByRef[t.ref] = await step('transfer', t.name, async () => {
        const r = await createFileTransfer(stack, {
          name: t.name, customerKey: t.key, description: desc, fileSpec: t.fileSpec, isUpload: t.isUpload, isCompressed: t.isCompressed,
          fileTransferLocationId: t.locationId, isFileSpecLocalized: false, maxFileAge: 0, maxFileAgeScheduleOffset: 0, maxImportFrequency: 0,
        })
        return { id: r?.id ?? r?.fileTransferActivityId ?? null }
      })
    }
    const importByRef = {}
    for (const im of plan.imports || []) {
      const target = deByRef[im.target]
      importByRef[im.ref] = await step('import', im.name, async () => {
        const r = await createImportActivity(stack, {
          name: im.name, customerKey: im.key, description: desc,
          destinationObjectId: target.id, destinationObjectTypeId: 310, destinationId: 0,
          fileSpec: im.fileName, fileNamingPattern: im.fileName, fileTransferLocationId: im.locationId, fileType: 'CSV',
          hasColumnHeader: true, fieldMappingType: 'InferFromColumnHeadings', fieldMappings: [], updateType: 0, subscriberImportTypeId: 255,
          allowErrors: true, isOrderedImport: true, isSequential: true, standardQuotedStrings: true, encodingName: 'utf-8', dateFormatLocale: 'en-US',
          deleteFile: false, sendEmailNotification: false, maxFileAgeHours: 0, maxImportFrequencyHours: 0, maxFileAgeScheduleOffsetHours: 0, filter: '',
        })
        return { id: r?.importDefinitionId ?? r?.id ?? null }
      })
    }
    const a = plan.automation
    await step('automation', a.name, async () => {
      const r = await createAutomation(stack, {
        name: a.name, description: a.description, categoryId: where.automationFolderId, notifyEmail: where.notifyEmail,
        steps: a.steps.map((s) => ({
          name: s.name,
          activities: [
            ...(s.queries || []).map((ref) => ({ name: queryByRef[ref].name, id: queryByRef[ref].id, objectTypeId: 300 })),
            ...(s.scripts || []).map((ref) => ({ name: scriptByRef[ref].name, id: scriptByRef[ref].id, objectTypeId: 423 })),
            ...(s.extracts || []).map((ref) => ({ name: extractByRef[ref].name, id: extractByRef[ref].id, objectTypeId: 73 })),
            ...(s.transfers || []).map((ref) => ({ name: transferByRef[ref].name, id: transferByRef[ref].id, objectTypeId: 53 })),
            ...(s.imports || []).map((ref) => ({ name: importByRef[ref].name, id: importByRef[ref].id, objectTypeId: 43 })),
          ],
        })),
      })
      return { id: r?.id ?? null, note: r?.notificationsFailed ? 'SFMC did not take the email notifications; set them in Automation Studio (the automation > Notifications).' : '' }
    })
    return { created, failed: null }
  } catch (e) {
    return { created, failed: e.entry || { kind: 'setup', name: 'Folders', status: 'failed', error: e.message } }
  }
}
