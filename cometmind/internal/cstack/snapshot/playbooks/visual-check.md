# Visual check

1. Name the reference: a screenshot, a sibling component, or a token already in the stylesheet.
2. Compare spacing, type, and color against that reference. Do not invent a new color.
3. Change the component that drifted. If the change crosses two layers, load `architect`.
4. Look at the same screen again. Say what still differs, or that it matches. Load `show-me-your-work` if the check is a command or a screenshot.
5. Load `deslop` on the diff before you commit. Run `open-a-pr` only if code changed. The body names the reference and what still differs.
