import React from 'react';

export const Table: React.FC<React.TableHTMLAttributes<HTMLTableElement>> = ({ className = '', ...props }) => (
  <div className="relative w-full overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--border-base, #e2e8f0)' }}>
    <table className={`w-full caption-bottom text-xs ${className}`} style={{ color: 'var(--text-main, #0f172a)' }} {...props} />
  </div>
);

export const TableHeader: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({ className = '', ...props }) => (
  <thead className={`border-b ${className}`} style={{ backgroundColor: 'var(--secondary-light, #f8fafc)', borderColor: 'var(--border-base, #e2e8f0)' }} {...props} />
);

export const TableBody: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({ className = '', ...props }) => (
  <tbody className={`divide-y ${className}`} style={{ borderColor: 'var(--border-light, #f1f5f9)' }} {...props} />
);

export const TableRow: React.FC<React.HTMLAttributes<HTMLTableRowElement>> = ({ className = '', ...props }) => (
  <tr className={`transition-colors duration-150 hover:bg-black/[0.02] ${className}`} {...props} />
);

export const TableHead: React.FC<React.ThHTMLAttributes<HTMLTableCellElement>> = ({ className = '', ...props }) => (
  <th className={`h-9 px-3 text-left align-middle font-bold whitespace-nowrap ${className}`} style={{ color: 'var(--secondary-dark, #374151)' }} {...props} />
);

export const TableCell: React.FC<React.TdHTMLAttributes<HTMLTableCellElement>> = ({ className = '', ...props }) => (
  <td className={`px-3 py-2.5 align-middle whitespace-nowrap ${className}`} {...props} />
);
