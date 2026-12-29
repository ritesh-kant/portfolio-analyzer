# Video study (Thraxx Trades)

Claude agents that learn the whole channel first, then check the AR strategy against all of it, and test only what you pick.

| Step | Who | May write | Started by |
|---|---|---|---|
| Watch: transcript and picture → `notes/<id>.md` | `ar-video-watcher` | notes only, no shell | the schedule or `/ar-videos` |
| Learn: merge the notes into one method → `playbook.md` | `ar-playbook-keeper` | the playbook | the same run |
| Compare every rule with the code → `alignment.md`, `findings.md` | `ar-rule-checker` | those two files | the same schedule, **once everything is studied**, then for each new upload |
| Build one finding, off by default, before/after → `reports/F-….md` | `ar-change-builder` | a separate copy of the repo | you: `/ar-build F-001` |
| Check that work again from scratch | `ar-change-reviewer` | the report only | the same run |
| Keep, change or drop | you | | |

- `videos.json`: every video and Short and how far it has been studied. `node research/video-reviews/tools/videos.mjs status`
- `tools/compare.mjs`: the before/after replay on the base preset `imb_fixedR_against4h`, with results cached per session (`--fresh` runs all again), and the test that old settings give identical results.
- The agents live in `.claude/agents/`, the commands in `.claude/skills/`, and the hook that refuses commits, pushes, deletes, deploys,
  key files and writes elsewhere in `.claude/hooks/video-agents-guard.mjs`. `.claude` is git-ignored, so these exist only on this Mac.
- The hook stops ordinary commands; it is not a sandbox. The review step and your decision are the real gate.
- Notes are in our own words with links to the second. The repository is public: no transcripts and no images from the videos.

## When two videos contradict each other

The most recently uploaded one decides (user's rule, 2026-12-23). A rule's text in `playbook.md` is the newest version; `Decided by` names that video and `Replaced` keeps the older versions with links. A video that is only silent about a rule, covers another situation, or shows a trade without explaining it does not replace anything. `tools/videos.mjs order` checks this, and the comparison with our system cannot be finished before it is clean.

## Refining, after the learning and before the comparison

`tools/videos.mjs refine` names what is left; `playbook-before-refine.md` keeps the version before it.

1. **Gaps** (`gaps/`): what he leaves open is looked up in all his videos first, then in outside sources. Each answer is marked `video`, `outside`, `not said` or `not needed`. Only `video` answers enter the playbook; an outside answer is never presented as his teaching.
2. **Fact-check** (`checks/`): another agent checks every rule against the notes and the video. The tool itself refuses a link that is not in the note it cites, a number that no cited note contains and nobody explained, and a rule that was changed after its check.

## Asking questions

`/ar-ask <question>` in a Claude chat opened in this folder answers from the playbook and the notes, with video links. It changes nothing.
The search behind it: `node research/video-reviews/tools/ask.mjs` (`find`, `rule`, `note`, `videos`).
