## Summary
<!-- What changed and why? -->

## Change Tier
- [ ] **Tier 1** — Docs / typos / comments
- [ ] **Tier 2** — Feature / bug fix / deps / CI / Android widget
- [ ] **Tier 3** — DB migration / breaking API contract (expand-and-contract)
- [ ] **Tier 4** — Urgent production hotfix

## Verification
- [ ] Backend tests pass (`cd backend && pytest`) — *if `backend/**` changed*
- [ ] Frontend build passes (`cd frontend && npm run build`) — *if `frontend/**` changed*
- [ ] Vercel Preview URL checked — *if UI changed*
- [ ] Android widget CI build passes — *if `android-widget/**` changed*
- [ ] DB migration verified on Postgres / Neon branch & applied before merge — *if Tier 3*
