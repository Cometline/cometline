# Feature

1. Write the requirement in one sentence. Load `why` before adding a new file, wrapper, or flag.
2. Name the existing shape that should have included it. Load `first-principles` and read `redesign-from-first-principles`. Do not add a parallel path. If the change crosses two layers, load `architect`.
3. Implement the smallest change that meets the sentence. Read `laziness-protocol` and `subtract-before-you-add`.
4. Load `show-me-your-work` and run the check that covers the new behavior. Paste the result. Load `deslop` on prose you will ship with the change.
5. Load `deslop` on the diff before you commit. Run `open-a-pr`. The body names the requirement, the shape you kept, and the check.
