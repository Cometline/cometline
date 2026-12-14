# Bug fix

1. Reproduce the failure with the command or the screen that shows it. Load `show-me-your-work` and paste that output.
2. Load `how` and find the line that produces the wrong result. Read `fix-root-causes`. Do not patch the symptom.
3. When the bug has a cheap local check, load `tdd` and land the failing check before the fix. Change that line. Delete the old path if the new one replaces it.
4. Run the same check. Paste the failing result and the passing result. If the change crosses two layers, load `architect` before editing.
5. Load `deslop` on the diff before you commit. Run `open-a-pr`. The body names the broken behavior, the line that caused it, and the failing-then-passing check.
