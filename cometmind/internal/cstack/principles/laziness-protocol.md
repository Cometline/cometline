# Laziness protocol

Do nothing, then delete, then simplify, then reuse. Write new code last.

Before adding a function, a file, or a layer, name the existing one that already does the job. If none does, remove the dead path first. A new abstraction needs a second caller, not a guess that one will appear.
