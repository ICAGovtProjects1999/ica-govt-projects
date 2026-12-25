// Trainer profile: field lists, mandatory documents and the completeness check (mirrors app.trainer_missing in 025_trainers.sql).
export const STATUS_LABEL = { draft: 'Draft', submitted: 'Waiting for verification', verified: 'Verified', returned: 'Returned' }

// Documents that must be uploaded once each. Aadhaar and TOT also have a number in the form above; the TR ID is a number only (no document).
export const MANDATORY_DOCS = [
  { type: 'photo', label: 'Passport size photo', note: 'A clear, recent photo of the trainer', image: true },
  { type: 'aadhaar', label: 'Aadhaar card', note: 'Front and back, in one file if possible' },
  { type: 'tot_certificate', label: 'TOT certificate', note: 'Training of Trainers certificate' },
  { type: 'bank_proof', label: 'Bank passbook front page or cancelled cheque', note: 'Account holder name, number and IFSC must be readable' },
  { type: 'qual_10', label: '10th marksheet / certificate', note: '' },
  { type: 'qual_12', label: '12th marksheet / certificate', note: '' },
]
export const DOC_LABEL = Object.fromEntries([...MANDATORY_DOCS.map((d) => [d.type, d.label]), ['qualification', 'Other qualification document'], ['other', 'Other document'], ['experience', 'Experience document']])

export const QUAL_LEVELS = { '10th': '10th', '12th': '12th', iti: 'ITI', diploma: 'Diploma', graduation: 'Graduation', post_graduation: 'Post graduation', other: 'Other' }

export const EXP_DOC_KINDS = ['Experience letter', 'Relieving letter', 'Appointment letter', 'Salary slip', 'Other']
export const BLANK_EXP = { organization: '', designation: '', from_date: '', to_date: '', details: '' }

export const BLANK_QUAL = { level: 'graduation', course_name: '', board_university: '', passing_year: '', percentage: '' }

const filled = (v) => String(v ?? '').trim() !== ''

export function trainerMissing(t, quals, docs) {
  const out = []
  const need = [['full_name', 'full name'], ['father_name', 'father / spouse name'], ['dob', 'date of birth'], ['gender', 'gender'], ['mobile', 'mobile number'], ['email', 'email']]
  need.forEach(([k, l]) => { if (!filled(t[k])) out.push(l) })
  if (!['addr_line', 'addr_city', 'addr_district', 'addr_state', 'addr_pincode'].every((k) => filled(t[k]))) out.push('complete current address')
  if (!t.perm_same && !['perm_line', 'perm_city', 'perm_district', 'perm_state', 'perm_pincode'].every((k) => filled(t[k]))) out.push('complete permanent address')
  if (!filled(t.pan_no)) out.push('PAN')
  if (!filled(t.aadhaar_no)) out.push('Aadhaar number')
  if (!filled(t.tr_id)) out.push('TR ID')
  if (!filled(t.tot_certificate_no)) out.push('TOT certificate number')
  if (!['bank_holder', 'bank_name', 'bank_account_no', 'bank_ifsc'].every((k) => filled(t[k]))) out.push('bank details (holder, bank, account number, IFSC)')
  if (!quals.some((q) => q.level === '10th')) out.push('10th qualification details')
  if (!quals.some((q) => q.level === '12th')) out.push('12th qualification details')
  MANDATORY_DOCS.forEach((d) => { if (!docs.some((x) => x.doc_type === d.type)) out.push(d.label.toLowerCase()) })
  return out
}

// Checks the typed values before saving; returns the first problem or null.
export function validateTrainer(t) {
  const bad = (re, v) => filled(v) && !re.test(String(v))
  if (bad(/^[0-9]{10}$/, t.mobile)) return 'Mobile number must be 10 digits'
  if (bad(/^[0-9]{10}$/, t.alt_mobile)) return 'Alternate mobile number must be 10 digits'
  if (bad(/^[0-9]{12}$/, t.aadhaar_no)) return 'Aadhaar number must be 12 digits'
  if (bad(/^[A-Z]{5}[0-9]{4}[A-Z]$/, t.pan_no)) return 'PAN looks wrong (for example ABCDE1234F)'
  if (bad(/^[A-Z]{4}0[A-Z0-9]{6}$/, t.bank_ifsc)) return 'IFSC looks wrong (for example SBIN0001234)'
  if (bad(/^[0-9]{6}$/, t.addr_pincode)) return 'Pincode must be 6 digits'
  if (!t.perm_same && bad(/^[0-9]{6}$/, t.perm_pincode)) return 'Permanent address pincode must be 6 digits'
  if (bad(/^\S+@\S+\.\S+$/, t.email)) return 'Email looks wrong'
  if (bad(/^\S+@\S+\.\S+$/, t.alt_email)) return 'Alternate email looks wrong'
  return null
}

// Text fields are trimmed; empty text becomes null; Aadhaar loses spaces; PAN and IFSC are upper case.
export function cleanTrainer(t) {
  const txt = (v) => (filled(v) ? String(v).trim() : null)
  return {
    full_name: String(t.full_name ?? '').trim(), father_name: txt(t.father_name), dob: t.dob || null, gender: t.gender || null,
    experience_years: filled(t.experience_years) ? Number(t.experience_years) : null,
    mobile: txt(t.mobile), alt_mobile: txt(t.alt_mobile), email: txt(t.email), alt_email: txt(t.alt_email),
    addr_line: txt(t.addr_line), addr_city: txt(t.addr_city), addr_district: txt(t.addr_district), addr_state: txt(t.addr_state), addr_pincode: txt(t.addr_pincode),
    perm_same: Boolean(t.perm_same),
    perm_line: t.perm_same ? null : txt(t.perm_line), perm_city: t.perm_same ? null : txt(t.perm_city), perm_district: t.perm_same ? null : txt(t.perm_district),
    perm_state: t.perm_same ? null : txt(t.perm_state), perm_pincode: t.perm_same ? null : txt(t.perm_pincode),
    aadhaar_no: filled(t.aadhaar_no) ? String(t.aadhaar_no).replace(/\s+/g, '') : null,
    pan_no: filled(t.pan_no) ? String(t.pan_no).trim().toUpperCase() : null,
    tr_id: txt(t.tr_id), tot_certificate_no: txt(t.tot_certificate_no), tot_certificate_date: t.tot_certificate_date || null, tot_expiry_date: t.tot_expiry_date || null,
    bank_holder: txt(t.bank_holder), bank_name: txt(t.bank_name), bank_account_no: txt(t.bank_account_no),
    bank_ifsc: filled(t.bank_ifsc) ? String(t.bank_ifsc).trim().toUpperCase() : null, bank_branch: txt(t.bank_branch),
  }
}

export function friendlyTrainerError(message) {
  if (/trainers_aadhaar_no_key/.test(message)) return 'This Aadhaar number is already registered for another trainer'
  if (/trainers_tr_id_key/.test(message)) return 'This TR ID is already registered for another trainer'
  return message
}

// Checks one work-experience entry before saving; returns the first problem or null.
export function validateExperience(e) {
  if (!filled(e.organization)) return 'Enter the organisation'
  if (!filled(e.designation)) return 'Enter the designation'
  if (!e.from_date) return 'Enter the date of joining'
  if (e.to_date && e.to_date < e.from_date) return 'Last working day cannot be before the date of joining'
  return null
}
