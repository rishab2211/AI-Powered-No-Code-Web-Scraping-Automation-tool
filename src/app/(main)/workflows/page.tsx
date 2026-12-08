import { Suspense } from "react";
import CreateWorkflowDialog from "./_components/CreateWorkflowDialog";
import { UserWorkflows } from "./_components/UserWorkflows";
import { UserWorkflowSkeleton } from "./_components/UserWorkflowSkeleton";
import { StarterTemplates } from "./_components/StarterTemplates";

export default function Page() {
  return (
    <div className="flex-1 w-full flex flex-col h-full gap-6">
      {/* Header Section */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col">
          <h1 className="text-3xl font-bold">Workflows</h1>
          <p className="text-muted-foreground">Manage your workflows</p>
        </div>
        <CreateWorkflowDialog />
      </div>

      {/* Starter Templates */}
      <StarterTemplates />

      {/* Content Section */}
      <div className="h-full pb-6">
        <Suspense fallback={<UserWorkflowSkeleton />}>
          <UserWorkflows />
        </Suspense>
      </div>
    </div>
  );
}
