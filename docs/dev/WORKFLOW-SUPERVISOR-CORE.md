# Workflow supervisor — pure core (Issue #31)

Status: M1 initial isolated implementation candidate; not user-facing or persisted yet.

## Design references

- [GOV.UK Task list](https://design-system.service.gov.uk/components/task-list/): completed vs incomplete tasks, suitable for interrupted or non-linear work. Adapt to explicit prerequisite ordering rather than presenting every item as immediately actionable.
- [GOV.UK Check answers](https://design-system.service.gov.uk/patterns/check-answers/) and [Confirmation pages](https://design-system.service.gov.uk/patterns/confirmation-pages/): separate pre-submission review from successful transaction evidence.
- [W3C cognitive accessibility: avoiding mistakes](https://www.w3.org/WAI/WCAG2/supplemental/objectives/o4-minimize-mistakes/) and [clear step-by-step instructions](https://www.w3.org/WAI/WCAG2/supplemental/patterns/o4p07-step-instructions/): clear next action, recoverable edits, avoid data loss.

## Contract

Use one dependency-aware pure module, public/workflow-core.js, with no runtime dependency, storage, network or DOM access. A version-1 workflow has steps, a user requirement review, and a separate explicit confirmation. Each step has an ID, short label, source description, dependency IDs, applicability (required / unknown / not-applicable), status (todo / doing / unknown / blocked / verified), optional evidence and applicability evidence, and a finalOutcome flag. Exactly one required final-outcome step is mandated. Evidence is a bounded text summary, type and ISO UTC checked time; evidence type official-confirmation means a user's recorded observation of the official confirmation, **not** authentication by Campus Agent. The module does not fetch or establish truth of evidence. Future UI must capture source links and actual user decisions; AI-generated claims alone cannot be accepted as verified evidence.

The evaluator rejects malformed objects, duplicate IDs, missing prerequisites, cycles, missing verification or exclusion evidence, and unsupported fields; it derives blocking from prerequisites. It exposes counts of verified required steps (not elapsed deadline time), a deterministic next action, review readiness and completion. Unknown applicability blocks confirmation. The final step requires recorded official-confirmation evidence. All applicable steps must be verified, the review must be current relative to evidence times, and explicit user confirmation must follow the review. Editing a step through replaceStep clears review and confirmation. The caller must not mutate raw objects in place; future persistence integration must centralize transitions and reject stale/tampered state. This is a conservative decision-support contract, not a guarantee of complete official coverage.

## Deliberate non-integration

Current DeadlineTask uses tasks:v1 and backup version 1 rejects unknown task fields. Do not write this schema into live tasks or introduce a competing storage owner yet. Before M2: design and test backward-compatible versioned task/backup changes, one state owner, unknown/invalid-state recovery, status selector guarding, source provenance and explicit review UI; never silently drop a workflow on import. Existing tasks and ICS behavior are unchanged in this PR. This isolated module is not loaded by the app.

## Verification

Run node --test tests/workflow-core.test.cjs. The existing npm run check also runs the new syntax and unit checks. Test cases cover payment without registration, absent final confirmation, unknown conditional applicability, missing evidence, invalid dependencies, stale review, reopen, and serialization. Use synthetic data only. Full npm/browser checks and UI integration remain separate acceptance gates.
