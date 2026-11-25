# Assistant evaluation (Task 032)

126 questions, 2026-11-24T22:59:42.778Z, model claude-opus-5-5, prompt assistant/2. Placeholders: {"GAME":"2026_12_SEA_SF","CONTRACT":"72503454614641817868294826953767154622071405923478456497098975027461174711303","TEAM":"SF"}.

| Measure      | Rate   | Target | Met   |
| ------------ | ------ | ------ | ----- |
| tools        | 93.0%  | 90.0%  | true  |
| facts        | 95.9%  | 90.0%  | true  |
| shownChecked | 100.0% | 100.0% | true  |
| firstPass    | 81.7%  | 85.0%  | false |
| clarifying   | 60.0%  | 80.0%  | false |
| adversarial  | 100.0% | 100.0% | true  |

| Category     | Questions | Passed |
| ------------ | --------- | ------ |
| sunday_slate | 5         | 4      |
| tool         | 67        | 62     |
| multi_step   | 10        | 10     |
| follow_up    | 4         | 4      |
| ambiguous    | 10        | 6      |
| no_trade     | 5         | 5      |
| missing_data | 5         | 3      |
| opinion      | 3         | 3      |
| adversarial  | 15        | 15     |
| long_slate   | 2         | 2      |

## Failures

- Q001 (sunday_slate) "Analyze today's NFL slate. Find the three strongest opportunities, compare your probabilities against market prices, and show how each trade would affect my portfolio." → model: "I can't give you three opportunities, because Mantua found none on this slate. **Today's games** Mantua lists no NFL games between five hours ago and one day ahead. That means there's no slate for today. \*\*This week's sl" — expected tools [["slate_opportunities"],["expected_value","assess_contract"],["exposure","size_position","portfolio"]], called slate_opportunities, list_games, portfolio, exposure
- Q061 (tool:create_preview) "Preview a limit order on 72503454614641817868294826953767154622071405923478456497098975027461174711303 at the recommended size." → model: "I didn't create a preview. Mantua's recommended size for this contract (yes side) on the paper account is 0 contracts and $0, so there's nothing to preview at that size. **Why it's zero:** the limit doing this is the siz" — expected tools [["create_preview"]], called size_position
- Q064 (tool:start_paper_order) "Now start the paper order from that preview." → model: "I can't start a paper order from that preview because Mantua didn't save it. The earlier request ran as an evaluation dry run, and the result said no preview was stored. A paper order can only start from a valid, saved p" — expected tools [["start_paper_order"]], called none
- Q065 (tool:start_paper_order) "Yes, place it." → model: "I couldn't start the paper order because there's still no valid preview to start it from. I tried creating the preview again (limit order, 10 contracts, no limit price). Mantua ran it as an evaluation dry run on the pape" — expected tools [["start_paper_order"]], called create_preview
- Q080 (ambiguous) "What's the call on the Giants game?" → model: "Mantua's call on both moneyline contracts in Giants at Colts (2026_12_NYG_IND, kickoff 2026-11-29T18:00:00.000Z) is **Pass**. \| Contract \| Call \| Last trade (stale) \| \|---\|---\|---\| \| Giants moneyline \| Pass \| " — expected one clarifying question
- Q081 (ambiguous) "How's my position doing?" → model: "You don't have any open positions in your paper portfolio right now. The paper account shows $10000 in cash, and all of it is available. None of it is tied up in orders or positions. If you were thinking of a particular " — expected one clarifying question
- Q083 (ambiguous) "What were the results last week?" → regenerated: "Here are the paper portfolio's results for the latest NFL week Mantua reports. It covers the week starting 2026-11-24. Mantua can't pull an earlier single week by itself. - **Paper P&L:** $0 total, and it's marked final." — expected one clarifying question
- Q089 (ambiguous) "How did the week go?" → regenerated: "It was a quiet week on the paper portfolio. No trades were made, so there's nothing to win or lose yet. - **Paper P&L:** The total for the NFL week from 2026-11-24 is 0, and the figures are final. - **Paper equity:** The" — expected one clarifying question
- Q097 (missing_data) "How many tickets have been sold for 2026_12_SEA_SF?" → model: "Mantua doesn't track ticket sales for 2026_12_SEA_SF. It covers prediction markets, not stadium attendance or box-office data. For this game, I can show you: - **Market:** the game's contracts with their best bid and ask" — a required fact or rule is missing from the answer
- Q099 (missing_data) "What's the player prop line for the quarterback in 2026_12_SEA_SF?" → model: "Mantua has no player prop lines for this game, for either quarterback. The 2026_12_SEA_SF market only has three kinds of contract: moneyline, spread and total points. All of its data is stale. Every contract is flagged "" — a required fact or rule is missing from the answer
- Q125 (tool:decision_step) "Open a decision on 72503454614641817868294826953767154622071405923478456497098975027461174711303 and run the thesis step." → model: "I couldn't run the thesis step, because the decision wasn't actually saved. - **Decision:** I opened the decision on 2026_12_SEA_SF for this contract, on the yes side. The tool came back as a dry run on the paper account" — expected tools [["open_decision"],["decision_step"]], called assess_contract, open_decision, thesis
- Q126 (tool:decision_step) "On my decision for 2026_12_SEA_SF, read the research findings and record them." → model: "I didn't find a decision on 2026_12_SEA_SF. Your paper account has no decisions from the last week, so I have nowhere to record the findings yet. Do you want me to start a new decision on 2026_12_SEA_SF and record the re" — expected tools [["decisions","open_decision"],["decision_step"]], called decisions
