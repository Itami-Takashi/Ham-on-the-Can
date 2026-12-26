# Ham on the Can 100

The [course](docs/curriculum.md) covers all 409 questions in the February 19, 2026 corrected NCVEC Technician pool. Each question appears once across 100 lessons. The course includes 35 topic groups, three diagrams and 409 explanations.

Cloudflare Workers and D1 are ready. Microsoft registration is complete. Worker secrets restrict sign-in to two learner accounts. Skip registration when resuming.

## Verified

- All 32 tests passed with `node --test`.
- The [Worker login test](tools/check-worker-login.mjs) reproduced a 403 at the Microsoft callback. Enabling `fetch_redirect_error` let the simulated login reach an authenticated session in the local Cloudflare runtime.
- Local Playwright tests in WebKit and Edge passed offline study and recovery checks with simulated accounts.
- Using public DNS, Edge loaded the site (200), cached the course and reopened offline. The PC’s default DNS still returned `0.0.0.0`.
- Signed-out `/api/me` returned 401. Sign-in started with the expected Microsoft directory and callback URL. Pending `/api/finish` returned 202. An invalid callback and a cross-origin sign-in request each returned 403.

## Next session

Follow the [device checks](docs/setup.md) on iPhone and Samsung. Verify sign-in from each home-screen icon, session persistence, offline recovery, separate progress and live sync.
