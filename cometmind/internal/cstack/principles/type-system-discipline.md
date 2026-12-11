# Type-system discipline

Make the compiler reject the impossible state.

If two values share a primitive type but mean different things, give each its own type. Parse JSON, config, and environment values at the boundary. Do not hand-roll a type that a schema already owns.
