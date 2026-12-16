// Shared by the build (first render) and sample-app.ts (what "Add visit" appends).
// The visits and names are made up; the page says so next to the app.
export interface Visit {
  title: string;
  detail: string;
  done: boolean;
}

export const VISITS: Visit[] = [
  { title: 'Boiler check', detail: '09:00, Hannah Reed', done: true },
  { title: 'Damp survey', detail: '10:30, Tunde Bello', done: true },
  { title: 'Lift service', detail: '12:15, Mill House', done: false },
  { title: 'Alarm test', detail: '14:00, Priya Shah', done: false },
  { title: 'Meter reading', detail: '15:30, Canal Yard', done: false },
];

export const EXTRA: Visit[] = [
  { title: 'Gutter repair', detail: '16:15, Ayo Cole', done: false },
  { title: 'Key handover', detail: '17:00, Dock Street', done: false },
];

// today (index 1) is the live count; the rest are fixed
export const WEEK: [label: string, visits: number | null][] = [
  ['M', 6],
  ['T', null],
  ['W', 4],
  ['T', 7],
  ['F', 3],
];

export const BAR_STEP = 10.5;
export const RING = 213.6;

export const ringOffset = (done: number, total: number): string => (RING * (1 - done / total)).toFixed(2);
export const countText = (done: number, total: number): string => `${done} of ${total}`;

export const SWATCHES = [
  { name: 'Blue', token: '--app-blue' },
  { name: 'Green', token: '--app-green' },
  { name: 'Red', token: '--app-red' },
];
