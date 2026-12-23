# Ham on the Can 100

The [course](docs/curriculum.md) covers all 409 questions in the February 19, 2026 corrected NCVEC Technician pool. Each question appears once across 100 lessons. The course includes 35 topic groups, three diagrams and 409 explanations.

Cloudflare Workers serves the app. The D1 tables are ready. The API stays locked until Microsoft sign-in is configured.

## Verified

- All 31 tests passed with `node --test`.
- Local Playwright tests in WebKit and Edge passed offline study and recovery checks with simulated accounts.
- Edge reached the deployed site using public DNS, cached the course and reopened offline.

## Next session

1. Check the network first. The PC’s default DNS returned `0.0.0.0` for the site.
2. The user deferred Microsoft setup. Wait until they are ready before prompting for sign-in. Resume from the private run register to find the local registration helper. Keep credentials out of Git.
3. Follow the [device checks](docs/setup.md) on iPhone and Samsung. Verify sign-in from each home-screen icon, session persistence, offline recovery, separate progress and live sync.
