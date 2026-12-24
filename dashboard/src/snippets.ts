import { $ } from "./format.ts";

/** The code behind the page, in the footer's tabs. */
const SNIPPETS: Record<string, string> = {
  "config.yaml": `<s># Name the calls you care about</s>
<em>ecosystem</em>: svm
<em>programs</em>:
  - <em>name</em>: Squads <s># every move starts here</s>
    …
  - <em>name</em>: KaminoLend
    <em>program_id</em>: KLend2g3cP87…
    <em>instructions</em>:
      - <em>name</em>: depositReserveLiquidity…V2
        <em>discriminator</em>: "0xd8e0bf1bcc9766af"
        <em>accounts</em>: [owner, obligation, …]
        <em>args</em>:
          - { name: liquidityAmount, type: u64 }`,
  "kamino.ts": `<s>// Only the calls you need reach you</s>
indexer.<em>onInstruction</em>({
  program: "KaminoLend",
  instruction: "depositReserveLiquidity…V2",
  <em>where</em>: { accounts: { reserve: USDC_RESERVES } },
  <em>fields</em>: {
    transaction: ["signature"],
    accountActivity: ["token.preAmount", …],
  },
}, async ({ instruction, context }) =&gt; {
  <s>// save the move, the vault, the rate</s>
});`,
  "live.graphql": `<s># Every new move, pushed to your app</s>
<em>subscription</em> LiveMoves {
  <em>Rebalance</em>(
    order_by: { time: desc }
    limit: 10
  ) {
    amount
    from { name }
    to { name }
    vault_id
    signature
  }
}`,
};
function snippet(name: string) {
  $("#tabs").innerHTML = Object.keys(SNIPPETS).map((n) => `<button role="tab" aria-selected="${n === name}">${n}</button>`).join("");
  for (const tab of document.querySelectorAll<HTMLElement>("#tabs button")) tab.onclick = () => snippet(tab.textContent!);
  $("#code").innerHTML = SNIPPETS[name]!;
}

export function snippets() {
  snippet("config.yaml");
  $("#copy").onclick = async () => {
    try { await navigator.clipboard.writeText($("#cmd").textContent!); $("#copy").textContent = "Copied"; }
    catch { getSelection()?.selectAllChildren($("#cmd")); }
  };
}
