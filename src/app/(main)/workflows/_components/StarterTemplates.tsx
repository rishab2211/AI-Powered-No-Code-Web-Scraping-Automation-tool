"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { WORKFLOW_TEMPLATES } from "@/lib/workflow/templates";
import { CreateWorkflowFromTemplate } from "@/actions/workflows/createFromTemplate";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";

export function StarterTemplates() {
  const router = useRouter();
  const [loadingId, setLoadingId] = useState<string | null>(null);

  async function handleUseTemplate(templateId: string) {
    setLoadingId(templateId);
    try {
      const workflowId = await CreateWorkflowFromTemplate(templateId);
      toast.success("Template loaded! Opening editor...");
      router.push(`/workflow/editor/${workflowId}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load template");
    } finally {
      setLoadingId(null);
    }
  }

  return (
    <section className="space-y-3 pt-2">
      <div className="flex items-center gap-2">
        <SparklesIcon className="size-4 text-primary" />
        <h2 className="text-lg font-semibold">Starter Templates</h2>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {WORKFLOW_TEMPLATES.map((tpl) => (
          <Card key={tpl.id} className="flex flex-col justify-between">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <Badge variant="secondary" className="font-mono text-xs">
                  {tpl.targetSite}
                </Badge>
              </div>
              <CardTitle className="text-base pt-2">{tpl.name}</CardTitle>
              <CardDescription className="text-xs">
                {tpl.description}
              </CardDescription>
            </CardHeader>
            <CardContent />
            <CardFooter>
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                disabled={loadingId !== null}
                onClick={() => handleUseTemplate(tpl.id)}
              >
                {loadingId === tpl.id ? (
                  <>
                    <Loader2Icon className="size-3.5 animate-spin mr-2" />
                    Creating...
                  </>
                ) : (
                  "Use Template"
                )}
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>
    </section>
  );
}
