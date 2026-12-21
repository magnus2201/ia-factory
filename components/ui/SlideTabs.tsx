import React from 'react';
import { motion } from 'framer-motion';

export interface TabOption {
  id: string;
  label: string;
  icon?: React.ReactNode;
}

export interface SlideTabsProps {
  tabs: TabOption[];
  activeTab: string;
  onChange: (id: string) => void;
}

export const SlideTabs: React.FC<SlideTabsProps> = ({ tabs, activeTab, onChange }) => {
  return (
    <div
      className="relative flex items-center gap-1 rounded-xl p-1 border"
      style={{
        backgroundColor: 'var(--secondary-light, #f1f5f9)',
        borderColor: 'var(--border-light, #e2e8f0)'
      }}
    >
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className="relative z-10 flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-bold rounded-lg transition-colors duration-150 active:scale-[0.98]"
            style={{
              color: isActive ? 'var(--text-main, #0f172a)' : 'var(--text-muted, #64748b)'
            }}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {isActive && (
              <motion.div
                layoutId="activeTabPill"
                transition={{ type: 'spring', damping: 25, stiffness: 350 }}
                className="absolute inset-0 rounded-lg shadow-xs z-[-1]"
                style={{ backgroundColor: 'var(--surface-card, #ffffff)' }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
};
