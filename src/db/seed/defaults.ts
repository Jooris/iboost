import type { Labels } from '../schema.js';
import type { AdvertisementPhase, JobEffect, JobPhase, ProjectPhase, UserRole } from '../../workflow/phases.js';

// Starting values for a new installation. After seeding, everything here is managed in the app:
// the seed only inserts rows whose code is missing and never overwrites changes.

type Ref = { code: string; label: Labels };

const l = (nl: string, fr: string, en: string): Labels => ({ nl, fr, en });

export const purposes: Ref[] = [
  { code: 'FOR_SALE', label: l('Te koop', 'À vendre', 'For sale') },
  { code: 'FOR_RENT', label: l('Te huur', 'À louer', 'For rent') },
  { code: 'NEW_DEVELOPMENT', label: l('Nieuwbouwproject', 'Nouveau projet', 'New development') },
  { code: 'AUCTION', label: l('Openbare verkoop', 'Vente publique', 'Auction') },
];

export const realEstateTypes: Ref[] = [
  { code: 'HOUSE', label: l('Woning', 'Maison', 'House') },
  { code: 'APARTMENT', label: l('Appartement', 'Appartement', 'Apartment') },
  { code: 'BUILDING_LAND', label: l('Bouwgrond', 'Terrain à bâtir', 'Building land') },
  { code: 'GARAGE', label: l('Garage', 'Garage', 'Garage') },
  { code: 'COMMERCIAL', label: l('Handelspand', 'Commerce', 'Commercial') },
  { code: 'OFFICE', label: l('Kantoor', 'Bureau', 'Office') },
  { code: 'INDUSTRIAL', label: l('Industrieel pand', 'Bâtiment industriel', 'Industrial') },
  { code: 'OTHER', label: l('Andere', 'Autre', 'Other') },
];

export const groundTypes: Ref[] = [
  { code: 'SOIL', label: l('Grond / gras', 'Terre / gazon', 'Soil / grass') },
  { code: 'PAVEMENT', label: l('Verharding', 'Revêtement', 'Pavement') },
  { code: 'GRAVEL', label: l('Grind', 'Gravier', 'Gravel') },
  { code: 'FACADE', label: l('Gevel', 'Façade', 'Facade') },
  { code: 'FENCE', label: l('Omheining', 'Clôture', 'Fence') },
  { code: 'WINDOW', label: l('Raam', 'Fenêtre', 'Window') },
  { code: 'BALCONY', label: l('Balkon', 'Balcon', 'Balcony') },
];

export const itemCategories: Ref[] = [
  { code: 'PANEL', label: l('Panelen', 'Panneaux', 'Panels') },
  { code: 'STICKER', label: l('Stickers', 'Autocollants', 'Stickers') },
  { code: 'FOUNDATION', label: l('Funderingsmateriaal', 'Matériel de fondation', 'Foundation material') },
  { code: 'WOOD', label: l('Hout', 'Bois', 'Wood') },
  { code: 'FIXINGS', label: l('Bevestigingsmateriaal', 'Fixations', 'Fixings') },
  { code: 'TOOLS', label: l('Gereedschap', 'Outillage', 'Tools') },
];

export const advertisementTypes: (Ref & { stickerApplicable: boolean })[] = [
  { code: 'BILLBOARD', label: l('Werfbord', 'Panneau', 'Billboard'), stickerApplicable: true },
  { code: 'SIGN_BOARD', label: l('Uithangbord', 'Enseigne', 'Sign board'), stickerApplicable: true },
  { code: 'BANNER', label: l('Spandoek', 'Banderole', 'Banner'), stickerApplicable: true },
  { code: 'FLAG', label: l('Vlag', 'Drapeau', 'Flag'), stickerApplicable: false },
  { code: 'WINDOW_POSTER', label: l('Raamaffiche', 'Affiche de fenêtre', 'Window poster'), stickerApplicable: false },
  { code: 'STICKER', label: l('Sticker', 'Autocollant', 'Sticker'), stickerApplicable: false },
];

export const urgencies: (Ref & { rank: number; deadlineWorkingDays: number; surchargePercent: number; isDefault: boolean })[] = [
  { code: 'LOW', label: l('Laag', 'Faible', 'Low'), rank: 0, deadlineWorkingDays: 10, surchargePercent: -10, isDefault: false },
  { code: 'NORMAL', label: l('Normaal', 'Normale', 'Normal'), rank: 1, deadlineWorkingDays: 5, surchargePercent: 0, isDefault: true },
  { code: 'HIGH', label: l('Hoog', 'Élevée', 'High'), rank: 2, deadlineWorkingDays: 2, surchargePercent: 25, isDefault: false },
  { code: 'URGENT', label: l('Dringend', 'Urgente', 'Urgent'), rank: 3, deadlineWorkingDays: 1, surchargePercent: 50, isDefault: false },
];

export const jobTypes: (Ref & { effect: JobEffect; isDefaultForEffect: boolean; customerRequestable: boolean; defaultMinutes?: number })[] = [
  { code: 'INSTALL', label: l('Plaatsing', 'Installation', 'Installation'), effect: 'INSTALL', isDefaultForEffect: true, customerRequestable: false },
  { code: 'REPAIR', label: l('Herstelling', 'Réparation', 'Repair'), effect: 'SERVICE', isDefaultForEffect: true, customerRequestable: true },
  { code: 'CHANGE', label: l('Wijziging', 'Modification', 'Change'), effect: 'SERVICE', isDefaultForEffect: false, customerRequestable: true },
  { code: 'STICKER', label: l('Sticker verkocht/verhuurd', 'Autocollant vendu/loué', 'Sold/rented sticker'), effect: 'STICKER', isDefaultForEffect: true, customerRequestable: false, defaultMinutes: 15 },
  { code: 'REMOVE', label: l('Verwijdering', 'Enlèvement', 'Removal'), effect: 'REMOVE', isDefaultForEffect: true, customerRequestable: false },
];

export const jobStatuses: (Ref & { phase: JobPhase; isDefaultForPhase: boolean; color: string })[] = [
  { code: 'REQUESTED', label: l('Aangevraagd', 'Demandé', 'Requested'), phase: 'REQUESTED', isDefaultForPhase: true, color: '#64748b' },
  { code: 'REJECTED', label: l('Afgekeurd', 'Refusé', 'Rejected'), phase: 'REQUESTED', isDefaultForPhase: false, color: '#dc2626' },
  { code: 'PLANNED', label: l('Ingepland', 'Planifié', 'Planned'), phase: 'PLANNED', isDefaultForPhase: true, color: '#2563eb' },
  { code: 'IN_PROGRESS', label: l('In uitvoering', 'En cours', 'In progress'), phase: 'IN_PROGRESS', isDefaultForPhase: true, color: '#d97706' },
  { code: 'FINISHED', label: l('Uitgevoerd', 'Exécuté', 'Finished'), phase: 'WORK_DONE', isDefaultForPhase: true, color: '#0891b2' },
  { code: 'VALIDATED', label: l('Gevalideerd', 'Validé', 'Validated'), phase: 'WORK_DONE', isDefaultForPhase: false, color: '#7c3aed' },
  { code: 'APPROVED', label: l('Goedgekeurd', 'Approuvé', 'Approved'), phase: 'ACCEPTED', isDefaultForPhase: true, color: '#16a34a' },
  { code: 'CLOSED', label: l('Gefactureerd', 'Facturé', 'Closed (invoiced)'), phase: 'INVOICED', isDefaultForPhase: true, color: '#334155' },
  { code: 'CANCELLED', label: l('Geannuleerd', 'Annulé', 'Cancelled'), phase: 'CANCELLED', isDefaultForPhase: true, color: '#94a3b8' },
];

const STAFF: UserRole[] = ['PLANNER', 'ADMIN'];
const CUSTOMER: UserRole[] = ['IMMO_AGENT', 'IMMO_ADMIN'];

/** Manual status changes; the engine's own moves (cancel on close, invoicing…) need no row. */
export const jobStatusTransitions: {
  from: string;
  to: string;
  roles: UserRole[];
  requiresPhoto?: boolean;
  requiresComment?: boolean;
  autoAfterWorkingDays?: number;
}[] = [
  { from: 'REQUESTED', to: 'PLANNED', roles: STAFF },
  { from: 'REQUESTED', to: 'CANCELLED', roles: STAFF, requiresComment: true },
  { from: 'REJECTED', to: 'PLANNED', roles: STAFF },
  { from: 'REJECTED', to: 'CANCELLED', roles: STAFF, requiresComment: true },
  { from: 'PLANNED', to: 'REQUESTED', roles: STAFF },
  { from: 'PLANNED', to: 'CANCELLED', roles: STAFF, requiresComment: true },
  { from: 'PLANNED', to: 'IN_PROGRESS', roles: ['INSTALLER', ...STAFF] },
  { from: 'IN_PROGRESS', to: 'PLANNED', roles: ['INSTALLER', ...STAFF], requiresComment: true },
  { from: 'IN_PROGRESS', to: 'FINISHED', roles: ['INSTALLER', ...STAFF], requiresPhoto: true },
  // ImmoBoost checks the photo…
  { from: 'FINISHED', to: 'VALIDATED', roles: STAFF },
  { from: 'FINISHED', to: 'REJECTED', roles: STAFF, requiresComment: true },
  // …then the customer accepts or asks for a change; no reaction in 5 working days = accepted.
  { from: 'VALIDATED', to: 'APPROVED', roles: [...CUSTOMER, 'ADMIN'], autoAfterWorkingDays: 5 },
  { from: 'VALIDATED', to: 'REJECTED', roles: [...CUSTOMER, 'ADMIN'], requiresComment: true },
];

export const projectStatuses: (Ref & { phase: ProjectPhase; isDefaultForPhase: boolean; color: string })[] = [
  { code: 'OPEN', label: l('Open', 'Ouvert', 'Open'), phase: 'OPEN', isDefaultForPhase: true, color: '#2563eb' },
  { code: 'DONE', label: l('Verkocht/verhuurd', 'Vendu/loué', 'Sold/rented'), phase: 'SIGNED', isDefaultForPhase: true, color: '#16a34a' },
  { code: 'CLOSING', label: l('Wordt afgesloten', 'En clôture', 'Closing'), phase: 'CLOSING', isDefaultForPhase: true, color: '#d97706' },
  { code: 'CLOSED', label: l('Afgesloten', 'Clôturé', 'Closed'), phase: 'CLOSED', isDefaultForPhase: true, color: '#334155' },
];

export const advertisementStates: (Ref & { phase: AdvertisementPhase; isDefaultForPhase: boolean; color: string })[] = [
  { code: 'REQUESTED', label: l('Aangevraagd', 'Demandé', 'Requested'), phase: 'REQUESTED', isDefaultForPhase: true, color: '#64748b' },
  { code: 'ACTIVE', label: l('Geplaatst', 'Installé', 'Installed'), phase: 'ACTIVE', isDefaultForPhase: true, color: '#16a34a' },
  { code: 'REMOVED', label: l('Verwijderd', 'Enlevé', 'Removed'), phase: 'REMOVED', isDefaultForPhase: true, color: '#334155' },
  { code: 'CANCELLED', label: l('Geannuleerd', 'Annulé', 'Cancelled'), phase: 'CANCELLED', isDefaultForPhase: true, color: '#94a3b8' },
];

/** Belgian public holidays. */
export const publicHolidays: { date: string; label: Labels }[] = [
  { date: '2026-12-25', label: l('Kerstmis', 'Noël', 'Christmas') },
  { date: '2027-01-01', label: l('Nieuwjaar', 'Nouvel An', "New Year's Day") },
  { date: '2027-03-29', label: l('Paasmaandag', 'Lundi de Pâques', 'Easter Monday') },
  { date: '2027-05-01', label: l('Dag van de Arbeid', 'Fête du Travail', 'Labour Day') },
  { date: '2027-05-06', label: l('O.L.H. Hemelvaart', 'Ascension', 'Ascension Day') },
  { date: '2027-05-17', label: l('Pinkstermaandag', 'Lundi de Pentecôte', 'Whit Monday') },
  { date: '2027-07-21', label: l('Nationale feestdag', 'Fête nationale', 'National Day') },
  { date: '2027-08-15', label: l('O.L.V. Hemelvaart', 'Assomption', 'Assumption Day') },
  { date: '2027-11-01', label: l('Allerheiligen', 'Toussaint', "All Saints' Day") },
  { date: '2027-11-11', label: l('Wapenstilstand', 'Armistice', 'Armistice Day') },
  { date: '2027-12-25', label: l('Kerstmis', 'Noël', 'Christmas') },
];
