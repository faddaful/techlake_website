// Shared by the build (first render) and sample-app.ts (what "Add job" appends).
// The jobs and robots are made up; the page says so next to the app.
export interface Job {
  title: string;
  detail: string;
  done: boolean;
}

export const JOBS: Job[] = [
  { title: 'Pallet move', detail: '09:00, Warehouse rover', done: true },
  { title: 'Arm calibration', detail: '10:30, Factory arm 2', done: true },
  { title: 'Coding lesson', detail: '12:15, Classroom robot', done: false },
  { title: 'Roof survey', detail: '14:00, Drone 1', done: false },
  { title: 'Floor clean', detail: '15:30, Home robot', done: false },
];

export const EXTRA: Job[] = [
  { title: 'Battery swap', detail: '16:15, Warehouse rover', done: false },
  { title: 'Safety check', detail: '17:00, Factory arm 1', done: false },
];

// today (index 1) is the live count; the rest are fixed
export const WEEK: [label: string, jobs: number | null][] = [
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
