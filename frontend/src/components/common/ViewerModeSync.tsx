import { useEffect } from "react";
import { useIsViewer } from "../../hooks/useIsViewer";
import { setViewerMode } from "../../lib/viewerMode";

/**
 * For a read-only member: the switch that makes the app stop sending their changes (see lib/viewerMode.ts). The top
 * bar says "Alleen kijken" (`ViewerChip` in Header.tsx); this renders nothing.
 */
export function ViewerModeSync() {
  const viewer = useIsViewer();

  useEffect(() => {
    setViewerMode(viewer);
    return () => setViewerMode(false);
  }, [viewer]);

  return null;
}
