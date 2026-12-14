# Refactor

1. Name the behavior that must stay the same. Read `test-behavior-not-implementation`.
2. Load `tdd` only to lock that behavior. Run the check before moving code.
3. Move or delete code. Do not change the result. Read `subtract-before-you-add` and `laziness-protocol`. If the move crosses two layers, load `architect`.
4. Run the same check again. Load `show-me-your-work` and paste the result.
5. Load `deslop` on the diff before you commit. Run `open-a-pr`. The body names the behavior that stayed the same and the check that locked it.
