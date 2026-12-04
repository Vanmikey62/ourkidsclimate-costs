// One row per evacuation group (a wildfire season, or a run of floods and landslides with no
// 21-day gap), worked out from B.C.'s Historical Orders and Alerts (src/lib/evacuations.js).
// People and homes are per-area estimates added up: they can count someone twice.
import { EVAC } from '../../lib/data.js';
import { toCSV, csvResponse } from '../../lib/csv.js';

export function GET() {
  const cols = ['group', 'hazard', 'types', 'first_order_or_alert', 'last_all_clear', 'areas', 'order_areas', 'alert_only_areas',
    'people_in_order_areas', 'homes_in_order_areas', 'people_in_alert_only_areas', 'homes_in_alert_only_areas',
    'regional_districts', 'fire_numbers', 'site_events', 'example_names'];
  const eventsOf = (key) => Object.entries(EVAC.events).filter(([, v]) => v.groups.includes(key)).map(([id]) => id);
  const rows = EVAC.groups.map((g) => ({
    group: g.key, hazard: g.hazard, types: g.types, first_order_or_alert: g.first, last_all_clear: g.last_all_clear,
    areas: g.areas, order_areas: g.order_areas, alert_only_areas: g.alert_only_areas,
    people_in_order_areas: g.people_order, homes_in_order_areas: g.homes_order,
    people_in_alert_only_areas: g.people_alert_only, homes_in_alert_only_areas: g.homes_alert_only,
    regional_districts: g.districts, fire_numbers: g.fires, site_events: eventsOf(g.key), example_names: g.names,
  }));
  return csvResponse(toCSV(cols, rows));
}
