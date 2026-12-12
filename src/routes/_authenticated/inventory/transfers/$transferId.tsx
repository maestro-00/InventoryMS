import { createFileRoute } from "@tanstack/react-router";
import { TransferWorkflow } from "../../../../features/inventory/transfers/transfer-workflow";

export const Route = createFileRoute("/_authenticated/inventory/transfers/$transferId")(
  {
    component: TransferDetailPage,
  },
);

function TransferDetailPage() {
  const { transferId } = Route.useParams();
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Stock transfer</h1>
      <TransferWorkflow initialTransferId={transferId} />
    </div>
  );
}
