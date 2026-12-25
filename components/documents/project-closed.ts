"use client";

import { createContext, useContext } from "react";

export const ClosedContext = createContext<string | null>(null);

/** Why the document's project is read-only ("on hold", "completed",
 * "archived"), or null. Changes are greyed out; viewing and export work. */
export const useProjectClosed = () => useContext(ClosedContext);
