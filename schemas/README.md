# Interoperable JSON Schemas (`schemas/v1/`)

These JSON Schema Draft-07 files are generated deterministically from the Zod contracts in `@probe/core` (`packages/core/src/schemas.ts`) via `pnpm generate:schemas`.

Do not edit `.schema.json` files by hand. Edit `packages/core/src/schemas.ts` and re-run `pnpm generate:schemas`.

Any external language or tool (Python, Rust, Go, shell/jq, CI validators) can validate `sources/registry.yaml`, `reports/inventory.json`, `corpus/**`, `knowledge/**`, `projects/**`, `workspace/checkpoints/**`, and `/index/*` directly against these schemas without needing TypeScript or Node.js.
