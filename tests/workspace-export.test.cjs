const test = require("node:test");
const assert = require("node:assert/strict");
const { requestLocation, writeArtifacts } = require("../workspace-export.js");

class FakeFileHandle {
  constructor(name) {
    this.name = name;
    this.bytes = new Uint8Array();
  }

  async createWritable() {
    return {
      write: async (data) => { this.bytes = new Uint8Array(data); },
      close: async () => {}
    };
  }

  async getFile() {
    return { size: this.bytes.byteLength };
  }
}

class FakeDirectoryHandle {
  constructor(name) {
    this.name = name;
    this.directories = new Map();
    this.files = new Map();
  }

  async getDirectoryHandle(name, options = {}) {
    if (!this.directories.has(name) && options.create) this.directories.set(name, new FakeDirectoryHandle(name));
    if (!this.directories.has(name)) throw new Error(`Missing directory: ${name}`);
    return this.directories.get(name);
  }

  async getFileHandle(name, options = {}) {
    if (!this.files.has(name) && options.create) this.files.set(name, new FakeFileHandle(name));
    if (!this.files.has(name)) throw new Error(`Missing file: ${name}`);
    return this.files.get(name);
  }
}

test("workspace export writes and verifies every request artifact", async () => {
  const root = new FakeDirectoryHandle("e2e-project");
  const artifacts = {
    files: [
      { name: "before.png", data: new Uint8Array([1, 2, 3]) },
      { name: "target.png", data: new Uint8Array([4, 5, 6, 7]) },
      { name: "changes.json", data: new TextEncoder().encode('{"changes":[]}') },
      { name: "prompt.md", data: new TextEncoder().encode("Implement this request") }
    ]
  };

  const result = await writeArtifacts(root, "ui-request-e2e", artifacts);
  const requestFolder = root.directories.get(".codex").directories.get("ui-requests").directories.get("ui-request-e2e");

  assert.deepEqual(result, {
    projectName: "e2e-project",
    relativePath: ".codex/ui-requests/ui-request-e2e/",
    fileCount: 4
  });
  for (const expected of artifacts.files) {
    assert.deepEqual([...requestFolder.files.get(expected.name).bytes], [...expected.data]);
  }
});

test("request location starts with the folder selected by the user", () => {
  assert.deepEqual(requestLocation({ name: "PET_Manager" }, "ui-request-2026-07-21"), {
    projectName: "PET_Manager",
    relativePath: ".codex/ui-requests/ui-request-2026-07-21/"
  });
});
