import { useEffect, useRef } from "react";

/**
 * Run `onEnd` when the signed-in account signs out, expires or is replaced
 * by another, whichever button or timeout did it.
 * @param account the signed-in account's id, or null
 */
export function useAccountEnd(account: string | null, onEnd: () => void): void {
  const held = useRef(account);
  useEffect(() => {
    if (held.current !== null && held.current !== account) onEnd();
    held.current = account;
  });
}
