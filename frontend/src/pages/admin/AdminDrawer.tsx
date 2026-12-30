import { TripSheet } from "../../components/trip/TripSheet";
import { SheetDanger } from "../../components/trip/SheetDanger";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Back to the sheet's previous view, and the name of the view it shows now (see TripSheet). */
  onBack?: () => void;
  viewKey?: string;
  /** Something was changed: closing by hand asks first. */
  dirty?: boolean;
  /** Deleting the item: the last row, and it asks first. */
  remove?: { label: string; title: string; message?: string; onConfirm: () => void; disabled?: boolean; direct?: boolean };
}

/** The sheet of one item in Beheer: the same bottom sheet as the rest of the app, with deleting at the end. */
export function AdminDrawer({ open, onClose, title, subtitle, children, footer, onBack, viewKey, dirty, remove }: Props) {
  return (
    <TripSheet open={open} onClose={onClose} title={title} subtitle={subtitle} footer={footer} onBack={onBack} viewKey={viewKey} dirty={dirty}>
      {children}
      {remove && (
        <div className="mt-8">
          <SheetDanger {...remove} message={remove.message ?? "Dit kan niet ongedaan worden gemaakt."} />
        </div>
      )}
    </TripSheet>
  );
}
