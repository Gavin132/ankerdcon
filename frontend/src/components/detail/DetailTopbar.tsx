import { HeaderAction } from "../layout/HeaderAction";
import { ShareButton } from "../common/ShareButton";
import { usePageHeader } from "../../hooks/usePageHeader";

interface DetailTopbarProps {
  title: string;
  /** The page has its own big title (a hero): the bar names the kind of page ("Activiteit") and is no heading. */
  plainTitle?: boolean;
  /** Where the back arrow goes when there is no earlier page to go back to (a shared link opened first). */
  backTo: string;
  onShare?: () => void;
  /** Extra icon buttons after share, e.g. edit or delete. Use the `icon-btn` class so they match the bar's own. */
  actions?: React.ReactNode;
}

/**
 * A detail page (ride, activity, profile, settings) renders inside the app shell like every tab, so it keeps the tab bar
 * on phones and the sidebar from md. This hands the shell's top bar the page's name, the back arrow and its own buttons;
 * it renders nothing in place.
 */
export function DetailTopbar({ title, plainTitle, backTo, onShare, actions }: DetailTopbarProps) {
  usePageHeader({ title, plainTitle, backTo });
  if (!onShare && !actions) return null;
  return (
    <HeaderAction>
      {onShare && <ShareButton onClick={onShare} />}
      {actions}
    </HeaderAction>
  );
}
