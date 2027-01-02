import { createContext, useContext, type MutableRefObject, type ReactNode } from 'react';
import type { BookChange } from '../../api';
import type { MoneyItem } from '../../gen/rentals';
import type { Book, Month, Row } from './book';

/** The four sections, and the screens inside them. */
export type View = 'home' | 'units' | 'water' | 'money' | 'history' | 'slips' | 'changes' | 'settings';
/** The ones about a month of the book; Money has its own months. */
export const isMonthly = (v: View) => ['home', 'units', 'water', 'slips'].includes(v);

export type Filter = 'all' | 'owes' | 'overdue';
/** How Units is shown; kept while moving between screens. */
export interface UnitsList {
  filter: Filter;
  /** What the table of months shows, or none for the units as they are now. */
  table: '' | 'rent' | 'amounts' | 'water';
  /** A property to go to once it opens. */
  property: number;
}

/** What Money shows: a month (YYYY-MM) or a year (YYYY). */
export interface MoneyView {
  kind: MoneyItem['kind'];
  time: string;
}

/** Where to go on the Water page: a unit's reading, or the first one that's empty. */
export interface Entering {
  at: 'meters' | 'bills';
  unit?: number;
}

export interface Desk {
  book: Book;
  /** The month on screen, and whether it's the latest: the only one that can change. */
  month: Month;
  current: boolean;
  /** The months this screen can show, oldest first, and what it calls them. */
  shown: { month: Month; title: string }[];
  /** Whether its readings and bills can: they often come in after the next month has started. */
  waterOpen: boolean;
  rows: Row[];
  selected: number | null;
  list: UnitsList;
  setList: (l: Partial<UnitsList>) => void;
  money: MoneyView;
  setMoney: (m: Partial<MoneyView>) => void;
  /** What the list of payments is searched for. */
  payFind: string;
  setPayFind: (find: string) => void;
  /** Opens the list of all payments, or of one unit's. */
  seePayments: (unit?: string) => void;
  startNext: () => void;
  /** Opens Water at the first reading or bill still to enter. */
  enter: (what: Entering, monthId?: number) => void;
  entering: MutableRefObject<Entering | null>;
  /** Opens a screen, at the month it's about unless another is given or was chosen. */
  go: (view: View, monthId?: number) => void;
  goMonth: (id: number) => void;
  open: (unitId: number | null) => void;
  ask: (dialog: ReactNode) => void;
  /** Opens the help, with what's on screen first. */
  help: () => void;
  /**
   * Saves one change, after those already under way, and rejects if it's
   * refused. With done, says so and offers undo when given.
   */
  save: (change: Change, done?: string, undo?: (before: Book, after: Book) => BookChange[]) => Promise<Book>;
  /** Saves something that isn't one change, such as an import, and says so. */
  replace: (request: () => Promise<Book>, done: (b: Book) => string) => Promise<Book>;
  /** save for buttons outside a form: a refusal is shown at the bottom. */
  tap: Desk['save'];
  /** Shows why something couldn't be done, at the bottom. */
  fail: (err: unknown) => void;
  /** While set, the phone's Back takes this step instead of closing the dialog. */
  stepBack: MutableRefObject<(() => void) | null>;
}
/** A change, or how to make it from the book as it is when its turn comes. */
export type Change = BookChange | ((book: Book) => BookChange);

export const DeskContext = createContext<Desk | null>(null);
export const useDesk = () => useContext(DeskContext)!;
