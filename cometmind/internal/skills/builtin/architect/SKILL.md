---
name: architect
description: Name the boundary and the data that crosses it. Use when a change touches two layers, or the user asks where a responsibility belongs.
disable-model-invocation: true
---

# Architect

1. Name the two layers the change touches.
2. Name the value that crosses the boundary, and which layer owns it.
3. If the change reaches into the other layer's store, stop and add a function on the owning side.
4. Do not add a layer that has only one caller.
