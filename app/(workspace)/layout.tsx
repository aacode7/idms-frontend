import type { ReactNode } from "react";
import { AuthProvider } from "../../lib/auth/session";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}
