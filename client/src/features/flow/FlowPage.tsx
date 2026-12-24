import { DecisionPanel } from "./DecisionPanel.tsx";
import { FlowChat } from "./FlowChat.tsx";
import { FlowPreview } from "./FlowPreview.tsx";
import { FlowSidebar } from "./FlowSidebar.tsx";
import { MonitorPanel } from "./MonitorPanel.tsx";
import { SlateList } from "./SlateList.tsx";
import { useFlow } from "./use-flow.ts";

/**
 * Task 033 — `/ops/flow`: research, analysis, decision, paper order and
 * monitoring as one flow. The operator key is typed once (memory only);
 * every step, the preview and its confirmation, monitoring and chat use it
 * on this page, so nothing is entered twice. A link may name a decision
 * (`?d=`) or a game to start on (`?game=&contract=&contractSide=&origin=`).
 */
export function FlowPage({ onBack }: { onBack: () => void }) {
  const f = useFlow();
  const v = f.v;
  return (
    <main className="mx-auto max-w-6xl space-y-4 px-4 py-6">
      <button
        type="button"
        className="min-h-11 text-xs text-text-mute hover:text-text"
        onClick={onBack}
      >
        ← Mantua
      </button>
      <h1 className="text-xl font-semibold">Decisions</h1>
      <p className="text-sm text-text-dim">
        From research to a paper order and its follow-up, in one place. Paper trading only.
      </p>
      {!f.ready && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void f.start();
          }}
        >
          <label className="text-sm">
            Operator key
            <input
              type="password"
              autoComplete="off"
              value={f.key}
              onChange={(e) => {
                f.setKey(e.target.value);
              }}
              className="mt-1 block min-h-11 rounded-md border border-border-soft bg-bg-elev px-2"
            />
          </label>
          <button
            type="submit"
            disabled={f.busy || !f.key}
            className="min-h-11 rounded-md border border-border-soft px-4 text-sm"
          >
            Continue
          </button>
        </form>
      )}
      {f.error && (
        <p role="alert" className="text-sm">
          <strong>Error:</strong> {f.error}
        </p>
      )}
      {f.note && (
        <p role="status" className="text-sm">
          {f.note}
        </p>
      )}
      {f.ready && (
        <div className="grid gap-6 md:grid-cols-[16rem_1fr]">
          <div className="space-y-5">
            <FlowSidebar
              list={f.list}
              watchlist={f.watchlist}
              busy={f.busy}
              onSelect={(id) => void f.select(id)}
              onOpen={(g, c, s, o) => void f.open(g, c, s, o)}
              onFromPosition={(c) => void f.fromPosition(c)}
            />
            <SlateList
              opKey={f.key}
              busy={f.busy}
              onOpen={(g, c, s, o) => void f.open(g, c, s, o)}
            />
          </div>
          <div className="min-w-0 space-y-6">
            {v && (
              <>
                <DecisionPanel
                  key={v.decision.id}
                  v={v}
                  preview={f.current}
                  busy={f.busy}
                  onStep={(k, c) => void f.step(k, c)}
                  onOpenPreview={(id) => void f.openPreview(id)}
                  onMonitor={() => void f.monitorNow()}
                />
                <button
                  type="button"
                  disabled={f.busy}
                  className="min-h-11 text-sm underline"
                  onClick={() => void f.watchGame()}
                >
                  Watch this game
                </button>
              </>
            )}
            {f.preview && (
              <FlowPreview
                key={f.preview.id}
                opKey={f.key}
                initial={f.preview}
                onShown={f.previewShown}
                onChanged={() => void f.reload()}
                onClose={f.closePreview}
              />
            )}
            {f.monitor && <MonitorPanel m={f.monitor} />}
            <FlowChat
              opKey={f.key}
              decision={v ? { id: v.decision.id, gameId: v.decision.gameId } : null}
              onAfter={() => void f.reload()}
              onSelectDecision={(id) => void f.select(id)}
              onOpenPreview={(id) => void f.openPreview(id)}
            />
          </div>
        </div>
      )}
    </main>
  );
}
