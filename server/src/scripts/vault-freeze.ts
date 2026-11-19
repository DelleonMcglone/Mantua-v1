/**
 * Task 007 — write the frozen manifest (docs/vault/frozen.json): every
 * candidate's frozen version and, per family, the code hash and the files
 * it covers. Run once, before the evaluation plan is committed; the vault
 * evaluation refuses to run if the code no longer matches it.
 *
 *   npm run vault:freeze -w @mantua/server
 */

import { manifest, writeFrozen } from "./vault-deps.ts";

const m = manifest();
writeFrozen(m);
for (const c of m.candidates) console.log(`${c.name}\t${c.version}`);
