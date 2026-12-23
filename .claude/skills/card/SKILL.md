---
name: card
description: Run one task card (a GitHub issue) from plan to pull request, or resume one that was interrupted. Use when the owner asks to start, continue or finish a card, or describes a change they want made to the app.
argument-hint: "[issue number, or a description of the change]"
---

Card: $ARGUMENTS

Work through the steps in order. The card's state lives in the issue, its branch and its pull request, so any session can
resume it. "The rules file" is the repository's `AGENTS.md` or `CLAUDE.md`. Steps 1 and 2 say when to use "Size and level";
steps 3 to 7 use "Comments on the issue" and "Attempts", which follow the steps.

## Size and level

**Size** the card `normal` or `hard`, with a one-line reason. When resuming, take the size from the plan comment. If it has none
(an older card), size the card now and add the size to that comment once the level below is settled. Hard means at least one of
these (the full lane alone does not make a card hard):

- it changes a simulation, odds or other calculations;
- it changes how data is collected or published;
- it is a fault whose cause is not known yet;
- it changes several parts that depend on each other.

**Compare** your own level with the size. Your effort is `${CLAUDE_EFFORT}`; your system prompt names your model. Normal needs
at least Opus at medium, hard at least Opus at high; a model stronger than Opus also meets the model part. If yours is too low,
say in one line what to set (`/model ...`, `/effort ...`); you cannot change it yourself.

- Normal: warn and go on.
- Hard: warn and stop. Write nothing to GitHub, create no branch and start no agent. The owner either sets the level and types
  `/card` again with the same number or description, which loads the new effort, or says to go on, which accepts your level for
  this card.

The owner can overrule the size at any time. Write the new size and reason into the plan comment, then compare again. The new
size applies from the next attempt.

## Steps

1. **Find the card.**
   - A number: `gh issue view <number> --json number,title,state,labels,body,comments`. (With `--comments` instead, `gh` leaves
     out the card's own text when its output is not a terminal.)
   - A description: write a draft issue (goal, scope, not in scope, checks, lane), do "Size and level" on it, and show it to
     the owner. Create the issue with `gh issue create`, labelled with its lane, only after they agree. Then continue with its
     number.
   - Nothing: list open issues labelled `ready` and ask which one.

2. **Check where it stands.** `git fetch origin`. Look for a branch `card/<number>-*`, local or on origin, and an open pull
   request for it.
   - If the working tree has uncommitted changes that are not this card's, stop and say so.
   - If a pull request is open, report its state and stop unless the owner asked for changes. Those are a new attempt (step 5)
     at the level of the card's size, recorded like the others, followed by steps 6 to 8 on the same pull request.
   - If you are going on, with a new or a resumed card, do "Size and level" now, unless step 1 just did.
   - If a branch or a progress comment exists, continue from the progress comment. Otherwise go to step 3.

3. **Plan.** Decide the lane from the rules file. Write a plan of at most ten lines: files to change, tests to add, lane, size
   and its reason, the level of the first attempt.
   If the lane is full, or the card leaves a real choice open, ask the owner in one message with a default for each question,
   and wait. Otherwise go on. Post the plan comment, then the progress comment.

4. **Branch.** `git switch --no-track -c card/<number>-<two or three words> origin/main`.

5. **Implement.** Give the `implementer` agent the card text, the plan and the branch name, at the level "Attempts" gives.

6. **Review.** Give the `reviewer` agent the card text and the branch name, not the implementer's report. Call it without a
   model or effort. After a FAIL that allows a new attempt, go back to step 5.

7. **Full lane only.** Run the browser checks with the command in the rules file. After a failure that allows a new attempt, go
   back to step 5. If the rules file says there is no such command, write "browser checks not run" in the pull request and in
   your report.

8. **Pull request.** `git push -u origin <branch>`. `gh pr create` with a body that has: what changed (three lines), how it was
   tested (the test summary line), the lane, the size and its reason, the model and effort of each attempt, and
   `Closes #<number>`. If the pull request is already open, update its body instead.

9. **Report.** Comment on the issue: "Pull request <link> opened; reviewer PASS; tests <summary line>." Tell the owner the
   link, three lines on what changed, and anything they must decide. Then stop. Do not merge.

## Attempts

An attempt is one new call of the `implementer`. Never send a message to an earlier one: it would keep its old level.

- First attempt, normal card: call it without a model or effort, so its own file decides (Sonnet, medium).
- First attempt, hard card: `model: opus`, `effort: high`.
- After any failure: `model: opus`, `effort: high`, whatever the size. Also give it the failure: the review's list, or the
  failing tests or browser checks.
- Never use an effort above high unless the owner asks for it on this card.

The limits are per card, not per session. The higher level never adds attempts.

| Failure                                 | Gets a new attempt   | Stops the card       |
| --------------------------------------- | -------------------- | -------------------- |
| The implementer stops, tests still fail | on the first attempt | on any later attempt |
| Review FAIL                             | the first            | the second           |
| Browser checks fail                     | the first            | the second           |

When the card stops, tell the owner what is in the way.

## Comments on the issue

- **Plan comment:** starts with `<!-- card-plan -->`.
- **Failure comment:** post one as soon as a failure happens, with the review's numbered list or the names of what failed.
- **Progress comment:** the owner watches it from the GitHub app. List an attempt when it starts, not before, with its state:
  running, tests pass, tests still fail, review FAIL, review PASS or browser FAIL. Before the first attempt, write `none yet`.

      <!-- card-progress -->
      Progress: [x] planned  [x] implementing  [ ] review  [ ] browser checks (full lane)  [ ] pull request
      Implementer attempts: 1: Sonnet, medium (review FAIL); 2: Opus, high (running)
      Now: <one line>. Updated <UTC time>.

  Update it when a step or an attempt starts, when an agent reports, and when you stop for any reason (say why in the "Now"
  line). The one exception is a stop for a too-low level, which writes nothing.

The plan and progress comments are each one comment, edited in place. `gh issue comment` prints its link, which ends in
`#issuecomment-<id>`. Edit that ID and no other: `gh api -X PATCH repos/<owner>/<repo>/issues/comments/<id> -f body="..."`.
Never use `--edit-last`: the owner may comment from the same account, and it would overwrite their words.

When resuming, find the two IDs by their markers (an older plan comment may have none), and count the earlier failures from the
progress and failure comments. An attempt still marked running was cut off: that is not a failure, so run it again at its level.

## Throughout

Keep test output and diffs out of the conversation; the agents read them, you read their reports. If something outside these
steps is needed (a secret, a repository setting, a file the card does not cover), stop and ask.
