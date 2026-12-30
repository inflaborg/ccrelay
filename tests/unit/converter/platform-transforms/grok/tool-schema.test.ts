/* eslint-disable @typescript-eslint/naming-convention -- JSON Schema wire keys */

import { describe, expect, it } from "vitest";
import {
  isXaiCompliantToolSchema,
  normalizeGrokToolParameters,
} from "@/converter/platform-transforms/grok/tool-schema";
import fixtures from "./fixtures/codex-tool-schemas.json";

const automation = fixtures.find(t => t.name.endsWith("automation_update"));
const removeAttachment = fixtures.find(t => t.name.endsWith("remove_attachment"));

const OBJ = {
  type: "object",
  properties: { a: { type: "string" } },
  required: ["a"],
};
const OBJ2 = {
  type: "object",
  properties: { b: { type: "integer" } },
  required: ["b"],
};

function clone<T>(value: T): T {
  return structuredClone(value);
}

describe("normalizeGrokToolParameters inline-union", () => {
  it("returns a compliant schema unchanged", () => {
    const schema = { type: "object", properties: { a: { type: "string" } } };
    const out = normalizeGrokToolParameters(schema, "inline-union");
    expect(out.parameters).toBe(schema);
    expect(out.warning).toBeUndefined();
  });

  it("returns remove_attachment unchanged because its branches are already objects", () => {
    expect(removeAttachment).toBeDefined();
    const schema = removeAttachment!.parameters;
    expect(isXaiCompliantToolSchema(schema)).toBe(true);
    const out = normalizeGrokToolParameters(schema, "inline-union");
    expect(out.parameters).toBe(schema);
  });

  it("expands automation_update $ref and nested unions into six object branches", () => {
    expect(automation).toBeDefined();
    const input = clone(automation!.parameters);
    const out = normalizeGrokToolParameters(input, "inline-union");
    expect(out.warning).toBeUndefined();
    expect(input).toEqual(automation!.parameters);
    const branches = out.parameters.oneOf as Record<string, unknown>[];
    expect(branches).toHaveLength(6);
    expect(
      branches.every(b => b.type === "object" && b.$ref === undefined && b.oneOf === undefined)
    ).toBe(true);
    expect(out.parameters.$defs).toEqual(automation!.parameters.$defs);
    expect(isXaiCompliantToolSchema(out.parameters)).toBe(true);
    const again = normalizeGrokToolParameters(out.parameters, "inline-union");
    expect(again.parameters).toEqual(out.parameters);
  });

  it("inlines a $ref chain and keeps sibling keys", () => {
    const schema = {
      type: "object",
      properties: {},
      $defs: {
        A: { $ref: "#/$defs/B" },
        B: { type: "object", properties: { a: { type: "string" } }, required: ["a"] },
      },
      oneOf: [{ $ref: "#/$defs/A", description: "first" }],
    };
    const out = normalizeGrokToolParameters(schema, "inline-union");
    const branch = (out.parameters.oneOf as Record<string, unknown>[])[0];
    expect(branch.type).toBe("object");
    expect(branch.description).toBe("first");
    expect(branch.properties).toEqual({ a: { type: "string" } });
  });

  it("fills type object on an untyped branch and drops null branches", () => {
    const schema = {
      type: "object",
      properties: {},
      oneOf: [{ properties: { a: { type: "string" } } }, { type: "null" }, OBJ2],
    };
    const out = normalizeGrokToolParameters(schema, "inline-union");
    const branches = out.parameters.oneOf as Record<string, unknown>[];
    expect(branches).toHaveLength(2);
    expect(branches[0].type).toBe("object");
    expect(branches[1]).toMatchObject(OBJ2);
  });

  it("rewrites a root type array that contains object", () => {
    const out = normalizeGrokToolParameters(
      { type: ["object", "null"], properties: { a: { type: "string" } } },
      "inline-union"
    );
    expect(out.parameters.type).toBe("object");
  });

  it("resolves a root $ref and keeps $defs", () => {
    const schema = {
      $ref: "#/$defs/A",
      $defs: { A: { type: "object", properties: { a: { type: "string" } } } },
    };
    const out = normalizeGrokToolParameters(schema, "inline-union");
    expect(out.parameters.type).toBe("object");
    expect(out.parameters.properties).toEqual({ a: { type: "string" } });
    expect(out.parameters.$defs).toEqual(schema.$defs);
  });

  it("uses an empty object schema when parameters are missing", () => {
    expect(normalizeGrokToolParameters(undefined, "inline-union").parameters).toEqual({
      type: "object",
      properties: {},
    });
  });

  it("falls back when a $ref is missing, cyclic, or points into a union", () => {
    const missing = normalizeGrokToolParameters(
      { type: "object", oneOf: [{ $ref: "#/$defs/Z" }] },
      "inline-union"
    );
    expect(missing.warning).toMatch(/unresolved/);
    expect(missing.parameters).toEqual({ type: "object", additionalProperties: true });

    const cyclic = normalizeGrokToolParameters(
      {
        type: "object",
        $defs: { A: { $ref: "#/$defs/A" } },
        oneOf: [{ $ref: "#/$defs/A" }],
      },
      "inline-union"
    );
    expect(cyclic.warning).toMatch(/cyclic/);

    const intoUnion = normalizeGrokToolParameters(
      {
        type: "object",
        oneOf: [OBJ, { $ref: "#/oneOf/0" }],
      },
      "inline-union"
    );
    expect(intoUnion.warning).toMatch(/union/);
  });

  it("does not mutate the input", () => {
    const schema = {
      type: "object",
      properties: {},
      $defs: { A: OBJ },
      oneOf: [{ $ref: "#/$defs/A" }],
    };
    const before = clone(schema);
    normalizeGrokToolParameters(schema, "inline-union");
    expect(schema).toEqual(before);
  });
});

describe("normalizeGrokToolParameters merge", () => {
  it("merges a compliant union that Azure would otherwise ignore", () => {
    const schema = removeAttachment!.parameters;
    const out = normalizeGrokToolParameters(schema, "merge");
    expect(out.parameters.oneOf).toBeUndefined();
    expect(out.parameters.type).toBe("object");
    expect(out.parameters.required).toEqual(["attachment_type"]);
    expect(Object.keys(out.parameters.properties as object).sort()).toEqual(
      ["attachment_type", "identityKey", "path", "url"].sort()
    );
    expect(String(out.parameters.description)).toContain('attachment_type="worktree"');
    const again = normalizeGrokToolParameters(out.parameters, "merge");
    expect(again.parameters).toEqual(out.parameters);
  });

  it("merges automation_update and keeps mode required", () => {
    const out = normalizeGrokToolParameters(automation!.parameters, "merge");
    expect(out.warning).toBeUndefined();
    expect(out.parameters.oneOf).toBeUndefined();
    expect(out.parameters.required).toEqual(["mode"]);
    const mode = (out.parameters.properties as Record<string, { enum?: unknown[] }>).mode;
    expect(mode.enum).toEqual(
      expect.arrayContaining([
        "view",
        "create",
        "suggested_create",
        "update",
        "suggested_update",
        "delete",
      ])
    );
    expect(String(out.parameters.description)).toContain("Required fields by variant:");
  });

  it("unions required fields for allOf", () => {
    const schema = {
      type: "object",
      properties: {},
      allOf: [
        { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
        { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
      ],
    };
    const out = normalizeGrokToolParameters(schema, "merge");
    expect(out.parameters.allOf).toBeUndefined();
    expect(out.parameters.required).toEqual(["id", "title"]);
  });

  it("uses property-level anyOf when same-named fields differ", () => {
    const schema = {
      type: "object",
      oneOf: [
        { type: "object", properties: { n: { type: "string" } }, required: ["n"] },
        { type: "object", properties: { n: { type: "integer" } }, required: ["n"] },
      ],
    };
    const out = normalizeGrokToolParameters(schema, "merge");
    expect((out.parameters.properties as Record<string, unknown>).n).toEqual({
      anyOf: [{ type: "string" }, { type: "integer" }],
    });
  });

  it("leaves a plain object schema unchanged", () => {
    const schema = { type: "object", properties: { a: { type: "string" } } };
    expect(normalizeGrokToolParameters(schema, "merge").parameters).toBe(schema);
  });

  it.each(["oneOf", "anyOf", "allOf"] as const)(
    "keeps root properties when %s branches only list required fields",
    keyword => {
      const schema = {
        type: "object",
        properties: { a: { type: "string" }, b: { type: "string" } },
        [keyword]: [{ required: ["a"] }, { required: ["b"] }],
      };
      const out = normalizeGrokToolParameters(schema, "merge");
      expect(out.warning).toBeUndefined();
      expect(out.parameters[keyword]).toBeUndefined();
      expect(out.parameters.properties).toEqual({
        a: { type: "string" },
        b: { type: "string" },
      });
    }
  );

  it("merges a branch property into the same root property", () => {
    const schema = {
      type: "object",
      properties: { n: { type: "string" }, keep: { type: "boolean" } },
      oneOf: [
        { type: "object", properties: { n: { type: "integer" } }, required: ["n"] },
        { type: "object", properties: { extra: { type: "string" } } },
      ],
    };
    const out = normalizeGrokToolParameters(schema, "merge");
    expect(out.parameters.properties).toEqual({
      n: { anyOf: [{ type: "string" }, { type: "integer" }] },
      keep: { type: "boolean" },
      extra: { type: "string" },
    });
  });
});
