import { test } from "node:test";
import assert from "node:assert/strict";
import { agentCardView, type AgentCardInput } from "./agent-card-core.ts";

const base: AgentCardInput = {
  authReady: true,
  authenticated: true,
  agentAddress: null,
  notProvisioned: false,
  error: null,
  balanceUsd: null,
  status: undefined,
};

test("signed out: Create Agent asks for login", () => {
  const view = agentCardView({ ...base, authenticated: false });
  assert.equal(view.title, "Create Your Sports Agent");
  assert.equal(view.cta, "Create Agent");
  assert.equal(view.action, "login");
});

test("no agent yet: Create Agent starts the creation flow", () => {
  const view = agentCardView({ ...base, notProvisioned: true });
  assert.equal(view.cta, "Create Agent");
  assert.equal(view.action, "create");
});

test("an agent exists: Manage Agent, with status and balance only when known", () => {
  const bare = agentCardView({ ...base, agentAddress: "0xabc" });
  assert.equal(bare.title, "Your Sports Agent");
  assert.equal(bare.cta, "Manage Agent");
  assert.equal(bare.action, "manage");
  assert.equal(bare.status, undefined);
  assert.equal(bare.balanceUsd, undefined);

  const full = agentCardView({ ...base, agentAddress: "0xabc", balanceUsd: 0, status: "paused" });
  assert.equal(full.status, "Paused");
  assert.equal(full.balanceUsd, 0);
  assert.equal(agentCardView({ ...base, agentAddress: "0xabc", status: null }).status, undefined);
});

test("loading or unavailable never reads as 'no agent'", () => {
  const loading = agentCardView(base);
  assert.equal(loading.title, "Your Sports Agent");
  assert.equal(loading.action, "none");
  const failed = agentCardView({ ...base, error: "boom" });
  assert.equal(failed.cta, "Retry");
  assert.equal(failed.action, "retry");
  assert.equal(agentCardView({ ...base, authReady: false }).action, "none");
});
