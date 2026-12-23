---
name: card
description: Run one task card (a GitHub issue) from plan to pull request, or resume one that was interrupted. Use when the owner asks to start, continue or finish a card, or describes a change they want made to the app.
argument-hint: "[issue number, or a description of the change]"
---

Card: $ARGUMENTS

Work through these steps in order. The card's state lives in the issue, its branch and its pull request, so any session can
resume it. "The rules file" is the repository's `AGENTS.md` or `CLAUDE.md`.

This session's effort is `${CLAUDE_EFFORT}`; your system prompt names your model. That effort was fixed when this skill loaded:
after the owner changes the level, read it again with `echo "$CLAUDE_EFFORT"` in Bash.

1. **Find the card.**
   - A number: `gh issue view <number> --json number,title,state,labels,body,comments`. (With `--comments` instead, `gh` leaves
     out the card's own text when its output is not a terminal.)
   - A description: write a draft issue (goal, scope, not in scope, checks, lane) and show it to the owner. Create the issue
     with `gh issue create`, labelled with its lane, only after they agree. Then continue with its number.
   - Nothing: list open issues labelled `ready` and ask which one.

2. **Check where it stands.** `git fetch origin`. Look for a branch `card/<number>-*`, local or on origin, and an open pull
   request for it. If a pull request is open, report its state and stop unless the owner asked for changes. If a branch exists,
   continue from the progress comment on the issue. If the working tree has uncommitted changes that are not this card's, stop
   and say so.

3. **Plan.** Decide the lane from the rules file, and size the card `normal` or `hard`, with a one-line reason. Hard means at
   least one of: it changes a simulation, odds or other calculations; it changes how data is collected or published; it is a
   fault whose cause is not known yet; it changes several parts that depend on each other. The full lane alone does not make a
   card hard. The owner can overrule the size at any time; it applies from the next `implementer` attempt.
   Before planning goes further, compare your own model and effort with the size. Normal needs at least Opus at medium, hard at
   least Opus at high; a model stronger than Opus is enough for the model. If too low, say in one line what to set
   (`/model ...`, `/effort ...`); a session cannot change its own level. Normal: warn and go on. Hard: warn and stop, before
   posting anything, creating a branch or starting an agent, until the owner changes the level or says to go on.
   When resuming, take the size and the attempts so far from the plan and progress comments, and compare the level again.
   Write a plan of at most ten lines: files to change, tests to add, lane, size and its reason, the implementer's first level.
   If the lane is full, or the card leaves a real choice open, ask the owner in one message with a default for each question,
   and wait. Otherwise go on. Post the plan as a comment on the issue.
   Then post the progress comment, which the owner watches from the GitHub app:

       <!-- card-progress -->
       Progress: [x] planned  [ ] implementing  [ ] review  [ ] browser checks (full lane)  [ ] pull request
       Implementer attempts: 1: <model>, <effort>
       Now: <one line>. Updated <UTC time>.

   It is one comment, edited in place at every later step. `gh issue comment` prints its link, which ends in
   `#issuecomment-<id>`. Edit that ID and no other:
   `gh api -X PATCH repos/<owner>/<repo>/issues/comments/<id> -f body="..."`. Never use `--edit-last`: the owner may comment
   from the same account, and it would overwrite their words. When resuming, find the ID by the `card-progress` marker.

4. **Branch.** `git switch --no-track -c card/<number>-<two or three words> origin/main`.

5. **Implement.** Give the `implementer` agent the card text, the plan and the branch name. Add each attempt's model and effort
   to the progress comment.
   - Normal: call it without a model or effort, so its own file decides (Sonnet, medium). Hard: `model: opus`, `effort: high`.
   - Step up after a failure (the first review FAIL, a stop because tests still fail after two rounds, or a failed browser
     check): the next attempt uses `model: opus`, `effort: high`, or keeps that level if the last one had it. Make it a new
     `implementer` call, never a message to the earlier agent, which would keep its old level. Give it the card text, the plan,
     the branch name and the failure (the review list, or the failing tests).
   - A stop with failing tests gets one new attempt; if that also stops, stop the card and tell the owner. The higher level
     never adds attempts.
   - Never use an effort above high unless the owner asks for it on this card.

6. **Review.** Give the `reviewer` agent the card text and the branch name, not the implementer's report. Call it without a
   model or effort.
   If it says FAIL, send its numbered list to a new `implementer` as step 5 says, then review again.
   A second FAIL: stop, post both reviews as a comment on the issue, and tell the owner what is in the way.

7. **Full lane only.** Run the browser checks with the command in the rules file. A failure goes back to step 5 once, at the
   stepped-up level. If the rules file says there is no such command, write "browser checks
   not run" in the pull request and in your report.

8. **Pull request.** `git push -u origin <branch>`. `gh pr create` with a body that has: what changed (three lines), how it was
   tested (the test summary line), the lane, the size and its reason, the model and effort of each `implementer` attempt, and
   `Closes #<number>`.

9. **Report.** Comment on the issue: "Pull request <link> opened; reviewer PASS; tests <summary line>." Tell the owner the
   link, three lines on what changed, and anything they must decide. Then stop. Do not merge.

Throughout: update the progress comment when a step starts, when the reviewer reports, and when you stop for any reason (say
why in the "Now" line). Keep test output and diffs out of the conversation; the agents read them, you read their reports. If
something outside these steps is needed (a secret, a repository setting, a file the card does not cover), stop and ask.
