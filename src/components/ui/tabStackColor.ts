// A stack's colour as a disc (with its count on it) and as the thin line along its tabs, from
// the profile colour tokens, which follow the theme. No colour uses the neutral tokens.

const DISC: Record<string, string> = {
  blue: "bg-profile-blue-content text-profile-blue-container",
  teal: "bg-profile-teal-content text-profile-teal-container",
  green: "bg-profile-green-content text-profile-green-container",
  amber: "bg-profile-amber-content text-profile-amber-container",
  orange: "bg-profile-orange-content text-profile-orange-container",
  red: "bg-profile-red-content text-profile-red-container",
  pink: "bg-profile-pink-content text-profile-pink-container",
  purple: "bg-profile-purple-content text-profile-purple-container",
};

const LINE: Record<string, string> = {
  blue: "bg-profile-blue-content",
  teal: "bg-profile-teal-content",
  green: "bg-profile-green-content",
  amber: "bg-profile-amber-content",
  orange: "bg-profile-orange-content",
  red: "bg-profile-red-content",
  pink: "bg-profile-pink-content",
  purple: "bg-profile-purple-content",
};

export function tabStackDiscClass(color: string | null): string {
  return (color && DISC[color]) || "bg-surface-container-highest text-chrome-neutral-200";
}

export function tabStackLineClass(color: string | null): string {
  return (color && LINE[color]) || "bg-chrome-neutral-600";
}
