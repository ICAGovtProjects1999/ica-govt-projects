// Candidates: field lists, mandatory documents, checks for manual entry and for the Excel upload (mirrors migration 029).
import { norm } from './excel'
import { STATES, districtsOf } from './india'

export const GENDERS = ['Male', 'Female', 'Other']
export const CASTES = ['General', 'OBC', 'SC', 'ST', 'Other']
export const MANDATORY_DOCS = [
  { type: 'photo', label: 'Photo', image: true },
  { type: 'aadhaar', label: 'Aadhaar card' },
  { type: 'qualification', label: 'Highest qualification marksheet' },
]
export const DOC_LABEL = { photo: 'Photo', aadhaar: 'Aadhaar card', qualification: 'Highest qualification marksheet', experience: 'Experience letter', other: 'Other document' }
export const BLANK = {
  full_name: '', father_name: '', gender: '', dob: '', caste_category: '', minority: false, pwd: false, religion: '', highest_qualification: '',
  aadhaar_no: '', state: '', district: '', address: '', mobile: '', email: '', residential_opted: false,
}

export function missingDocs(docs) {
  return MANDATORY_DOCS.filter((d) => !docs.some((x) => x.doc_type === d.type)).map((d) => d.label.toLowerCase())
}

const filled = (v) => String(v ?? '').trim() !== ''
// Latest date of birth allowed today: the candidate must be at least 17 years 6 months old.
export const minAgeCutoff = () => {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  const day = d.getDate()
  d.setDate(1); d.setMonth(d.getMonth() - 210)
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const AGE_MESSAGE = 'The candidate must be at least 17 years 6 months old'
const isoOk = (iso) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false
  const d = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso
}

// Manual entry: returns the first problem or null.
export function validateCandidate(c) {
  const need = [['full_name', 'candidate name'], ['gender', 'gender'], ['dob', 'date of birth'], ['caste_category', 'caste category'], ['highest_qualification', 'highest qualification'], ['aadhaar_no', 'Aadhaar number'], ['state', 'state'], ['district', 'district'], ['address', 'address'], ['mobile', 'mobile number']]
  for (const [k, l] of need) if (!filled(c[k])) return `Enter the ${l}`
  if (!isoOk(c.dob)) return 'Date of birth is not a valid date'
  if (c.dob > minAgeCutoff()) return `${AGE_MESSAGE} (born on or before ${minAgeCutoff().split('-').reverse().join('/')})`
  if (!/^[0-9]{12}$/.test(String(c.aadhaar_no).replace(/\s+/g, ''))) return 'Aadhaar number must be 12 digits'
  if (!/^[0-9]{10}$/.test(String(c.mobile).trim())) return 'Mobile number must be 10 digits'
  if (filled(c.email) && !/^\S+@\S+\.\S+$/.test(String(c.email).trim())) return 'Email looks wrong'
  return null
}
export function cleanCandidate(c) {
  const t = (v) => (filled(v) ? String(v).trim() : null)
  return {
    full_name: String(c.full_name).trim(), father_name: t(c.father_name), gender: c.gender, dob: c.dob, caste_category: c.caste_category,
    minority: Boolean(c.minority), pwd: Boolean(c.pwd), religion: t(c.religion), highest_qualification: String(c.highest_qualification).trim(),
    aadhaar_no: String(c.aadhaar_no).replace(/\s+/g, ''), state: c.state, district: String(c.district).trim(), address: String(c.address).trim(),
    mobile: String(c.mobile).trim(), email: t(c.email), residential_opted: Boolean(c.residential_opted),
  }
}
export function friendlyCandidateError(m) {
  if (/candidates_aadhaar_no_key/.test(m)) return 'This Aadhaar number is already registered for another candidate'
  return m
}

// ------------------------------------------------------------------ Excel upload
export const TEMPLATE_HEADERS = ['S.No.', 'Candidate Name', 'Candidate Father Name', 'Gender', 'DOB', 'Cast Category', 'Minority', 'PWD Status', 'Highest Qualification', 'Aadhar No', 'Religion', 'State', 'District', 'Address', 'Candidate Mobile No.', 'Email ID']
export const TEMPLATE_MARKER = [null, 'Mandatory', null, 'Mandatory', 'Mandatory', 'Mandatory', null, null, 'Mandatory', 'Mandatory', null, 'Mandatory', 'Mandatory', 'Mandatory', 'Mandatory', null]

const COLS = {
  name: ['candidate name', 'name'], father: ['candidate father name', 'father name'], gender: ['gender'], dob: ['dob', 'date of birth'],
  caste: ['cast category', 'caste category', 'category'], minority: ['minority'], pwd: ['pwd status', 'pwd'], qualification: ['highest qualification', 'qualification'],
  aadhaar: ['aadhar no', 'aadhaar no', 'aadhar number', 'aadhaar number', 'aadhar no.', 'aadhaar no.'], religion: ['religion'], state: ['state'], district: ['district'],
  address: ['address'], mobile: ['candidate mobile no.', 'candidate mobile no', 'mobile no.', 'mobile no', 'mobile', 'mobile number'], email: ['email id', 'email'],
}
const REQUIRED_COLS = ['name', 'gender', 'dob', 'caste', 'qualification', 'aadhaar', 'state', 'district', 'address', 'mobile']
const COL_LABEL = { name: 'Candidate Name', gender: 'Gender', dob: 'DOB', caste: 'Cast Category', qualification: 'Highest Qualification', aadhaar: 'Aadhar No', state: 'State', district: 'District', address: 'Address', mobile: 'Candidate Mobile No.' }

function toIsoDate(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10)
  if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 86400000)); return d.toISOString().slice(0, 10) }
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{4})$/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return ''
}
const yesNo = (v) => {
  const s = norm(v)
  if (['', 'no', 'n', 'false', '0', 'none', 'not applicable', 'na', 'n/a'].includes(s)) return false
  if (['yes', 'y', 'true', '1'].includes(s)) return true
  return null
}

// rows: from readTable(); existingAadhaar: Set of Aadhaar numbers already registered.
// Returns { rows: [clean candidate objects], errors: ['Row 5: ...'] }. If errors is not empty nothing may be uploaded.
export function parseCandidateRows(rows, existingAadhaar = new Set()) {
  const errors = []
  const present = new Set(rows.flatMap((r) => Object.keys(r)))
  const pick = (r, key) => { const h = COLS[key].find((x) => present.has(x)); return h ? r[h] : undefined }
  if (rows.length === 0) return { rows: [], errors: ['The file has no candidate rows'] }
  REQUIRED_COLS.forEach((k) => { if (!COLS[k].some((x) => present.has(x))) errors.push(`The column "${COL_LABEL[k]}" is missing in the file`) })
  if (errors.length) return { rows: [], errors }
  const out = []
  const seen = new Map()
  rows.forEach((r) => {
    if (['mandatory', 'mandaotry'].includes(norm(pick(r, 'name')))) return
    const bad = (m) => errors.push(`Row ${r.__row}: ${m}`)
    const text = (k) => String(pick(r, k) ?? '').trim()
    const c = { full_name: text('name'), father_name: text('father'), religion: text('religion'), highest_qualification: text('qualification'), address: text('address'), email: text('email') }
    if (!c.full_name) bad('Candidate Name is empty')
    const g = norm(pick(r, 'gender'))
    c.gender = ['male', 'm'].includes(g) ? 'Male' : ['female', 'f'].includes(g) ? 'Female' : ['other', 'transgender', 'third gender', 'o'].includes(g) ? 'Other' : ''
    if (!c.gender) bad('Gender must be Male, Female or Other')
    c.dob = toIsoDate(pick(r, 'dob'))
    if (!c.dob || !isoOk(c.dob)) bad('DOB is empty or not a valid date (use DD/MM/YYYY)')
    else if (c.dob < '1920-01-01') bad('DOB looks wrong')
    else if (c.dob > minAgeCutoff()) bad(`${AGE_MESSAGE} (DOB ${c.dob.split('-').reverse().join('/')} is too recent)`)
    const cs = norm(pick(r, 'caste'))
    c.caste_category = ['general', 'gen', 'ur', 'unreserved'].includes(cs) ? 'General' : cs === 'obc' ? 'OBC' : cs === 'sc' ? 'SC' : cs === 'st' ? 'ST' : ['other', 'ews'].includes(cs) ? 'Other' : ''
    if (!c.caste_category) bad('Cast Category must be General, OBC, SC, ST or Other')
    if (!c.highest_qualification) bad('Highest Qualification is empty')
    if (!c.address) bad('Address is empty')
    const mi = yesNo(pick(r, 'minority')); const pw = yesNo(pick(r, 'pwd'))
    if (mi === null) bad('Minority must be Yes or No'); if (pw === null) bad('PWD Status must be Yes or No')
    c.minority = Boolean(mi); c.pwd = Boolean(pw)
    const ad = String(pick(r, 'aadhaar') ?? '').replace(/[\s-]/g, '')
    if (!/^[0-9]{12}$/.test(ad)) bad('Aadhar No must be 12 digits'); else if (seen.has(ad)) bad(`Aadhar No ${ad} is repeated (also in row ${seen.get(ad)})`); else if (existingAadhaar.has(ad)) bad(`Aadhar No ${ad} is already registered`); else seen.set(ad, r.__row)
    c.aadhaar_no = ad
    let mo = String(pick(r, 'mobile') ?? '').replace(/[\s-]/g, '').replace(/^\+/, '')
    if (mo.length === 12 && mo.startsWith('91')) mo = mo.slice(2)
    if (mo.length === 11 && mo.startsWith('0')) mo = mo.slice(1)
    if (!/^[0-9]{10}$/.test(mo)) bad('Candidate Mobile No. must be 10 digits'); c.mobile = mo
    const st = STATES.find((x) => norm(x) === norm(pick(r, 'state')))
    if (!st) bad(`State "${text('state')}" is not recognised (use the full state name)`)
    c.state = st ?? ''
    const dist = text('district')
    if (!dist) bad('District is empty')
    c.district = (st && districtsOf(st).find((x) => norm(x) === norm(dist))) || dist
    if (c.email && !/^\S+@\S+\.\S+$/.test(c.email)) bad('Email ID looks wrong')
    c.residential_opted = false
    c.father_name = c.father_name || null; c.religion = c.religion || null; c.email = c.email || null
    out.push(c)
  })
  if (out.length === 0 && errors.length === 0) errors.push('The file has no candidate rows')
  return { rows: out, errors }
}
