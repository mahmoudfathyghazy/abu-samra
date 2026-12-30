// Rows for Excel, columns A..G of an airline name sheet.
import { parseDate, type PassportRow } from './passportChecks'

const toIso = (d: string) => (parseDate(d) ? d.trim().split('/').reverse().join('-') : '')
/** Dates as yyyy-mm-dd: the only form Excel reads the same way on every Windows (02/11/2033 becomes 11 February on an American one). */
export const toTsv = (rows: PassportRow[]) =>
  rows.map((r) => [r.passport_no, toIso(r.birth_date) || r.birth_date, r.sex, toIso(r.expiry_date) || r.expiry_date, r.last_name, r.first_name, r.middle_name].map((x) => x.trim()).join('\t')).join('\n')
