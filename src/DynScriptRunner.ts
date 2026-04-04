import { DynImport } from './DynImport';

export class DynScriptRunner {
  private importer: DynImport;

  constructor(importer?: DynImport) {
    this.importer = importer ?? new DynImport();
  }

  fire(scriptContent: string, elementId: string): void {
    this.importer.LoadDynamicContentWithImports(scriptContent)
      .then(() => {
        if (window.DynRun) {
          window.DynRun(elementId);
        } else {
          console.warn(
            `[Dyn] Plate script for '${elementId}' loaded but no DynRun function was found. ` +
            `If this script needs to run after render, add \`window.DynRun = function(id) { ... }\`. ` +
            `If it's intentionally script-only, this warning can be ignored.`
          );
        }
      })
      .catch((err) => console.error(`[Dyn] Failed to load plate script for '${elementId}':`, err));
  }
}
