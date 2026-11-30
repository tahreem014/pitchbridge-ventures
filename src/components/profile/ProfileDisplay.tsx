import { ReactNode } from "react";
import { Award } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { AchievementItem, EducationItem, ExperienceItem, formatPeriod } from "@/lib/microsite";

// Read-only pieces shared by the public microsite and the pitch page's presenter section, so a person's
// background looks the same wherever an investor meets it.

// One entry of a timeline (a job or a degree).
export const TimelineItem = ({ title, subtitle, period, children }: { title: string; subtitle?: string; period?: string; children?: ReactNode }) => (
  <li className="relative pl-6 pb-6 last:pb-0 border-l border-border ml-1.5">
    <span className="absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full bg-gradient-accent ring-4 ring-card" />
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
      <h3 className="font-semibold leading-snug">{title}</h3>
      {period && <span className="text-xs text-muted-foreground whitespace-nowrap">{period}</span>}
    </div>
    {subtitle && <div className="text-sm text-muted-foreground mt-0.5">{subtitle}</div>}
    {children && <p className="mt-2 text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{children}</p>}
  </li>
);

export const ExperienceTimeline = ({ items }: { items: ExperienceItem[] }) => (
  <ol>
    {items.map((item, i) => (
      <TimelineItem
        key={i}
        title={item.role || item.organization}
        subtitle={item.role ? item.organization : undefined}
        period={formatPeriod(item.start_year, item.end_year)}
      >{item.description}</TimelineItem>
    ))}
  </ol>
);

export const EducationTimeline = ({ items }: { items: EducationItem[] }) => (
  <ol>
    {items.map((item, i) => (
      <TimelineItem
        key={i}
        title={item.school || item.degree}
        subtitle={[item.school ? item.degree : "", item.field].filter(Boolean).join(", ") || undefined}
        period={formatPeriod(item.start_year, item.end_year, "")}
      />
    ))}
  </ol>
);

export const AchievementList = ({ items }: { items: AchievementItem[] }) => (
  <ul className="space-y-4">
    {items.map((item, i) => (
      <li key={i} className="flex gap-3">
        <Award className="h-4 w-4 text-accent mt-0.5 flex-shrink-0" />
        <div>
          <div className="font-semibold leading-snug">{item.title || item.description}</div>
          {item.title && item.description && <p className="mt-1 text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{item.description}</p>}
        </div>
      </li>
    ))}
  </ul>
);

export const SkillBadges = ({ skills }: { skills: string[] }) => (
  <div className="flex flex-wrap gap-2">
    {skills.map(skill => <Badge key={skill} variant="secondary" className="font-medium">{skill}</Badge>)}
  </div>
);
