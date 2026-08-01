(function exposeWorkspaceExport(root) {
  const REQUEST_LIBRARY_NAME = "LayoutLens Requests";

  function requestLocation(requestLibrary, requestName) {
    const libraryName = String(requestLibrary?.name || REQUEST_LIBRARY_NAME).trim() || REQUEST_LIBRARY_NAME;
    const documentsRelativePath = `${libraryName}/${requestName}/`;
    return {
      libraryName,
      requestName,
      documentsRelativePath
    };
  }

  function promptLocation(location) {
    if (!location) return "The attached ZIP contains a UI request with before.png, target.png, changes.json, and prompt.md.";
    return [
      "Request files are in the current user's Documents folder:",
      `\`${location.documentsRelativePath}\``,
      "Resolve the operating system's Documents location directly; do not search the entire drive."
    ].join("\n");
  }

  async function writeArtifacts(requestLibrary, requestName, artifacts) {
    const folder = await requestLibrary.getDirectoryHandle(requestName, { create: true });
    for (const file of artifacts.files) {
      const handle = await folder.getFileHandle(file.name, { create: true });
      const writable = await handle.createWritable();
      await writable.write(file.data);
      await writable.close();
    }
    for (const expected of artifacts.files) {
      const fileHandle = await folder.getFileHandle(expected.name);
      const writtenFile = await fileHandle.getFile();
      if (writtenFile.size !== expected.data.byteLength) {
        throw new Error(`Could not verify ${expected.name} in ${REQUEST_LIBRARY_NAME}. The prompt was not copied.`);
      }
    }
    return { ...requestLocation(requestLibrary, requestName), fileCount: artifacts.files.length };
  }

  const api = { REQUEST_LIBRARY_NAME, requestLocation, promptLocation, writeArtifacts };
  root.LayoutLensWorkspaceExport = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
