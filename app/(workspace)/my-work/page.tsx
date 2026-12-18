import { Suspense } from "react";
import { MyWork } from "../../../components/workflow/my-work";

export default function MyWorkPage() {
  return (
    <Suspense>
      <MyWork />
    </Suspense>
  );
}
