'use client';

import React from 'react';
import {
  Compass,
  Target,
  Calendar,
  ChevronRight,
  ArrowUpRight,
  Plus,
  Check,
} from 'lucide-react';

interface NorthStarBreadcrumbProps {
  horizon: 'monthly' | 'weekly' | 'daily';
  year: number;
  monthShortName: string;
  annualGoal?: string;
  monthlyGoal?: string;
  weekFocus?: string;
  threeMonthMilestones?: string[];
  onJumpToCompass: () => void;
  onJumpToMonthly: () => void;
  onJumpToWeekly: () => void;
  onSelectMilestone?: (milestone: string) => void;
}

interface ChainNode {
  key: 'compass' | 'monthly' | 'weekly';
  label: string;
  missingLabel: string;
  value?: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
}

export default function NorthStarBreadcrumb({
  horizon,
  year,
  monthShortName,
  annualGoal,
  monthlyGoal,
  weekFocus,
  threeMonthMilestones = [],
  onJumpToCompass,
  onJumpToMonthly,
  onJumpToWeekly,
  onSelectMilestone,
}: NorthStarBreadcrumbProps) {
  const nodes: ChainNode[] = [
    {
      key: 'compass',
      label: `${year} North Star`,
      missingLabel: `Set ${year} North Star`,
      value: annualGoal?.trim(),
      icon: Compass,
      onClick: onJumpToCompass,
    },
  ];

  if (horizon === 'weekly' || horizon === 'daily') {
    nodes.push({
      key: 'monthly',
      label: `${monthShortName} GameChanger`,
      missingLabel: `Set ${monthShortName} GameChanger`,
      value: monthlyGoal?.trim(),
      icon: Target,
      onClick: onJumpToMonthly,
    });
  }

  if (horizon === 'daily') {
    nodes.push({
      key: 'weekly',
      label: "Week's Focus",
      missingLabel: "Set Week's Focus",
      value: weekFocus?.trim(),
      icon: Calendar,
      onClick: onJumpToWeekly,
    });
  }

  const showMilestonePicker =
    horizon === 'monthly' && threeMonthMilestones.length > 0 && Boolean(onSelectMilestone);

  return (
    <div className="bg-[#FAF8F5] border border-[#DDD5C7] rounded-xl px-3.5 py-2.5 shadow-2xs select-none">
      {/* Main Breadcrumb Chain */}
      <div className="flex flex-wrap items-center gap-1.5">
        {nodes.map((node, idx) => {
          const Icon = node.icon;
          const isFilled = Boolean(node.value);

          return (
            <React.Fragment key={node.key}>
              {isFilled ? (
                <button
                  type="button"
                  onClick={node.onClick}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-[#EAE4D7] transition-colors text-left cursor-pointer min-w-0 max-w-full group"
                  title={`Open ${node.label}`}
                >
                  <Icon className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                  <span className="text-[10px] font-display font-bold uppercase tracking-wider text-[#B45309] shrink-0">
                    {node.label}:
                  </span>
                  <span className="text-xs font-serif font-semibold text-[#1C1917] truncate max-w-[220px] sm:max-w-[280px] group-hover:text-[#92400E]">
                    {node.value}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={node.onClick}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-dashed border-[#B45309]/50 bg-amber-50/70 hover:bg-amber-100/80 hover:border-[#B45309] text-[#92400E] transition-colors cursor-pointer shrink-0"
                  title={`Jump to ${node.label} to fill it in`}
                >
                  <Icon className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                  <span className="text-[11px] font-display font-bold uppercase tracking-wider">
                    {node.missingLabel}
                  </span>
                  <ArrowUpRight className="w-3 h-3 text-[#B45309] shrink-0" />
                </button>
              )}

              {idx < nodes.length - 1 && (
                <ChevronRight className="w-3.5 h-3.5 text-[#9C9589] shrink-0" />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Optional 3-Month Roadmap Quick-Fill Chips on Monthly Horizon */}
      {showMilestonePicker && (
        <div className="mt-2 pt-2 border-t border-[#E5DFC5] flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-display font-bold uppercase tracking-wider text-[#78716C] mr-1">
            From {year} 3-Month Roadmap:
          </span>
          {threeMonthMilestones.map((milestone, i) => {
            const isActive = monthlyGoal?.trim() === milestone.trim();
            return (
              <button
                key={i}
                type="button"
                onClick={() => onSelectMilestone && onSelectMilestone(milestone)}
                className={`inline-flex items-center gap-1 text-[11px] font-serif px-2.5 py-0.5 rounded-full border transition-colors cursor-pointer max-w-full ${
                  isActive
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold'
                    : 'bg-[#F2ECE1] hover:bg-amber-50 border-[#DDD5C7] hover:border-[#B45309] text-[#44403C]'
                }`}
                title={isActive ? 'Currently set as this month’s GameChanger' : 'Use as this month’s GameChanger'}
              >
                {isActive ? (
                  <Check className="w-3 h-3 text-emerald-700 shrink-0" />
                ) : (
                  <Plus className="w-3 h-3 text-[#B45309] shrink-0" />
                )}
                <span className="truncate max-w-[240px]">{milestone}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
