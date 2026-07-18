const test = require("node:test");
const assert = require("node:assert/strict");

require("../zip.js");

test("ZIP writer stores every export artifact with intact bytes", async () => {
  const encoder = new TextEncoder();
  const inputs = [
    { name: "before.png", data: new Uint8Array([137, 80, 78, 71]) },
    { name: "changes.json", data: encoder.encode('{"ok":true}') },
    { name: "prompt.md", data: encoder.encode("Implement this UI") }
  ];
  const blob = globalThis.LayoutLensZip.create(inputs);
  assert.equal(blob.type, "application/zip");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const decoder = new TextDecoder();
  let offset = 0;
  const outputs = [];

  while (view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    outputs.push({
      name: decoder.decode(bytes.slice(nameStart, nameStart + nameLength)),
      data: bytes.slice(dataStart, dataStart + size)
    });
    offset = dataStart + size;
  }

  assert.equal(outputs.length, inputs.length);
  for (let index = 0; index < inputs.length; index++) {
    assert.equal(outputs[index].name, inputs[index].name);
    assert.deepEqual(outputs[index].data, inputs[index].data);
  }
  assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50);
});
