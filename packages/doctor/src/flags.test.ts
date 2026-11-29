import { describe, it, expect } from "vitest";
import {
  validateDoctorOptions,
  validateKnownFlags,
  parseCategories,
  validateCategory,
} from "./flags";
import { ValidationError } from "@dxgjs/errors";

describe("validateDoctorOptions", () => {
  const globalOptions = {
    nonInteractive: false,
    dryRun: false,
    force: false,
  };

  it("parses --check-only flag", () => {
    const options = validateDoctorOptions({ checkOnly: true }, globalOptions);
    expect(options.checkOnly).toBe(true);
  });

  it("parses --check-only and --strict together", () => {
    const options = validateDoctorOptions(
      { checkOnly: true, strict: true },
      globalOptions
    );
    expect(options.checkOnly).toBe(true);
    expect(options.strict).toBe(true);
  });

  it("parses --category with full names", () => {
    const options = validateDoctorOptions(
      { category: "env,project" },
      globalOptions
    );
    expect(options.category).toEqual(["env", "project"]);
  });

  it("parses --category with aliases", () => {
    const options = validateDoctorOptions(
      { category: "proj,db,scrpt" },
      globalOptions
    );
    expect(options.category).toEqual(["project", "database", "scripts"]);
  });

  it("parses --category with mixed full names and aliases", () => {
    const options = validateDoctorOptions(
      { category: "env,proj,db,scripts" },
      globalOptions
    );
    expect(options.category).toEqual(["env", "project", "database", "scripts"]);
  });

  it("parses --category case-insensitive", () => {
    const options = validateDoctorOptions(
      { category: "ENV,ProJ,Db,SCRPT" },
      globalOptions
    );
    expect(options.category).toEqual(["env", "project", "database", "scripts"]);
  });

  it("throws on unknown category", () => {
    expect(() =>
      validateDoctorOptions({ category: "unknown" }, globalOptions)
    ).toThrow(ValidationError);
  });

  it("throws on unknown category with descriptive error listing valid values", () => {
    try {
      validateDoctorOptions({ category: "invalid" }, globalOptions);
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      const message = (error as ValidationError).message;
      expect(message).toContain("Invalid category: \"invalid\"");
      expect(message).toContain("Valid categories:");
      // Should list all valid categories with aliases
      expect(message).toContain("env");
      expect(message).toContain("project");
      expect(message).toContain("database");
      expect(message).toContain("scripts");
      expect(message).toContain("proj");
      expect(message).toContain("db");
      expect(message).toContain("scrpt");
    }
  });

  it("throws when --strict is used without --check-only", () => {
    expect(() =>
      validateDoctorOptions({ strict: true }, globalOptions)
    ).toThrow(ValidationError);
  });

  it("allows --strict with --check-only", () => {
    const options = validateDoctorOptions(
      { checkOnly: true, strict: true },
      globalOptions
    );
    expect(options.strict).toBe(true);
  });

  it("throws when --check-only and --fix are used together", () => {
    expect(() =>
      validateDoctorOptions({ checkOnly: true, fix: true }, globalOptions)
    ).toThrow(ValidationError);
  });

  it("allows --check-only with --dry-run", () => {
    const options = validateDoctorOptions(
      { checkOnly: true, dryRun: true },
      globalOptions
    );
    expect(options.checkOnly).toBe(true);
    expect(options.dryRun).toBe(true);
  });
});

describe("parseCategories", () => {
  it("parses comma-separated string", () => {
    const result = parseCategories("env,project");
    expect(result).toEqual(["env", "project"]);
  });

  it("parses array", () => {
    const result = parseCategories(["env", "project"]);
    expect(result).toEqual(["env", "project"]);
  });

  it("handles empty strings in comma-separated", () => {
    const result = parseCategories("env,,project");
    expect(result).toEqual(["env", "project"]);
  });

  it("trims whitespace", () => {
    const result = parseCategories(" env , project ");
    expect(result).toEqual(["env", "project"]);
  });

  it("throws on invalid type", () => {
    expect(() => parseCategories(123 as unknown)).toThrow(ValidationError);
  });
});

describe("validateCategory", () => {
  it("accepts full category names", () => {
    expect(validateCategory("env")).toBe("env");
    expect(validateCategory("project")).toBe("project");
    expect(validateCategory("database")).toBe("database");
    expect(validateCategory("scripts")).toBe("scripts");
  });

  it("accepts aliases", () => {
    expect(validateCategory("proj")).toBe("project");
    expect(validateCategory("db")).toBe("database");
    expect(validateCategory("scrpt")).toBe("scripts");
  });

  it("is case-insensitive", () => {
    expect(validateCategory("ENV")).toBe("env");
    expect(validateCategory("Project")).toBe("project");
    expect(validateCategory("DATABASE")).toBe("database");
    expect(validateCategory("Scripts")).toBe("scripts");
    expect(validateCategory("Proj")).toBe("project");
    expect(validateCategory("Db")).toBe("database");
    expect(validateCategory("Scrpt")).toBe("scripts");
  });

  it("throws on invalid category with descriptive error", () => {
    expect(() => validateCategory("invalid")).toThrow(ValidationError);
  });
});

describe("validateKnownFlags", () => {
  it("allows known flags", () => {
    expect(() =>
      validateKnownFlags({
        category: "env",
        json: true,
        fix: true,
        yes: true,
        dryRun: true,
        checkOnly: true,
        strict: true,
      })
    ).not.toThrow();
  });

  it("throws on unknown flag", () => {
    expect(() =>
      validateKnownFlags({ unknownFlag: true })
    ).toThrow(ValidationError);
  });
});