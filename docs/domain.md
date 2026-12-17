# ImmoBoost – domain model

ImmoBoost installs, maintains and removes advertising (billboards, stickers, …) at real-estate
sites for several real-estate ("immo") companies. This document is the reference for the data
model and the workflow rules. Items marked **Assumption** are still to be confirmed. The tables and their relations are drawn in [database.md](database.md).

## Principle: configuration is data

Every type, status, urgency, label, allowed status change and setting is a row in the database,
managed in the app (by `ADMIN` users). Nothing about them is assumed in the source code.

The code implements a small, fixed set of **behaviours**, and each configurable row points to one:

| Configurable (data) | Points to behaviour (code) |
| --- | --- |
| Job statuses | a **job phase**: `REQUESTED`, `PLANNED`, `IN_PROGRESS`, `WORK_DONE`, `ACCEPTED`, `INVOICED`, `CANCELLED` |
| Job types | a **job effect**: `INSTALL`, `SERVICE`, `STICKER`, `REMOVE` |
| Project statuses | a **project phase**: `OPEN`, `SIGNED`, `CLOSING`, `CLOSED` |
| Advertisement states | an **advertisement phase**: `REQUESTED`, `ACTIVE`, `REMOVED`, `CANCELLED` |

Several statuses may share a phase (e.g. *Finished* and *Validated* are both `WORK_DONE`). When
the engine itself moves something (e.g. cancels a job because the project closes) it uses the
status marked **default for that phase**, or the job type marked **default for that effect**.
Codes and translated labels (nl/fr/en) are free to change.

Purely configurable lists, with no behaviour: purposes, real-estate types, ground types,
advertisement types (with their *sticker applicable* flag), item categories, urgencies (rank,
deadline, surcharge), public holidays, and settings (time zone, working weekdays, VAT, invoice
period, payment term, default working hours, and the planner's costs and time limit).

Still fixed in code: user roles (they carry permissions), UI languages, and technical states
that are not business vocabulary (item kind material/tool, stock location kinds, day-plan and
invoice states).

New installations get default data from `src/db/seed/defaults.ts` (`npm run db:seed`). The seed
only fills empty tables, so it never overwrites or restores anything changed in the app.

## Actors (user roles)

| Role | Belongs to | Can |
| --- | --- | --- |
| `IMMO_AGENT` | an immo company | create projects, add/remove advertisements, request repairs/changes, approve or reject finished work, mark project signed, request closing; sees only their own company's data |
| `IMMO_ADMIN` | an immo company | as agent, plus manage the company's users and branding |
| `PLANNER` | ImmoBoost | sees all jobs, plans installer days, validates finished work |
| `INSTALLER` | ImmoBoost | sees own day plan and van load, executes jobs, uploads photos |
| `ADMIN` | ImmoBoost | everything, including all configuration, catalog, prices, stock, invoicing |

Every user has a locale: `nl`, `fr` or `en`.

## Core entities

```
ImmoCompany ──< User (agents)
     │
     ├──< Project ──< Advertisement ──< Job ──< JobItem / JobPhoto / JobStatusHistory
     │        (address, purpose,          (type, status, urgency, deadline,
     │         real-estate type,           assigned installer)
     │         urgency, status)
     ├──< Item (company-branded materials: panels, stickers)
     ├──< UrgencyOverride, PriceListEntry
     └──< Invoice ──< InvoiceLine

Item (catalog: materials + tools) ──< StockLevel >── StockLocation (warehouse | van | project site)
InstallationMethod ──< MethodItem (bill of materials + tools), MethodGroundType, MethodRealEstateType
Installer (User) ── Van (home base, capacity, stock location) ──< WorkSchedule, Absence
DayPlan (installer, date) ──< RouteStop (start | job | warehouse | end) ──< RouteStopJob, RouteStopLoad
```

### Project
A site where advertising is placed, defined by its **address** (geocoded to a point).
Fields: immo company, responsible agent, purpose, real-estate type, urgency, status, reference.

Default project statuses: *Open* (`OPEN`) → *Sold/rented* (`SIGNED`) → *Closing* (`CLOSING`) →
*Closed* (`CLOSED`). `OPEN` → `CLOSING` is also allowed (e.g. mandate withdrawn).

### Advertisement
One piece of advertising on a project: type, branded product (catalog item), installation
method, ground, size and mounting height, purpose (defaults to the project's) and urgency
(defaults to the project's).

Its **state** is the physical object: *Requested* (not on site yet) → *Installed* (`ACTIVE`) →
*Removed*; or *Cancelled* if it never got installed. `hasSignedSticker` records the
sold/rented sticker.

What the immo company sees per advertisement is its state **plus the status of its open job**,
e.g. "Repair – planned".

### Billboard
The board an advertisement puts on site. **Every new advertisement needs one**: it becomes the
advertisement's product, so the installation brings it and the removal brings it back.

A billboard always belongs to one immo company (the customer). It may be specific to an
advertisement type (billboard, banner…), a purpose (for sale, for rent…) and a real-estate type
(house, apartment…), or generic (empty) in any of them. It has a size (standard sizes or a custom
one), a picture, and is active or inactive. When an agent adds an advertisement, they pick one of
the **active** billboards of their company that suit the advertisement's type, its purpose and the
project's real-estate type (`GET /billboards/matching`); with none, the advertisement can't be
saved (400 from the API, a warning and a disabled button in the app).

A billboard is a catalog item with `is_billboard` set (plus `real_estate_type_id` and its picture),
so stock, van loads, the planner and job materials treat it like any other material. Admins manage
billboards on their own screen (`/billboards`), not under items: an overview (active ones by
default; filters on customer, type, purpose and real-estate type) with their stock in warehouses,
vans and on site, create (picture asked), edit, and stock changes (new boards into a warehouse, a
move or write-off, a count). A billboard can be **deleted only when no job, in any status, uses
it** (its stock and stock history go with it); one in use can only be made inactive (409).

The installer's **My day** lists the billboards to have in the van for the day's jobs, with what
the van holds now and what is still to load, and the ones coming back from removals
(`GET /day-plans/:id/billboards`); each job shows its billboard's picture, on the day and on the job.

### Installation method
How an advertisement is mounted: the advertisement type it is for, the grounds and real-estate
types it suits, maximum size, durations (install, remove, service), its bill of materials
(concrete blocks, posts, screws, …) with which items come back on removal, and the tools it
needs. ImmoBoost maintains the methods; the app suggests matching ones from ground, size, height
and real-estate type, and the agent picks one.

### Job
A unit of work at a site, always linked to one advertisement. Default job types:

| Type | Effect | Requestable by the customer |
| --- | --- | --- |
| Installation | `INSTALL` (default) | no – created when an advertisement is added |
| Repair | `SERVICE` (default) | yes |
| Change | `SERVICE` | yes |
| Sold/rented sticker | `STICKER` (default) | no – created when the project is signed |
| Removal | `REMOVE` (default) | no – created by a removal or close request |

Default job statuses and who moves them:

| Status | Phase | Meaning |
| --- | --- | --- |
| Requested | `REQUESTED` | waiting to be planned |
| Planned | `PLANNED` | in an installer's day plan |
| In progress | `IN_PROGRESS` | installer on site |
| Finished | `WORK_DONE` | installer marked it done, with a photo |
| Validated | `WORK_DONE` | ImmoBoost checked the photo |
| Approved | `ACCEPTED` | the customer accepted the work; ready to invoice |
| Rejected | `REQUESTED` | change required: back in the planner's list to be redone |
| Closed (invoiced) | `INVOICED` | on an issued invoice |
| Cancelled | `CANCELLED` | |

```
Requested ─► Planned ─► In progress ─► Finished ─► Validated ─► Approved ─► Closed
   ▲  │         │  ▲         │            │           │
   │  └─► Cancelled ◄┘       └─► Planned   └─► Rejected ◄┘
   └──────────────────────────────────────────────┘ (Rejected ─► Planned)
```

Allowed changes are configured as **transitions** (from status, to status, allowed roles,
photo required, comment required, and optionally *automatic after N working days*). The defaults:

| From → to | Who | Requires |
| --- | --- | --- |
| Requested → Planned, Planned → Requested, Rejected → Planned | planner, admin | |
| Requested/Planned/Rejected → Cancelled | planner, admin | comment |
| Planned → In progress | installer, planner, admin | |
| In progress → Planned (couldn't finish) | installer, planner, admin | comment |
| In progress → Finished | installer, planner, admin | photo |
| Finished → Validated | planner, admin | |
| Finished → Rejected | planner, admin | comment |
| Validated → Approved | immo agent/admin, admin; **automatically after 5 working days** without a reaction | |
| Validated → Rejected | immo agent/admin, admin | comment |

Approved → Closed happens when an invoice is issued, not by hand.

An **automatic transition** is made by the app (checked every hour) once a job has been the
configured number of working days in the from-status, counted with the working weekdays and
public holidays. If several automatic transitions leave the same status, the shortest wait wins.

Every status change is kept in the job's status history (who, when, comment, and whether it was
automatic). The job's **event log** shows each step with the name of the person who made it (or
"ImmoBoost app" for the engine's own moves), the remark, and the photos taken during that step.

A job may depend on another job (e.g. a sticker on a billboard whose installation isn't done
yet); it can't be planned before, or earlier in the day than, its dependency.

Each job lists the **materials to bring** (`OUT`) and the **materials to bring back** (`IN`),
plus the **tools** needed, derived from the advertisement when the job is created (the planner
can adjust them):

| Job effect | Brings (OUT) | Brings back (IN) |
| --- | --- | --- |
| `INSTALL` | the product (panel…), the method's materials and tools | |
| `SERVICE` | the method's tools | |
| `STICKER` | the company's sold/rented sticker for the purpose, in the company's language if there is one | |
| `REMOVE` | the method's tools | the product, and the method's materials marked *returned on removal* |

**What was really used.** When the installer finishes the work ("Done", `IN_PROGRESS` →
`WORK_DONE`) on a job with materials, they first confirm a checklist filled in with the plan:
each material used/placed (`OUT`) and brought back (`IN`), with its quantity, unticked = not
used (0), plus materials from the catalog that weren't planned (generic ones and the job's
company's). The status change carries that complete list (`usedItems`); it is refused (400) on
any other move, for tools, and for another company's branded material. The confirmed quantity
is kept next to the planned one (`job_items.used_quantity`); a material that wasn't planned gets
a line with a planned quantity of 0. A move without a list (an automatic transition, the office
setting "Done") keeps the plan. The office sees *Planned* beside *Used* on the job, the review
page marks a job whose materials deviate, and the log tells the differences at the "Done" step.

The estimated duration is the job type's fixed duration if it has one, otherwise the method's
install/remove/service time, otherwise the *default job duration* setting.

Installers only see and change the jobs assigned to them.

**Photos** show the work on site. The installer takes them while the job is in progress (the
*Finished* transition requires one by default), with when and where they were taken. The office
can add or remove photos until the job is invoiced. Everyone who sees the job sees its photos:
the immo company approves or rejects the work from them. The file type is checked from the
file's content; photos are private and only served through the app.

**Comments.** ImmoBoost's staff talk about a project or a job in comments (`comments`), which
the immo company never sees: the office on every project and job, an installer on the jobs
assigned to them. They are shown in the **full log**: every comment and every status step (who,
when, remark), oldest first; a project's log covers all its jobs, and a comment on a project may
be about one of its jobs.

### Urgency → deadline and price

Each urgency has a rank, a deadline in working days and a price surcharge; a company can have its
own deadline and surcharge per urgency. Working days follow the *working weekdays* setting and
the public holidays table, counted in the configured time zone. Defaults:

| Urgency | Deadline (working days after request) | Surcharge |
| --- | --- | --- |
| Low | 10 | −10 % |
| Normal (default) | 5 | 0 % |
| High | 2 | +25 % |
| Urgent | 1 | +50 % |

## Workflow rules

| Trigger | Effect |
| --- | --- |
| Advertisement added (project `OPEN`) | job of the default `INSTALL` type, urgency = advertisement urgency (default: project urgency) |
| Customer request (repair, change, …) | job of the chosen customer-requestable type, on an `ACTIVE` advertisement that is not being removed; one open job per type per advertisement |
| Removal of one advertisement | not-started work on it is cancelled; `ACTIVE` → `REMOVE` job (after any work in progress); `REQUESTED` with no install in progress → advertisement cancelled |
| Project → `SIGNED` | `STICKER` job for every `ACTIVE` or `REQUESTED` advertisement whose type has *sticker applicable* and that has no sticker yet; for a `REQUESTED` one, the sticker job depends on the install job |
| Project → `CLOSING` | removal (as above) of every advertisement; if nothing needs removing, the project goes straight to `CLOSED` |
| Job `IN_PROGRESS` → `WORK_DONE` | apply the job type's effect: `INSTALL` → advertisement `ACTIVE`, materials van → site; `STICKER` → `hasSignedSticker`; `REMOVE` → advertisement `REMOVED`, returnable materials site → van |
| Only open install of a `REQUESTED` advertisement cancelled | advertisement `CANCELLED` |
| No advertisement left on site and no open work on a `CLOSING` project | project `CLOSED` |

Review steps (*Validated*, *Approved*, *Rejected*) don't change the advertisement. Redoing
rejected work applies the effect again, which changes nothing a second time.

Cancelling a planned job removes it from the day plan; the planner is notified.

## Stock

Items are **materials** (consumed or placed on site) or **tools** (stay with the van), grouped in
configurable categories. Materials are **generic** (concrete blocks, wood, screws) or **branded**
(belong to one immo company: panels, stickers in its house style, purpose and language; one item
per company/purpose/language is marked as the *sold/rented sticker*).

Stock is kept per **location**: the warehouse, each van, and each project site (what is
standing there now, so a removal knows what to bring back). Every change is a
**stock movement** (from, to, item, quantity, job, reason), so levels can be audited.

Each item has volume (litres) and weight (kg); each van has a maximum load volume and payload.

Booking rules:

- **Manual movements** (purchase into a warehouse, loading/unloading a van, write-off) can never
  take more than a location holds. Installers may only move between a warehouse and their own van.
- **Inventory count**: the planner enters the counted quantity; the difference is booked as a
  movement from/to nowhere with reason *Inventory count*.
- **Job execution** (`IN_PROGRESS` → `WORK_DONE`), booked once per job, materials only (tools stay
  in the van): `INSTALL` moves the `OUT` materials van → site; other effects consume them
  (van → nowhere); the `IN` materials go site → van. The quantities are what the installer
  confirmed when finishing (`used_quantity`), else the plan; a line of 0 books nothing. If the
  work is redone, a new confirmation is stored but not booked again. These bookings may make a van go negative
  (the installer brought something that was never booked); a count corrects it. If the installer
  has no van, nothing is booked and a warning is logged.
- The planner can change a job's materials while it is not started yet.

## Planning

The planner runs for a period (at most 31 days, from today) and makes **draft day plans**: for
each installer and day, the stops in order (start at home, warehouse visits, jobs, back home)
with arrival times, and what to load or unload at each warehouse. Jobs at the same project
on the same day are one stop.

What it plans: every job in the `REQUESTED` phase (new and rejected work) that has a location,
except jobs already in another draft. Days that already have a published plan are left alone.

Availability: the installer's weekly schedule (or the *default workday* hours on working
weekdays if they have none), minus absences and public holidays. With split shifts the day
runs from the first start to the last end. An installer needs an active van with a home base.

Constraints:

- the working day: leave home at the start, be back by the end;
- the van: its contents are simulated through the days, starting from its current stock.
  Before a job whose materials aren't in the van, or whose returned materials wouldn't fit,
  it goes to the warehouse least out of the way, unloads what the rest of the day doesn't need
  (never below the van's current stock) and loads for as many next jobs as fit (volume and
  payload). A job that doesn't fit in any van, even alone, isn't planned;
- dependencies: a job comes after the job it depends on, later in the same route or on a
  later day (the same day in another van doesn't count, since its timing can't be guaranteed).

It minimises, in this order of weight: lateness (days after the deadline × urgency level × the
*late day cost* setting), jobs left out (the *unplanned cost* setting plus their lateness after
the period), and driving time. Travel times come from the OSRM server, or straight-line
estimates when none is configured. The search runs for *planning time limit* seconds.

The result lists the jobs it couldn't plan, with the reason: no location, doesn't fit in a
van, waits for a job that isn't planned, or not enough working time.

The planner reviews the drafts and **publishes** them: the jobs move to the default `PLANNED`
status (through the configured transitions) and are assigned to the installer, who then sees
the plan. A published plan can be taken back to draft as long as none of its work has started;
its jobs go back to the default `REQUESTED` status. Running the planner again replaces the
drafts of that period (changes by hand to drafts included).

### Changing plans by hand

The planner has the last word: drafts and published plans can be changed by hand.

- **Move a stop** (`POST /planning/moves` with `routeStopId`): to another place in the same
  day, another day and/or another installer. All jobs of the stop go along; the stop keeps its
  id. `position` is the 0-based place among the job stops of the target plan, counted without
  the stop being moved.
- **Plan open jobs** (`POST /planning/moves` with `jobIds`): jobs in the `REQUESTED` phase that
  are in no plan, all at one project, become one stop at the chosen place.
- **Take a stop out** (`DELETE /planning/stops/:id`): its jobs are to be planned again.

Every changed day is driven again in its new order: planned times, driving from the stop
before, warehouse visits, loads and the plan's totals. A plan left without job stops is removed.
A day without a plan gets a new one: published when the stop came from a published plan (its
jobs stay planned and communicated), a draft otherwise.

**Warnings, not refusals.** The change is worked out first. Each problem is a warning with a
fixed code and its numbers, for a translated text:

| Code | Meaning |
| --- | --- |
| `DAY_TOO_LONG` | back home after the working hours (`minutesLate`) |
| `VAN_OVER_CAPACITY` | the load doesn't fit in the van (`excessLiters`, `excessKg`, at its fullest) |
| `NOT_WORKING` | the installer doesn't work that weekday (the day is driven in the default hours) |
| `ABSENT` | the installer is absent that day |
| `HOLIDAY` | public holiday |
| `DEADLINE` | a moved job comes after its deadline (`jobId`, `deadline`, `daysLate`) |
| `PUBLISHED_PLAN` | published plans change (`plans`: installer and date of each); the installers are notified |

The day warnings are those of the day the stop lands in. Without `force` and with warnings,
nothing is saved and the answer is 409 with `{ warnings }`; with `force: true` (or
`?force=true`), or without warnings, the change is saved and the answer is the changed day
plans, the ids of removed plans and the warnings. A day plan keeps the day warnings of its last
change by hand (`warnings`, shown again after a reload); a planning run starts it empty.

It is refused (409) only when nothing can be saved or the work is under way: work at the stop
has started (a job past planned, or arrived), a place before a stop whose work has started, a
plan that is done, an installer without a van (or a van without home base), a cancelled job or
one that is no longer to be planned, and days before today.

**Jobs follow the plan they are in**: in a published plan they get the default `PLANNED` status
(through the configured transitions), the installer and the date; in a draft, or taken out,
they go back to the default `REQUESTED` status, without installer or date.

**Published plans record what changed**, for the installer's notification: the plan's
`changed_at`, and in `day_plan_changes` a row per stop added, removed, or moved in time or
order. After the change is saved, a `DayPlanChanged` event (`day-plan.changed`) goes out per
published plan, with the installer, the date and the changes. That event is the one place "the
plan changed" comes from. Publishing a plan sends `DayPlanPublished` (`day-plan.published`).

**De plaatser krijgt een pushmelding** op zijn gsm bij allebei (`src/notifications`), op elk
toestel waarop hij meldingen aanzette (`push_subscriptions`, Web Push met VAPID). De melding
wacht tot de plannen van die plaatser `pushBundleSeconds` lang (standaard 120) niet meer
veranderen, zodat een planner die vijf stops verschuift één melding geeft; een wijziging voor
vandaag of morgen vertrekt meteen. Eén melding per dag, in de taal van de plaatser: "Planning
gewijzigd" + "Maandag 14/12: 1 stop erbij, 1 eraf" (de wijzigingen samengevoegd zoals
hieronder), of "Nieuwe planning" + "Je planning voor maandag 14/12 staat klaar". De `tag` is per
dag, zodat een nieuwere melding de oude op de gsm vervangt; een tik erop opent "Mijn dag" op die
datum. Een toestel waarvan de pushdienst zegt dat het weg is (404, 410), wordt verwijderd. Het
versturen gebeurt na de transactie en los ervan: een fout laat de planning nooit mislukken.

**The installer sees it in the app** until they confirm it. `GET /day-plans` gives each plan
`installerSeenAt` and `unseenChanges`: the changes made after the installer last confirmed
(all of them if never), folded into one per stop (added then moved is still added, added then
taken out again is nothing) with the stop's address. On "My day" a notice lists them ("New:
Kerkstraat 12, 9000 Gent at 10:30", "Gone: Stationslaan 4, …") with a **Seen** button
(`POST /day-plans/:id/seen`, only the plan's own installer; another installer gets 404), and
the stops added or moved carry a tag. The menu counts the plans from today on with unseen
changes. The page fetches again on focus and every two minutes. The planner's column head shows
"Not seen yet", or who saw it when. A plan taken away whole (its last stop taken out) is simply
gone from the installer's list.

### The installer's own day ("My day")

The installer may change their own published day from today on (the office may do the same on
any plan, through the same routes):

- **Take work in** (`POST /day-plans/:id/moves` with `jobIds`): `GET /day-plans/:id/suggestions`
  lists open work (`REQUESTED`, in no plan, with a location) per project, the best first: each
  urgency rank, and a deadline that is due (2) or tomorrow (1), weighs as much as 5 km of
  straight-line distance to the day's route (home and visits). Each suggestion says where it fits
  best (the place that adds the least straight-line driving, after any started work); that place
  is used when the move gives none.
- **Change the order** (`POST /day-plans/:id/moves` with `routeStopId` and `position`).
- **Take a visit out** (`DELETE /day-plans/:id/stops/:stopId`): its jobs are to be planned again.
- **Breaks** (`POST /day-plans/:id/breaks` `{ afterStopId, minutes }`, `DELETE
  /day-plans/:id/breaks/:breakId`): kept in `day_plans.breaks` and driven as a `BREAK` stop where
  the van is, after the visit it follows (wherever that visit moves; it goes when the visit leaves
  the day). Planning runs start without breaks.
- **Close the day** (`POST /day-plans/:id/close` `{ note? }`, from that day on, also for a day
  forgotten earlier): work still planned or in progress goes back to the default `REQUESTED`
  status (the note in its history), off the route, and the plan is `DONE`.

The installer's own changes go through the same engine as the planner's (times, driving, loads,
warnings), but status moves are made on their behalf, not through the planner's transitions, and
they are not announced to the installer as changes. Work taken out or left open gets
`jobs.returned_from_date` (shown in its own colour in "To plan"), cleared when it is planned again.

**Planning changes.** Work an installer took in, took out, or left open when closing the day is
listed for the planner (`planning_changes`, `GET /planning/changes`) with the day planning to
review because of it: the day itself for work taken in, otherwise the installer's next day plan
(or next working day). `POST /planning/changes/:id/reviewed` takes it off the list. Closing a day
sends `DayPlanClosed` (`day-plan.closed`); the planners get a push notification ("Jan Peeters
sloot de werkdag af" + "2 taken niet af, terug bij in te plannen. Bekijk de planning van dinsdag
15/12."), whose tap opens the planning on that day. Publishing a plan already notifies the
installer to review it (see above).

Van contents at the start of a changed day are the van's stock now (as for a planning run's
first day). Not yet: checking warehouse stock against the loads.

## Invoicing

Prices per immo company: per job type × advertisement type (with ImmoBoost defaults for
companies without their own price), plus the urgency surcharge, plus billable materials (the
**planned** `OUT` quantities; what the installer confirmed is not billed yet, and a material they
added without it being planned is not billed).
A price-list entry is valid from a date (and optionally until one); a job is priced at its planned
day (or the day it was requested), the company's own price before the default and the latest
starting one first. Installers don't see prices.

An admin makes an invoice per immo company, usually once per invoice period (setting; default
monthly): a **draft** with the company's jobs in the `ACCEPTED` phase that are on no other invoice,
all ticked; jobs can be left out or taken off the draft again, and a job without a price can't be
added. **Issuing** numbers it (`YYYY-0001`, gapless per year), sets the due date and moves its jobs
to the default `INVOICED` status; after that it can't change, only be marked **paid**. Lines are
stored with their prices (a line for the work with its urgency surcharge, one per billable
material), so later price changes don't touch issued invoices. The immo company sees its issued
invoices and the approved work still to be invoiced, never drafts. Amounts are stored in euro
cents; the VAT rate and payment term are settings (default 21 %, 30 days).

Work the customer doesn't react to is approved automatically after 5 working days (see
*Job*), so it doesn't hold up invoicing.

## Nightly jobs

Every night when the day is over (00:00 in the configured time zone) three jobs run by themselves,
for the day that just ended:

- **Publish concepts**: every draft day plan for the new day that the planner didn't publish is
  published, as if the planner did it.
- **Return open work**: every published day up to that day the installer didn't close is closed
  for them: work not done goes back to be planned (as when the installer closes the day) and is
  listed in the planner's planning changes.
- **Check payments**: the CODA inbox is read, and every bank payment recorded since the previous
  check is reported: paid for the invoice's amount, another amount (deviating), or no invoice
  found. The hourly inbox pickup keeps running too.

Each run is logged with what it did (`nightly_runs`), in the admin screen *Nightly jobs*, where an
admin can also run a job at once. A scheduled job runs once per night (also with several app
instances); after a restart it catches up until 06:00, later it waits for the next night. Changes
it makes are recorded as made by the app (no person).
