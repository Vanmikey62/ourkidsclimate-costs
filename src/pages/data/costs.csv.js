// One row per cost record, including superseded ones, so every revision is visible.
import { EVENTS } from '../../lib/data.js';
import { activeCosts } from '../../lib/core.js';
import { toCSV, csvResponse } from '../../lib/csv.js';

export function GET() {
  const cols = ['event_id', 'event_title', 'record_id', 'type', 'program', 'amount_cad', 'dollar_year',
    'status', 'as_of', 'source_org', 'source_url', 'supersedes', 'counted_in_total', 'note'];
  const rows = EVENTS.flatMap((e) => {
    const active = activeCosts(e);
    return e.costs.map((c) => ({
      event_id: e.id, event_title: e.title, record_id: c.id, type: c.type, program: c.program,
      amount_cad: c.amount_cad, dollar_year: c.dollar_year, status: c.status, as_of: c.as_of,
      source_org: c.source_org, source_url: c.source_url, supersedes: c.supersedes,
      counted_in_total: active.includes(c) && c.in_total !== false && c.amount_cad != null ? 'yes' : 'no',
      note: c.note,
    }));
  });
  return csvResponse(toCSV(cols, rows));
}
