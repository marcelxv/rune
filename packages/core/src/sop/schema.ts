import { z } from "zod";

export const RuneSpecRuleSchema = z.object({
  condition: z.string().min(1),
  target: z.string().min(1),
});

export const RuneSpecStateSchema = z.object({
  name: z.string().min(1),
  rules: z.array(RuneSpecRuleSchema),
  elseTarget: z.string().min(1),
});

export const RuneSpecInputSchema = z.object({
  name: z.string().min(1).regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/),
  type: z.enum(["number", "boolean", "string", "enum"]),
  enumValues: z.array(z.string()).optional(),
  description: z.string().optional(),
});

export const RuneSpecSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  description: z.string().optional(),
  inputs: z.array(RuneSpecInputSchema).min(1),
  initial: z.string().min(1),
  states: z.array(RuneSpecStateSchema).min(1),
  terminals: z.array(z.string().min(1)).min(1),
});

export type RuneSpecSchemaType = z.infer<typeof RuneSpecSchema>;
