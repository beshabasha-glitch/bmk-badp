# BADP — Lovable migration

Status: source import verified; Lovable synchronization and runtime not verified.

Canonical target: `beshabasha-glitch/bmk-badp`. Original `bmkamel/bmk-badp` remains a reference. Baseline commit `39157355ce831003918c21475fd787e969c223a3`; tree `cfcb16f3c07021d28e8a5aa771544eba119265be`. All 117 branch names and heads matched during import verification.

Lovable project: Autonomous Development Hub (`3c07ccf3-77a2-4e3d-b555-4669fc13e0d7`). Owner identified the target repository as the linked repository. Lovable last observed scaffold commit `b3cc4bc8ceeeda11477f63f8963b2cfcc95a81d8`; this is not proof of synchronization.

## Architecture and cost
Preserve the existing Node engineering engine, tests, D1 schema, Cloudflare Worker and Git history. Lovable is an interface/preview layer, not the authority for execution or security. The existing public/ interface is offline only. The actual authenticated runtime is preview/worker.mjs. Do not represent local mock messages as live AI. Do not start the Lovable agent, create paid resources, or expose credentials.

## Migration gates
1. Verify the connected repo and branch in Lovable settings and compare a harmless source change with Lovable's file view.
2. Preserve scaffold separately; use an additive frontend integration after verifying the Lovable build contract. No force push.
3. Review imported workflows before activation: preview-deploy.yml includes original Cloudflare account/database targets and GitHub allowlist for the old identity. Other workflows may have scheduled jobs. Do not copy secrets or enable deployment until target identities, billing, permissions and isolation are verified. Disable imported deployment/automation workflows in GitHub settings pending review.
4. Establish independent protected backend and authenticated browser/API boundary; verify CORS/CSRF/session behavior. No production migration in this PR.
5. Run CI and smoke tests; confirm synchronized commit and preview. Keep R0–R6 gates unchanged.

Repository is currently public; recommend private after confirming connector access. Never store provider or OAuth secret values in Git.
