# ImmoBoost

Web application for ImmoBoost: placing, maintaining and removing advertising (billboards,
stickers, …) at real-estate sites for several immo companies, with planning for the installers.

- Domain model and workflow rules: [docs/domain.md](docs/domain.md)
- Database: tables, relations and diagrams in [docs/database.md](docs/database.md)
- Deployment with Docker and a Cloudflare Tunnel: [docs/deploy-home.md](docs/deploy-home.md)
- Automatic deployment with GitHub Actions: [docs/deploy-github-actions.md](docs/deploy-github-actions.md)
- Backend: NestJS 12 (ESM), PostgreSQL + PostGIS, Drizzle ORM

## Getting started

Requirements: Node.js (via nvm, LTS), Docker.

```bash
npm install
cp .env.example .env
npm run db:up          # PostgreSQL + PostGIS in Docker
npm run db:migrate     # create the tables
npm run db:seed        # default lists, statuses, urgencies, settings (only into empty tables)
npm run admin:create -- --email you@immoboost.be --first-name Jan --last-name Peeters
npm run start:dev      # http://localhost:3000/api
```

The planner works without a route server, using straight-line estimates. For real travel
times run `npm run routing:prepare` once and then `npm run routing:up`, and set `OSRM_URL`.

Address fields suggest addresses while typing, from Photon (OpenStreetMap search) on your own
server: run `npm run geocoding:prepare` once (downloads about 450 MB of Belgian addresses and
imports them; a few minutes) and then `npm run geocoding:up`, and set `PHOTON_URL`. Choosing a
suggestion fills in the address and puts the pin on the map, which can still be moved to where
the sign goes. Without Photon the fields are typed in full, as before. Refresh the addresses
now and then by running `geocoding:prepare` again and restarting Photon.

Photos are stored in `var/storage` in development; set `S3_BUCKET` (see `.env.example`) for
S3 or an S3-compatible store in production. They are private and served only through the API.

After an update that adds settings, run `npm run db:seed` again: it only adds what is missing.

`admin:create` makes the first ImmoBoost admin. After that, admins invite everyone else.

### Download and upload (JSON)

Every admin maintenance screen (users, companies, working hours, stock, warehouses & vans, billboards, items,
installation methods, lists, status rules, public holidays, prices, settings) has a
"Download & upload" card. The download is a JSON file (`GET /api/transfer/:screen`) whose rows refer
to other data by code, SKU, e-mail, name or license plate, never by database id, so a file can move
from one installation to another. An upload (`POST /api/transfer/:screen`, multipart `file`) is
first checked with `?dryRun=true`, which shows what is new and what changes; the import then
creates or updates every row in the file, all or nothing. Data not in the file is left alone; lists
inside a row (a method's grounds and materials, an installer's absences) are replaced. New users get
an invitation mail; a stock upload is booked as an inventory count.

Email goes through SMTP when `SMTP_URL` is set; for now that is a Gmail account with an app
password (see `.env.example`). Without it, mails are written to the server log, invitation
links included; the app refuses to start that way with `NODE_ENV=production`. A personal Gmail
account sends at most about 500 mails a day.

### Pushmeldingen

De plaatser krijgt een melding op zijn gsm als zijn gepubliceerde planning verandert of als er
een planning voor hem gepubliceerd wordt, ook als de app dicht is (Web Push, via het pakket
`web-push`). Daarvoor heeft de API een VAPID-sleutelpaar nodig. Maak het één keer aan:

```bash
npx web-push generate-vapid-keys
```

Zet de twee sleutels in `.env` als `VAPID_PUBLIC_KEY` en `VAPID_PRIVATE_KEY`, met
`VAPID_SUBJECT=mailto:…` (een adres waarop de pushdiensten je kunnen bereiken). Bewaar het paar:
met een nieuw paar werken de bestaande aanmeldingen niet meer en moet iedereen de meldingen
opnieuw aanzetten. Zonder sleutels start de app gewoon, zonder push; de log zegt dat één keer.

De plaatser zet de meldingen aan op "Mijn dag". Op een iPhone kan dat pas als de app op het
beginscherm staat (Delen → Zet op beginscherm). Meldingen werken alleen met de gebouwde app (de
service worker), niet met `npm run web:dev`. Wijzigingen worden gebundeld: de melding vertrekt
pas als de plannen van die plaatser een tijdje niet meer veranderen (instelling *Meldingen
bundelen*, standaard 2 minuten), behalve voor vandaag en morgen: die gaan meteen.

## Web app

`web/` is the React app (Vite, PWA), for immo companies, ImmoBoost's office and the installers
on their phones. In development it runs on http://localhost:5173 and passes `/api` on to the API
on port 3000, so both share one origin and the session cookie:

```bash
cd web && npm install && cd ..
npm run start:dev      # API
npm run web:dev        # web app
```

In production, the web app and the API share one origin, with `/api` routed to the API, and
`APP_URL` is that origin (used in email links and as the trusted origin for sign-in). Maps use
OpenStreetMap tiles. `docker-compose.prod.yml` runs it all in Docker behind a Cloudflare Tunnel:
see [docs/deploy-home.md](docs/deploy-home.md).

| Who | Screens |
| --- | --- |
| Immo agents / admins | projects (search, new with a pin on the map), project detail: advertising, requests, removal, sold/rented, closing; job review with photos (approve / reject) |
| Planner, admin | planning board (plan a period, review drafts on the map, publish; planning changes from installers), jobs by deadline, any job |
| Installer | my day (stops, loading list, navigation links; change the order, take work in or out, breaks, close the day), job: start, take photos, finish |

Administration (`/admin`), per role:

| Section | Who | What |
| --- | --- | --- |
| Users | admin; immo admin (own company) | invite, edit, deactivate, resend invitation or password link |
| Immo companies | admin; immo admin (own branding) | address, VAT, invoice e-mail, logo, brand colour, language |
| Working hours | admin, planner | weekly hours per installer (or the defaults), absences |
| Stock | admin, planner | levels per warehouse or van, movements, move stock, inventory count |
| Warehouses & vans | admin | addresses and map location, van capacity, which installer drives it |
| Items, installation methods | admin | catalogue with prices; methods with grounds, durations and bill of materials |
| Prices | admin | price list per job type × advertisement type: ImmoBoost default or per company, with validity dates |
| Invoicing | admin | all invoices; new draft from a company's approved work (untick what waits), take jobs off, issue, mark paid |
| Lists, status rules, public holidays, settings | admin | every configurable list (types, statuses, urgencies…), who may move a job between statuses, planning and invoicing settings |



| Command | What it does |
| --- | --- |
| `npm run start:dev` | API with reload |
| `npm test` | unit and database tests (PGlite with PostGIS, in memory) |
| `npm run test:e2e` | HTTP tests of the whole app (PGlite) |
| `npm run lint` | oxlint |
| `npm run web:dev` | web app with reload (http://localhost:5173) |
| `npm --prefix web test` | web app component tests |
| `npm run db:generate -- --name=<change>` | migration after a schema change in `src/db/schema.ts` (read the SQL before committing) |
| `npm run db:migrate` | apply migrations (run as a release step) |
| `npm run db:studio` | browse the database |
| `npm run routing:prepare` | download and prepare the road data for OSRM (needs Docker; a few minutes) |
| `npm run routing:up` | start the OSRM route server on port 5000 |
| `npm run geocoding:prepare` | download and import the Belgian addresses for Photon (needs Docker; a few minutes) |
| `npm run geocoding:up` | start the Photon address search on port 2322 |

## API

Everything is under `/api`. Sign-in sets an HttpOnly session cookie; every route needs it unless
marked public. Errors: 400 invalid input, 401 not signed in, 403 role not allowed, 404 not found
(also for another company's data), 409 refused by the workflow or a conflict.

| Route | Who | |
| --- | --- | --- |
| `POST /auth/sign-in`, `POST /auth/sign-out`, `GET /auth/me` | public / signed in | session |
| `POST /auth/password/forgot`, `POST /auth/password/set` | public | reset and invitation links |
| `GET /config` | signed in | all lists, status transitions, holidays, settings |
| `/config/lists/:list` (GET, POST, PATCH `/:id`, DELETE `/:id`) | admin | purposes, real-estate-types, ground-types, item-categories, advertisement-types, urgencies, job-types, job-statuses, project-statuses, advertisement-states |
| `/config/job-status-transitions`, `/config/public-holidays/:date`, `/config/settings/:key` | admin | |
| `GET /geocoding/status`, `GET /geocoding/search?q=` (optional `lang`, `limit`, `lat`, `lng`) | everyone signed in | address suggestions; 503 when Photon is not set up or down |
| `/immo-companies` | admin; immo admin (own branding) | |
| `/users`, `POST /users/:id/invite` | admin; immo admin (own company) | creating a user emails an invitation |
| `GET /projects?state=open\|closed\|all&q=&statusId=&cursor=` | immo users (own), office | paged, newest first |
| `POST /projects`, `PATCH /projects/:id`, `GET /projects/:id` | immo users, admin | detail includes advertisements and jobs |
| `POST /projects/:id/advertisements` | immo users, admin | adds an advertisement and requests its installation |
| `POST /advertisements/:id/requests` | immo users, admin | repair, change… (customer-requestable job types) |
| `POST /advertisements/:id/removal` | immo users, admin | |
| `POST /projects/:id/sign`, `POST /projects/:id/close` | immo users, admin | sold/rented (stickers); remove all and close |
| `GET /jobs?phases=&statusIds=&assignedInstallerId=&deadlineTo=` | all (scoped) | by deadline; `statusIds` (komma-gescheiden, OF) vervangt de standaard open fasen |
| `GET /jobs/:id`, `GET /jobs/:id/next-statuses`, `POST /jobs/:id/status` | all (scoped) | allowed changes are configured per role |
| `POST /jobs/:id/photos` (multipart: `photo`, optional `takenAt`, `lat`, `lng`) | installer (own job, in progress); planner, admin | JPEG, PNG, WebP, HEIC or AVIF, at most 20 MB, 20 per job |
| `GET /jobs/:id/photos/:photoId` | whoever sees the job | the image |
| `DELETE /jobs/:id/photos/:photoId` | installer (own photo, in progress); planner, admin | |
| `PUT /jobs/:id/items` | planner, admin | replace the materials/tools of a job not started yet |
| `GET /items`, `GET /items/:id` | signed in | immo users see active generic materials and their own company's |
| `POST /items`, `PATCH /items/:id` | admin | catalog (materials and tools) |
| `GET /installation-methods/suggest?advertisementTypeId=&groundTypeId=&realEstateTypeId=&widthCm=&heightCm=` | signed in | methods that fit, quickest first |
| `/installation-methods` (GET, POST, GET/PATCH `/:id`) | read: signed in; write: admin | with grounds, real-estate types and bill of materials |
| `/warehouses`, `/vans` (GET, POST, PATCH `/:id`) | read: office, installers; write: admin | each gets a stock location |
| `GET /stock/locations`, `GET /stock/levels`, `GET /stock/movements` | office, installers | |
| `POST /stock/movements` | office, installers | installers only between a warehouse and their own van |
| `POST /stock/counts` | planner, admin | books the difference with a counted quantity |
| `/installers/:id/work-schedule` (GET, PUT) | read: office, the installer; write: planner, admin | weekly hours; empty = default hours on working weekdays |
| `/installers/:id/absences` (GET, POST, DELETE `/:absenceId`) | read: office, the installer; write: planner, admin | days off |
| `POST /planning/runs` `{ from, to, installerIds? }` | planner, admin | plans open jobs into draft day plans (replaces the drafts of that period) |
| `GET /day-plans?from=&to=&installerId=&status=`, `GET /day-plans/:id` | office; installers (own, published) | stops, jobs, loads |
| `POST /day-plans/:id/publish`, `POST /day-plans/:id/unpublish`, `DELETE /day-plans/:id` | planner, admin | publishing moves the jobs to *Planned* |
| `GET /day-plans/:id/suggestions` | installer (own published day), planner, admin | open work near the day's route, most urgent and closest first, with where it fits best |
| `POST /day-plans/:id/moves` `{ routeStopId, position }` or `{ jobIds, position? }`, `DELETE /day-plans/:id/stops/:stopId` | installer (own published day, from today), planner, admin | change the order, take work in, take a visit out |
| `POST /day-plans/:id/breaks` `{ afterStopId, minutes }`, `DELETE /day-plans/:id/breaks/:breakId` | installer (own), planner, admin | breaks; the day is driven again |
| `POST /day-plans/:id/close` `{ note? }` | installer (own), planner, admin | close the working day; open work goes back to be planned, the planners are notified |
| `GET /planning/changes?all=`, `POST /planning/changes/:id/reviewed` | planner, admin | work installers left open, took in or took out, with the day to review |
| `GET /jobs/:id/log`, `POST /jobs/:id/comments` `{ body }` | planner, admin; installer (own jobs) | ImmoBoost's internal comments on a job, in its full log with every status step |
| `GET /projects/:id/log`, `POST /projects/:id/comments` `{ body, jobId? }` | planner, admin | the same for a project and all its jobs; a comment may be about one job |
| `PATCH /users/me` `{ phone?, locale? }` | signed in | everyone keeps their own phone number |
| `GET /push/public-key` | signed in | VAPID public key, `null` without push on the server |
| `POST /push/subscriptions` (a `PushSubscription`), `DELETE /push/subscriptions` `{ endpoint }` | signed in (own devices) | turn push notifications on or off for this browser; someone else's: 404 |
| `GET /price-list`, `POST /price-list`, `PATCH /price-list/:id`, `DELETE /price-list/:id` | admin | prices in euro cents excl. VAT; `immoCompanyId: null` is the default |
| `GET /invoices?immoCompanyId=&status=`, `GET /invoices/:id` | admin; immo users (own company, issued and paid only) | invoices with totals; one with its lines |
| `GET /invoices/uninvoiced?immoCompanyId=` | admin; immo users (own company) | approved jobs on no issued invoice yet, with their price (admins also see which draft they are on) |
| `POST /invoices` `{ immoCompanyId, jobIds }`, `POST /invoices/:id/jobs` `{ jobIds }`, `DELETE /invoices/:id/jobs/:jobId`, `DELETE /invoices/:id` | admin | make and change a draft; 409 for a job of another company, not approved or already on an invoice |
| `POST /invoices/:id/issue`, `POST /invoices/:id/paid` | admin | issuing numbers the invoice and moves its jobs to *Closed (invoiced)* |

Phone numbers: every user sets their own (the 📞 line under their name in the menu). The job and
project pages carry call buttons (`contacts` in `GET /jobs/:id` and `GET /projects/:id`): ImmoBoost
staff call who requested the work and the project's agent; the customer calls the installer
assigned to the work and the planner who planned it (or else a planner). Only people with a number.

The customer sees prices on their jobs (project page, job page, approvals) and a *Facturen* page with what is still to be invoiced and their invoices.
