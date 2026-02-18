
import { describe, it, expect } from "vitest";
import { parse, generateMermaid } from "@rune/core";

describe("Mermaid Generator", () => {
  it("generates a simple mermaid diagram", () => {
    const source = `version "0.1"
input score: number
initial check
state check {
  when score > 50 then pass
  else fail
}
terminal pass
terminal fail
`;
    const ast = parse(source);
    const diagram = generateMermaid(ast);

    expect(diagram).toContain("stateDiagram-v2");
    expect(diagram).toContain("[*] --> check");
    expect(diagram).toContain("check --> pass : score > 50");
    expect(diagram).toContain("check --> fail : else");
    expect(diagram).toContain("class pass terminal");
    expect(diagram).toContain("class fail terminal");
  });
});
