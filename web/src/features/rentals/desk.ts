import { createContext, useContext, type MutableRefObject, type ReactNode } from 'react';
import type { BookChange } from '../../api';
import type { Book, Month, Row } from './book';

export type View = 'home' | 'units' | 'water' | 'history' | 'slips' | 'settings';
export type Filter = 'all' | 'rent' | 'water' | 'overdue';
export type Sort = 'unit' | 'rent' | 'water' | 'overdue';

/** How the Units list is shown; kept while moving between screens. */
export interface UnitsList {
  filter: Filter;
  sort: Sort;
  up: boolean;
  property: number;
  find: string;
}

export interface Desk {
  book: Book;
  /** The month on screen, and whether it's the latest: the only one that can change. */
  month: Month;
  current: boolean;
  rows: Row[];
  selected: number | null;
  list: UnitsList;
  setList: (l: Partial<UnitsList>) => void;
  startNext: () => void;
  /** Opens Water at the first reading or bill still to enter. */
  enter: (what: 'meters' | 'bills') => void;
  entering: MutableRefObject<'meters' | 'bills' | null>;
  go: (view: View) => void;
  goMonth: (id: number) => void;
  open: (unitId: number | null) => void;
  ask: (dialog: ReactNode) => void;
  /**
   * Saves one change, after those already under way, and rejects if it's
   * refused. With done, says so and offers undo when given.
   */
  save: (change: Change, done?: string, undo?: (before: Book, after: Book) => BookChange[]) => Promise<Book>;
  /** Saves something that isn't one change, such as an import, and says so. */
  replace: (request: () => Promise<Book>, done: (b: Book) => string) => Promise<Book>;
  /** save for buttons outside a form: a refusal is shown at the bottom. */
  tap: Desk['save'];
}
/** A change, or how to make it from the book as it is when its turn comes. */
export type Change = BookChange | ((book: Book) => BookChange);

export const DeskContext = createContext<Desk | null>(null);
export const useDesk = () => useContext(DeskContext)!;
