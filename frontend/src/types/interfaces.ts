import { ReactNode } from "react";

export interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  /** Less air above and below, for use inside a card or a table cell. */
  compact?: boolean;
}

export interface LoadingSpinnerProps {
  size?: "sm" | "md" | "lg";
  /** On the always-dark hero background: the brand fill instead of the brand text colour. */
  onDark?: boolean;
  className?: string;
}

export interface SplashScreenProps {
  onDismiss: () => void;
}
