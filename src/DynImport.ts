export class DynImport {
  private baseURL: string;
  private srcPath: string = '/';

  constructor(srcPath?: string) {
    this.baseURL = window.location.origin;
    if (srcPath) {
      this.srcPath = srcPath;
    }
  }

  private resolveImportPath(relativePath: string): string {
    const cleanPath = relativePath.replace(/^\.\.\//, '');
    return `${this.baseURL}${this.srcPath}/${cleanPath}`;
  }

  private findAllImports(scriptContent: string): string[] {
    const importRegex = /import\s+(?:{[^}]*})?\s*from\s+['"]([^'"]+)['"]/g;
    const imports: string[] = [];
    let match;
    while ((match = importRegex.exec(scriptContent)) !== null) {
      imports.push(match[1]);
    }
    return imports;
  }

  private replaceAllImports(scriptContent: string): string {
    let modifiedScript = scriptContent;
    const imports = this.findAllImports(scriptContent);
    imports.forEach((importPath) => {
      const absolutePath = this.resolveImportPath(importPath);
      modifiedScript = modifiedScript.replace(
        new RegExp(importPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'),
        absolutePath,
      );
    });
    return modifiedScript;
  }

  async LoadDynamicContentWithImports(scriptContent: string): Promise<void> {
    try {
      const modifiedScript = this.replaceAllImports(scriptContent);
      const blob = new Blob([modifiedScript], { type: 'text/javascript' });
      const url = URL.createObjectURL(blob);
      try {
        await import(url);
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      console.error('Error loading dynamic content:', error);
      throw error;
    }
  }
}
