"use client";

import Link from "next/link";
import { ProfilePage } from "@/components/profile/profile-page";
import { TeamPage } from "@/components/team/team-page";
import type { Project, TaskPayload } from "@/lib/model";
import { cn } from "@/lib/utils";
import { AutomationsPanel } from "./automations-panel";
import { ImportPanel } from "./import-panel";

export const SETTINGS_SECTIONS = [
  "profile",
  "team",
  "automations",
  "import",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

const LABEL: Record<SettingsSection, string> = {
  profile: "Profile",
  team: "Team and roles",
  automations: "Automations",
  import: "Import from sheet",
};

export function isSettingsSection(
  value: string | undefined,
): value is SettingsSection {
  return SETTINGS_SECTIONS.includes(value as SettingsSection);
}

/** Settings: one screen with a sub-menu. Automations need admin rights, import needs edit rights; the others are for everyone. */
export function SettingsPage({
  section,
  canAutomate,
  canEdit,
  projects,
  onImport,
}: {
  section: SettingsSection;
  canAutomate: boolean;
  canEdit: boolean;
  projects: Project[];
  onImport: (tasks: TaskPayload[]) => Promise<void>;
}) {
  const allowed = (s: SettingsSection) =>
    s === "automations" ? canAutomate : s === "import" ? canEdit : true;

  return (
    <div className="flex flex-col gap-6 md:flex-row">
      <nav
        aria-label="Settings sections"
        className="flex shrink-0 gap-1 md:w-44 md:flex-col"
      >
        {SETTINGS_SECTIONS.filter(allowed).map((s) => (
          <Link
            key={s}
            href={`/settings/${s}`}
            aria-current={s === section ? "page" : undefined}
            className={cn(
              "flex h-7 items-center rounded-md px-2 text-[13px] transition-colors hover:bg-white/[0.03] hover:text-foreground",
              s === section
                ? "bg-white/[0.07] text-foreground"
                : "text-muted-foreground",
            )}
          >
            {LABEL[s]}
          </Link>
        ))}
      </nav>

      <div className="min-w-0 flex-1">
        {section === "profile" && <ProfilePage />}
        {section === "team" && <TeamPage />}
        {section === "automations" &&
          (canAutomate ? (
            <AutomationsPanel />
          ) : (
            <p className="text-sm text-muted-foreground">
              Only admins can manage automations.
            </p>
          ))}
        {section === "import" &&
          (canEdit ? (
            <ImportPanel projects={projects} onImport={onImport} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Viewers cannot import tasks.
            </p>
          ))}
      </div>
    </div>
  );
}
