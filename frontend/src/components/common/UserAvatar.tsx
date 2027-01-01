import { useState } from "react";
import { useUsers } from "../../hooks/useUsers";
import { avatarColor, avatarPx, avatarSrc, personInitial } from "../../utils/avatar";
import { textOn } from "../../utils/color";
import type { User } from "../../types";

interface UserAvatarProps {
  name: string;
  user?: User;
  className?: string;
  style?: React.CSSProperties;
}

export function UserAvatar({
  name,
  user: userProp,
  className = "h-6 w-6 text-[9px]",
  style,
}: UserAvatarProps) {
  const { data: users } = useUsers();
  // The address that failed, not just that one did: a new picture gets its own chance.
  const [failedUrl, setFailedUrl] = useState<string>();

  const user = userProp ?? users?.find((u) => u.name === name || u.discord_username === name || u.aliases?.includes(name));
  const useInlineColor = user?.color && user.color.startsWith("#");
  const showImg = !!user?.avatar_url && user.avatar_url !== failedUrl;

  const sharedClass = `flex shrink-0 items-center justify-center rounded-full border-2 border-surface font-bold text-avatar-on ${className}`;

  if (showImg) {
    return (
      <img
        src={avatarSrc(user.avatar_url!, avatarPx(className))}
        alt={name}
        title={name}
        loading="lazy"
        decoding="async"
        className={`${sharedClass} object-cover`}
        style={style}
        onError={() => setFailedUrl(user.avatar_url)}
      />
    );
  }

  return (
    // The initial repeats the name that sits next to the face; read alone it is a stray letter.
    <div
      title={name}
      aria-hidden
      className={`${sharedClass} ${!useInlineColor ? avatarColor(name) : ""}`}
      style={{
        ...(useInlineColor ? { backgroundColor: user.color, backgroundImage: "none", color: textOn(user.color!) || undefined } : {}),
        ...style,
      }}
    >
      {personInitial(name)}
    </div>
  );
}