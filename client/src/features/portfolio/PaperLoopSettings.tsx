import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { api, ApiError } from "@/lib/api.ts";

interface PaperPolicyWire {
  enabled: boolean;
  maxStakePerTradeUsd: number;
  dailyBudgetUsd: number;
  autoLoop: boolean;
  autoLoopStakeUsd: number;
}

const DEFAULTS: PaperPolicyWire = {
  enabled: true,
  maxStakePerTradeUsd: 25,
  dailyBudgetUsd: 100,
  autoLoop: false,
  autoLoopStakeUsd: 10,
};

/**
 * Task 114 (PT-010) — the opt-in for the unprompted paper-trading loop,
 * one PATCH to the agent policy's `paper` block. Off by default: the agent
 * only paper trades on its own when the user turns this on, and then only
 * on matchups whose brief says Paper trade, at this stake, inside the
 * per-trade and daily paper limits. Simulated; no USDC.
 */
export function PaperLoopSettings({ agentFillsToday }: { agentFillsToday: number }) {
  const [paper, setPaper] = useState<PaperPolicyWire>(DEFAULTS);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ paper: Partial<PaperPolicyWire> }>("/api/agent/policy")
      .then((r) => {
        setPaper({ ...DEFAULTS, ...r.paper });
      })
      .catch(() => undefined);
  }, []);

  const save = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await api.patch("/api/agent/policy", {
        paper: {
          autoLoop: paper.autoLoop,
          autoLoopStakeUsd: paper.autoLoopStakeUsd,
          maxStakePerTradeUsd: paper.maxStakePerTradeUsd,
          dailyBudgetUsd: paper.dailyBudgetUsd,
        },
      });
      setNotice("Saved.");
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const stake = Math.min(paper.autoLoopStakeUsd, paper.maxStakePerTradeUsd);
  return (
    <div
      className="mt-3 rounded-sm border border-dashed border-border-soft px-3 py-2.5"
      data-testid="paper-loop-settings"
    >
      <div className="text-[11px] font-medium uppercase tracking-wider text-text-mute">
        Agent paper trading on its own
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-text-dim">
        Every hour the agent reads the pregame slate and paper trades the matchups whose brief says{" "}
        <span className="text-text">Paper trade</span> — a material, explainable disagreement on
        complete data, never a bare gap — at ${stake.toFixed(0)} each, one per game, inside your
        per-trade (${paper.maxStakePerTradeUsd.toFixed(0)}) and daily ($
        {paper.dailyBudgetUsd.toFixed(0)}) paper limits. Each fill records its thesis. Simulated: no
        USDC moves, and nothing here touches real trading.
        {agentFillsToday > 0 ? ` ${String(agentFillsToday)} agent paper fills today.` : ""}
      </p>
      <label className="mt-2 flex items-center gap-2 text-[12px]">
        <input
          type="checkbox"
          checked={paper.autoLoop}
          onChange={(e) => {
            setPaper({ ...paper, autoLoop: e.target.checked });
          }}
        />
        Let the agent paper trade on its own
      </label>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1 text-[12px]">
          <span className="text-text-dim">Stake per auto trade ($)</span>
          <Input
            type="number"
            inputMode="decimal"
            step="1"
            value={String(paper.autoLoopStakeUsd)}
            onChange={(e) => {
              setPaper({ ...paper, autoLoopStakeUsd: Number(e.target.value) });
            }}
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px]">
          <span className="text-text-dim">Max per paper trade ($)</span>
          <Input
            type="number"
            inputMode="decimal"
            step="1"
            value={String(paper.maxStakePerTradeUsd)}
            onChange={(e) => {
              setPaper({ ...paper, maxStakePerTradeUsd: Number(e.target.value) });
            }}
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px]">
          <span className="text-text-dim">Daily paper budget ($)</span>
          <Input
            type="number"
            inputMode="decimal"
            step="5"
            value={String(paper.dailyBudgetUsd)}
            onChange={(e) => {
              setPaper({ ...paper, dailyBudgetUsd: Number(e.target.value) });
            }}
          />
        </label>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Button variant="primary" size="sm" disabled={saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Save"}
        </Button>
        {notice && <span className="text-[11px] text-text-dim">{notice}</span>}
      </div>
    </div>
  );
}
