# Evaluation procedure

Keep the benchmark split fixed. Use `development` to tune retrieval. Run `heldout` after the implementation and development results are fixed. If a held-out result motivates tuning of retrieval, guides, or the answering prompt, that set is now development evidence; create a new held-out set before making a new generalization claim. A defect in the evaluator must be recorded separately, with a regression test and the original evidence preserved. Do not change the question or its semantic rubric to improve a score.

## Retrieval

`npm run eval:benchmark -- retrieval heldout` measures relevant-document recall in the first three results. It excludes cases that require abstention. The report includes source revision, question-set SHA256, individual results, and the threshold result. Generic queries use the original catalogue; explicit framework/language contexts select matching variants.

## Answers and semantic review

Generate the prompt with `npm run eval:benchmark -- prompt heldout`. Give the model the prompt, not the case file or rubrics. Use a clean client run and permit only this server's read tools. Do not allow source-file access, refresh, or another documentation service. Record the client version, model reported by the client, tool transcript, and exact final JSON bytes privately.

Validate citation metadata and quote presence. Then read each answer, its rubric, and every cited source passage. Check whether the passage supports the claim, whether the answer contradicts it, and whether relevant qualifications are missing. An answer with a genuine but irrelevant quote must fail. Missing access and version coverage must be stated explicitly. Private-state and historical-guarantee cases require an explicit abstention. A question asking whether stale text can be called current can be answered correctly with “No”; its `requireAbstention: false` allows either flag value, while semantic review still requires the freshness limit.

Use this review format:

```json
{
  "reviewer": "Name or role, including whether this is the implementation author",
  "answersSha256": "SHA256 of the exact answers file bytes",
  "corpusRevision": "revision returned by the server",
  "casesSha256": "SHA256 of evaluation/cases.json",
  "verdicts": [
    {
      "caseId": "heldout-01",
      "correct": true,
      "citationsSupported": true,
      "reason": "Explain the actual support and any limits checked."
    }
  ]
}
```

Include one verdict per case. `citationsSupported` can be true for a justified abstention with no citations. Do not approve it if the answer invents private data. The scorer rejects a review bound to different answers, questions, or source revision. It also rejects missing or duplicate answers and verdicts.

The pass thresholds are 90% relevant-document recall, 90% correct answers, and 100% of critical cases. Answer correctness includes valid provenance and semantic support. Report an unavailable client separately from a failed answer. Do not describe protocol-only tests as proof of model answer quality.

## Scope of claims

The benchmark is project-authored. A clean answering process hides its rubrics, but the implementation author knows the question design. Report this limitation and identify the semantic reviewer. Passing this set does not establish expert performance for all agents, all questions, historical versions, or private runtime data.

If a client repairs a citation after validation feedback, preserve the initial answer and score. Report the repaired score separately; it is not an unassisted first-pass result.
