# Commercial Operations & 9-Class Financial Ledger (Blueprint §11, §19.2, Gap G2)

## Overview

Implements per-Director commercial tracking across the five normative revenue streams (§11.1) and the append-only 9-class financial ledger (§11.3), isolating commercial figures strictly per `owner_id` and `director_id`.

## Database Schema (`sql/049_commercial_ledger.sql`)

- **`commercial_programs`**: Tracks per-Director opportunities across `platform_monetisation`, `affiliate_marketing`, `brand_collaboration`, `brand_sponsorship`, and `ip_licensing`. Enforces Rule 9 (`promote_main_video` defaults to `FALSE`), Rule 12 (`rights_verified` before `ip_licensing`), disclosure requirements, and `owner_approval_ref` before activation.
- **`commercial_ledger_entries`**: Append-only PostgreSQL ledger protected by `BEFORE UPDATE OR DELETE` trigger (`APPEND_ONLY_VIOLATION`) covering all 9 §11.3 classes:
  - Non-actual (excluded from verified P&L): `estimated_revenue`, `potential_revenue`
  - Actual / obligations / costs: `contracted_revenue`, `earned_revenue`, `verified_platform_revenue`, `affiliate_commission`, `received_payment`, `operating_cost`, `provider_cost`

## Accounting & Compliance Laws (`src/commercial/commercialLedger.js`)

1. **Strict Separation**: `summarizeFinancialLedger` reports each of the 9 classes per currency and computes `cashProfitLossMinor = received_payment - (operating_cost + provider_cost)`. Estimated and potential figures are explicitly grouped under `nonActualExcludedFromPnl` (`excludedFromPnl: true`) and never mixed into P&L.
2. **Traceability**: Every ledger entry requires ISO currency, integer `amountMinor > 0`, `occurredOn`, and a non-empty `sourceReference`.
3. **Affiliate & Licensing Compliance**: `affiliate_commission` requires `artifactSha256` and `disclosureVerified === true`. `contracted_revenue` and program activations require `ownerApprovalRef`.

## API Routes (`/api/commercial`, `src/api/commercialRouter.js`)

- `GET /api/commercial/programs`
- `POST /api/commercial/programs`
- `POST /api/commercial/programs/:id/status`
- `GET /api/commercial/ledger`
- `POST /api/commercial/ledger`
- `GET /api/commercial/summary`
