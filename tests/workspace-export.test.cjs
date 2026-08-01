const test = require("node:test");
const assert = require("node:assert/strict");
const { REQUEST_LIBRARY_NAME, promptLocation, requestLocation, writeArtifacts } = require("../workspace-export.js");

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
  const root = new FakeDirectoryHandle(REQUEST_LIBRARY_NAME);
  const artifacts = {
    files: [
      { name: "before.png", data: new Uint8Array([1, 2, 3]) },
      { name: "target.png", data: new Uint8Array([4, 5, 6, 7]) },
      { name: "changes.json", data: new TextEncoder().encode('{"changes":[]}') },
      { name: "prompt.md", data: new TextEncoder().encode("Implement this request") }
    ]
  };

  const result = await writeArtifacts(root, "ui-request-e2e", artifacts);
  const requestFolder = root.directories.get("ui-request-e2e");

  assert.deepEqual(result, {
    libraryName: REQUEST_LIBRARY_NAME,
    requestName: "ui-request-e2e",
    documentsRelativePath: `${REQUEST_LIBRARY_NAME}/ui-request-e2e/`,
    fileCount: 4
  });
  for (const expected of artifacts.files) {
    assert.deepEqual([...requestFolder.files.get(expected.name).bytes], [...expected.data]);
  }
});

test("request location is stable beneath the Documents request library", () => {
  assert.deepEqual(requestLocation({ name: REQUEST_LIBRARY_NAME }, "ui-request-2026-07-21"), {
    libraryName: REQUEST_LIBRARY_NAME,
    requestName: "ui-request-2026-07-21",
    documentsRelativePath: `${REQUEST_LIBRARY_NAME}/ui-request-2026-07-21/`
  });
});

test("prompt location points Codex to Documents without a drive-wide search", () => {
  const documentsRelativePath = `${REQUEST_LIBRARY_NAME}/ui-request-sample/`;
  const prompt = promptLocation({
    libraryName: REQUEST_LIBRARY_NAME,
    requestName: "ui-request-sample",
    documentsRelativePath
  });

  assert.equal(prompt, [
    "Request files are in the current user's Documents folder:",
    `\`${documentsRelativePath}\``,
    "Resolve the operating system's Documents location directly; do not search the entire drive."
  ].join("\n"));
  assert.doesNotMatch(prompt, /project root|selected folder/i);
});
