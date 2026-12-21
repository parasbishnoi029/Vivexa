# Contributing to Vivexa

Contributions to Vivexa are welcome!

## Getting Started
1. Fork the repository and create a feature branch (`git checkout -b feature/your-change`).
2. Install dependencies (`npm install`) and copy `.env.example` to `.env`.
3. Make focused, modular changes (keep UI components and backend/Python services clean and well-factored).

## Verification Before Submitting a PR
All checks below must pass:
```bash
npm run lint           # TypeScript typecheck
npm test               # Scientific math, Python worker & LLM router tests
npm run test:security  # HTTP security, RBAC, SSRF & SQL AST integration tests
npm run build          # Production Vite + esbuild bundle
python3 -m py_compile server/services/scientific_worker.py server/services/scientific_fastapi.py server/services/scientific/*.py
```

## Documentation & Accuracy Standards
- Do not add unverified marketing claims or fake compliance certifications to UI copy or docs.
- Keep `README.md` and `docs/` synchronized with actual dependencies, environment variables, and endpoints.
