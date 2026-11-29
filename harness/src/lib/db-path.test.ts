import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { harnessRoot, resolveDbPath } from "./db-path.ts";

// A dedicated variable name: the tests never read nor write the real SQLITE_PATH of the machine.
const VAR = "KINDLE_TEST_DB_PATH";

function withEnv(value: string | undefined, fn: () => void): void {
  const before = process.env[VAR];
  if (value === undefined) delete process.env[VAR];
  else process.env[VAR] = value;
  try {
    fn();
  } finally {
    if (before === undefined) delete process.env[VAR];
    else process.env[VAR] = before;
  }
}

test("harnessRoot : le dossier qui porte le package.json du harnais, quel que soit le cwd", () => {
  const root = harnessRoot();
  assert.ok(isAbsolute(root));
  assert.ok(existsSync(join(root, "package.json")));
  assert.ok(existsSync(join(root, "src", "lib", "db-path.ts")));
});

test("resolveDbPath : sans variable, le défaut est résolu contre la racine du harnais", () => {
  withEnv(undefined, () => {
    assert.equal(resolveDbPath(VAR), join(harnessRoot(), "data", "wakes.sqlite"));
    assert.equal(resolveDbPath(VAR, "data/autre.sqlite"), join(harnessRoot(), "data", "autre.sqlite"));
  });
});

test("resolveDbPath : une variable vide ou faite d'espaces retombe sur le défaut", () => {
  withEnv("   ", () => assert.equal(resolveDbPath(VAR), join(harnessRoot(), "data", "wakes.sqlite")));
  withEnv("", () => assert.equal(resolveDbPath(VAR), join(harnessRoot(), "data", "wakes.sqlite")));
});

test("resolveDbPath : un chemin relatif ne dépend pas du cwd du process", () => {
  const cwd = process.cwd();
  withEnv(" data/x.sqlite ", () => {
    const attendu = join(harnessRoot(), "data", "x.sqlite");
    assert.equal(resolveDbPath(VAR), attendu);
    process.chdir(join(harnessRoot(), "src"));
    try {
      assert.equal(resolveDbPath(VAR), attendu, "le même chemin depuis un sous-dossier");
    } finally {
      process.chdir(cwd);
    }
  });
});

test("resolveDbPath : un chemin absolu est rendu tel quel", () => {
  withEnv("/srv/compagnon/base.sqlite", () => assert.equal(resolveDbPath(VAR), "/srv/compagnon/base.sqlite"));
});
