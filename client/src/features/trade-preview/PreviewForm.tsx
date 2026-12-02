import { useState } from "react";
import type { CreateBody } from "./preview-api.ts";

/**
 * Task 028 — what to preview: the operator key (kept in memory only), the
 * contract, the paper account, the order type, and optionally a size (the
 * recommendation when empty) and a limit price (the worst price for the
 * size when empty). Every field has a label.
 */
export function PreviewForm({
  busy,
  onSubmit,
}: {
  busy: boolean;
  onSubmit: (key: string, form: CreateBody) => void;
}) {
  const [key, setKey] = useState("");
  const [form, setForm] = useState<CreateBody>({
    contractId: "",
    accountId: "",
    kind: "limit",
    limitPrice: null,
    size: null,
  });
  const field =
    "mt-1 block min-h-11 w-full rounded-md border border-border-soft bg-bg-elev px-2 py-1.5 text-sm";
  const set =
    (k: keyof CreateBody) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      const v = e.target.value;
      setForm({
        ...form,
        [k]: k === "size" || k === "limitPrice" ? (v === "" ? null : Number(v)) : v,
      });
    };
  return (
    <form
      aria-label="Preview a paper trade"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(key, form);
      }}
    >
      <label className="text-sm">
        Operator key
        <input
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => {
            setKey(e.target.value);
          }}
          className={field}
        />
      </label>
      <label className="text-sm">
        Contract (token id)
        <input value={form.contractId} onChange={set("contractId")} className={field} />
      </label>
      <label className="text-sm">
        Paper account
        <input value={form.accountId} onChange={set("accountId")} className={field} />
      </label>
      <label className="text-sm">
        Order type
        <select value={form.kind} onChange={set("kind")} className={field}>
          <option value="limit">Limit</option>
          <option value="market">Market</option>
        </select>
      </label>
      <label className="text-sm">
        Size (contracts; empty: the recommendation)
        <input
          inputMode="decimal"
          value={form.size ?? ""}
          onChange={set("size")}
          className={field}
        />
      </label>
      {form.kind === "limit" && (
        <label className="text-sm">
          Limit price (empty: the worst price for the size)
          <input
            inputMode="decimal"
            value={form.limitPrice ?? ""}
            onChange={set("limitPrice")}
            className={field}
          />
        </label>
      )}
      <button
        type="submit"
        disabled={busy}
        className="min-h-11 rounded-md border border-border-soft bg-bg-elev px-3 py-2 text-sm hover:border-accent disabled:opacity-50 sm:col-span-2"
      >
        Preview
      </button>
    </form>
  );
}
