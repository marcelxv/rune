# 📜 RUNE v0.1 — Error Code Reference

## Structural Errors (RUNE001–RUNE012)

| Code    | Message                          | Description                                                    |
|---------|----------------------------------|----------------------------------------------------------------|
| RUNE001 | Missing version declaration      | Policy file must start with `version "0.1"`                    |
| RUNE002 | Missing initial declaration      | Policy must declare exactly one `initial` state                |
| RUNE003 | Missing terminal declaration     | Policy must declare at least one `terminal` state              |
| RUNE004 | Missing state declaration        | Policy must declare at least one `state` block                 |
| RUNE005 | State missing else clause        | Every state block must end with an `else` rule                 |
| RUNE006 | Duplicate state name             | State names must be unique across states and terminals         |
| RUNE007 | Undefined state reference        | A rule references a state that is not declared                 |
| RUNE008 | Unreachable state                | A declared state is not reachable from the initial state       |
| RUNE009 | No terminal path                 | No path exists from the initial state to any terminal          |
| RUNE010 | Initial state is terminal        | The initial state must not be declared as terminal             |
| RUNE011 | Undefined input reference        | A condition references an input that is not declared           |
| RUNE012 | Infinite loop detected           | Evaluation entered a cycle (visited same state twice)          |

## Type Errors (RUNE101–RUNE104)

| Code    | Message                          | Description                                                    |
|---------|----------------------------------|----------------------------------------------------------------|
| RUNE101 | Type mismatch in comparison      | Comparing incompatible types (e.g., number == string)          |
| RUNE102 | Invalid enum value               | Enum comparison uses a value not in the declared enum          |
| RUNE103 | Invalid operator for type        | Operator not valid for operand type (e.g., boolean > boolean)  |
| RUNE104 | Syntax error                     | Parser encountered invalid syntax                              |

## SOP Errors (SOP001–SOP004)

| Code   | Message                           | Description                                                    |
|--------|-----------------------------------|----------------------------------------------------------------|
| SOP001 | Invalid SOP schema                | runesop.json does not match the expected schema                |
| SOP002 | SOP state machine invalid         | The state machine defined in the SOP has structural issues     |
| SOP003 | SOP input type invalid            | An input type in the SOP is not a valid RUNE type              |
| SOP004 | SOP compilation failed            | The SOP could not be compiled to a valid .rune policy          |
