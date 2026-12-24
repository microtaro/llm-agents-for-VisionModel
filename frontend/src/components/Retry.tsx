import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { queryClient } from "@/lib/useApi";

export function Retry() {
  return (
    <Button
      size="small"
      onClick={() =>
        void queryClient.refetchQueries({
          type: "active",
          predicate: (query) => query.state.status === "error",
        })
      }
    >
      {t("library.retry")}
    </Button>
  );
}
