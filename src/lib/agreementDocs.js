// Word drafts of the rent agreement and the trainer retainership agreement. The docx library is loaded only when a draft is downloaded.
// The wording is a standard draft; the Legal team can replace the clauses later. Every value comes from the portal.
import { formatDate } from './format'
import { downloadBlob, num, rupeesInWords } from './finance'

const money = (v) => `Rs ${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(num(v))}/- (${rupeesInWords(v)})`
const dash = (v) => (v === null || v === undefined || String(v).trim() === '' ? '____________' : String(v))
const dt = (v) => (v ? formatDate(v) : '____________')

async function build(title, intro, parties, clauses, signers) {
  const { AlignmentType, Document, Packer, Paragraph, TextRun } = await import('docx')
  const p = (text, o = {}) => new Paragraph({ spacing: { after: 140 }, alignment: o.center ? AlignmentType.CENTER : AlignmentType.JUSTIFIED, children: [new TextRun({ text, bold: o.bold, italics: o.italics, size: o.size ?? 22 })] })
  const kids = [
    p(title, { center: true, bold: true, size: 30 }),
    p(intro, {}),
    ...parties.flatMap((x) => [p(x, {})]),
    p('The parties agree as follows:', { bold: true }),
    ...clauses.flatMap(([head, text], i) => [p(`${i + 1}. ${head}`, { bold: true }), ...[].concat(text).map((t) => p(t))]),
    p('IN WITNESS WHEREOF the parties have signed this agreement on the date first written above.', {}),
    ...signers.flatMap(([role, name]) => [p(' ', {}), p('______________________________', {}), p(`${role}: ${name}`, { bold: true })]),
    p('Witness 1: ______________________   Witness 2: ______________________', {}),
    p(`Draft generated from the ICA Govt Projects portal on ${formatDate(new Date().toISOString().slice(0, 10))}. To be printed on stamp paper of the value required in the state and checked by the Legal team before signing.`, { italics: true, size: 18 }),
  ]
  const doc = new Document({ sections: [{ children: kids }] })
  return Packer.toBlob(doc)
}

export async function downloadRentAgreement(a, tc) {
  const years = Math.max(1, Math.round((new Date(a.end_date) - new Date(a.start_date)) / (365.25 * 86400000) * 10) / 10)
  const blob = await build(
    'RENT AGREEMENT',
    `This Rent Agreement (${a.code}) is made on ____ day of ____________ 20____ at ${dash(tc.location ?? tc.name)}.`,
    [
      `LANDLORD: ${dash(a.landlord_name)}, address ${dash(a.landlord_address)}, PAN ${dash(a.landlord_pan)}, mobile ${dash(a.landlord_mobile)} (hereinafter the "Landlord").`,
      `TENANT: ${dash(a.tenant_name)}, address ${dash(a.tenant_address)} (hereinafter the "Tenant"), for its skill training centre ${tc.name} (${tc.code}).`,
    ],
    [
      ['Premises', `The Landlord lets out to the Tenant the premises at ${dash(a.premises_address)}${a.area_sqft ? `, admeasuring about ${a.area_sqft} sq. ft.` : ''} (the "Premises").`],
      ['Purpose', `The Premises will be used for ${dash(a.purpose)} and for no other purpose. The Tenant may display its signage and run training batches of government skill schemes.`],
      ['Term', `The tenancy is for ${years} year(s) from ${dt(a.start_date)} to ${dt(a.end_date)}. It may be renewed by mutual written consent on terms to be agreed.`],
      ['Rent', [`The monthly rent is ${money(a.monthly_rent)}, payable on or before the ${a.rent_due_day}th day of each month by bank transfer to ${dash(a.landlord_bank_holder ?? a.landlord_name)}, ${dash(a.landlord_bank_name)}, account ${dash(a.landlord_account_no)}, IFSC ${dash(a.landlord_ifsc)}.`, num(a.escalation_percent) > 0 ? `The rent will increase by ${a.escalation_percent}% after every 12 months.` : 'The rent remains the same during the term.']],
      ['Security deposit and advance rent', [num(a.security_deposit) > 0 ? `The Tenant pays an interest-free refundable security deposit of ${money(a.security_deposit)}, returned within 30 days of vacating after adjusting any dues.` : 'No security deposit is payable.', num(a.advance_rent) > 0 ? `The Tenant also pays an advance rent of ${money(a.advance_rent)}, adjusted against the rent as agreed.` : 'No advance rent is payable.']],
      ['Lock-in and notice', `There is a lock-in period of ${a.lockin_months} month(s). After it, either party may end the tenancy by giving ${a.notice_months} month(s) written notice.`],
      ['Tax deducted at source', `The Tenant will deduct tax at source at ${a.tds_percent}% from the rent as required by law and give the Landlord the tax deduction certificate.`],
      ['Maintenance and utilities', 'The Tenant pays electricity, water and other usage charges for the Premises. The Landlord pays property tax and keeps the structure in good repair.'],
      ['Use and care', 'The Tenant will keep the Premises clean, will not sub-let or part with possession, and will not make structural changes without the Landlord\'s written consent.'],
      ['Termination', 'The agreement may be ended earlier for breach of any term that is not fixed within 15 days of a written notice. On ending, the Tenant hands back vacant possession in the same condition, normal wear excepted.'],
      ['Stamp duty and jurisdiction', 'The stamp duty and registration cost are shared equally. The courts at the place where the Premises are situated have jurisdiction.'],
    ],
    [['Landlord', dash(a.landlord_name)], ['For the Tenant', dash(a.tenant_name)]],
  )
  downloadBlob(blob, `${a.code}-rent-agreement-draft.docx`)
}

export async function downloadRetainerAgreement(a, ctx) {
  const { trainer: t, batch: b, tc } = ctx
  const addr = [t.addr_line, t.addr_city, t.addr_district, t.addr_state, t.addr_pincode].filter(Boolean).join(', ')
  const blob = await build(
    'TRAINER RETAINERSHIP AGREEMENT',
    `This Agreement (${a.code}) is made on ____ day of ____________ 20____ between the parties below.`,
    [
      'ICA EDU SKILLS PVT. LTD., having its office at Ahmedabad, Gujarat (the "Company"), through its authorised signatory.',
      `${dash(t.full_name)}, son/daughter/spouse of ${dash(t.father_name)}, residing at ${dash(addr)}, PAN ${dash(t.pan_no)}, TR ID ${dash(t.tr_id)}, mobile ${dash(t.mobile)} (the "Trainer").`,
    ],
    [
      ['Engagement', `The Company engages the Trainer on a retainership basis, not as an employee, to train the batch ${b.code} (${dash(b.jobRole)}) of the project ${dash(b.projectName)} under the scheme PM Vishwakarma at the training centre ${tc.name} (${tc.code}), from ${dt(b.start_date)} to ${dt(b.end_date)}.`],
      ['Retainer amount', `The Company will pay the Trainer a total retainer of ${money(a.amount)} for this batch, only after the batch is successfully completed.`],
      ['When it is paid', `Payment is made after the end date of the batch, once the Centre Manager has requested it and the AVP has confirmed that the batch is completed. The payment is made through the centre's security deposit with the Company, by bank transfer to the account given in the Trainer's profile, after deduction of tax at source at ${a.tds_percent}%.`],
      ['Duties of the Trainer', ['The Trainer will conduct the training as per the approved curriculum and hours, mark the daily attendance of the candidates, and upload the centre photographs and videos as required by the scheme.', 'The Trainer will follow the scheme guidelines and the instructions of the Centre Manager and will behave professionally with the candidates.']],
      ['Leaving in between', 'If the Trainer leaves before the batch is completed, the Trainer will give at least 7 days notice where possible and hand over all records. The Company may pay a part of the retainer for the days actually taught, as approved by the AVP, and will put another trainer on the batch.'],
      ['Confidentiality', 'The Trainer will keep the data of the candidates, the Company and the government department confidential, during and after this agreement.'],
      ['Independent engagement', 'This agreement does not create an employer and employee relationship. The Trainer is responsible for his or her own taxes and statutory dues other than the tax deducted by the Company.'],
      ...(a.terms ? [['Additional terms', a.terms]] : []),
      ['Termination and disputes', 'The Company may end this agreement at once for misconduct or for not following scheme rules. Disputes will be settled by discussion first, and then by the courts at Ahmedabad.'],
    ],
    [['For ICA Edu Skills Pvt. Ltd.', 'Authorised signatory'], ['Trainer', dash(t.full_name)]],
  )
  downloadBlob(blob, `${a.code}-trainer-retainership-draft.docx`)
}
