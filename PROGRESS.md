# Ham on the Can 100

- Source of truth is the corrected February 19, 2026 NCVEC Technician pool. Check the import with `python tools/import_pool.py path-to-pdf --check` using pypdf.
- [Course plan and sample](docs/curriculum.md) cover 100 lessons. Keep lesson IDs stable for saved progress.
- Two-account Microsoft sign-in and versioned D1 saves have local tests with simulated Microsoft responses and SQLite. Run `node --test` from the project root.
- [Deployment and device checks](docs/setup.md) include Cloudflare, Microsoft, iPhone and Samsung steps. Real sign-in, offline recovery and cross-device sync need confirmation on the deployed app.
- For the local parallel build, resume from the private run register. Keep secrets and personal details out of Git.
