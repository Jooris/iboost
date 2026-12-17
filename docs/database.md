# ImmoBoost – database

PostgreSQL 17 with PostGIS. The schema is defined in [`src/db/schema.ts`](../src/db/schema.ts) (Drizzle) and created by the migrations in [`drizzle/`](../drizzle); what the entities mean is in [domain.md](domain.md). The diagrams on this page were generated from a migrated database.

44 tables, 81 foreign keys.

## Conventions

- Keys are UUIDs (`id`); link tables are keyed by the pair they link. Settings are keyed by name, public holidays by date.
- `created_at` / `updated_at` are `timestamptz`; calendar days (deadlines, plan dates, absences) are `date`, in the time zone from `settings`.
- Money is in whole cents (`*_cents`).
- Texts users see in three languages are JSON: `{"nl": "…", "fr": "…", "en": "…"}`.
- Map locations are PostGIS points in WGS 84 (SRID 4326).
- Deleting a parent deletes its children only where they are part of it (a job's photos, history and materials; a day plan's stops; a method's materials; a user's sessions, links, hours and absences; a company's urgency overrides; an invoice's lines). Everything else refuses the delete while it is in use.

**Reading the diagrams:** `PK` key, `FK` refers to another table, `UK` unique. "optional" columns may be empty. "to …" names the table a key refers to when that table is in another section. A line is labelled with the referring column; `||` exactly one, `|o` zero or one, `o{` zero or more, `o|` zero or one (a unique reference).

## Overview

The main tables and how they connect (columns in the sections below).

```mermaid
erDiagram
    users ||--o{ advertisements : created_by_id
    installation_methods |o--o{ advertisements : method_id
    items |o--o{ advertisements : product_item_id
    projects ||--o{ advertisements : project_id
    users ||--o{ day_plans : installer_id
    vans ||--o{ day_plans : van_id
    invoices ||--o{ invoice_lines : invoice_id
    items |o--o{ invoice_lines : item_id
    jobs |o--o{ invoice_lines : job_id
    immo_companies ||--o{ invoices : immo_company_id
    immo_companies |o--o{ items : immo_company_id
    advertisements ||--o{ jobs : advertisement_id
    users |o--o{ jobs : assigned_installer_id
    jobs |o--o{ jobs : depends_on_job_id
    invoice_lines |o--o{ jobs : invoice_line_id
    projects ||--o{ jobs : project_id
    users ||--o{ jobs : requested_by_id
    job_statuses ||--o{ jobs : status_id
    job_types ||--o{ jobs : type_id
    users ||--o{ projects : created_by_id
    immo_companies ||--o{ projects : immo_company_id
    users ||--o{ projects : responsible_agent_id
    day_plans ||--o{ route_stops : day_plan_id
    projects |o--o{ route_stops : project_id
    warehouses |o--o{ route_stops : warehouse_id
    projects |o--o| stock_locations : project_id
    vans |o--o| stock_locations : van_id
    warehouses |o--o| stock_locations : warehouse_id
    stock_locations |o--o{ stock_movements : from_location_id
    items ||--o{ stock_movements : item_id
    jobs |o--o{ stock_movements : job_id
    users |o--o{ stock_movements : performed_by_id
    stock_locations |o--o{ stock_movements : to_location_id
    immo_companies |o--o{ users : immo_company_id
    users |o--o| vans : installer_id
```

## Companies, users and sign-in

Immo companies and everyone who signs in, with their sessions, one-time e-mail links (invitation, password reset) and, for installers, working hours and absences.

```mermaid
erDiagram
    users ||--o{ absences : installer_id
    immo_companies |o--o{ users : immo_company_id
    users ||--o{ work_schedules : installer_id
    users ||--o{ auth_email_tokens : user_id
    users ||--o{ auth_sessions : user_id
    users ||--o{ push_subscriptions : user_id
    immo_companies {
        uuid id PK
        text name
        text vat_number UK "optional"
        text billing_email "optional"
        text street
        text house_number
        text box "optional"
        text postal_code
        text city
        text country
        point location "optional"
        text logo_url "optional"
        text brand_color "optional"
        locale default_locale
        boolean active
        timestamptz created_at
        timestamptz updated_at
    }
    users {
        uuid id PK
        text email UK
        text first_name
        text last_name
        text phone "optional"
        user_role role
        locale locale
        uuid immo_company_id FK "optional"
        boolean active
        timestamptz created_at
        timestamptz updated_at
        text password_hash "optional"
    }
    auth_sessions {
        text id PK
        uuid user_id FK
        timestamptz created_at
        timestamptz expires_at
        timestamptz last_active_at
        jsonb mfa "optional"
        jsonb metadata "optional"
    }
    auth_email_tokens {
        text id PK
        text purpose
        uuid user_id FK
        text email
        text fingerprint "optional"
        timestamptz created_at
        timestamptz expires_at
    }
    push_subscriptions {
        uuid id PK
        uuid user_id FK
        push_subscription_kind kind
        text endpoint UK
        text p256dh "optional"
        text auth "optional"
        text user_agent "optional"
        timestamptz created_at
        timestamptz last_used_at "optional"
    }
    work_schedules {
        uuid id PK
        uuid installer_id FK
        smallint weekday
        time start_time
        time end_time
    }
    absences {
        uuid id PK
        uuid installer_id FK
        date start_date
        date end_date
        text reason "optional"
    }
```

| Table | What it holds |
| --- | --- |
| `immo_companies` | An estate agency (customer): address, VAT number, invoice e-mail, branding. |
| `users` | Everyone who signs in. `role` decides what they may do; immo users belong to one company. |
| `auth_sessions` | Signed-in sessions (cookie). |
| `auth_email_tokens` | One-time links sent by e-mail: invitation and password reset. Only a hash of the token is stored. |
| `push_subscriptions` | De toestellen die pushmeldingen van een gebruiker krijgen: per browser het Web Push-endpoint met zijn sleutels (`kind` `webpush`; later ook tokens van een echte app). Verwijderd als de pushdienst zegt dat het endpoint weg is. |
| `work_schedules` | An installer's weekly working hours, one row per period. None: the default hours from `settings`. |
| `absences` | Days an installer is not available (holiday, sickness, training). |

## Configurable lists

Types, statuses and urgencies are rows, managed in the app (Administration → Lists), never fixed in code. Every list has `code` (unique), `label` (JSON with `nl`, `fr`, `en`), `sort_order` and `active`. Statuses point to a fixed *phase*, job types to a fixed *effect*: that is all the workflow engine relies on.

```mermaid
erDiagram
    job_statuses ||--o{ job_status_transitions : from_status_id
    job_statuses ||--o{ job_status_transitions : to_status_id
    urgencies ||--o{ urgency_overrides : urgency_id
    purposes {
        uuid id PK
        text code UK
        jsonb label
        integer sort_order
        boolean active
        timestamptz created_at
        timestamptz updated_at
    }
    real_estate_types {
        uuid id PK
        text code UK
        jsonb label
        integer sort_order
        boolean active
        timestamptz created_at
        timestamptz updated_at
    }
    ground_types {
        uuid id PK
        text code UK
        jsonb label
        integer sort_order
        boolean active
        timestamptz created_at
        timestamptz updated_at
    }
    item_categories {
        uuid id PK
        text code UK
        jsonb label
        integer sort_order
        boolean active
        timestamptz created_at
        timestamptz updated_at
    }
    advertisement_types {
        uuid id PK
        text code UK
        jsonb label
        integer sort_order
        boolean active
        timestamptz created_at
        timestamptz updated_at
        boolean sticker_applicable
    }
    urgencies {
        uuid id PK
        text code UK
        jsonb label
        integer sort_order
        boolean active
        timestamptz created_at
        timestamptz updated_at
        smallint rank
        smallint deadline_working_days
        smallint surcharge_percent
        boolean is_default
    }
    urgency_overrides {
        uuid id PK
        uuid immo_company_id FK "to immo_companies"
        uuid urgency_id FK
        smallint deadline_working_days
        smallint surcharge_percent
    }
    job_types {
        uuid id PK
        text code UK
        jsonb label
        integer sort_order
        boolean active
        timestamptz created_at
        timestamptz updated_at
        job_effect effect
        boolean is_default_for_effect
        boolean customer_requestable
        integer default_minutes "optional"
    }
    job_statuses {
        uuid id PK
        text code UK
        jsonb label
        integer sort_order
        boolean active
        timestamptz created_at
        timestamptz updated_at
        job_phase phase
        boolean is_default_for_phase
        text color "optional"
    }
    job_status_transitions {
        uuid id PK
        uuid from_status_id FK
        uuid to_status_id FK
        user_role_list allowed_roles
        boolean requires_photo
        boolean requires_comment
        smallint auto_after_working_days "optional"
    }
    project_statuses {
        uuid id PK
        text code UK
        jsonb label
        integer sort_order
        boolean active
        timestamptz created_at
        timestamptz updated_at
        project_phase phase
        boolean is_default_for_phase
        text color "optional"
    }
    advertisement_states {
        uuid id PK
        text code UK
        jsonb label
        integer sort_order
        boolean active
        timestamptz created_at
        timestamptz updated_at
        advertisement_phase phase
        boolean is_default_for_phase
        text color "optional"
    }
    public_holidays {
        date date PK
        jsonb label
    }
    settings {
        text key PK
        jsonb value
        timestamptz updated_at
    }
```

| Table | What it holds |
| --- | --- |
| `purposes` | For sale, for rent, … |
| `real_estate_types` | House, apartment, land, … |
| `ground_types` | What advertising is fixed on: lawn, pavement, façade, … |
| `item_categories` | Groups in the catalogue. |
| `advertisement_types` | Billboard, flag, window poster, …; whether a sold/rented sticker can go on it. |
| `urgencies` | How fast work must be done (working days) and the surcharge; `rank` weighs lateness in the planner. |
| `urgency_overrides` | A different deadline or surcharge for one immo company. |
| `job_types` | Kinds of work, each with a fixed effect (install, service, sticker, remove). |
| `job_statuses` | Statuses of a job, each in a fixed phase. |
| `job_status_transitions` | Which status may follow which, for which roles, needing a photo or comment, or automatically after N working days. Without a row the move is not possible. |
| `project_statuses` | Statuses of a project, each in a fixed phase. |
| `advertisement_states` | States of a piece of advertising, each in a fixed phase. |
| `public_holidays` | Days without planning that don't count as working days. |
| `settings` | Key-value settings (time zone, working days, default hours, planner weights, VAT, invoicing). The value is JSON. |

## Projects and work

A project is a property an immo company advertises. Advertising goes on it; every piece of work on it is a job that moves through the configurable statuses, with its history, photos and materials.

```mermaid
erDiagram
    projects ||--o{ advertisements : project_id
    jobs ||--o{ job_items : job_id
    jobs ||--o{ job_photos : job_id
    jobs ||--o{ job_status_history : job_id
    advertisements ||--o{ jobs : advertisement_id
    jobs |o--o{ jobs : depends_on_job_id
    projects ||--o{ jobs : project_id
    projects {
        uuid id PK
        uuid immo_company_id FK "to immo_companies"
        uuid responsible_agent_id FK "to users"
        text reference "optional"
        text street
        text house_number
        text box "optional"
        text postal_code
        text city
        text country
        point location "optional"
        uuid purpose_id FK "to purposes"
        uuid real_estate_type_id FK "to real_estate_types"
        uuid urgency_id FK "to urgencies"
        uuid status_id FK "to project_statuses"
        text access_notes "optional"
        timestamptz signed_at "optional"
        timestamptz close_requested_at "optional"
        timestamptz closed_at "optional"
        uuid created_by_id FK "to users"
        timestamptz created_at
        timestamptz updated_at
    }
    advertisements {
        uuid id PK
        uuid project_id FK
        uuid type_id FK "to advertisement_types"
        uuid product_item_id FK "to items, optional"
        uuid method_id FK "to installation_methods, optional"
        uuid ground_type_id FK "to ground_types, optional"
        integer width_cm "optional"
        integer height_cm "optional"
        integer mounting_height_cm "optional"
        uuid purpose_id FK "to purposes"
        uuid urgency_id FK "to urgencies"
        uuid state_id FK "to advertisement_states"
        boolean has_signed_sticker
        text placement_notes "optional"
        timestamptz installed_at "optional"
        timestamptz removed_at "optional"
        uuid created_by_id FK "to users"
        timestamptz created_at
        timestamptz updated_at
    }
    jobs {
        uuid id PK
        uuid advertisement_id FK
        uuid project_id FK
        uuid type_id FK "to job_types"
        uuid status_id FK "to job_statuses"
        uuid urgency_id FK "to urgencies"
        date deadline
        uuid depends_on_job_id FK "optional"
        integer estimated_minutes
        text description "optional"
        uuid requested_by_id FK "to users"
        uuid assigned_installer_id FK "to users, optional"
        date planned_date "optional"
        date returned_from_date "optional"
        uuid invoice_line_id FK "to invoice_lines, optional"
        timestamptz created_at
        timestamptz updated_at
        timestamptz status_changed_at
    }
    job_status_history {
        uuid id PK
        uuid job_id FK
        uuid from_status_id FK "to job_statuses, optional"
        uuid to_status_id FK "to job_statuses"
        uuid changed_by_id FK "to users, optional"
        text comment "optional"
        timestamptz created_at
        boolean automatic
    }
    job_photos {
        uuid id PK
        uuid job_id FK
        text storage_key
        text content_type
        timestamptz taken_at "optional"
        point location "optional"
        uuid uploaded_by_id FK "to users"
        timestamptz created_at
    }
    job_items {
        uuid id PK
        uuid job_id FK
        uuid item_id FK "to items"
        material_direction direction
        float quantity
        float used_quantity
    }
```

| Table | What it holds |
| --- | --- |
| `projects` | A property being sold or rented: address, map location (PostGIS point), access notes. |
| `advertisements` | One piece of advertising on a project: type, size, ground, installation method, state. |
| `jobs` | Work to do: install, service, sticker, remove. Has a status, deadline, estimated minutes, the installer who did it, and optionally a job it waits for. |
| `job_status_history` | Every status change of a job: who, when, comment, automatic or not. |
| `job_photos` | Photos of the work. The file itself is in storage (`storage_key`), not in the database. |
| `job_items` | Materials and tools for a job: to bring (`OUT`) or to bring back (`IN`). `quantity` is the plan; `used_quantity` what the installer confirmed when finishing (null = not confirmed, the plan counts; 0 = not used). A material used without being planned is a line with `quantity` 0. |

## Catalogue

Items (material and tools), installation methods with their bill of materials, and prices.

```mermaid
erDiagram
    installation_methods ||--o{ method_ground_types : method_id
    items ||--o{ method_items : item_id
    installation_methods ||--o{ method_items : method_id
    installation_methods ||--o{ method_real_estate_types : method_id
    items {
        uuid id PK
        text sku UK
        text name
        item_kind kind
        uuid category_id FK "to item_categories, optional"
        uuid immo_company_id FK "to immo_companies, optional"
        uuid purpose_id FK "to purposes, optional"
        uuid advertisement_type_id FK "to advertisement_types, optional"
        boolean is_signed_sticker
        locale locale "optional"
        integer width_cm "optional"
        integer height_cm "optional"
        text unit
        float volume_liters
        float weight_kg
        integer unit_price_cents "optional"
        boolean is_billboard
        uuid real_estate_type_id FK "to real_estate_types, optional"
        text picture_key "optional"
        text picture_content_type "optional"
        boolean active
        timestamptz created_at
        timestamptz updated_at
    }
    installation_methods {
        uuid id PK
        text code UK
        jsonb label
        text description "optional"
        uuid advertisement_type_id FK "to advertisement_types"
        integer max_width_cm "optional"
        integer max_height_cm "optional"
        integer install_minutes
        integer remove_minutes
        integer service_minutes
        boolean active
        timestamptz created_at
        timestamptz updated_at
    }
    method_items {
        uuid id PK
        uuid method_id FK
        uuid item_id FK
        float quantity
        boolean returned_on_removal
    }
    method_ground_types {
        uuid method_id PK,FK
        uuid ground_type_id PK,FK "to ground_types"
    }
    method_real_estate_types {
        uuid method_id PK,FK
        uuid real_estate_type_id PK,FK "to real_estate_types"
    }
    price_list_entries {
        uuid id PK
        uuid immo_company_id FK "to immo_companies, optional"
        uuid job_type_id FK "to job_types"
        uuid advertisement_type_id FK "to advertisement_types"
        integer price_cents
        date valid_from
        date valid_to "optional"
    }
```

| Table | What it holds |
| --- | --- |
| `items` | Material (kept in stock) or tools. Generic, or branded for one immo company; volume and weight for loading vans. A **billboard** (`is_billboard`) is always one company's material, with its picture and the advertisement type, purpose and real-estate type it suits (null = any); every new advertisement's product is one. |
| `installation_methods` | How a type of advertising is installed: maximum size, minutes to install, remove and service. |
| `method_items` | The method's bill of materials; `returned_on_removal` for what comes back to the van. |
| `method_ground_types` | The grounds a method works on. |
| `method_real_estate_types` | The properties a method suits (none: all). |
| `price_list_entries` | Price of a kind of work for an advertising type, generally or for one company, from a date. |

## Stock and fleet

Stock is kept per location: a warehouse, a van, or a project site. Every change is a movement; levels are the running totals.

```mermaid
erDiagram
    stock_locations ||--o{ stock_levels : location_id
    vans |o--o| stock_locations : van_id
    warehouses |o--o| stock_locations : warehouse_id
    stock_locations |o--o{ stock_movements : from_location_id
    stock_locations |o--o{ stock_movements : to_location_id
    warehouses {
        uuid id PK
        text name
        text street
        text house_number
        text box "optional"
        text postal_code
        text city
        text country
        point location "optional"
        timestamptz created_at
        boolean active
        timestamptz updated_at
    }
    vans {
        uuid id PK
        text license_plate UK
        text name "optional"
        uuid installer_id FK,UK "to users, optional"
        text street
        text house_number
        text box "optional"
        text postal_code
        text city
        text country
        point location "optional"
        float capacity_liters
        float max_payload_kg
        boolean active
        timestamptz created_at
        timestamptz updated_at
    }
    stock_locations {
        uuid id PK
        stock_location_type type
        uuid warehouse_id FK,UK "optional"
        uuid van_id FK,UK "optional"
        uuid project_id FK,UK "to projects, optional"
    }
    stock_levels {
        uuid location_id PK,FK
        uuid item_id PK,FK "to items"
        float quantity
        timestamptz updated_at
    }
    stock_movements {
        uuid id PK
        uuid item_id FK "to items"
        float quantity
        uuid from_location_id FK "optional"
        uuid to_location_id FK "optional"
        uuid job_id FK "to jobs, optional"
        text reason
        uuid performed_by_id FK "to users, optional"
        timestamptz created_at
    }
```

| Table | What it holds |
| --- | --- |
| `warehouses` | Where material is kept and vans load. |
| `vans` | An installer's van: home address (start and end of the day), load space and payload. |
| `stock_locations` | A place stock can be: exactly one of warehouse, van or project site. |
| `stock_levels` | How much of an item is at a location. |
| `stock_movements` | Every change of stock: from and to a location (empty: from outside or out of stock), with the job that caused it. |

## Planning

A day plan is one installer's route for one day, made by the planner as a draft and then published.

```mermaid
erDiagram
    route_stops ||--o{ route_stop_jobs : route_stop_id
    route_stops ||--o{ route_stop_loads : route_stop_id
    day_plans ||--o{ route_stops : day_plan_id
    day_plans |o--o{ day_plan_changes : day_plan_id
    day_plans |o--o{ planning_changes : day_plan_id
    day_plans {
        uuid id PK
        uuid installer_id FK "to users"
        uuid van_id FK "to vans"
        date date
        day_plan_status status
        integer total_drive_seconds "optional"
        integer total_distance_meters "optional"
        jsonb warnings
        timestamptz changed_at "optional"
        timestamptz installer_seen_at "optional"
        jsonb breaks
        timestamptz closed_at "optional"
        uuid closed_by_id FK "to users, optional"
        timestamptz created_at
        timestamptz updated_at
    }
    planning_changes {
        uuid id PK
        planning_change_kind kind
        uuid installer_id FK "to users"
        date date
        uuid day_plan_id FK "optional, set null"
        uuid project_id FK "to projects, optional"
        uuid_list job_ids
        text note "optional"
        uuid created_by_id FK "to users, optional"
        timestamptz created_at
        timestamptz reviewed_at "optional"
        uuid reviewed_by_id FK "to users, optional"
    }
    day_plan_changes {
        uuid id PK
        uuid day_plan_id FK "optional, set null"
        uuid installer_id FK "to users"
        date date
        day_plan_change_kind kind
        uuid route_stop_id "optional"
        uuid project_id FK "to projects, optional"
        uuid_list job_ids
        timestamptz previous_arrival "optional"
        timestamptz planned_arrival "optional"
        integer previous_position "optional"
        integer position "optional"
        uuid changed_by_id FK "to users, optional"
        timestamptz created_at
    }
    route_stops {
        uuid id PK
        uuid day_plan_id FK
        integer sequence
        route_stop_type type
        uuid project_id FK "to projects, optional"
        uuid warehouse_id FK "to warehouses, optional"
        timestamptz planned_arrival
        timestamptz planned_departure
        integer drive_seconds_from_previous
        integer distance_meters_from_previous
        timestamptz arrived_at "optional"
        uuid break_id "optional"
        timestamptz departed_at "optional"
    }
    route_stop_jobs {
        uuid route_stop_id PK,FK
        uuid job_id PK,FK "to jobs"
        integer sequence
    }
    route_stop_loads {
        uuid route_stop_id PK,FK
        uuid item_id PK,FK "to items"
        float quantity
    }
```

| Table | What it holds |
| --- | --- |
| `comments` | ImmoBoost's internal comments on a project (`job_id` null) or one of its jobs: author, text, when. Never shown to the immo company. |
| `day_plans` | One installer, one van, one day: status draft → published → under way → done. `warnings`: the problems the planner accepted at the last change by hand (codes in [domain.md](domain.md#changing-plans-by-hand)); `changed_at`: last change by hand while published; `installer_seen_at`: when the installer last confirmed seeing the plan (changes after it are flagged in the app); `breaks`: breaks after a visit (each a `BREAK` stop); `closed_at`/`closed_by_id`: the installer closed the working day. |
| `planning_changes` | What an installer took into or out of their own day, or left open when closing it (`NOT_COMPLETED`, `TAKEN_FROM_BACKLOG`, `REMOVED_BY_INSTALLER`), with their remark, until the planner marks it reviewed. |
| `day_plan_changes` | What a change by hand did to a published plan, per stop: added, removed, or rescheduled (other time or order), with arrival and place before and after. Installer and date are kept when the plan itself is removed. For the installer's notification. |
| `route_stops` | The stops in order: start, project, warehouse, break, end, with planned times and driving from the stop before. |
| `route_stop_jobs` | The jobs done at a project stop, in order. |
| `route_stop_loads` | What to load (positive) or unload (negative) at a warehouse stop. |

## Invoicing

Tables are in place; invoicing itself is not built yet.

```mermaid
erDiagram
    invoices ||--o{ invoice_lines : invoice_id
    invoices {
        uuid id PK
        uuid immo_company_id FK "to immo_companies"
        text number UK "optional"
        date period_start
        date period_end
        invoice_status status
        integer subtotal_cents
        integer vat_cents
        integer total_cents
        timestamptz issued_at "optional"
        date due_date "optional"
        timestamptz paid_at "optional"
        timestamptz created_at
        timestamptz updated_at
    }
    invoice_lines {
        uuid id PK
        uuid invoice_id FK
        uuid job_id FK "to jobs, optional"
        uuid item_id FK "to items, optional"
        text description
        float quantity
        integer unit_price_cents
        smallint surcharge_percent
        smallint vat_percent
        integer line_total_cents
    }
```

| Table | What it holds |
| --- | --- |
| `invoices` | An invoice to an immo company for a period, with totals in cents. |
| `invoice_lines` | One line per job (or item), with price, surcharge and VAT. |

## Fixed values (enums)

The only values fixed in code: what the workflow engine, planner and stock do with them. Everything a user can name or change is in the configurable lists above.

| Enum | Values |
| --- | --- |
| `advertisement_phase` | REQUESTED, ACTIVE, REMOVED, CANCELLED |
| `day_plan_change_kind` | STOP_ADDED, STOP_REMOVED, STOP_RESCHEDULED |
| `day_plan_status` | DRAFT, PUBLISHED, IN_PROGRESS, DONE |
| `invoice_status` | DRAFT, ISSUED, PAID, CANCELLED |
| `item_kind` | MATERIAL, TOOL |
| `job_effect` | INSTALL, SERVICE, STICKER, REMOVE |
| `job_phase` | REQUESTED, PLANNED, IN_PROGRESS, WORK_DONE, ACCEPTED, INVOICED, CANCELLED |
| `locale` | nl, fr, en |
| `material_direction` | OUT, IN |
| `project_phase` | OPEN, SIGNED, CLOSING, CLOSED |
| `route_stop_type` | START, JOB, WAREHOUSE, END |
| `stock_location_type` | WAREHOUSE, VAN, SITE |
| `user_role` | IMMO_AGENT, IMMO_ADMIN, PLANNER, INSTALLER, ADMIN |
