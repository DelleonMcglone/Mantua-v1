import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";
import { exposureChange, type AgentDetail, type InboxItem } from "./inbox-core.ts";

const money = (n: number): string => `$${n.toFixed(2)}`;

function Field({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="flex items-baseline justify-between gap-4 border-t border-border-soft py-2">
      <dt className="text-[12px] text-text-mute">{label}</dt>
      <dd className="m-0 break-all text-right text-[13px] text-text">{value}</dd>
    </div>
  );
}

/**
 * "View agent reasoning" (owner's spec, 2026-12-13): the record kept with
 * an agent's action. Every value is one the server stored when the action
 * was recorded; a field nothing recorded is left out, and a missing reason
 * says so.
 */
export function AgentActivityDetail({
  item,
  detail,
  onClose,
}: {
  item: InboxItem;
  detail: AgentDetail;
  onClose: () => void;
}) {
  const change = exposureChange(detail.previousExposureUsd, detail.currentExposureUsd);
  const hasExposure = detail.previousExposureUsd !== null && detail.currentExposureUsd !== null;
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent data-testid="agent-detail" className="max-h-[90vh] overflow-auto">
        <span className="inline-block rounded-full border border-border-soft px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider text-green">
          Executed
        </span>
        <DialogTitle className="mt-2 text-[17px]">{detail.action}</DialogTitle>
        <DialogDescription className="mt-1 text-[12.5px] text-text-dim">
          {item.body}
        </DialogDescription>

        {hasExposure && (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-text-mute">
                Previous exposure
              </div>
              <div className="text-[22px] font-semibold text-text" data-testid="agent-detail-prev">
                {money(detail.previousExposureUsd ?? 0)}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-text-mute">
                Current exposure
              </div>
              <div className="text-[22px] font-semibold text-text" data-testid="agent-detail-now">
                {money(detail.currentExposureUsd ?? 0)}
              </div>
            </div>
            {change && <p className="col-span-2 m-0 text-[12.5px] text-text-dim">{change}</p>}
          </div>
        )}

        <div className="mt-4">
          <div className="text-[11px] uppercase tracking-wider text-text-mute">Reason</div>
          <p
            className="mt-1 text-[13px] leading-relaxed text-text"
            data-testid="agent-detail-reason"
          >
            {detail.reason ?? "No reasoning was recorded with this action."}
          </p>
        </div>

        <dl className="mb-0 mt-3">
          <Field label="Trigger" value={detail.trigger} />
          <Field label="Authorization" value={detail.authorization} />
          <Field label="Execution mode" value={detail.executionMode} />
          <Field label="Market source" value={detail.marketSource} />
          <Field label="Transaction" value={detail.reference} />
        </dl>
      </DialogContent>
    </Dialog>
  );
}
