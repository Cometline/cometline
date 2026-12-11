# Test behavior, not implementation

Assert what a caller can observe. A test that fails when a private helper moves is pinned to the implementation.

Break the behavior and confirm the test fails. Change only the internals and confirm the test still passes. Keep the test that does both. Delete the rest.
