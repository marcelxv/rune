# 📜 RUNE v0.1 — Language Specification

## Overview

RUNE is a deterministic policy specification language for agent systems. A RUNE policy defines a finite state machine that, given typed inputs, deterministically evaluates to a terminal state.

## File Format

RUNE policy files use the `.rune` extension and are UTF-8 encoded plain text.

## Grammar (EBNF)

```ebnf
Policy       = VersionDecl InputDecl* InitialDecl StateDecl+ TerminalDecl+

VersionDecl  = "version" STRING
InputDecl    = "input" IDENT ":" Type
Type         = "number" | "boolean" | "string" | EnumType
EnumType     = "enum" "(" STRING ("," STRING)* ")"

InitialDecl  = "initial" IDENT
StateDecl    = "state" IDENT "{" Rule+ "}"
Rule         = WhenRule | ElseRule
WhenRule     = "when" Expr "then" IDENT
ElseRule     = "else" IDENT

TerminalDecl = "terminal" IDENT

Expr         = OrExpr
OrExpr       = AndExpr ("||" AndExpr)*
AndExpr      = Comparison ("&&" Comparison)*
Comparison   = Primary (CompOp Primary)?
CompOp       = "==" | "!=" | ">" | ">=" | "<" | "<="
Primary      = IDENT | NUMBER | BOOLEAN | STRING | "(" Expr ")"

IDENT        = [a-zA-Z_][a-zA-Z0-9_]*
NUMBER       = [0-9]+ ("." [0-9]+)?
BOOLEAN      = "true" | "false"
STRING       = '"' [^"]* '"'
```

## Semantics

### Evaluation

1. Evaluation begins at the `initial` state.
2. At each state, rules are evaluated top-to-bottom.
3. The first rule whose condition is true (or `else`) determines the next state.
4. Evaluation terminates when a `terminal` state is reached.
5. If no rule matches (no else clause), this is a structural error (RUNE005).

### Type System

- `number`: IEEE 754 double-precision floating point
- `boolean`: `true` or `false`
- `string`: UTF-8 string, double-quoted
- `enum(...)`: string restricted to declared values

### Determinism

RUNE policies are fully deterministic: the same inputs always produce the same terminal state and execution path.

## Constraints

- Exactly one `version` declaration required
- Exactly one `initial` declaration required
- At least one `state` declaration required
- At least one `terminal` declaration required
- Every state must have an `else` clause (ensures totality)
- All states referenced in rules must be declared
- The initial state must not be a terminal
- No duplicate state names
- No unreachable states
- Must have a path from initial to at least one terminal
