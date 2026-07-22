(function exposeWorkspaceExport(root) {
  function requestLocation(projectRoot, requestName) {
    const projectName = String(projectRoot?.name || "project").trim() || "project";
    const relativePath = `.codex/ui-requests/${requestName}/`;
    return {
      projectName,
      relativePath
    };
  }

  async function writeArtifacts(projectRoot, requestName, artifacts) {
    const codex = await projectRoot.getDirectoryHandle(".codex", { create: true });
    const requests = await codex.getDirectoryHandle("ui-requests", { create: true });
    const folder = await requests.getDirectoryHandle(requestName, { create: true });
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
        throw new Error(`Could not verify ${expected.name} in the selected project. The prompt was not copied.`);
      }
    }
    return { ...requestLocation(projectRoot, requestName), fileCount: artifacts.files.length };
  }

  const api = { requestLocation, writeArtifacts };
  root.LayoutLensWorkspaceExport = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
