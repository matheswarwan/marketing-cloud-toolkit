// Not Sent report (user's Package Manager export "Not Sent Automation", 2026-12-03):
// a daily Tracking Extract of Not Sent events, moved to a file location, unzipped there
// and imported into a data extension that keeps three months of rows. SFMC has no Not
// Sent data view, so the extract is the only way to see why emails were not sent.
// Nothing is scheduled or run; the package ran daily at 23:15.

const key = (name) => `${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`

/** The data extension the import fills, as in the package. */
export const NOT_SENT_FIELDS = [
  { name: 'ClientID', type: 'number', isNullable: false },
  { name: 'SendID', type: 'number', isPrimaryKey: true, isNullable: false },
  { name: 'SubscriberKey', type: 'text', length: 254, isPrimaryKey: true, isNullable: false },
  { name: 'EmailAddress', type: 'email' },
  { name: 'SubscriberID', type: 'number' },
  { name: 'ListID', type: 'number', isPrimaryKey: true, isNullable: false },
  { name: 'EventDate', type: 'date', isPrimaryKey: true, isNullable: false },
  { name: 'EventType', type: 'text', length: 250, isPrimaryKey: true, isNullable: false },
  { name: 'BatchID', type: 'number', isPrimaryKey: true, isNullable: false },
  { name: 'TriggeredSendExternalKey', type: 'text', length: 100 },
  { name: 'Reason', type: 'text' },
]

// Tracking Extract settings from the package: Not Sent only, CSV.
const ON = new Set(['ExtractNotSent'])
const TEXT = { CharacterEncoding: 'Default', ColumnDelimiter: 'Default', Format: 'csv', Timezone: '1' }
const BOOLS = ['ExtractAttributes', 'ExtractBounces', 'ExtractClickImpressions', 'ExtractClicks', 'ExtractConversions', 'extractListMembershipChanges', 'extractLists', 'ExtractMultipleDataExtensionListData', 'ExtractNotSent', 'ExtractOpens', 'ExtractSendImpressions', 'ExtractSendJobImpressions', 'ExtractSendJobs', 'ExtractSent', 'ExtractSpamComplaints', 'extractStatusChanges', 'ExtractSubscribers', 'ExtractSurveyResponses', 'ExtractUnsubs', 'IncludeAllListMembers', 'IncludeAllSubscribers', 'IncludeCampaignID', 'IncludeGEO', 'IncludeInferredOpens', 'IncludeMilliseconds', 'IncludeTestSends', 'IncludeUniqueClicks', 'IncludeUniqueForURLClicks', 'IncludeUniqueOpens', 'IncludeUnsubReason', 'IncludeUserAgentInformation', 'QuoteText', 'UnicodeOutput', 'UseLocalTZinQuery']
const STRINGS = ['AccountIDs', 'Attributes', 'EmailSendDefinitionExternalKey', 'SendIDs', 'TextQualifier']
export const NOT_SENT_EXTRACT_FIELDS = [
  ...STRINGS.map((name) => ({ name, type: 'string', value: '' })),
  ...Object.entries(TEXT).map(([name, value]) => ({ name, type: name === 'Timezone' ? 'string' : 'dropdown', value })),
  ...BOOLS.map((name) => ({ name, type: 'bool', value: ON.has(name) ? 'True' : 'False' })),
].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))

export const notSent = {
  id: 'not-sent',
  title: 'Not Sent report',
  summary: 'Why emails were not sent (held, unsubscribed, suppressed, duplicate and more), per subscriber and send. A Tracking Extract of Not Sent events is moved to a file location, unzipped and imported into a data extension, because SFMC has no Not Sent data view.',
  defaults: { prefix: 'Not Sent', deName: 'Not_Sent', automationName: 'Not Sent Extract', keepMonths: 3, locationId: '' },
  options: [
    { key: 'locationId', label: 'File location: the extract\'s zip is moved here, unzipped and imported from here', type: 'location', help: 'Usually ExactTarget Enhanced FTP.' },
    { key: 'prefix', label: 'Activity names start with', type: 'text' },
    { key: 'deName', label: 'Data extension name', type: 'text' },
    { key: 'keepMonths', label: 'Keep rows for (months, 0 keeps them all)', type: 'number', min: 0, max: 120 },
    { key: 'automationName', label: 'Automation name', type: 'text' },
  ],
  before: [
    'The business unit needs Tracking Extract (Data Extract activities). If SFMC refuses the extract, ask Salesforce support to turn it on.',
    'The file location must accept uploads from the Safehouse, as Enhanced FTP does.',
  ],
  after: (o) => [
    `Run "${o.automationName}" once in Automation Studio, then check "${o.deName}" for rows.`,
    'Schedule it daily (the original ran at 23:15). Each run extracts the previous day and adds its rows; the import adds and updates by the primary key.',
    'Reason says why each email was not sent; group by it to find the biggest causes.',
  ],
  plan(o) {
    if (!o.locationId) throw new Error('Pick the file location.')
    for (const [k, label] of [['prefix', 'Activity names'], ['deName', 'Data extension name'], ['automationName', 'Automation name']]) {
      if (!String(o[k] || '').trim()) throw new Error(`${label} cannot be empty.`)
    }
    const months = Number.isInteger(o.keepMonths) && o.keepMonths >= 0 && o.keepMonths <= 120 ? o.keepMonths : 3
    const p = o.prefix.trim()
    const zip = `%%Year%%%%Month%%%%Day%%_${p.replace(/[^A-Za-z0-9]+/g, '_')}.zip`
    const location = String(o.locationId)
    const de = {
      ref: 'notSent', name: o.deName.trim(), key: `${key(o.deName)}-de`, fields: NOT_SENT_FIELDS,
      retention: months ? { isRowBasedRetention: true, isDeleteAtEndOfRetentionPeriod: false, isResetRetentionPeriodOnImport: false, dataRetentionPeriodLength: months, dataRetentionPeriodUnitOfMeasure: 5 } : null,
    }
    const extract = { ref: 'extract', name: p, key: `${key(p)}-extract`, typeName: 'Tracking Extract', what: 'Not Sent events only', fileSpec: zip, intervalType: 2, dataFields: NOT_SENT_EXTRACT_FIELDS }
    const move = { ref: 'move', name: `${p} Move`, key: `${key(p)}-move`, fileSpec: zip, isUpload: true, isCompressed: false, locationId: location, what: 'Moves the zip from the Safehouse to the file location' }
    const unzip = { ref: 'unzip', name: `${p} Unzip`, key: `${key(p)}-unzip`, fileSpec: zip, isUpload: false, isCompressed: true, locationId: location, what: 'Unzips it there (NotSent.csv)' }
    const imp = { ref: 'import', name: `${p} Import`, key: `${key(p)}-import`, target: 'notSent', fileName: 'NotSent.csv', locationId: location }
    return {
      des: [de], queries: [], extracts: [extract], transfers: [move, unzip], imports: [imp],
      automation: {
        name: o.automationName.trim(), description: 'Created by Marketing Cloud Toolkit (Not Sent report template).',
        steps: [{ name: 'Step 1', extracts: ['extract'] }, { name: 'Step 2', transfers: ['move'] }, { name: 'Step 3', transfers: ['unzip'] }, { name: 'Step 4', imports: ['import'] }],
      },
    }
  },
}
