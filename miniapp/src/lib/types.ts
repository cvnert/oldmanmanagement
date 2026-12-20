export type Role = "root" | "admin" | "staff" | "caregiver";
export type Site = { id: number; name: string; role: Role };
export type Person = {
  id: number;
  name: string;
  sex: string;
  age: number;
  area: string;
  living: string;
  registered: string;
  birthday?: string;
  contact: string;
  phone: string;
  tags: string[];
};
export type Entry = {
  id?: number;
  resident?: number;
  kind: string;
  title: string;
  body: string;
  at: string;
  author: string;
  visible?: boolean;
};
export type Measure = {
  id?: number;
  resident?: number;
  at: string;
  systolic?: number | null;
  diastolic?: number | null;
  glucose?: number | null;
  timing?: string;
  pulse?: number | null;
  weight?: number | null;
  note?: string;
  visible?: boolean;
  author?: string;
};
export type Visit = {
  id: number;
  resident: number;
  person: string;
  worker: number;
  caregiver: string;
  service: number;
  title: string;
  starts: string;
  ends: string;
  state: string;
  address: string;
  note: string;
  history?: unknown;
};
export type Event = {
  id: number;
  resident: number;
  person: string;
  kind: string;
  title: string;
  note: string;
  due: string;
  snooze?: string;
  completed?: string;
  confirmed_by?: string;
};
export type Board = {
  now: string;
  people: Person[];
  services: {
    id: number;
    name: string;
    minutes: number;
    description: string;
    enabled: boolean;
  }[];
  visits: Visit[];
  events: Event[];
  rules: unknown[];
};
export type Summary = {
  day: string;
  people: number;
  pending: number;
  focus: number;
  measurements: number;
  trend: number[];
  latest: Entry[];
};
export type Family = {
  community: string;
  person: Person;
  measurements: Measure[];
  entries: Entry[];
};
export type Session = {
  mode: "staff" | "family";
  demo: boolean;
  user?: { id: number; name: string };
  sites?: Site[];
  site?: number;
  token?: string;
};
export type Command = Record<string, unknown>;
