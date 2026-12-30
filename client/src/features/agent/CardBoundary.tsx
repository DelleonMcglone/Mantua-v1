import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * Task 117 — what a card shows when its tool result cannot be drawn: one
 * quiet line in place of the card. The reply's own text still says what
 * happened; nothing about the action itself is implied.
 */
export function UnreadableResult() {
  return (
    <div data-testid="unreadable-result" role="note" className="text-[12px] text-text-mute">
      This result could not be displayed.
    </div>
  );
}

/**
 * Task 117 — the second line of defence around one card. card-check.ts
 * refuses the results it can tell are incomplete; this catches a render
 * error it could not foresee, so one bad card is replaced by a line and
 * the rest of the reply, and the panel, keep working.
 */
export class CardBoundary extends Component<
  /** `fallback` replaces the line shown after a crash. */
  { tool: string; children: ReactNode; fallback?: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("agent card crashed", this.props.tool, error, info.componentStack);
  }

  override render() {
    return this.state.failed ? (this.props.fallback ?? <UnreadableResult />) : this.props.children;
  }
}
