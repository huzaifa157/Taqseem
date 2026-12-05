import { describe, expect, it } from "vitest";

import { withoutNeonOptions } from "./engine";

describe("withoutNeonOptions", () => {
  it("drops Neon's pg_attver column settings and psql's restrict lines, keeping the rest", () => {
    const sql = [
      "\\restrict abc123",
      'CREATE TABLE public."Area" (',
      "    id text NOT NULL",
      ");",
      'ALTER TABLE ONLY public."Area" ALTER COLUMN id SET (pg_attver=58764864);',
      'ALTER TABLE ONLY public."Area" ALTER COLUMN name SET (n_distinct=100, pg_attver=5);\r',
      "ALTER TABLE ONLY public.\"Area\" ALTER COLUMN name SET DEFAULT 'x';",
      "\\unrestrict abc123",
    ].join("\n");
    expect(withoutNeonOptions(sql).split("\n")).toEqual([
      'CREATE TABLE public."Area" (',
      "    id text NOT NULL",
      ");",
      'ALTER TABLE ONLY public."Area" ALTER COLUMN name SET (n_distinct=100);\r',
      "ALTER TABLE ONLY public.\"Area\" ALTER COLUMN name SET DEFAULT 'x';",
    ]);
  });
});
