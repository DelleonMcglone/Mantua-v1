/** Addresses outside the app's own routes that still open it at `/`. Pure. */

/** The landing page's old address: links to it open the home page. */
export function isWaitlistPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, "") === "/waitlist";
}

/** `/login` opens the home page with the sign-in up, then settles on `/`. */
export function isLoginPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, "") === "/login";
}
