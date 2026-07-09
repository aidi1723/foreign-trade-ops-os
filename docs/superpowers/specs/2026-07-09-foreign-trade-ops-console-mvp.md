# Foreign Trade Ops Console MVP

Date: 2026-07-09
Status: Draft for review

## Goal

Build a simple foreign trade workflow console inside AgentCore OS before doing deeper automation.

The first version must make the current scattered projects understandable and operable as one workflow:

- lead sourcing
- lead cleaning
- customer intelligence
- customer scoring
- email outreach
- GEO and Alibaba content growth
- approval and artifact tracking

This is a direction-setting MVP. It must prevent development drift before the team starts implementing richer orchestration.

## Decision

AgentCore OS is the host product. The first implementation should add one new solution console, not create a new standalone platform and not rewrite existing tools.

The console is a control and coordination surface. It documents projects, workflows, commands, safety boundaries, and output artifacts. Real automation is introduced only after the workflow contract proves stable.

## Non-Goals

The MVP must not do these things:

- rebuild the Google Maps lead plugin
- rebuild the email sending tool
- rebuild OSINT Agent Network
- rebuild GEO Pulse
- turn AgentCore OS into a full CRM
- send emails automatically
- publish website, GEO, or Alibaba content automatically
- merge all existing project code into one repository
- introduce a new database schema before the file and workflow contract is clear
- create a polished enterprise dashboard before the operational flow is understood

If a proposed task does not help users understand or run the foreign trade workflow, it is out of scope for the MVP.

## Product Position

The console should follow the existing AgentCore OS direction from `docs/SOLUTION_OS.md`:

- solution first, apps second
- workflow visibility before more buttons
- human and AI boundaries are explicit
- every useful action should leave a reusable asset

The product should feel like an operational command console for foreign trade work, not a marketing page and not a generic app launcher.

## First User

The first user is an operator who already has several local tools and wants Codex or AgentCore OS to help coordinate them.

The user needs to know:

- which project handles which stage
- what input each stage needs
- what output each stage produces
- what can be automated now
- what must wait for human approval
- where to find generated files and reports
- which project should be improved next

## Source Projects

The MVP should represent these local projects as workflow modules.

| Module | Local project | Role in workflow | MVP treatment |
| --- | --- | --- | --- |
| AgentCore OS | `/Volumes/MacSSD/项目开发/agent桌面/agentcore-os` | host console, solution shell, workflow and approval surface | implement the new console here |
| Lead plugin | `/Volumes/MacSSD/项目开发/地图采集` | Google Maps lead collection and export | show as lead source, link docs and export expectations |
| Email tool | `/Volumes/MacSSD/项目开发/群发工具` | lead import, SMTP account pool, duplicate history, batch send, license platform | show as outreach engine, do not call destructive sends in MVP |
| OSINT / 情报官 | `/Volumes/MacSSD/项目开发/情报官/osint-agent-network` | public-source customer intelligence, evidence, graph, buyer intent | show as intelligence and scoring engine |
| GEO | `/Volumes/MacSSD/项目开发/GEO` | keyword, content, article, publishing workflow | show as growth engine |
| Alibaba operations | `/Volumes/MacSSD/项目开发/客服系统` and `$alibaba-icbu-publishing` | Alibaba ICBU publishing plans, SKU depth, workbook scripts | show as platform operations engine |
| Agently Mail | `/Users/aidi/.agents/skills/agently-mail` | real mailbox read/send/reply connector | show as approval-required mail connector |

## MVP Information Architecture

Add one application window:

`ForeignTradeOpsConsoleAppWindow`

Recommended Chinese display name:

`外贸工作流控制台`

The window should have six sections.

### 1. Workflow Overview

Purpose: show the entire foreign trade operating chain in one place.

Stages:

1. Find leads
2. Clean leads
3. Enrich intelligence
4. Score and prioritize
5. Prepare outreach
6. Approve and send
7. Grow content channels
8. Review and assetize

Each stage should show:

- stage owner module
- required input
- expected output
- execution mode: `manual`, `AI assisted`, `approval required`, or `future automation`
- current MVP action

### 2. Project Map

Purpose: show what each existing project does and how it fits.

Each project card should include:

- project name
- local path
- responsibility
- current maturity
- safe actions
- blocked or future actions
- related outputs

This section is not an app launcher only. It must explain the operational role of each project.

### 3. Playbooks

Purpose: define repeatable foreign trade workflows.

Initial playbooks:

- `Find and qualify Google Maps leads`
- `Clean a customer list for outreach`
- `Run buyer intelligence before outreach`
- `Prepare a cold email campaign`
- `Plan GEO content for a target market`
- `Plan Alibaba ICBU publishing batch`

Each playbook should include:

- trigger
- steps
- required files
- responsible project
- output artifact
- human approval point

### 4. Recipes

Purpose: record executable or copyable commands without hiding risk.

The MVP may display commands and file paths, but should avoid invoking external or destructive actions directly.

Recipe types:

- open local project
- start local service
- run verification command
- inspect exported lead file
- generate campaign pack
- run non-destructive report generation

Every recipe should state:

- what it does
- where to run it
- what it reads
- what it writes
- whether it is safe to run automatically

### 5. Approval Queue

Purpose: make human control points visible before automation exists.

The MVP can use static or local mock entries, but the decision rules must be real.

Always approval required:

- sending any email
- batch sending any campaign
- replying to a real customer
- publishing website, GEO, Alibaba, or social content
- changing license or customer entitlement
- deleting or overwriting customer data

Approval item fields:

- source workflow
- proposed action
- target recipient or platform
- risk level
- impact
- required human decision
- output location after approval

### 6. Artifacts

Purpose: make workflow outputs durable and findable.

Initial artifact types:

- raw lead export
- cleaned lead table
- duplicate report
- intelligence report
- customer score table
- outreach draft pack
- campaign plan
- GEO content plan
- Alibaba upload workbook or publishing plan
- run note

The MVP can store artifact definitions as static metadata first. Later versions can connect them to actual files and records.

## Data Contract

The MVP should define file and object names even if the first implementation uses static samples.

### Lead

Minimum fields:

- `lead_id`
- `source`
- `company_name`
- `contact_name`
- `email`
- `phone`
- `website`
- `country`
- `city`
- `product_interest`
- `source_file`
- `created_at`

### Cleaned Lead

Additional fields:

- `normalized_company_name`
- `normalized_email`
- `duplicate_key`
- `duplicate_status`
- `field_quality_score`
- `email_validity_status`
- `cleaning_notes`

### Intelligence Result

Minimum fields:

- `lead_id`
- `company_confidence`
- `identity_match_confidence`
- `buyer_intent_score`
- `risk_level`
- `evidence_count`
- `top_evidence`
- `recommended_next_action`
- `report_path`

### Outreach Draft

Minimum fields:

- `lead_id`
- `campaign_id`
- `subject`
- `body_path`
- `personalization_basis`
- `approval_status`
- `send_status`

### Artifact

Minimum fields:

- `artifact_id`
- `type`
- `title`
- `source_workflow`
- `path`
- `created_at`
- `owner_module`
- `reuse_action`

## Execution Modes

Every visible action must be labeled with one execution mode.

| Mode | Meaning | Examples |
| --- | --- | --- |
| `Manual` | user must perform it outside the console | install plugin, export from Google Maps |
| `AI Assisted` | Codex or AgentCore prepares output, user reviews | clean table, write draft, summarize intelligence |
| `Approval Required` | external-facing or high-risk action needs explicit human approval | send email, publish content |
| `Future Automation` | not implemented in MVP; reserved for later | direct API orchestration, scheduled sync |

Do not show a high-risk action as one-click automation in the MVP.

## UI Direction

Follow the root `DESIGN.md`.

The console should be:

- dense
- operational
- calm
- structured
- readable in long work sessions

Use the existing AgentCore OS app-window model instead of introducing a new UI framework.

Preferred layout:

- left rail or top tabs inside the app window
- overview at the top
- workflow stage list or pipeline in the main area
- project map and playbooks as dense panels
- approval and artifact sections with clear status labels

Avoid:

- landing-page hero layout
- oversized marketing copy
- decorative gradients
- nested cards
- large empty dashboard cards with no operational use

## Implementation Boundaries

First implementation should be small and source-owned:

- add a static workflow data file
- add one app window component
- register it in the app registry
- use existing app shell and design tokens
- keep actions non-destructive
- include enough structure to replace static data with real adapters later

Recommended files:

- `src/lib/foreign-trade-workflows.ts`
- `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx`
- update `src/apps/registry.ts`

Do not add a database, background worker, new server, new package, or new router for the MVP unless a later implementation plan proves it is necessary.

## Rollout Plan

### Phase 1: Direction Console

Deliver a static but useful control surface.

Requirements:

- project map is complete
- workflow stages are clear
- playbooks are visible
- recipes are copyable or readable
- approval boundaries are explicit
- artifacts are defined

This phase is successful if the user can open the console and understand how the whole foreign trade workflow is organized.

### Phase 2: Local File Awareness

Connect the console to local files and generated artifacts.

Examples:

- detect configured project paths
- show whether expected directories exist
- list recent known output files
- validate lead CSV/XLSX headers
- show generated report paths

This phase may add read-only API routes if needed.

### Phase 3: Non-Destructive Execution

Add safe execution for read-only or file-generation tasks.

Examples:

- run lead normalization
- generate duplicate report
- generate campaign pack
- generate intelligence task brief
- generate GEO or Alibaba planning brief

No external send or publish action should be automated in this phase.

### Phase 4: Approval-Backed Actions

Add execution only when approval contracts exist.

Examples:

- hand off an approved email draft to the email tool
- create a queued send task
- create a publish task
- write back approved artifacts

Every external-facing action must record a user approval event.

## Acceptance Criteria

The MVP is acceptable when:

- AgentCore OS has a visible foreign trade workflow console.
- The console explains all source projects and their responsibilities.
- The main workflow can be understood without reading source code.
- Each stage has input, output, owner module, and execution mode.
- High-risk actions are visibly marked as approval required.
- Initial playbooks cover lead sourcing, cleaning, intelligence, outreach, GEO, and Alibaba operations.
- Artifact types and expected file outputs are documented in the UI or data model.
- The implementation does not modify existing source projects outside AgentCore OS.
- The implementation does not send emails, publish content, or delete data.

## Anti-Drift Rules

Use these rules during implementation review:

1. If a change requires rewriting an existing external project, reject it for MVP.
2. If a change hides human approval for an external-facing action, reject it.
3. If a change creates a generic CRM instead of foreign trade workflow coordination, reject it.
4. If a change adds a new database before the static/file contract works, reject it.
5. If a change makes the first screen look like a marketing page, reject it.
6. If a change adds more apps without clarifying the workflow, reject it.
7. If a change cannot name the input, output, owner module, and artifact for a stage, reject it.
8. If a change makes Codex or AgentCore guess undocumented local paths, reject it.

## Open Assumptions

- The first implementation target is AgentCore OS.
- Existing project paths remain stable enough for static display.
- The first version is allowed to show guidance and copyable recipes before real execution.
- The operator accepts manual export/import between tools during Phase 1.
- A later phase may introduce a `foreign-trade-ops` Codex skill, but the console can be built first.

## Next Step

After this document is approved, write a focused implementation plan for Phase 1 only.

The implementation plan should not include Phase 2-4 automation work except for extension points.
