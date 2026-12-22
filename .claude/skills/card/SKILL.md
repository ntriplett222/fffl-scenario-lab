---
name: card
description: Run one task card (a GitHub issue) from plan to pull request, or resume one that was interrupted. Use when the owner asks to start, continue or finish a card, or describes a change they want made to the app.
argument-hint: "[issue number, or a description of the change]"
---

Card: $ARGUMENTS

Work through these steps in order. The card's state lives in the issue, its branch and its pull request, so any session can
resume it. "The rules file" is the repository's `AGENTS.md` or `CLAUDE.md`.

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

3. **Plan.** Decide the lane from the rules file. Write a plan of at most ten lines: files to change, tests to add, lane.
   If the lane is full, or the card leaves a real choice open, ask the owner in one message with a default for each question,
   and wait. Otherwise go on. Post the plan as a comment on the issue.
   Then post the progress comment, which the owner watches from the GitHub app:

       <!-- card-progress -->
       Progress: [x] planned  [ ] implementing  [ ] review  [ ] browser checks (full lane)  [ ] pull request
       Now: <one line>. Updated <UTC time>.

   It is one comment, edited in place at every later step. `gh issue comment` prints its link, which ends in
   `#issuecomment-<id>`. Edit that ID and no other:
   `gh api -X PATCH repos/<owner>/<repo>/issues/comments/<id> -f body="..."`. Never use `--edit-last`: the owner may comment
   from the same account, and it would overwrite their words. When resuming, find the ID by the `card-progress` marker.

4. **Branch.** `git switch --no-track -c card/<number>-<two or three words> origin/main`.

5. **Implement.** Give the `implementer` agent the card text, the plan and the branch name.

6. **Review.** Give the `reviewer` agent the card text and the branch name, not the implementer's report.
   If it says FAIL, send its numbered list to the `implementer` once more, then review again.
   A second FAIL: stop, post both reviews as a comment on the issue, and tell the owner what is in the way.

7. **Full lane only.** Run the browser checks with the command in the rules file. A failure goes back to step 5 once. If the
   rules file says there is no such command, write "browser checks not run" in the pull request and in your report.

8. **Pull request.** `git push -u origin <branch>`. `gh pr create` with a body that has: what changed (three lines), how it was
   tested (the test summary line), the lane, and `Closes #<number>`.

9. **Report.** Comment on the issue: "Pull request <link> opened; reviewer PASS; tests <summary line>." Tell the owner the
   link, three lines on what changed, and anything they must decide. Then stop. Do not merge.

Throughout: update the progress comment when a step starts, when the reviewer reports, and when you stop for any reason (say
why in the "Now" line). Keep test output and diffs out of the conversation; the agents read them, you read their reports. If
something outside these steps is needed (a secret, a repository setting, a file the card does not cover), stop and ask.
