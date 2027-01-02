# TaskSight Product Brief

## Overview

TaskSight is a web app for managing tasks in workspaces. It combines a dashboard and Kanban board with natural-language task entry and Insight, which searches workspace task records and links answers to cited tasks. An agent can propose task changes, but a member or owner must approve them before they are applied. The API records usage metrics without storing prompts or answers.

## Goals

- Organize work in task lists grouped by status.
- Let people manage tasks and workspace membership with clear roles.
- Make task entry and task lookup faster without applying changes silently.
- Show AI usage and estimated costs.

## Users

TaskSight is for individuals and small teams who manage tasks together in workspaces. Workspace roles are owner, member, and viewer.

## V1 scope

| Area | Built behavior |
| --- | --- |
| Dashboard | Shows task totals, overdue tasks, tasks due this week, in-progress tasks, completed tasks this week, and a seven-day completion chart. |
| AI permission | AI is off until an owner turns it on for the workspace, and each person agrees to the AI notice before using AI features. Both can be taken back. Everything except the AI features works without it. |
| Account | See the devices that are signed in and sign them out. Agree to use AI features, or stop. Change the password. There is no way to reset a forgotten password yet. |
| Workspaces and members | Create workspaces, invite people with single-use links they have to accept, assign roles, remove members, and leave a workspace. The last owner cannot leave or be demoted. |
| Kanban board | Organizes tasks by status. Supports priority, assignee, and label filters, touch drag, and up to 300 displayed tasks. |
| Natural-language quick add | Parses a task description and shows the proposed task for confirmation. The task form opens instead when AI is off or parsing cannot be used. |
| Insight | Searches task titles, descriptions, subtasks, and labels within the workspace, then reads the current status, dates, and assignee of the closest matches. Answers can link to verified task citations. |
| Subtask suggestions | Suggests task subtasks for review; selected suggestions are added only after confirmation. |
| Agent | Proposes subtask additions or due-date changes. A member or owner reviews and approves the proposal; task versions are checked before changes are applied. |
| Usage | Displays AI calls, tokens, estimated cost, quota, and p95 latency. |
| Offline evals | Replays recorded cases and checks outputs against recorded fixtures. |

## Non-goals and possible next steps

- Search comments in Insight.
- Combine keyword search with vector search.
- Add a browser-level UI test suite.
- Add a board archive or another way to browse beyond the current 300-task limit.
- Return structured citation data instead of citations embedded in answer text.

## Platform

TaskSight has a Next.js web app, a separate Express API, and MongoDB Atlas storage with Vector Search for Insight. The deployment configuration targets Vercel for the web app and Render for the API.

## Non-functional requirements

- **Quota resilience:** Subtasks and Insight can use saved sample responses when the model provider is unavailable. Quick add opens the task form with the user's own text. Agent proposals require a provider key.
- **Privacy:** Nothing is sent to the model provider until an owner turns AI on. The owner's choice covers the tasks of everyone in the workspace, so the Join page, the dashboard and the Members page say when AI is on. Use synthetic data only. The free-tier model provider may use requests to improve its products. Prompts and answers are not stored in AI usage records.
- **Accessibility:** Keep controls usable with a keyboard and touch, retain visible focus indicators, and check text contrast when changing the color palette. This brief does not claim a formal accessibility audit.
- **Cold start:** The free API host can sleep when idle, and the first request can take up to a minute. The web app checks API health and displays a wake screen while waiting.

## Technical risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Provider quotas or availability can change. | Use saved sample responses for subtasks and Insight, and the manual task form for quick add, when the provider is unavailable. |
| Insight depends on a correctly configured Atlas Vector Search index. | Document the required index name, dimensions, and filter fields; Insight requests can fail if the index is missing. |
| The free API host can take time to wake. | Check API health and show a waiting screen with a retry option. |
| A task may change after an agent proposal is created. | Check task versions before applying approved changes and report stale actions. |
| A workspace can contain more tasks than the board displays. | Show a truncation notice and let people narrow the board with filters. |