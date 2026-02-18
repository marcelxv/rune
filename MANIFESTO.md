# Rune

## The problem with letting LLMs decide

AI agents are getting good at reasoning. They can read a contract, understand a policy,
weigh trade-offs. But "good at reasoning" is not the same as "deterministic."

Ask the same agent whether to approve a $12,000 refund on a Monday and on a Friday and
you might get two different answers. Ask it twice in the same session and the second
answer might contradict the first. That's not a bug. That's what probabilistic systems do.

For a lot of decisions, that's fine. For decisions that touch money, access, compliance,
or anything that gets audited — it isn't.

This isn't speculation. SOP-Bench (Amazon, arXiv:2506.08119, 2025) evaluated two
production-grade agent architectures — both running Claude 3.5 Sonnet — against
industrial Standard Operating Procedures across 1,800+ tasks in healthcare, logistics,
finance, and content moderation. Average task success: 27% and 48%. On structured,
rule-based decision workflows specifically — patient intake, content flagging — success
rates collapsed to near zero for both agents. The paper's own diagnosis:

> *"ReAct-Agent fails completely on tasks that demand precise form filling and
> tool invocation — highlighting its difficulty with structured,
> deterministic workflows."*

The problem isn't model capability. It's category mismatch. You're asking a probabilistic
system to do a deterministic job.

---

## What Rune is

Rune is a small language for encoding decision logic as a finite state machine.

You declare your inputs. You declare your possible outcomes. You write the rules that
connect them. Given the same inputs, Rune always reaches the same terminal. Always.

```
version "0.1"

input amount: number
input customer_tier: enum("standard", "gold", "vip")
input days_since_purchase: number

initial review

state review {
  when days_since_purchase > 90 then reject
  when amount > 500 && customer_tier == "standard" then escalate
  when amount > 2000 then escalate
  else approve
}

state escalate {
  when customer_tier == "vip" then approve
  else manual_review
}

terminal approve
terminal reject
terminal escalate
terminal manual_review
```

That's it. No special runtime. No database. No server. A `.rune` file is plain text,
version-controlled, diffable, and reviewable by anyone — including your compliance team.

---

## Where Rune sits in an agent system

```
User request
    ↓
LLM reasons about context, extracts structured facts
    ↓
Rune evaluates the policy with those facts        ← deterministic hard boundary
    ↓
terminal: approve / reject / escalate
    ↓
Agent takes the action
```

The LLM does what LLMs are good at: reading unstructured input, understanding intent,
extracting the facts the policy needs. Rune does what LLMs are not: making the same
decision every single time.

---

## What you get

**Auditability.** Every evaluation produces a path: which states were visited, which
rule fired, why. You can store this next to the action it authorized.

**Testability.** `rune gsi policy.rune` generates synthetic test cases — one per
reachable terminal, plus boundary values for every numeric threshold. Run them before
you deploy. Diff them when the policy changes.

**Extractability.** You have a Word document or a PDF that describes how approvals work.
`rune extract` reads it, sends it to an LLM, and gives you back a `.rune` file you can
lint, test, and put under version control. The document becomes executable.

**Readability.** A `.rune` file is the policy. Not a diagram, not a comment, not a wiki
page that drifts out of sync. The file that runs is the file that documents.

---

## What Rune does not do

**Rune is not a general-purpose rule engine.** If you need salience, rule priorities,
forward chaining, or truth maintenance, look at OPA or Drools. Rune evaluates rules in
the order you write them, first match wins, and that is intentional.

**Rune is not a workflow engine.** No async steps, no timers, no waiting for external
events. A Rune evaluation is synchronous and pure. If your decision requires calling an
API mid-evaluation, that call happens before Rune runs, and the result becomes an input.

**Rune does not fetch or validate data.** It consumes pre-computed inputs. The caller
is responsible for checking the database, verifying the signature, and computing the
boolean. Rune consumes the result. This boundary is intentional — it keeps the policy
layer pure and the integration layer testable separately.

**Rune is not for every decision.** If the logic genuinely requires LLM reasoning —
ambiguous text, nuanced judgment, open-ended evaluation — don't force it into a policy.
Use Rune for the decisions that have a right answer once the facts are known.

**Rune does not replace your LLM.** It works alongside it. The LLM handles context,
nuance, and extraction. Rune handles the final gate.

---

## What Rune doesn't solve

SOP-Bench also exposed a different class of failure: tool selection errors, parameter
hallucination, incorrect sequencing across multi-step workflows. Agents invoked the
wrong tool on nearly every task when the available tool set was larger than needed.

Rune does not fix this. Rune is not a workflow engine. It doesn't orchestrate tool calls,
manage sequences, or handle the data retrieval steps that precede a decision. If your
agent is failing at those layers, that's a separate problem.

What Rune fixes is narrower and more specific: the final decision gate. Once your agent
has gathered the facts, Rune takes over and makes the call deterministically. The two
problems are adjacent, not the same.

---

## The bet

AI agents are moving into production. They're approving things, rejecting things,
taking actions with real consequences. The teams that ship confidently will be the ones
that put a hard, auditable boundary between "the model thinks" and "the system does."

Rune is that boundary. Small, honest, and boring in exactly the right way.

---

**Install**
```bash
npx @rune/cli lint policy.rune
npx @rune/cli eval policy.rune --input input.json
npx @rune/cli extract document.pdf --provider openai --api-key $OPENAI_API_KEY
```

**Source:** github.com/marcel-scognamiglio/rune
**License:** MIT

---

*Built by [Marcel Scognamiglio](https://marcelscog.vercel.app) — Staff AI Engineer
building AI-driven document validation at scale. Rune was extracted from that work.*
