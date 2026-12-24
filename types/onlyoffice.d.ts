// The ONLYOFFICE Document Server script adds DocsAPI to the page.
export {};

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (
        id: string,
        config: object,
      ) => { destroyEditor?: () => void; [method: string]: unknown };
    };
  }
}
