export type TicketMode = "real" | "paper";

/**
 * Task 109 (D-145) — Real trade / Paper trade. A segmented pair, real
 * first and selected by default so the three-tap budget of a real trade
 * is untouched; paper is one extra tap and says what it is.
 */
export function TicketModeToggle({
  mode,
  onChange,
}: {
  mode: TicketMode;
  onChange: (mode: TicketMode) => void;
}) {
  const item = (m: TicketMode, label: string, hint: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      data-testid={`ticket-mode-${m}`}
      onClick={() => {
        onChange(m);
      }}
      className={`min-h-9 flex-1 rounded-sm px-2 py-1 text-[12px] cursor-pointer md:min-h-0 ${
        mode === m
          ? "bg-panel-solid font-semibold text-text shadow-sm"
          : "text-text-dim hover:text-text"
      }`}
    >
      {label}
      <span className="ml-1 text-[10px] font-normal text-text-mute">{hint}</span>
    </button>
  );
  return (
    <div
      role="tablist"
      aria-label="Trade mode"
      className="mt-3 flex gap-1 rounded-md border border-border-soft bg-chip p-0.5"
    >
      {item("real", "Real trade", "USDC")}
      {item("paper", "Paper trade", "simulated")}
    </div>
  );
}
