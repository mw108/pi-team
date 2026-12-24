import { StateStore } from "../../src/workflow/persistence.ts";
import { persistManagedFindings } from "../../src/workflow/managed-findings.ts";
const [cwd, id, boundary] = process.argv.slice(2);
const store = new StateStore(cwd);
await store.lock();
const state = await store.load(id);
let saves = 0;
await persistManagedFindings(
  state,
  async () => {
    saves++;
    if (boundary === "after-write" && saves === 2) process.exit(77);
    await store.save(state);
    if (boundary === "before-write" && saves === 1) process.exit(77);
  },
  () => store.assertLockOwner(),
);
throw new Error("Crash boundary was not reached");
