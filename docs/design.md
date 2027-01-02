# Design: TaskSight

This document describes the web interface as it is currently implemented.

## Visual principles

- Light is the default theme; a dark theme is available from the theme toggle.
- Use teal for primary actions and navigation, coral for attention states, and clear text/surface contrast.
- Keep shared page spacing consistent with `PageShell`.
- Show validation and request errors near the affected content. Do not apply AI-proposed changes without confirmation.

## Theme tokens

The CSS variables are defined in `apps/web/src/app/globals.css`.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` / `--background` | `#e8ecef` | `#0a1619` | Page background |
| `--surface` | `#cbd5e1` | `rgba(255, 255, 255, 0.04)` | Surface color |
| `--card` | `#cbd5e1` | `#10262b` | Cards |
| `--popover` | `#f1f4f7` | `#10262b` | Popovers and dialogs |
| `--border` | `#b3c0cf` | `rgba(255, 255, 255, 0.12)` | Borders |
| `--text` / `--foreground` | `#0e1b1f` | `#e6eef0` | Main text |
| `--muted-text` / `--muted-foreground` | `#3f4e57` | `#9aaeb3` | Secondary text |
| `--brand` / `--primary` | `#0f5560` | `#4db6c4` | Primary actions and charts |
| `--brand-2` | `#1b7c8a` | `#7fd0da` | Secondary brand color |
| `--danger` / `--destructive` | `#b42318` | `#f0614f` | Errors and destructive actions |
| `--coral` | `#ff6a4d` | `#ff7d63` | Attention accents |
| `--sidebar` | `#0f5560` | `#0b3a41` | Sidebar background |
| `--muted` | `#bac6d3` | `rgba(255, 255, 255, 0.07)` | Subtle surfaces |
| `--radius` | `0.75rem` | `0.75rem` | Base corner radius |

Coral is an attention accent, not text color on light surfaces. `--muted` is a surface; use `--muted-foreground` for secondary text.

## Layout and navigation

- **Desktop:** A teal sidebar contains the TaskSight mark, workspace switcher, Dashboard, Board, and Insight (RAG) links. Members, Usage and Account are grouped under Manage. The signed-in user, theme toggle, and sign-out action sit at the bottom.
- **Main area:** Page content scrolls within a shared column. `PageShell` provides the page title, optional description and actions, and a consistent maximum width.
- **Command bar:** Docked below page content for owners and members, except on Insight. `Ctrl K` focuses its input. Parsed tasks appear for confirmation before saving; the task form opens directly when AI is off or not agreed to, and when parsing cannot be used.
- **Mobile:** A compact header contains the app name, workspace switcher, theme toggle, account link, and sign-out action. A bottom navigation bar links to Dashboard, Board, Insight (RAG), Members, and Usage.

## Screens

### Dashboard

The dashboard greets the signed-in user and shows a daily quote. Five stat cards show total tasks, overdue tasks, tasks due this week, in-progress tasks, and tasks completed this week. Overdue and In progress lists show up to four task rows each, followed by a seven-day completion area chart. People with write access can create a task from the page action.

A banner tells owners when AI is off, and tells people who have not agreed to the AI notice when AI is on. Each links to the notice and can be hidden.

### Board

The board has To do, In progress, and Done columns. Filters cover priority, assignee, and label. Task cards show the title, up to three labels, subtask progress, priority, due date, and assignee when available. Tasks can be opened for details; owners and members can move them with mouse or touch drag, while viewers have read-only access. When the displayed task limit is reached, the page asks people to narrow the list with filters.

### Insight

Insight (RAG) provides a short hint about what it can answer and a question input. Responses appear in a conversation view; task citations are clickable and open the cited task on the board. Loading, request-error, and sample-answer states are shown in the conversation.

While AI is off, the page says who can turn it on. When only the person's own agreement is missing, it shows the AI notice with a button to agree.

### Account

The Account page starts with the AI notice, where people agree to use AI features or stop using them. It lists the devices that are signed in, with the current one marked. People can sign out one device or all the others. They can also change their password, which signs out their other devices.

### Members

The Members page lists workspace members and their roles. Owners can create invite links, see and cancel the open ones, change roles, and remove members. An invite link opens the Join page, which shows the workspace, who sent the invite, the role and whether AI is on; the person joins only by pressing Join, and can sign in or register first. Members can leave a workspace when allowed. The page also shows whether AI is on, and owners can change it there after reading the AI notice. It supports creating a workspace and prevents the last owner from leaving or being demoted.

### Usage

The Usage page filters data by the last 24 hours, 7 days, 14 days, or 30 days. It shows calls, tokens, estimated cost, daily quota, when the daily limits reset in the person's own time, embeddings used today, and a per-feature table with p95 latency and cache/sample counts. Loading, error, retry, and no-usage states are included.

## Task dialog

The shared task dialog creates, edits, deletes, or displays a task in read-only mode. Editable tasks include title, description, status, priority, due date, assignee, labels, and subtasks. Field validation appears next to the relevant input. Deletion requires confirmation.

For saved tasks, the dialog can request subtask suggestions and let the user select which to add. It can also request agent-proposed changes. The proposal is shown as a before-and-after diff; the user can approve or reject it. Changes are not applied before approval.

Without permission to use AI, the dialog hides both actions and says why in one line.

## Shared components

- **Page and workspace:** `PageShell`, `WorkspaceSwitcher`, `NoWorkspace`, `WakeScreen`, `ThemeToggle`
- **Task entry and editing:** `CommandBar`, `TaskDialog`, `SubtaskEditor`, `SubtaskSuggestions`
- **Board:** `BoardFilters`, `KanbanColumn`, `TaskCard`, `PriorityBadge`, `DueDate`
- **Dashboard:** `DashboardStats`, `StatCard`, `TaskRow`, `DashboardChart`, `Sparkline`
- **AI and usage:** `AiNotice`, `AiConsentCard`, `AiWorkspaceCard`, `AiBanner`, `AiGate`, `DiffView`, `AiUsageDashboard`
- **General UI:** shared Button, Card, Badge, Input, Label, Select, Textarea, and Dialog components

## Interface states

- Pages display loading text or placeholders while data is being fetched.
- Request failures show an error and, where provided, a retry action.
- Empty task lists, empty usage, and the absence of a workspace have dedicated messages.
- Read-only users cannot edit tasks or drag them between board columns.
- Reduced-motion-aware utility classes are used for loading animations.
- The API wake screen explains that the free-tier backend can sleep while idle and offers a retry if it does not respond.