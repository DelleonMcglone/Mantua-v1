import { useState } from "react";

/**
 * Task 032 — opening a preview the assistant created: the link carries the
 * preview id; the owner enters the operator key (kept in memory only) and
 * the preview opens with its confirmation step. Nothing is placed until
 * the paper order is confirmed there.
 */
export function OpenPreview({
  id,
  busy,
  onOpen,
}: {
  id: string;
  busy: boolean;
  onOpen: (key: string) => void;
}) {
  const [key, setKey] = useState("");
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onOpen(key);
      }}
    >
      <label className="flex flex-col text-sm">
        Operator key
        <input
          type="password"
          autoComplete="off"
          className="mt-1 min-h-11 rounded-md border border-border-soft bg-bg-elev px-2"
          value={key}
          onChange={(e) => {
            setKey(e.target.value);
          }}
        />
      </label>
      <button
        type="submit"
        disabled={busy || key === ""}
        className="min-h-11 rounded-md border border-border-soft px-4 text-sm"
      >
        Open preview {id}
      </button>
    </form>
  );
}
