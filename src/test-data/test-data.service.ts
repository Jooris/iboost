import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray } from 'drizzle-orm';
import { IMMO_ROLES, type Actor } from '../auth/actor.js';
import { matchCondition } from '../billboards/billboard-match.js';
import { MethodsService } from '../catalog/methods.service.js';
import type { Database } from '../db/database.js';
import { advertisementTypes, groundTypes, immoCompanies, items, purposes, realEstateTypes, urgencies, users } from '../db/schema.js';
import { ProjectsService } from '../projects/projects.service.js';
import type { GenerateTestData } from './test-data.schemas.js';

/** Towns in Flanders and Brussels, so the planner gets realistic travel times. */
const TOWNS = [
  { city: 'Antwerpen', postalCode: '2000', lat: 51.2194, lng: 4.4025 },
  { city: 'Gent', postalCode: '9000', lat: 51.0543, lng: 3.7174 },
  { city: 'Leuven', postalCode: '3000', lat: 50.8798, lng: 4.7005 },
  { city: 'Mechelen', postalCode: '2800', lat: 51.0259, lng: 4.4776 },
  { city: 'Brugge', postalCode: '8000', lat: 51.2093, lng: 3.2247 },
  { city: 'Hasselt', postalCode: '3500', lat: 50.9307, lng: 5.3325 },
  { city: 'Aalst', postalCode: '9300', lat: 50.9378, lng: 4.041 },
  { city: 'Kortrijk', postalCode: '8500', lat: 50.828, lng: 3.2649 },
  { city: 'Brussel', postalCode: '1000', lat: 50.8467, lng: 4.3525 },
  { city: 'Lier', postalCode: '2500', lat: 51.1313, lng: 4.5704 },
  { city: 'Turnhout', postalCode: '2300', lat: 51.3227, lng: 4.9447 },
  { city: 'Sint-Niklaas', postalCode: '9100', lat: 51.165, lng: 4.1437 },
  { city: 'Dendermonde', postalCode: '9200', lat: 51.0287, lng: 4.101 },
  { city: 'Vilvoorde', postalCode: '1800', lat: 50.9281, lng: 4.4245 },
  { city: 'Herentals', postalCode: '2200', lat: 51.1766, lng: 4.8325 },
];
const STREETS = ['Kerkstraat', 'Stationsstraat', 'Dorpsstraat', 'Molenstraat', 'Schoolstraat', 'Nieuwstraat', 'Kapelstraat', 'Beekstraat', 'Lindenlaan', 'Veldstraat'];
/** Common board sizes (width × height, cm). */
const SIZES: [number, number][] = [
  [60, 40],
  [80, 60],
  [100, 70],
  [120, 80],
];

/** Reference of every generated project, so they are easy to find (and to clean up). */
export const TEST_REFERENCE_PREFIX = 'TEST-';

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const between = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));
/** About ±1.5 km, so the stops of one town are not on the same spot. */
const jitter = () => (Math.random() - 0.5) * 0.03;

/**
 * TEMPORARY: random projects with advertisements, to have planning work while testing. Only when
 * TEST_DATA_ENABLED=true. It goes through ProjectsService, so the normal rules and the workflow
 * (which creates the installation jobs) apply.
 */
@Injectable()
export class TestDataService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly config: ConfigService,
    private readonly projects: ProjectsService,
    private readonly methods: MethodsService,
  ) {}

  get enabled(): boolean {
    return this.config.get<string>('TEST_DATA_ENABLED') === 'true';
  }

  async generate(actor: Actor, input: GenerateTestData) {
    if (!this.enabled) throw new NotFoundException();
    const agents = await this.agents(input.immoCompanyId);
    if (agents.length === 0) throw new BadRequestException('No immo company with an active agent to create projects for');
    const lists = await this.lists();

    let advertisementCount = 0;
    const projectIds: string[] = [];
    for (let i = 0; i < input.projects; i++) {
      const agent = pick(agents);
      const town = pick(TOWNS);
      const project = await this.projects.create(actor, {
        street: pick(STREETS),
        houseNumber: String(between(1, 250)),
        postalCode: town.postalCode,
        city: town.city,
        country: 'BE',
        location: { lat: town.lat + jitter(), lng: town.lng + jitter() },
        immoCompanyId: agent.immoCompanyId,
        responsibleAgentId: agent.id,
        reference: `${TEST_REFERENCE_PREFIX}${Date.now().toString(36).toUpperCase()}-${i + 1}`,
        purposeId: pick(lists.purposes),
        realEstateTypeId: pick(lists.realEstateTypes),
        urgencyId: pick(lists.urgencies),
      });
      projectIds.push(project.id);

      for (let a = between(1, 3); a > 0; a--) {
        await this.projects.addAdvertisement(actor, project.id, await this.advertisement(lists, project, agent.immoCompanyId));
        advertisementCount++;
      }
    }
    return { projects: projectIds.length, advertisements: advertisementCount, projectIds };
  }

  /** A standard advertisement: a common size, and a product and method that fit it when there are any. */
  private async advertisement(
    lists: Awaited<ReturnType<TestDataService['lists']>>,
    project: { purposeId: string; realEstateTypeId: string },
    immoCompanyId: string,
  ) {
    const typeId = pick(lists.advertisementTypes);
    const groundTypeId = lists.groundTypes.length > 0 ? pick(lists.groundTypes) : null;
    const [widthCm, heightCm] = pick(SIZES);
    const methods = await this.methods.suggest({
      advertisementTypeId: typeId,
      ...(groundTypeId && { groundTypeId }),
      realEstateTypeId: project.realEstateTypeId,
      widthCm,
      heightCm,
    });
    return {
      typeId,
      groundTypeId,
      widthCm,
      heightCm,
      methodId: methods.length > 0 ? pick(methods).id : null,
      billboardId: await this.billboard(typeId, project, immoCompanyId, [widthCm, heightCm]),
    };
  }

  /** A billboard that suits the advertisement; a generic test billboard of the company if it has none. */
  private async billboard(typeId: string, project: { purposeId: string; realEstateTypeId: string }, immoCompanyId: string, [widthCm, heightCm]: [number, number]) {
    const fits = await this.db
      .select({ id: items.id })
      .from(items)
      .where(matchCondition({ immoCompanyId, advertisementTypeId: typeId, purposeId: project.purposeId, realEstateTypeId: project.realEstateTypeId }));
    if (fits.length > 0) return pick(fits).id;
    const sku = `${TEST_REFERENCE_PREFIX}BB-${immoCompanyId.slice(0, 8)}-${typeId.slice(0, 8)}`;
    await this.db
      .insert(items)
      .values({ sku, name: 'Test billboard', kind: 'MATERIAL', isBillboard: true, immoCompanyId, advertisementTypeId: typeId, widthCm, heightCm })
      .onConflictDoUpdate({ target: items.sku, set: { active: true } });
    const [row] = await this.db.select({ id: items.id }).from(items).where(eq(items.sku, sku));
    return row.id;
  }

  /** Active agents of active immo companies (of the one asked for, if any). */
  private agents(immoCompanyId?: string) {
    return this.db
      .select({ id: users.id, immoCompanyId: immoCompanies.id })
      .from(users)
      .innerJoin(immoCompanies, eq(immoCompanies.id, users.immoCompanyId))
      .where(
        and(
          eq(users.active, true),
          inArray(users.role, [...IMMO_ROLES]),
          eq(immoCompanies.active, true),
          immoCompanyId ? eq(immoCompanies.id, immoCompanyId) : undefined,
        ),
      );
  }

  /** The ids of the active rows of each list the projects draw from. */
  private async lists() {
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
    const lists = {
      purposes: ids(await this.db.select({ id: purposes.id }).from(purposes).where(eq(purposes.active, true))),
      realEstateTypes: ids(await this.db.select({ id: realEstateTypes.id }).from(realEstateTypes).where(eq(realEstateTypes.active, true))),
      groundTypes: ids(await this.db.select({ id: groundTypes.id }).from(groundTypes).where(eq(groundTypes.active, true))),
      urgencies: ids(await this.db.select({ id: urgencies.id }).from(urgencies).where(eq(urgencies.active, true))),
      advertisementTypes: ids(await this.db.select({ id: advertisementTypes.id }).from(advertisementTypes).where(eq(advertisementTypes.active, true))),
    };
    for (const [name, values] of Object.entries(lists)) {
      if (values.length === 0 && name !== 'groundTypes') throw new BadRequestException(`The list ${name} has no active rows`);
    }
    return lists;
  }
}
