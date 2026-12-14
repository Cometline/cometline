# Author a skill

1. Confirm the workflow has been used at least once, and the checks passed.
2. Write the skill as steps, not as advice. One file, one workflow. Read `encode-lessons-in-structure`. Do not add a sentence that a test could enforce.
3. Set `disable-model-invocation: true` if only cstack should see it. Load `deslop` on the skill text.
4. Load the skill in a fresh turn and follow it once before calling it done.
5. Load `deslop` on the diff before you commit. Run `open-a-pr` if the skill lives in a repo. The body names the workflow and the turn that followed it.
