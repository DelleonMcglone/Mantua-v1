import { Section, List } from "./LegalPage.tsx";

/**
 * Privacy Policy — who we share information with (including the AI
 * processing disclosure), cookies, and how long each category is kept.
 * Rendered by `PrivacyPage.tsx`; mirrored in
 * `docs/legal/PRIVACY-POLICY-DRAFT.md`.
 */
export function SharingAndRetentionSections() {
  return (
    <>
      <Section title="How we share information">
        <p>
          We do not sell your personal information, and we never share it with advertisers. We share
          it only as follows.
        </p>
        <List>
          <li>
            <strong className="text-text">Service providers</strong> who run parts of the product on
            our behalf, and only to the extent they need it to perform that work: authentication and
            wallets (Privy), the agent&rsquo;s custodied wallet (Circle), hosting and databases,
            blockchain data, and the language-model provider (Anthropic) that answers the analyst
            and runs the agent.
          </li>
          <li>
            <strong className="text-text">AI processing.</strong> When you ask the analyst or the
            agent a question, the text of your question, the conversation so far, and the market and
            game data needed to answer it are sent to the language-model provider. We do not send
            your email address with it, and we do not use your conversations to train models.
          </li>
          <li>
            <strong className="text-text">Legal and safety.</strong> When we reasonably believe
            disclosure is required by law, legal process, or a government request, or is necessary
            to protect the rights, property, or safety of our users, the public, or us.
          </li>
          <li>
            <strong className="text-text">Business transfers.</strong> If we are involved in a
            merger, acquisition, financing, or sale of assets, information may be transferred as
            part of that transaction.
          </li>
          <li>
            <strong className="text-text">With your direction.</strong> When you ask us to share it,
            or connect a third-party service yourself.
          </li>
        </List>
        <p>
          Sports data flows inbound only. We fetch public schedules, scores, and team marks, and
          those requests carry no identifier for you — a data provider cannot learn from our traffic
          who holds a position.
        </p>
      </Section>

      <Section title="Cookies and similar technologies">
        <p>
          We use session cookies to keep you signed in, a cookie holding a random number, kept for
          31 days after your last visit to the chat, to count the questions you ask before signing
          in, and local browser storage to remember choices such as your theme, the order of games,
          a dismissed install prompt and trades that are still confirming, and that an account on
          this browser has confirmed its age. Your question thread is kept in your browser until you
          close the tab, sign out or clear it, and is sent with your next question so the answer can
          follow it.
        </p>
        <p>
          We use no third-party advertising cookies, no analytics pixels, and no session-replay
          tools. You can block or delete cookies in your browser settings; parts of the app will not
          work correctly without the ones needed for sign-in.
        </p>
      </Section>

      <Section title="Data retention">
        <p>We do not yet delete inactive accounts automatically. How long we keep each category:</p>
        <List>
          <li>
            <strong className="text-text">Account, preferences and conversations</strong>, along
            with your alerts, agent settings, hedging strategies, paper trades and Terms
            acceptances: until you delete your account.
          </li>
          <li>
            <strong className="text-text">Trade and transaction records</strong>: kept after your
            account is deleted, as the next section explains.
          </li>
          <li>
            <strong className="text-text">Audit log</strong> of actions you attempt, with your IP
            address and browser type: until you delete your account. After that we keep the action
            and any amounts, without your IP address or browser type.
          </li>
          <li>
            <strong className="text-text">Counts of questions asked before signing in</strong>: up
            to 31 days. We keep a coded form of the cookie and of your IP address, the time, and
            whether the question was answered. We do not keep the question with it.
          </li>
          <li>
            <strong className="text-text">Server logs</strong>: for the period our hosting provider
            keeps them.
          </li>
        </List>
        <p>
          If we restore our database from a backup, we repeat the account deletions made since that
          backup, as far as our records of them survive. Aggregated or de-identified data that can
          no longer be linked to you may be kept longer. On-chain data, as noted above, cannot be
          deleted by anyone.
        </p>
      </Section>

      <Section title="Deleting your account">
        <p>
          You can delete your account in the app: open your profile and choose Delete account. You
          can also email us, and you need to if your account is under an eligibility review, an
          institution controls your agent&rsquo;s wallet, or your agent has a wallet on a network we
          no longer use. Before deletion can start you need to withdraw your funds and close your
          positions, because deleting your login also ends your access to the wallet it created and
          to your agent&rsquo;s wallet.
        </p>
        <p>
          We wait 14 days, and you can cancel in that time. We then delete your login and, one to
          three days later, your records. If your wallets are not empty when the 14 days end, or we
          cannot check them, we wait until they are.
        </p>
        <List>
          <li>
            <strong className="text-text">What we delete.</strong> Your login, email address,
            preferences, conversations with the agent, comments, notifications, alerts, agent
            settings and public agent page, hedging strategies, paper trades, activity history, age
            confirmation and Terms acceptances. We remove the text of your support requests, and
            your IP address and browser type from our audit log.
          </li>
          <li>
            <strong className="text-text">What we keep.</strong> Records of trades and transactions
            under your wallet address, including daily spending totals, records of an institution
            you belonged to, and forecasts the agent made. We keep them for accounting, settlement
            and market integrity. They no longer link to your login or email address.
          </li>
          <li>
            <strong className="text-text">What we cannot delete.</strong> Transactions on a public
            blockchain, and copies held under their own retention terms by the providers named
            above. That includes text already sent to the language-model provider, and a support
            request already passed to our support team or written to our server logs.
          </li>
        </List>
      </Section>
    </>
  );
}
