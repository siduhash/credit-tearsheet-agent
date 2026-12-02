// Tear sheet export: Excel workbook, CSV, or tab-separated text to paste into a spreadsheet.
import { FIELDS, GROUPS, MODEL } from './schema.js';
import { fieldStatus, finalValue } from './store.js';

const STATUS = { auto: 'Auto-accepted', review: 'Needs review', absent: 'Not in agreement (confirm)', approved: 'Approved', edited: 'Edited by reviewer', rejected: 'Rejected', failed: 'Extraction failed', pending: 'Pending' };
const CHECK = { verified: 'Quote found in cited section', verified_other_section: 'Quote found in another section', not_found: 'Quote not found', too_short: 'Quote too short to check', no_answer: '' };

export function rows(a) {
  const groupName = Object.fromEntries(GROUPS.map((g) => [g.id, g.name]));
  return FIELDS.map((f) => {
    const x = a.answers[f.id] || {};
    return {
      Group: groupName[f.group], 'Field ID': f.id, Field: f.label, Value: finalValue(a, f.id) || (x.found === false && !x.failed ? 'Not in agreement' : ''),
      Section: x.section || '', Quote: x.quote || '', Status: STATUS[fieldStatus(a, f.id)], Confidence: x.confidence || '', 'Quote check': CHECK[x.check] || '',
      'Model note': x.note || '',
    };
  });
}

const fileBase = (a) => `${(a.title || 'tear-sheet').replace(/[^\w.-]+/g, '_').slice(0, 60)}_tear_sheet`;

function aboutRows(a) {
  const s = a.source || {};
  return [
    ['Borrower / company', a.title || ''],
    ['Document', `${a.meta?.document || ''}${a.meta?.dated ? `, dated ${a.meta.dated}` : ''}`],
    ['Source', s.type === 'edgar' ? s.url : `Uploaded file: ${s.fileName || ''}`],
    ...(s.type === 'edgar' ? [['Filed', `${s.form || ''} ${s.exhibit || ''} on ${s.filed || ''}`]] : []),
    ...(s.laterAmendments?.length ? [['Later amendments (not applied)', s.laterAmendments.map((x) => `${x.title} (filed ${x.filed}) ${x.url}`).join('\n')]] : []),
    ['Model', MODEL[a.model]?.name || a.model],
    ['Extracted', a.finishedAt || ''],
    ['Exported', new Date().toISOString()],
    ['Routing rule', 'Auto-accepted only when the quote is found word for word in the cited section and the model reports high confidence. Everything else needs a person.'],
  ];
}

export async function toXlsx(a) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows(a));
  ws['!cols'] = [{ wch: 26 }, { wch: 8 }, { wch: 30 }, { wch: 60 }, { wch: 22 }, { wch: 70 }, { wch: 22 }, { wch: 11 }, { wch: 28 }, { wch: 50 }];
  ws['!autofilter'] = { ref: ws['!ref'] };
  XLSX.utils.book_append_sheet(wb, ws, 'Tear sheet');
  const about = XLSX.utils.aoa_to_sheet(aboutRows(a));
  about['!cols'] = [{ wch: 30 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(wb, about, 'Source');
  XLSX.writeFile(wb, `${fileBase(a)}.xlsx`);
}

const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
export function toCsv(a) {
  const rs = rows(a);
  const head = Object.keys(rs[0]);
  const text = [head.map(csvCell).join(','), ...rs.map((r) => head.map((h) => csvCell(r[h])).join(','))].join('\n');
  const url = URL.createObjectURL(new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileBase(a)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function copyTsv(a) {
  const rs = rows(a).map((r) => [r.Field, r.Value, r.Section, r.Status]);
  const text = [['Field', 'Value', 'Section', 'Status'], ...rs].map((r) => r.map((c) => String(c).replace(/\s*\n\s*/g, ' ').replace(/\t/g, ' ')).join('\t')).join('\n');
  await navigator.clipboard.writeText(text);
}
