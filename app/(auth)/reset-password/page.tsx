import { Suspense } from "react";
import { ResetPasswordForm } from "../../../components/auth/reset-password-form";

// The page URL carries a one-time token: never send it to other sites.
export const metadata = {
  title: "Set your password · IDMS",
  referrer: "no-referrer" as const,
};

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordForm />
    </Suspense>
  );
}
