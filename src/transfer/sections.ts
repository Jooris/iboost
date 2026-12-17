import { billboardsSection, itemsSection, methodsSection, pricingSection } from './sections/catalog.sections.js';
import { holidaysSection, listsSection, settingsSection, transitionsSection } from './sections/config.sections.js';
import { fleetSection, stockSection } from './sections/fleet.sections.js';
import { companiesSection, schedulesSection, usersSection } from './sections/people.sections.js';
import type { TransferSection } from './transfer.types.js';

/** Every admin screen whose data can be downloaded and uploaded, by the screen's path. */
export const TRANSFER_SECTIONS = {
  users: usersSection,
  companies: companiesSection,
  schedules: schedulesSection,
  stock: stockSection,
  fleet: fleetSection,
  items: itemsSection,
  billboards: billboardsSection,
  methods: methodsSection,
  lists: listsSection,
  transitions: transitionsSection,
  holidays: holidaysSection,
  pricing: pricingSection,
  settings: settingsSection,
} satisfies Record<string, TransferSection>;

export type TransferSectionName = keyof typeof TRANSFER_SECTIONS;
export const TRANSFER_SECTION_NAMES = Object.keys(TRANSFER_SECTIONS) as TransferSectionName[];
