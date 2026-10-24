import { useInRouterContext, useNavigate } from "react-router-dom";
import { ActionDialog, type ActionDialogProps } from "./action-dialog";

type Props = Omit<ActionDialogProps, "initialOpen" | "onOpenChange"> & { direct?: boolean; returnTo: string };

function RoutedDialog({ direct, returnTo, ...props }: Props) {
  const navigate = useNavigate();
  return <ActionDialog {...props} initialOpen={direct} onOpenChange={(open) => { if (!open && direct) void navigate(returnTo, { replace: true }); }} />;
}

/** Direct action URLs retain a useful list beneath the modal. */
export function RoutedActionDialog(props: Props) {
  const routed = useInRouterContext();
  return routed ? <RoutedDialog {...props} /> : <ActionDialog {...props} initialOpen={props.direct} />;
}
